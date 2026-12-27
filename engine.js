'use strict';
/* NetworkForge engine by A.R.J. All system access for the main process.
   Commands run through execFile-style spawn with fixed argument arrays:
   never a shell, never string-built commands. Every child process is
   tracked, time-bounded, output-capped, and killed on cancel or quit. */
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const dns = require('dns');
const dgram = require('dgram');
const { spawn } = require('child_process');
const core = require('./core');
const { killChildTree, watchChildExit } = require('./back-law');

const OUTPUT_CAP = 2_000_000;
const MAX_JOBS = 4; // concurrent user tools (ping/traceroute)
const MAX_DNS = 2;
const LISTENING_CAP = 2048;
let dnsInFlight = 0;
const APP_VERSION = (() => {
  try {
    const v = require('./package.json').version;
    return /^\d+\.\d+\.\d+$/.test(v) ? v : 'unknown';
  } catch { return 'unknown'; }
})();
const children = new Set();
const jobs = new Map(); // jobId -> child, for user-cancelled tools
/* Reject duplicate job ids (the first job would become uncancellable)
   and unbounded concurrent tools spawned through IPC. */
function jobGate(jobId) {
  if (jobId && jobs.has(jobId)) return 'That tool is already running.';
  if (jobs.size >= MAX_JOBS) return 'Too many network tools are already running. Wait for one to finish.';
  return null;
}

function run(cmd, args, { timeoutMs = 15000, jobId = null } = {}) {
  return new Promise(resolve => {
    let out = '', err = '', done = false, child = null, timedOut = false, cancelled = false;
    try {
      child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false, detached: true,
        env: { ...process.env, LC_ALL: 'C', LANG: 'C' } }); // stable tool output in any locale
    } catch (e) { return resolve({ code: -1, out, err: String(e && e.message || e), timedOut, cancelled }); }
    children.add(child);
    if (jobId) jobs.set(jobId, { child, markCancelled: () => { cancelled = true; } });
    let hardTimer = null;
    const timer = setTimeout(() => {
      timedOut = true; killChildTree(child, 'SIGKILL');
      hardTimer = setTimeout(() => finish(-1), 1500);
    }, timeoutMs);
    const cancelExitWatch = watchChildExit(child, code => finish(code));
    // setEncoding keeps multi-byte UTF-8 (SSIDs, process names) intact
    // when a character is split across pipe chunks; caps are exact.
    if (child.stdout.setEncoding) child.stdout.setEncoding('utf8');
    if (child.stderr.setEncoding) child.stderr.setEncoding('utf8');
    child.stdout.on('data', d => { if (out.length < OUTPUT_CAP) out += String(d).slice(0, OUTPUT_CAP - out.length); });
    child.stderr.on('data', d => { if (err.length < 100_000) err += String(d).slice(0, 100_000 - err.length); });
    child.on('error', e => finish(-1, String(e && e.message || e)));
    child.on('close', code => finish(code == null ? -1 : code));
    function finish(code, e) {
      if (done) return; done = true;
      clearTimeout(timer); if (hardTimer) clearTimeout(hardTimer);
      cancelExitWatch(); children.delete(child);
      if (jobId && jobs.get(jobId) && jobs.get(jobId).child === child) jobs.delete(jobId);
      resolve({ code, out, err: e || err, timedOut, cancelled });
    }
  });
}
function cancelJob(jobId) {
  const job = jobs.get(jobId);
  if (!job) return false;
  job.markCancelled();
  killChildTree(job.child, 'SIGTERM');
  // No unref(): an unref'd escalation timer may never fire if the app is
  // quitting, leaving a SIGTERM-ignoring process group orphaned.
  const t = setTimeout(() => killChildTree(job.child, 'SIGKILL'), 1500);
  if (job.child.once) {
    job.child.once('close', () => clearTimeout(t));
    job.child.once('exit', () => clearTimeout(t));
  }
  return true;
}
function killAllChildren() {
  for (const c of children) killChildTree(c, 'SIGKILL');
  children.clear(); jobs.clear();
}
function activeChildCount() { return children.size; }
function activeJobCount() { return jobs.size + dnsInFlight; }
/* Back law: confirmed exit waits for tool children to actually end. */
async function killAllChildrenAndWait() {
  const { killChildrenAndWait } = require('./back-law');
  await killChildrenAndWait(children);
  jobs.clear();
}

/* Bounded read: a planted symlink (e.g. /etc/resolv.conf -> a huge file)
   must not exhaust memory. /proc tables get a larger cap than sysfs. */
async function readText(p, cap = 262144) {
  let handle = null;
  try {
    handle = await fsp.open(p, 'r');
    const chunks = []; let total = 0;
    while (total < cap) {
      const buf = Buffer.alloc(Math.min(65536, cap - total));
      const { bytesRead } = await handle.read(buf, 0, buf.length, null);
      if (!bytesRead) break;
      chunks.push(buf.subarray(0, bytesRead)); total += bytesRead;
    }
    return Buffer.concat(chunks).toString('utf8');
  } catch { return ''; } finally { if (handle) await handle.close().catch(() => {}); }
}
function which(candidates) {
  for (const c of candidates) { try { fs.accessSync(c, fs.constants.X_OK); return c; } catch {} }
  return null;
}

/* ---------- Interfaces ---------- */
let prevNet = null, prevNetAt = 0;
async function listInterfaces() {
  const counters = core.parseNetDev(await readText('/proc/net/dev', 1048576));
  const now = Date.now();
  const rated = prevNet ? core.netRates(prevNet, counters, (now - prevNetAt) / 1000)
    : counters.map(r => ({ ...r, rxRate: 0, txRate: 0 }));
  prevNet = counters; prevNetAt = now;
  const byName = new Map(rated.map(r => [r.iface, r]));
  const addrs = os.networkInterfaces();
  let names = [];
  try { names = (await fsp.readdir('/sys/class/net')).filter(core.isIfaceName); } catch {}
  if (!names.length) names = [...new Set([...Object.keys(addrs), ...byName.keys()])];
  const rows = [];
  for (const name of names.slice(0, 128)) {
    const base = `/sys/class/net/${name}`;
    const [mac, state, mtu, speed, carrier, duplex, type] = await Promise.all([
      readText(`${base}/address`), readText(`${base}/operstate`), readText(`${base}/mtu`),
      readText(`${base}/speed`), readText(`${base}/carrier`), readText(`${base}/duplex`),
      readText(`${base}/type`)]);
    let wireless = false, hasDevice = false;
    try { wireless = fs.existsSync(`${base}/wireless`) || fs.existsSync(`${base}/phy80211`); } catch {}
    try { hasDevice = fs.existsSync(`${base}/device`); } catch {}
    const kind = core.classifyInterface(name, { wireless, hasDevice });
    const c = byName.get(name) || { rxBytes: 0, txBytes: 0, rxRate: 0, txRate: 0,
      rxPackets: 0, txPackets: 0, rxErrors: 0, txErrors: 0, rxDropped: 0, txDropped: 0 };
    const addresses = (addrs[name] || []).slice(0, 16).map(a => ({
      family: a.family, address: a.address, netmask: a.netmask, internal: !!a.internal,
      prefixLength: prefixLength(a.cidr), cidr: a.cidr || null, mac: a.mac || null }));
    rows.push({ name, mac: core.cleanText(mac, 32) || null,
      state: core.cleanText(state, 24) || 'unknown',
      mtu: Number(mtu) || null, speedMbps: Number(speed) > 0 ? Number(speed) : null,
      carrier: carrier.trim() === '1', duplex: core.cleanText(duplex, 16) || null,
      type: Number(type) || null, wireless, loopback: name === 'lo', kind,
      virtual: kind === 'virtual', physical: kind === 'physical',
      addresses, ...c });
  }
  rows.sort((a, b) => Number(a.loopback) - Number(b.loopback) || a.name.localeCompare(b.name));
  return rows;
}
function prefixLength(cidr) {
  if (!cidr || !cidr.includes('/')) return null;
  const n = Number(cidr.split('/')[1]);
  return Number.isInteger(n) && n >= 0 && n <= 128 ? n : null;
}

async function gatewayAndDns() {
  const routes = core.parseProcRoute(await readText('/proc/net/route'));
  const dnsInfo = core.parseResolvConf(await readText('/etc/resolv.conf'));
  return { gateway: core.defaultGateway(routes), routes: routes.slice(0, 32), dns: dnsInfo };
}

/* ---------- Ports and connections ---------- */
/* Map socket inode -> owning process by scanning /proc/<pid>/fd.
   Only processes the current user may inspect appear; others stay
   honestly labelled as not visible. No administrator rights are used. */
let ownersCache = { at: 0, map: null };
let ownersInFlight = null;
function inodeOwners() {
  if (!ownersInFlight) ownersInFlight = inodeOwnersOnce().finally(() => { ownersInFlight = null; });
  return ownersInFlight;
}
async function inodeOwnersOnce() {
  // Cached briefly: scanning every /proc/<pid>/fd on each 2s sample is the
  // most expensive part of a snapshot, and owners change slowly.
  if (ownersCache.map && Date.now() - ownersCache.at < 5000) return ownersCache.map;
  const map = new Map();
  let pids = [];
  try { pids = (await fsp.readdir('/proc')).filter(n => /^\d+$/.test(n)).slice(0, 8192); } catch { return map; }
  // Bounded concurrency: fanning out over every pid at once can exhaust
  // file descriptors on a busy desktop.
  let cursor = 0;
  const workers = Array.from({ length: Math.min(64, pids.length) }, async () => {
    while (cursor < pids.length) {
      const pidStr = pids[cursor++];
      const pid = Number(pidStr);
      let fds = [];
      try { fds = await fsp.readdir(`/proc/${pidStr}/fd`); } catch { continue; }
      let comm = null;
      for (const fd of fds.slice(0, 4096)) {
        let link = '';
        try { link = await fsp.readlink(`/proc/${pidStr}/fd/${fd}`); } catch { continue; }
        const m = link.match(/^socket:\[(\d+)\]$/); if (!m) continue;
        if (comm === null) comm = core.cleanText(await readText(`/proc/${pidStr}/comm`), 128) || 'process';
        if (!map.has(m[1])) map.set(m[1], { process: comm, pid });
      }
    }
  });
  await Promise.all(workers);
  ownersCache = { at: Date.now(), map };
  return map;
}
async function socketTables() {
  // Primary: ss (fixed arguments). Fallback: /proc/net tables.
  const ssPath = which(['/usr/bin/ss', '/bin/ss']);
  let rows = [], source = 'proc', note = '';
  if (ssPath) {
    // One combined invocation: with a single protocol ss omits the Netid
    // column, which the parser (and protocol labelling) relies on.
    const r = await run(ssPath, ['-tuanpH'], { timeoutMs: 8000 });
    // Partial output from a timed-out ss under-reports sockets; only a
    // clean, in-time exit is complete. Otherwise fall back to /proc.
    if (core.acceptSsResult(r)) { rows = core.parseSs(r.out); source = 'ss'; }
    else note = r.timedOut
      ? 'ss timed out, so socket data comes from /proc instead of partial ss output.'
      : 'ss did not complete, so socket data comes from /proc.';
  }
  if (source === 'proc') {
    const [tcp, tcp6, udp, udp6] = await Promise.all([
      readText('/proc/net/tcp', 8388608), readText('/proc/net/tcp6', 8388608),
      readText('/proc/net/udp', 8388608), readText('/proc/net/udp6', 8388608)]);
    rows = [...core.parseProcNet(tcp, 'tcp', false), ...core.parseProcNet(tcp6, 'tcp', true),
      ...core.parseProcNet(udp, 'udp', false), ...core.parseProcNet(udp6, 'udp', true)];
  }
  // Fill owner detail from /proc where ss could not show it.
  const needOwners = source === 'proc' || rows.some(r => core.isListening(r) && !r.process);
  if (needOwners) {
    const owners = await inodeOwners();
    if (source === 'proc') {
      for (const r of rows) { const o = owners.get(String(r.inode)); if (o) { r.process = o.process; r.pid = o.pid; } }
    } else {
      // ss rows carry no inode; match listening rows by proto+port against /proc tables.
      const [tcp, tcp6, udp, udp6] = await Promise.all([
        readText('/proc/net/tcp', 8388608), readText('/proc/net/tcp6', 8388608),
        readText('/proc/net/udp', 8388608), readText('/proc/net/udp6', 8388608)]);
      const procRows = [...core.parseProcNet(tcp, 'tcp', false), ...core.parseProcNet(tcp6, 'tcp', true),
        ...core.parseProcNet(udp, 'udp', false), ...core.parseProcNet(udp6, 'udp', true)];
      // Key includes the bind address: two sockets may share proto+port
      // on different addresses, and guessing would misattribute owners.
      const keyOf = r => `${r.proto}:${String(r.localAddress).split('%')[0]}:${r.localPort}:${r.state}`;
      const byKey = new Map();
      for (const r of procRows) {
        const o = owners.get(String(r.inode));
        if (o) byKey.set(keyOf(r), o);
      }
      for (const r of rows) {
        if (r.process) continue;
        const o = byKey.get(keyOf(r));
        if (o) { r.process = o.process; r.pid = o.pid; }
      }
    }
  }
  for (const r of rows) { delete r.inode; r.exposure = core.exposureLabel(r.localAddress); }
  const listeningAll = core.sortPorts(rows.filter(core.isListening));
  const establishedAll = rows.filter(r => r.state === 'ESTABLISHED' || r.state === 'ESTAB');
  return { source, note, rows: rows.slice(0, 8192), rowsTruncated: rows.length > 8192,
    listening: listeningAll.slice(0, LISTENING_CAP),
    listeningTotal: listeningAll.length,
    listeningTruncated: listeningAll.length > LISTENING_CAP,
    summary: core.summarizeConnections(rows),
    established: establishedAll.slice(0, 512),
    establishedTruncated: establishedAll.length > 512,
    establishedTotal: establishedAll.length };
}

/* ---------- Wi-Fi ---------- */
const WIFI_CACHE_MS = 30000;
let wifiCache = { at: 0, key: '', result: null };
let wifiInFlight = null;
function wifiInfo(interfaces) {
  const key = (interfaces || []).filter(i => i.wireless).map(i => i.name).sort().join(',');
  if (wifiCache.result && wifiCache.key === key && Date.now() - wifiCache.at < WIFI_CACHE_MS)
    return Promise.resolve(wifiCache.result);
  if (!wifiInFlight) wifiInFlight = wifiInfoOnce(interfaces).then(result => {
    wifiCache = { at: Date.now(), key, result }; return result;
  }).finally(() => { wifiInFlight = null; });
  return wifiInFlight;
}
async function wifiInfoOnce(interfaces) {
  const wirelessIfaces = (interfaces || []).filter(i => i.wireless).map(i => i.name);
  if (!wirelessIfaces.length) {
    return { available: false, interfaces: [], networks: [], connectedSsid: null,
      note: 'No wireless interface was reported by this device. Wi-Fi details appear here when wireless hardware is present.' };
  }
  let networks = [], link = null, note = '';
  const nmcli = which(['/usr/bin/nmcli', '/bin/nmcli']);
  if (nmcli) {
    const r = await run(nmcli, ['-t', '-f', 'IN-USE,SSID,SIGNAL,SECURITY,FREQ', 'dev', 'wifi', 'list', '--rescan', 'no'],
      { timeoutMs: 12000 });
    if (r.code === 0) networks = core.parseNmcliWifi(r.out);
    else note = 'NetworkManager did not return a Wi-Fi list.';
  }
  const iw = which(['/usr/sbin/iw', '/usr/bin/iw', '/sbin/iw']);
  if (iw && core.isIfaceName(wirelessIfaces[0])) {
    const r = await run(iw, ['dev', wirelessIfaces[0], 'link'], { timeoutMs: 8000 });
    if (r.code === 0) link = core.parseIwLink(r.out);
  }
  if (!nmcli && !iw) note = 'Wireless hardware is present, but neither nmcli nor iw is installed, so network details cannot be read.';
  else if (!nmcli && iw) note = 'The nearby-network list needs nmcli; iw only reports the current link, so no nearby list is shown.';
  const connected = networks.find(n => n.connected);
  return { available: true, interfaces: wirelessIfaces, networks, link,
    connectedSsid: (connected && connected.ssid) || (link && link.ssid) || null, note };
}


/* ---------- LAN discovery (neighbour cache only) and Wake-on-LAN ---------- */
let lanCache = { at: 0, result: { rows: [], note: '' } };
let lanInFlight = null;
function lanDevices() {
  if (!lanInFlight) lanInFlight = lanDevicesOnce().finally(() => { lanInFlight = null; });
  return lanInFlight;
}
async function lanDevicesOnce() {
  // Cached 15s: neighbour state changes slowly and low-end machines
  // should not spawn a helper on every 1-2s snapshot.
  if (lanCache.at && Date.now() - lanCache.at < 15000) return lanCache.result;
  const arp = core.parseArp(await readText('/proc/net/arp', 1048576));
  let neigh = [];
  let note = 'Devices are read from the neighbour cache only, without active scanning, so a device that has not talked to this computer recently may not appear; the list may be incomplete.';
  const ip = which(['/usr/sbin/ip', '/usr/bin/ip', '/sbin/ip', '/bin/ip']);
  if (!ip) note = 'The ip tool is not installed, so only the ARP cache is shown. ' + note;
  else {
    const r = await run(ip, ['neigh', 'show'], { timeoutMs: 5000 });
    if (r.code === 0) neigh = core.parseIpNeigh(r.out);
    else note = 'The neighbour table could not be read, so only the ARP cache is shown. ' + note;
  }
  const result = { rows: core.mergeLan(arp, neigh), note };
  lanCache = { at: Date.now(), result };
  return result;
}
function subnetBroadcasts() {
  const out = new Set(['255.255.255.255']);
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal || !core.isIPv4(a.address) || !core.isIPv4(a.netmask)) continue;
      const ipParts = a.address.split('.').map(Number);
      const maskParts = a.netmask.split('.').map(Number);
      out.add(ipParts.map((v, i) => v | (~maskParts[i] & 255)).join('.'));
    }
  }
  return [...out].slice(0, 16);
}
/* Sends one magic packet per broadcast address. Success means the
   packets left this device; it cannot confirm the target woke up. */
function wakeOnLan(input) {
  const v = core.validateMac(input && input.mac);
  if (!v.ok) return Promise.resolve({ ok: false, error: v.error });
  const packet = Buffer.from(core.magicPacket(v.mac));
  const targets = subnetBroadcasts();
  return new Promise(resolve => {
    const socket = dgram.createSocket('udp4');
    let settled = false, errors = 0; const sentTo = [];
    const finish = () => {
      if (settled) return; settled = true;
      clearTimeout(timer);
      try { socket.close(); } catch {}
      if (sentTo.length > 0) resolve({ ok: true, mac: v.mac, sentTo,
        note: 'Wake packet sent. NetworkForge cannot confirm the device woke up; check the device itself.' });
      else resolve({ ok: false, error: 'The wake packet could not be sent on this network.' });
    };
    const timer = setTimeout(finish, 3000);
    socket.on('error', () => { errors++; finish(); });
    try {
      socket.bind(() => {
        try { socket.setBroadcast(true); } catch {}
        let pending = targets.length;
        for (const target of targets) {
          socket.send(packet, 9, target, err => {
            if (err) errors++; else sentTo.push(target);
            if (--pending === 0) finish();
          });
        }
        if (!targets.length) finish();
      });
    } catch { finish(); }
  });
}
/* ---------- Gateway connection-quality sample (opt-in / manual) ---------- */
let qualityInFlight = null;
function qualitySample(gateway) {
  if (!qualityInFlight) {
    qualityInFlight = qualitySampleOnce(gateway).finally(() => { qualityInFlight = null; });
  }
  return qualityInFlight;
}
async function qualitySampleOnce(gateway) {
  const at = Date.now();
  if (!core.isIPv4(gateway) && !core.isIPv6(gateway)) {
    return { ok: false, unavailable: true,
      error: 'No default gateway is reported, so gateway quality cannot be sampled.',
      sample: { at, gateway: '', ok: false, avgMs: null, jitterMs: null, lossPercent: 100 } };
  }
  const ping = which(['/usr/bin/ping', '/bin/ping']);
  if (!ping) {
    return { ok: false, unavailable: true,
      error: 'The ping program is not installed on this device, so gateway quality cannot be sampled.',
      sample: { at, gateway, ok: false, avgMs: null, jitterMs: null, lossPercent: 100 } };
  }
  // Three small ICMP echoes to the local gateway only: negligible on
  // metered links, and only when the user enabled sampling or asked.
  const r = await run(ping, ['-n', '-c', '3', '-W', '2', gateway], { timeoutMs: 12000 });
  const parsed = core.parsePingOutput(r.out);
  const ok = parsed.replies > 0 && parsed.avgMs > 0;
  const sample = { at, gateway, ok,
    avgMs: ok ? parsed.avgMs : null,
    jitterMs: ok ? parsed.jitterMs : null,
    lossPercent: parsed.lossPercent == null ? 100 : parsed.lossPercent };
  if (!ok) {
    const hint = /Operation not permitted|socket/i.test(r.err)
      ? 'The system refused to open an ICMP socket, so gateway quality cannot be sampled here.'
      : 'The gateway did not answer the quality sample.';
    return { ok: false, error: hint, sample };
  }
  return { ok: true, sample };
}

/* ---------- Snapshot and report ---------- */
let snapshotInFlight = null;
function snapshot() {
  // Main-process single-flight: concurrent snapshots would interleave the
  // prevNet rate baseline and the owners cache.
  if (!snapshotInFlight) snapshotInFlight = snapshotOnce().finally(() => { snapshotInFlight = null; });
  return snapshotInFlight;
}
async function snapshotOnce() {
  const [interfaces, gw, sockets, lan] = await Promise.all([listInterfaces(), gatewayAndDns(), socketTables(), lanDevices()]);
  const headline = core.headlineRates(interfaces);
  const wifi = await wifiInfo(interfaces);
  return { at: Date.now(), hostname: os.hostname(), interfaces,
    rxRate: headline.rxRate, txRate: headline.txRate, headlineBasis: headline.basis,
    gateway: gw.gateway, routes: gw.routes, dns: gw.dns,
    listening: sockets.listening, listeningTotal: sockets.listeningTotal,
    listeningTruncated: !!sockets.listeningTruncated,
    established: sockets.established,
    establishedTruncated: !!sockets.establishedTruncated,
    establishedTotal: sockets.establishedTotal || 0,
    connections: sockets.summary, socketSource: sockets.source, socketNote: sockets.note || '', wifi, lan: lan.rows, lanNote: lan.note };
}
function buildReport(snap, extra = {}) {
  return { app: 'NetworkForge', owner: 'A.R.J', brand: 'FORGE', version: APP_VERSION,
    generatedAt: new Date(snap.at).toISOString(), hostname: snap.hostname,
    gateway: snap.gateway, dns: snap.dns, interfaces: snap.interfaces,
    listening: snap.listening, listeningTotal: snap.listeningTotal,
    listeningTruncated: !!snap.listeningTruncated,
    established: snap.established || [], establishedTotal: snap.establishedTotal || 0,
    establishedTruncated: !!snap.establishedTruncated,
    connections: snap.connections, wifi: snap.wifi, lan: snap.lan || [], lanNote: snap.lanNote || 'Devices are read from the neighbour cache only, without active scanning, so a device that has not talked to this computer recently may not appear; the list may be incomplete.',
    usage: extra.usage || null, quality: extra.quality || null,
    note: 'Generated locally by NetworkForge. Public IP lookup is not included. No data was sent over the network to create this report.' };
}

/* ---------- User-initiated tools (validated, bounded, cancellable) ---------- */
async function pingTool(input) {
  const v = core.validatePingRequest(input);
  if (!v.ok) return { ok: false, error: v.error };
  const jobId = core.validateJobId(input);
  const gate = jobGate(jobId); if (gate) return { ok: false, error: gate };
  const ping = which(['/usr/bin/ping', '/bin/ping']);
  if (!ping) return { ok: false, error: 'The ping program is not installed on this device.' };
  // Fixed argument array; the validated host is a single argument and can
  // never start with '-', so it cannot be read as an option. No shell.
  const args = ['-n', '-c', String(v.count), '-W', '2', v.host];
  const r = await run(ping, args, { timeoutMs: v.count * 3000 + 5000, jobId });
  const parsed = core.parsePingOutput(r.out);
  const raw = core.cleanText(r.out, 4000) ? r.out.slice(0, 6000) : '';
  if (r.cancelled) return { ok: false, cancelled: true, error: 'Ping cancelled.', ...parsed, raw };
  if (r.timedOut) return { ok: false, error: 'Ping timed out.', ...parsed, raw };
  if (r.code !== 0 && parsed.replies === 0) {
    const hint = /Operation not permitted|socket/i.test(r.err)
      ? 'The system refused to open an ICMP socket (common in restricted containers). On a normal Ubuntu desktop this works without administrator rights.'
      : core.cleanText(r.err, 300) || 'No replies were received. The host may be unreachable or may not answer ping.';
    return { ok: false, error: hint, ...parsed, raw };
  }
  return { ok: true, host: v.host, ...parsed, raw };
}
function withTimeout(promise, ms, label) {
  let timer = null;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)} seconds.`)), ms);
  })]).finally(() => clearTimeout(timer));
}
async function dnsTool(input) {
  const v = core.validateDnsRequest(input);
  if (!v.ok) return { ok: false, error: v.error };
  if (dnsInFlight >= MAX_DNS) return { ok: false, error: 'A DNS lookup is already running. Wait for it to finish.' };
  dnsInFlight++;
  try {
    let records;
    if (v.type === 'A') records = await withTimeout(dns.promises.resolve4(v.host, { ttl: true }), 10000, 'DNS lookup');
    else if (v.type === 'AAAA') records = await withTimeout(dns.promises.resolve6(v.host, { ttl: true }), 10000, 'DNS lookup');
    else if (v.type === 'CNAME') records = await withTimeout(dns.promises.resolveCname(v.host), 10000, 'DNS lookup');
    else if (v.type === 'MX') records = await withTimeout(dns.promises.resolveMx(v.host), 10000, 'DNS lookup');
    else if (v.type === 'TXT') records = await withTimeout(dns.promises.resolveTxt(v.host), 10000, 'DNS lookup');
    else records = await withTimeout(dns.promises.resolveNs(v.host), 10000, 'DNS lookup');
    const shaped = core.shapeDnsRecords(v.type, records);
    return { ok: true, host: v.host, ...shaped };
  } catch (e) {
    const code = e && e.code;
    const error = code === 'ENOTFOUND' || code === 'ENODATA'
      ? `No ${v.type} records were found for ${v.host}.`
      : core.cleanText(e && e.message, 300) || 'DNS lookup failed.';
    return { ok: false, error };
  } finally { dnsInFlight--; }
}
async function tracerouteTool(input) {
  const v = core.validateHost(input && input.host);
  if (!v.ok) return { ok: false, error: v.error };
  const jobId = core.validateJobId(input);
  const gate = jobGate(jobId); if (gate) return { ok: false, error: gate };
  const traceroute = which(['/usr/bin/traceroute', '/usr/sbin/traceroute', '/bin/traceroute']);
  const tracepath = which(['/usr/bin/tracepath', '/bin/tracepath']);
  if (!traceroute && !tracepath) {
    return { ok: false, unavailable: true,
      error: 'Neither traceroute nor tracepath is installed on this device. Install one of them (for example the traceroute package) to use this tool. NetworkForge never installs software for you.' };
  }
  const cmd = traceroute || tracepath;
  const args = traceroute ? ['-n', '-m', '20', '-w', '2', '-q', '1', v.host] : ['-n', '-m', '20', v.host];
  const r = await run(cmd, args, { timeoutMs: 90000, jobId });
  const hops = core.parseTracerouteOutput(r.out);
  if (r.cancelled) return { ok: false, cancelled: true, error: 'Traceroute cancelled.', hops, raw: r.out.slice(0, 6000) };
  if (r.timedOut) return { ok: false, error: 'Traceroute timed out.', hops, raw: r.out.slice(0, 6000) };
  if (!hops.length) {
    return { ok: false, hops, raw: r.out.slice(0, 6000),
      error: core.cleanText(r.err, 300) || 'Traceroute produced no hops. The route may be blocked or the host unreachable.' };
  }
  return { ok: true, host: v.host, tool: traceroute ? 'traceroute' : 'tracepath', hops, raw: r.out.slice(0, 6000) };
}

module.exports = { run, cancelJob, killAllChildren, killAllChildrenAndWait, activeChildCount, activeJobCount, which, APP_VERSION,
  listInterfaces, gatewayAndDns, socketTables, wifiInfo, snapshot, buildReport,
  pingTool, dnsTool, tracerouteTool, lanDevices, wakeOnLan, qualitySample, subnetBroadcasts };
