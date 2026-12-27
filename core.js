'use strict';
/* NetworkForge core by A.R.J. Pure parsers, validators, and calculations.
   No I/O, no shell, no network access in this module. */

function clamp(v, lo, hi) { v = Number(v); if (!Number.isFinite(v)) return lo; return Math.min(hi, Math.max(lo, v)); }
function cleanText(v, cap = 300) {
  return String(v == null ? '' : v).replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, cap);
}
function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']; let v = n, i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${u[i]}`;
}
const formatRate = n => formatBytes(n) + '/s';
function formatSpeed(mbps) {
  const v = Number(mbps);
  if (!Number.isFinite(v) || v <= 0) return 'not reported';
  return v >= 1000 ? `${(v / 1000).toFixed(v % 1000 ? 1 : 0)} Gb/s` : `${v} Mb/s`;
}

/* ---------- Interface classification ----------
   Headline rates must count each byte once. Virtual interfaces
   (container bridges/veth, VM bridges, VPN tunnels, VLAN and bond
   aggregates) carry traffic that also crosses a physical interface,
   so summing them double-counts on Docker/VM hosts. A backing
   /sys device (hasDevice) is the strongest physical signal; name
   patterns cover hosts where sysfs is unavailable. */
const VIRTUAL_IFACE = /^(docker\d*|docker_|veth|virbr\d*|br\d*|br-|bridge\d*|podman\d*|lxcbr\d*|ovs-|vxlan|genev|tun\d*|tap\d*|ppp\d*|wg\d*|tailscale\d*|zt[0-9a-z]+|vmnet\d*|vboxnet\d*|bond\d*|dummy\d*|sit\d*|gre\d*|ip6tnl\d*|vlan\d*|macvlan\d*|ipvlan\d*|cni\d*|flannel\d*|cali[0-9a-f]+|kube-ipvs\d*|antrea|ipsec)/i;
function classifyInterface(name, opts = {}) {
  const n = String(name || '');
  if (n === 'lo') return 'loopback';
  if (VIRTUAL_IFACE.test(n) || /\.\d+$/.test(n)) return 'virtual';
  if (opts.wireless || opts.hasDevice) return 'physical';
  if (opts.hasDevice === false) return 'virtual';
  return 'physical';
}
function headlineRates(interfaces) {
  const rows = (Array.isArray(interfaces) ? interfaces : [])
    .filter(i => i && !i.loopback && i.name !== 'lo');
  const kind = i => i.kind || classifyInterface(i.name, i);
  const physical = rows.filter(i => kind(i) === 'physical');
  // No physical interface: virtual interfaces duplicate each other's
  // traffic (bridge + veth + tunnel), so summing them double-counts.
  // Report only the single busiest virtual interface, labelled honestly.
  const basis = physical.length ? physical
    : rows.slice().sort((a, b) =>
        ((Number(b.rxRate) || 0) + (Number(b.txRate) || 0)) -
        ((Number(a.rxRate) || 0) + (Number(a.txRate) || 0))).slice(0, 1);
  return { rxRate: basis.reduce((a, i) => a + (Number(i.rxRate) || 0), 0),
    txRate: basis.reduce((a, i) => a + (Number(i.txRate) || 0), 0),
    basis: physical.length ? 'physical interfaces'
      : 'busiest virtual interface (no physical interface reported)' };
}

/* ss output is only complete when ss exited cleanly in time. Partial
   output from a timed-out/killed ss must never be reported as the full
   socket table (that under-reports listening ports and connections). */
function acceptSsResult(r) {
  return !!r && r.code === 0 && !r.timedOut && !r.cancelled;
}
/* Bounded wait for quit-time flushing: a hung filesystem must not hang
   exit forever. Resolves fallback after ms; never rejects. */
function withTimeout(promise, ms, fallback = false) {
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
    const t = setTimeout(() => finish(fallback), Math.max(0, Number(ms) || 0));
    Promise.resolve(promise).then(finish, () => finish(fallback));
  });
}
/* Bucket the full quality history (up to 1,440 samples) into at most
   maxPoints chart points covering the WHOLE history, preserving each
   bucket's peak latency and failure count, so older samples are never
   silently clipped from the chart. */
function qualityChartSamples(samples, maxPoints = 240) {
  const rows = (Array.isArray(samples) ? samples : []).filter(q => q && Number.isFinite(Number(q.at)));
  const cap = Math.max(2, Math.floor(Number(maxPoints)) || 240);
  if (rows.length <= cap) return rows.map(q => ({ ...q, count: 1, failures: q.ok ? 0 : 1 }));
  const out = [];
  for (let b = 0; b < cap; b++) {
    const slice = rows.slice(Math.floor(b * rows.length / cap),
      Math.floor((b + 1) * rows.length / cap));
    if (!slice.length) continue;
    const ok = slice.filter(q => q.ok && Number(q.avgMs) > 0);
    out.push({ at: slice[slice.length - 1].at, gateway: slice[slice.length - 1].gateway || '',
      ok: ok.length > 0,
      avgMs: ok.length ? Math.max(...ok.map(q => Number(q.avgMs))) : null,
      jitterMs: null, lossPercent: Math.round(slice.reduce((a, q) =>
        a + (Number(q.lossPercent) || 0), 0) / slice.length * 10) / 10,
      count: slice.length, failures: slice.length - ok.length });
  }
  return out;
}

/* ---------- Host / IP validation (strict; rejects shell metacharacters) ---------- */
function isIPv4(s) {
  const p = String(s).split('.');
  return p.length === 4 && p.every(x => /^(0|[1-9]\d{0,2})$/.test(x) && Number(x) <= 255);
}
function isIPv6(s) {
  s = String(s);
  if (!/^[0-9a-fA-F:]+$/.test(s) || !s.includes(':')) return false;
  if ((s.match(/::/g) || []).length > 1 || s.includes(':::')) return false;
  if (s.startsWith(':') && !s.startsWith('::')) return false;
  if (s.endsWith(':') && !s.endsWith('::')) return false;
  const groups = s.split(':').filter(x => x !== '');
  if (groups.length > 8) return false;
  // '::' compresses at least one zero group, so 8 explicit groups plus
  // '::' (e.g. 1:2:3:4:5:6:7:8::) is not a valid IPv6 address.
  if (s.includes('::') && groups.length > 7) return false;
  if (!s.includes('::') && groups.length !== 8) return false;
  return groups.every(g => /^[0-9a-fA-F]{1,4}$/.test(g));
}
function isHostname(s) {
  s = String(s);
  if (s.length < 1 || s.length > 253 || s.startsWith('-') || s.startsWith('.') || s.endsWith('-')) return false;
  const name = s.endsWith('.') ? s.slice(0, -1) : s;
  if (!name || name.includes('..')) return false;
  // All-numeric dotted strings must be valid IPv4, not hostnames like 999.1.1.1.
  if (/^[0-9.]+$/.test(name)) return isIPv4(name);
  return name.split('.').every(label =>
    label.length >= 1 && label.length <= 63 &&
    /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label));
}
/* Returns {ok, host, kind} or {ok:false, error}. Leading dashes are rejected
   so a validated host can never be interpreted as a command option. */
function validateHost(input) {
  if (typeof input !== 'string') return { ok: false, error: 'Enter a hostname or IP address.' };
  const host = input.trim();
  if (!host) return { ok: false, error: 'Enter a hostname or IP address.' };
  if (host.length > 253) return { ok: false, error: 'Host is too long (maximum 253 characters).' };
  if (/[\s;|&$`\\"'<>(){}[\]!#~*?\/\x00-\x1f\x7f]/.test(host) || host.startsWith('-')) {
    return { ok: false, error: 'Host contains characters that are not allowed in a hostname or IP address.' };
  }
  if (isIPv4(host)) return { ok: true, host, kind: 'ipv4' };
  if (isIPv6(host)) return { ok: true, host, kind: 'ipv6' };
  if (isHostname(host)) return { ok: true, host: host.toLowerCase(), kind: 'hostname' };
  return { ok: false, error: 'Enter a valid hostname, IPv4 address, or IPv6 address.' };
}
function validatePingRequest(input) {
  const v = validateHost(input && input.host);
  if (!v.ok) return v;
  const count = input && input.count == null ? 4 : Number(input.count);
  if (!Number.isInteger(count) || count < 1 || count > 20) {
    return { ok: false, error: 'Ping count must be a whole number between 1 and 20.' };
  }
  return { ok: true, host: v.host, kind: v.kind, count };
}
const DNS_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS'];
function validateDnsRequest(input) {
  const v = validateHost(input && input.host);
  if (!v.ok) return v;
  const type = String(input && input.type != null ? input.type : 'A').toUpperCase();
  if (!DNS_TYPES.includes(type)) return { ok: false, error: `Record type must be one of: ${DNS_TYPES.join(', ')}.` };
  return { ok: true, host: v.host, kind: v.kind, type };
}
function validateJobId(input) {
  const id = input && input.jobId;
  return typeof id === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(id) ? id : null;
}
const IFACE_RE = /^[A-Za-z0-9_.\-]{1,32}$/;
function isIfaceName(s) { return typeof s === 'string' && IFACE_RE.test(s) && !s.startsWith('-') && !s.includes('..'); }

/* ---------- /proc and system-file parsers ---------- */
function parseNetDev(text) {
  const rows = [];
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^\s*([^:\s]+):\s*(.*)$/); if (!m || !isIfaceName(m[1])) continue;
    const v = m[2].trim().split(/\s+/).map(Number);
    if (v.length < 16 || v.some(x => !Number.isFinite(x) || x < 0)) continue;
    rows.push({ iface: m[1], rxBytes: v[0], rxPackets: v[1], rxErrors: v[2], rxDropped: v[3],
      txBytes: v[8], txPackets: v[9], txErrors: v[10], txDropped: v[11] });
  }
  return rows.slice(0, 256);
}
function netRates(prev, cur, elapsedSec) {
  const dt = Number(elapsedSec);
  const map = new Map((prev || []).map(r => [r.iface, r]));
  return (cur || []).map(r => {
    const p = map.get(r.iface);
    // Counter reset or wrap: report 0 rather than a false spike.
    const rx = p && dt > 0 && r.rxBytes >= p.rxBytes ? (r.rxBytes - p.rxBytes) / dt : 0;
    const tx = p && dt > 0 && r.txBytes >= p.txBytes ? (r.txBytes - p.txBytes) / dt : 0;
    return { ...r, rxRate: Math.round(rx), txRate: Math.round(tx) };
  });
}
function hexToIPv4(hex) {
  if (!/^[0-9A-Fa-f]{8}$/.test(hex || '')) return null;
  const b = [6, 4, 2, 0].map(i => parseInt(hex.slice(i, i + 2), 16)); // little-endian in /proc
  return b.join('.');
}
/* /proc/net/route: Destination/Gateway/Mask are little-endian hex. */
function parseProcRoute(text) {
  const routes = [];
  for (const line of String(text || '').split('\n').slice(1)) {
    const p = line.trim().split(/\s+/); if (p.length < 8 || !isIfaceName(p[0])) continue;
    const flags = parseInt(p[3], 16);
    routes.push({ iface: p[0], destination: hexToIPv4(p[1]), gateway: hexToIPv4(p[2]),
      flags, metric: Number(p[6]) || 0, mask: hexToIPv4(p[7]),
      isDefault: p[1] === '00000000' && p[7] === '00000000' && (flags & 0x2) !== 0 });
  }
  return routes.filter(r => r.destination && r.gateway).slice(0, 256);
}
function defaultGateway(routes) {
  const d = (routes || []).filter(r => r.isDefault).sort((a, b) => a.metric - b.metric)[0];
  return d ? { gateway: d.gateway, iface: d.iface, metric: d.metric } : null;
}
function parseResolvConf(text) {
  const nameservers = []; let search = [];
  for (const raw of String(text || '').split('\n')) {
    const line = raw.replace(/[#;].*$/, '').trim(); if (!line) continue;
    const p = line.split(/\s+/);
    if (p[0] === 'nameserver' && (isIPv4(p[1]) || isIPv6(p[1]))) nameservers.push(p[1]);
    else if (p[0] === 'search') search = p.slice(1).filter(isHostname).slice(0, 8);
  }
  return { nameservers: [...new Set(nameservers)].slice(0, 8), search };
}

/* ---------- Socket tables: ss output and /proc/net fallback ---------- */
function splitAddrPort(s) {
  s = String(s || '').trim();
  if (s.startsWith('[')) {
    const m = s.match(/^\[([^\]]+)\]:(.+)$/);
    return m ? { address: m[1], port: m[2] === '*' ? null : Number(m[2]) } : { address: s, port: null };
  }
  const i = s.lastIndexOf(':');
  if (i < 0) return { address: s, port: null };
  const port = s.slice(i + 1);
  return { address: s.slice(0, i) || '*', port: port === '*' ? null : Number(port) };
}
/* Parses `ss -tulnpH` / `ss -tanH` style lines (also tolerates a header). */
function parseSs(text) {
  const rows = [];
  for (const line of String(text || '').split('\n')) {
    const p = line.trim().split(/\s+/);
    if (p.length < 5 || !/^(tcp|udp|tcp6|udp6)$/i.test(p[0])) continue;
    const proto = p[0].toLowerCase().replace('6', '');
    let state = cleanText(p[1], 24).toUpperCase();
    if (state === 'ESTAB') state = 'ESTABLISHED'; // ss abbreviation
    if (proto === 'udp' && state === 'UNCONN') state = 'LISTEN'; // match /proc naming
    const local = splitAddrPort(p[4]);
    const peer = p[5] ? splitAddrPort(p[5]) : { address: '*', port: null };
    if (local.port == null || !(local.port >= 0 && local.port <= 65535)) continue;
    if (peer.port != null && !(peer.port >= 0 && peer.port <= 65535)) peer.port = null;
    let process = null, pid = null;
    const rest = p.slice(6).join(' ');
    const um = rest.match(/users:\(\("([^"]{1,128})",pid=(\d+),fd=\d+\)\)/);
    if (um) { process = cleanText(um[1], 128); pid = Number(um[2]); }
    rows.push({ proto, state, localAddress: cleanText(local.address, 64), localPort: local.port,
      peerAddress: cleanText(peer.address, 64), peerPort: peer.port, process, pid });
    if (rows.length >= 8192) break;
  }
  return rows;
}
const TCP_STATES = { '01': 'ESTABLISHED', '02': 'SYN-SENT', '03': 'SYN-RECV', '04': 'FIN-WAIT-1',
  '05': 'FIN-WAIT-2', '06': 'TIME-WAIT', '07': 'CLOSE', '08': 'CLOSE-WAIT', '09': 'LAST-ACK',
  '0A': 'LISTEN', '0B': 'CLOSING', '0C': 'NEW-SYN-RECV' };
function hexToIPv6(hex) {
  if (!/^[0-9A-Fa-f]{32}$/.test(hex || '')) return null;
  // /proc stores four little-endian 32-bit words.
  const words = [];
  for (let w = 0; w < 4; w++) {
    const chunk = hex.slice(w * 8, w * 8 + 8);
    words.push(chunk.slice(6, 8) + chunk.slice(4, 6), chunk.slice(2, 4) + chunk.slice(0, 2));
  }
  const groups = words.map(g => parseInt(g, 16).toString(16));
  // Compress the longest run of zero groups (length >= 2).
  let best = -1, bestLen = 0, cur = -1, curLen = 0;
  groups.forEach((g, i) => {
    if (g === '0') { if (cur < 0) { cur = i; curLen = 1; } else curLen++; if (curLen > bestLen) { best = cur; bestLen = curLen; } }
    else { cur = -1; curLen = 0; }
  });
  if (bestLen < 2) return groups.join(':');
  return (groups.slice(0, best).join(':') + '::' + groups.slice(best + bestLen).join(':')).replace(/^:::/, '::');
}
/* Parses /proc/net/{tcp,tcp6,udp,udp6}. proto is 'tcp'|'udp', v6 boolean. */
function parseProcNet(text, proto, v6) {
  const rows = [];
  for (const line of String(text || '').split('\n').slice(1)) {
    const p = line.trim().split(/\s+/); if (p.length < 10) continue;
    const [lAddr, lPort] = p[1].split(':'); const [rAddr, rPort] = (p[2] || '').split(':');
    const localAddress = v6 ? hexToIPv6(lAddr) : hexToIPv4(lAddr);
    if (!localAddress) continue;
    const stateHex = (p[3] || '').toUpperCase();
    let state = proto === 'tcp' ? (TCP_STATES[stateHex] || stateHex) : (stateHex === '07' ? 'UNCONN' : 'ESTAB');
    if (proto === 'udp' && state === 'UNCONN') state = 'LISTEN';
    rows.push({ proto, state, localAddress, localPort: parseInt(lPort, 16),
      peerAddress: (v6 ? hexToIPv6(rAddr) : hexToIPv4(rAddr)) || '*',
      peerPort: /^[0-9A-Fa-f]{1,4}$/.test(rPort || '') ? parseInt(rPort, 16) : null,
      uid: Number.isFinite(Number(p[7])) ? Number(p[7]) : null,
      inode: p[9], process: null, pid: null });
    if (rows.length >= 16384) break;
  }
  return rows.filter(r => Number.isInteger(r.localPort) && r.localPort >= 0 && r.localPort <= 65535);
}
function isListening(row) {
  return row.state === 'LISTEN' || (row.proto === 'udp' && (row.state === 'UNCONN' || row.state === 'LISTEN'));
}
function summarizeConnections(rows) {
  const byState = {}, byProto = {};
  let listening = 0, established = 0;
  for (const r of rows || []) {
    byState[r.state] = (byState[r.state] || 0) + 1;
    byProto[r.proto] = (byProto[r.proto] || 0) + 1;
    if (isListening(r)) listening++;
    if (r.state === 'ESTABLISHED' || r.state === 'ESTAB') established++;
  }
  return { total: (rows || []).length, listening, established, byState, byProto };
}
function sortPorts(rows) {
  return (rows || []).slice().sort((a, b) =>
    a.localPort - b.localPort || a.proto.localeCompare(b.proto) ||
    String(a.localAddress).localeCompare(String(b.localAddress)));
}
function filterPorts(rows, query, proto) {
  const q = String(query || '').trim().toLowerCase().slice(0, 100);
  return (rows || []).filter(r => {
    if (proto && proto !== 'all' && r.proto !== proto) return false;
    if (!q) return true;
    return String(r.localPort) === q || String(r.process || '').toLowerCase().includes(q) ||
      String(r.localAddress).toLowerCase().includes(q) || String(r.state).toLowerCase().includes(q);
  });
}
/* Exposure label for a listening address: honest, factual wording. */
function exposureLabel(address) {
  const a = String(address || '');
  if (a === '127.0.0.1' || a === '::1' || a.startsWith('127.')) return 'This device only';
  if (a === '0.0.0.0' || a === '::' || a === '*') return 'All interfaces';
  return 'Specific interface';
}

/* ---------- Wi-Fi parsers (nmcli terse + iw link) ---------- */
function parseNmcliWifi(text) {
  // nmcli -t escapes ':' inside fields as '\:'.
  const rows = [];
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    const fields = []; let cur = '';
    for (let i = 0; i < line.length; i++) {
      // nmcli terse mode escapes both ':' and '\\' with a backslash.
      if (line[i] === '\\' && (line[i + 1] === ':' || line[i + 1] === '\\')) { cur += line[i + 1]; i++; }
      else if (line[i] === ':') { fields.push(cur); cur = ''; }
      else cur += line[i];
    }
    fields.push(cur);
    if (fields.length < 5) continue;
    const [inUse, ssid, signal, security, freq] = fields;
    rows.push({ connected: inUse === '*', ssid: cleanText(ssid, 64) || '(hidden network)',
      signal: clamp(Number(signal) || 0, 0, 100),
      security: !cleanText(security, 40) || cleanText(security, 40) === '--' ? 'open' : cleanText(security, 40),
      frequency: cleanText(freq, 24) });
    if (rows.length >= 128) break;
  }
  return rows.sort((a, b) => Number(b.connected) - Number(a.connected) || b.signal - a.signal);
}
function parseIwLink(text) {
  const s = String(text || '');
  if (/Not connected/i.test(s)) return { connected: false };
  const grab = re => { const m = s.match(re); return m ? cleanText(m[1], 80) : null; };
  const ssid = grab(/SSID:\s*(.+)/);
  if (!ssid) return null;
  return { connected: true, ssid, freq: grab(/freq:\s*([\d.]+)/),
    signalDbm: grab(/signal:\s*(-?\d+)\s*dBm/), txBitrate: grab(/tx bitrate:\s*(.+)/) };
}

/* ---------- Tool output parsers ---------- */
function parsePingOutput(text) {
  const s = String(text || '');
  const num = v => Number(String(v).replace(',', '.'));
  // Reply time label is localised (time/Zeit/temps/tiempo/tempo/tijd/...);
  // anchor on icmp_seq + ttl shape instead of the English word alone.
  const times = [...s.matchAll(/(?:time|zeit|temps|tiempo|tempo|tijd|tid|aika|czas|doba)[=<]([\d]+(?:[.,][\d]+)?)\s*ms/gi)]
    .map(m => num(m[1])).filter(v => Number.isFinite(v));
  const stats = s.match(/(\d+) packets transmitted, (\d+)(?: packets)? received(?:, \+\d+ errors)?, ([\d.,]+)% packet loss/);
  // Localised summary: first two integers are transmitted/received and the
  // percent is loss, whatever the words around them are.
  const locStats = stats ? null : s.match(/(\d+)\D{1,40}?(\d+)\D{1,40}?([\d]+(?:[.,][\d]+)?)\s*%/);
  const rtt = s.match(/rtt min\/avg\/max\/mdev = ([\d.,]+)\/([\d.,]+)\/([\d.,]+)\/([\d.,]+) ms/);
  const transmitted = stats ? Number(stats[1]) : locStats ? Number(locStats[1]) : null;
  const received = stats ? Number(stats[2]) : locStats ? Number(locStats[2]) : (times.length || null);
  const lossPercent = stats ? num(stats[3]) : locStats ? num(locStats[3])
    : transmitted && received != null ? Math.round((1 - received / transmitted) * 1000) / 10 : null;
  const avgFromTimes = times.length ? Math.round(times.reduce((a, v) => a + v, 0) / times.length * 1000) / 1000 : null;
  return { replies: times.length, timesMs: times.slice(0, 64),
    transmitted, received, lossPercent,
    minMs: rtt ? num(rtt[1]) : times.length ? Math.min(...times) : null,
    avgMs: rtt ? num(rtt[2]) : avgFromTimes,
    maxMs: rtt ? num(rtt[3]) : times.length ? Math.max(...times) : null,
    jitterMs: rtt ? num(rtt[4]) : null };
}
function parseTracerouteOutput(text) {
  const hops = [];
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(.*)$/); if (!m) continue;
    const rest = m[2].trim();
    const times = [...rest.matchAll(/([\d.]+)\s*ms/g)].map(x => Number(x[1]));
    const host = rest.replace(/[\d.]+\s*ms/g, '').replace(/\*/g, '').trim().split(/\s+/)[0] || '';
    hops.push({ hop: Number(m[1]), host: host === '*' ? '' : cleanText(host, 80),
      timesMs: times, timeout: rest.includes('*') && times.length === 0 });
    if (hops.length >= 64) break;
  }
  return hops;
}
function shapeDnsRecords(type, records) {
  const out = [];
  for (const r of Array.isArray(records) ? records.slice(0, 64) : []) {
    if (typeof r === 'string') out.push(cleanText(r, 300));
    else if (r && typeof r === 'object') {
      if (r.address) out.push(cleanText(r.address, 80));
      else if (r.exchange) out.push(`${cleanText(r.exchange, 200)} (priority ${Number(r.priority) || 0})`);
      else if (r.value) out.push(cleanText(r.value, 200));
      else if (Array.isArray(r)) out.push(cleanText(r.join(''), 500));
    }
  }
  return { type, records: out };
}

/* ---------- Settings, history, report ---------- */
const DEFAULT_SETTINGS = Object.freeze({ intervalMs: 2000, reducedMotion: false, showLoopback: false, qualitySampling: false });
function validateSettings(input) {
  const s = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {};
  const intervals = [1000, 2000, 3000, 5000, 10000];
  return { intervalMs: intervals.includes(Number(s.intervalMs)) ? Number(s.intervalMs) : 2000,
    reducedMotion: s.reducedMotion === true, showLoopback: s.showLoopback === true,
    qualitySampling: s.qualitySampling === true };
}
function ringPush(arr, item, cap = 300) {
  const limit = Number.isFinite(Number(cap)) ? Math.max(0, Math.floor(Number(cap))) : 300;
  const out = Array.isArray(arr) ? arr.slice() : [];
  out.push(item); while (out.length > limit) out.shift(); return out;
}
function buildReportText(report) {
  const r = report || {}; const lines = [];
  lines.push('NetworkForge report', 'Owner: A.R.J', `Generated: ${r.generatedAt || ''}`,
    `Hostname: ${r.hostname || ''}`, '');
  lines.push(`Default gateway: ${r.gateway ? `${r.gateway.gateway} via ${r.gateway.iface}` : 'none reported'}`);
  lines.push(`DNS servers: ${(r.dns && r.dns.nameservers || []).join(', ') || 'none reported'}`, '');
  lines.push('Interfaces:');
  for (const i of r.interfaces || []) {
    lines.push(`- ${i.name}: ${i.state}, MAC ${i.mac || 'not reported'}, MTU ${i.mtu || '?'}, speed ${formatSpeed(i.speedMbps)}`);
    for (const a of i.addresses || []) lines.push(`    ${a.family} ${a.address}/${a.prefixLength == null ? '?' : a.prefixLength}`);
    lines.push(`    received ${formatBytes(i.rxBytes)} (${formatRate(i.rxRate || 0)}), sent ${formatBytes(i.txBytes)} (${formatRate(i.txRate || 0)})`);
  }
  lines.push('', `Listening ports: ${r.listeningTotal != null ? r.listeningTotal : (r.listening || []).length}` +
    `${r.listeningTruncated ? ` (first ${(r.listening || []).length} listed)` : ''}`);
  for (const p of r.listening || []) {
    lines.push(`- ${String(p.proto || '').toUpperCase()} ${p.localAddress}:${p.localPort} (${exposureLabel(p.localAddress)})${p.process ? ` — ${p.process}${p.pid ? ` (PID ${p.pid})` : ''}` : ' — owner not visible'}`);
  }
  if ((r.established || []).length) {
    lines.push('', `Established connections listed: ${r.established.length}` +
      `${r.establishedTruncated ? ` of ${r.establishedTotal}` : ''}`);
    for (const p of r.established) {
      lines.push(`- ${String(p.proto || '').toUpperCase()} ${p.localAddress}:${p.localPort} -> ${p.peerAddress}:${p.peerPort == null ? '*' : p.peerPort}`);
    }
  }
  const c = r.connections || {};
  lines.push('', `Connections: ${c.total || 0} total, ${c.established || 0} established, ${c.listening || 0} listening`);
  lines.push(`Wi-Fi: ${r.wifi && r.wifi.available ? (r.wifi.connectedSsid || 'available, not connected') : 'not available on this device'}`);
  if (r.usage && Array.isArray(r.usage.rows) && r.usage.rows.length) {
    lines.push('', 'Data usage (counted only while NetworkForge was running; local calendar):');
    for (const u of r.usage.rows) {
      lines.push(`- ${u.iface}: today ${formatBytes(u.todayTotal)} (down ${formatBytes(u.todayRx)}, up ${formatBytes(u.todayTx)}), ` +
        `this month ${formatBytes(u.monthTotal)}${u.capBytes ? ` of ${formatBytes(u.capBytes)} cap (${u.capPercent}%)` : ', no cap set'}`);
    }
  }
  lines.push('', `Local network note: ${r.lanNote || 'Devices are read from the neighbour cache only, without active scanning, so a device that has not talked to this computer recently may not appear; the list may be incomplete.'}`);
  if (Array.isArray(r.lan) && r.lan.length) {
    lines.push('', 'Local network devices seen in the neighbour cache:');
    for (const d of r.lan) lines.push(`- ${d.ip} ${d.mac || 'MAC not reported'} via ${d.iface || '?'} (${d.state || 'seen'})`);
  }
  if (r.quality && r.quality.summary && r.quality.summary.count) {
    const q = r.quality.summary;
    lines.push('', `Gateway quality history: ${q.count} sample(s), ${q.failures} failed, ` +
      `average ${q.avgMs == null ? 'not available' : q.avgMs + ' ms'}, average jitter ` +
      `${q.avgJitterMs == null ? 'not available' : q.avgJitterMs + ' ms'}, average loss ${q.avgLossPercent}%.`);
  }
  lines.push('', 'Generated locally by NetworkForge. No data was sent over the network to create this report.');
  return lines.join('\n') + '\n';
}

/* ---------- Persistent usage, data caps, LAN, Wake-on-LAN, quality ----------
   Local-first by design: plain bounded JSON on this device, no account,
   no cloud, no external lookup. Day/month boundaries use the device's
   local calendar, which matches how metered plans are usually read.
   Usage is counted only while NetworkForge runs; traffic while it is
   closed is never invented or back-filled. */
const USAGE_MAX_DAYS = 400, USAGE_MAX_IFACES = 64, QUALITY_MAX = 1440, WOL_MAX = 32;
const CAP_MAX_BYTES = 100 * 1024 ** 4; // 100 TB monthly cap ceiling
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/, MONTH_RE = /^\d{4}-\d{2}$/;
function isPlainObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function safeBytes(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), 1e18) : null;
}
function dayKey(at) {
  const d = new Date(at);
  if (!Number.isFinite(d.getTime())) return null;
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function validDayKey(k) {
  if (!DAY_RE.test(k)) return false;
  const [y, m, d] = k.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}
function emptyUsageStore() {
  return { version: 1, last: {}, days: {}, caps: {}, wolDevices: [], quality: [] };
}
/* True when a store carries no user history at all (a counter baseline
   alone is not history). A second instance that never loaded the live
   store holds exactly this, and flushing it must never clear history. */
function usageStoreHasContent(store) {
  const s = sanitizeUsageStore(store);
  return Object.keys(s.days).length > 0 || Object.keys(s.caps).length > 0 ||
    s.wolDevices.length > 0 || s.quality.length > 0;
}
/* Merge two stores without losing history: daily totals keep the larger
   value, caps/WoL names prefer the incoming copy, quality samples are
   unioned and de-duplicated, baselines keep the newer reading. Used as
   a guard so a stale/empty writer can never erase the live store. */
function mergeUsageStores(existingInput, incomingInput, now = Date.now()) {
  const existing = sanitizeUsageStore(existingInput, now);
  const incoming = sanitizeUsageStore(incomingInput, now);
  const out = sanitizeUsageStore(existing, now);
  for (const [day, per] of Object.entries(incoming.days)) {
    const row = out.days[day] || (out.days[day] = {});
    for (const [iface, v] of Object.entries(per)) {
      const cur = row[iface] || (row[iface] = { rx: 0, tx: 0 });
      cur.rx = Math.max(cur.rx, v.rx); cur.tx = Math.max(cur.tx, v.tx);
    }
  }
  for (const [iface, cap] of Object.entries(incoming.caps)) out.caps[iface] = cap;
  for (const d of incoming.wolDevices) {
    const found = out.wolDevices.find(x => x.mac === d.mac);
    if (found) found.name = d.name; else out.wolDevices.push(d);
  }
  const seen = new Set(out.quality.map(q => `${q.at}|${q.gateway}|${q.avgMs}|${q.lossPercent}`));
  for (const q of incoming.quality) {
    const key = `${q.at}|${q.gateway}|${q.avgMs}|${q.lossPercent}`;
    if (!seen.has(key)) { seen.add(key); out.quality.push(q); }
  }
  for (const [iface, base] of Object.entries(incoming.last)) {
    if (!out.last[iface] || base.at >= out.last[iface].at) out.last[iface] = base;
  }
  return sanitizeUsageStore(out, now);
}
function normalizeMac(input) {
  if (typeof input !== 'string') return null;
  const hex = input.trim().toLowerCase().replace(/[:\-.\s]/g, '');
  if (!/^[0-9a-f]{12}$/.test(hex)) return null;
  return hex.match(/../g).join(':');
}
function validateMac(input) {
  const mac = normalizeMac(input);
  if (!mac) return { ok: false, error: 'Enter a MAC address like aa:bb:cc:dd:ee:ff.' };
  if (mac === '00:00:00:00:00:00' || mac === 'ff:ff:ff:ff:ff:ff') {
    return { ok: false, error: 'That MAC address cannot identify one device.' };
  }
  if (parseInt(mac.slice(0, 2), 16) & 1) {
    return { ok: false, error: 'Multicast MAC addresses cannot be woken. Enter the device unicast MAC.' };
  }
  return { ok: true, mac };
}
function macKind(macInput) {
  const mac = normalizeMac(macInput);
  if (!mac) return 'unknown';
  const first = parseInt(mac.slice(0, 2), 16);
  if (first & 1) return 'multicast';
  if (first & 2) return 'locally administered (often randomised)';
  return 'factory assigned';
}
function magicPacket(macInput) {
  const v = validateMac(macInput);
  if (!v.ok) return null;
  const bytes = v.mac.split(':').map(h => parseInt(h, 16));
  const out = new Uint8Array(102);
  out.fill(0xff, 0, 6);
  for (let i = 0; i < 16; i++) out.set(bytes, 6 + i * 6);
  return out;
}
function sanitizeUsageStore(input, now = Date.now()) {
  const store = emptyUsageStore();
  if (!isPlainObject(input)) return store;
  const nowMs = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  // Never drop history because the clock moved backwards: retention is
  // bounded by count (USAGE_MAX_DAYS newest kept), not by comparing
  // stored dates against a possibly wrong 'now'.
  if (isPlainObject(input.last)) {
    for (const [iface, v] of Object.entries(input.last).slice(0, USAGE_MAX_IFACES * 4)) {
      if (!isIfaceName(iface) || !isPlainObject(v)) continue;
      if (classifyInterface(iface) === 'virtual') continue; // historical double-count purge
      const rx = safeBytes(v.rx), tx = safeBytes(v.tx), at = Number(v.at);
      if (rx == null || tx == null || !Number.isFinite(at) || at <= 0) continue;
      if (Object.keys(store.last).length >= USAGE_MAX_IFACES) break;
      store.last[iface] = { rx, tx, at: Math.floor(at) };
    }
  }
  if (isPlainObject(input.days)) {
    for (const day of Object.keys(input.days).sort()) {
      if (!validDayKey(day)) continue;
      const per = input.days[day];
      if (!isPlainObject(per)) continue;
      const row = {};
      for (const [iface, v] of Object.entries(per)) {
        if (!isIfaceName(iface) || !isPlainObject(v)) continue;
        if (classifyInterface(iface) === 'virtual') continue;
        const rx = safeBytes(v.rx), tx = safeBytes(v.tx);
        if (rx == null || tx == null) continue;
        row[iface] = { rx, tx };
        if (Object.keys(row).length >= USAGE_MAX_IFACES) break;
      }
      if (Object.keys(row).length) store.days[day] = row;
    }
    const keys = Object.keys(store.days).sort();
    while (keys.length > USAGE_MAX_DAYS) delete store.days[keys.shift()];
  }
  if (isPlainObject(input.caps)) {
    for (const [iface, v] of Object.entries(input.caps)) {
      if (!isIfaceName(iface) || !isPlainObject(v)) continue;
      if (classifyInterface(iface) === 'virtual') continue;
      const cap = safeBytes(v.monthlyBytes);
      if (cap == null || cap > CAP_MAX_BYTES) continue;
      store.caps[iface] = { monthlyBytes: cap,
        alertedMonth: MONTH_RE.test(v.alertedMonth || '') ? v.alertedMonth : '',
        alertedLevel: [0, 80, 100].includes(v.alertedLevel) ? v.alertedLevel : 0 };
      if (Object.keys(store.caps).length >= USAGE_MAX_IFACES) break;
    }
  }
  if (Array.isArray(input.wolDevices)) {
    const seen = new Set();
    for (const d of input.wolDevices) {
      if (!isPlainObject(d)) continue;
      const v = validateMac(d.mac);
      if (!v.ok || seen.has(v.mac)) continue;
      seen.add(v.mac);
      store.wolDevices.push({ name: cleanText(d.name, 40) || v.mac, mac: v.mac });
      if (store.wolDevices.length >= WOL_MAX) break;
    }
  }
  if (Array.isArray(input.quality)) {
    for (const q of input.quality.slice(-QUALITY_MAX * 2)) {
      if (!isPlainObject(q)) continue;
      const at = Number(q.at);
      if (!Number.isFinite(at) || at <= 0) continue; // future kept: clock may be back
      const num = (x, hi) => x != null && x !== '' && Number.isFinite(Number(x)) && Number(x) >= 0 && Number(x) <= hi
        ? Math.round(Number(x) * 10) / 10 : null;
      const avgMs = q.ok === true ? num(q.avgMs, 60000) : null;
      const ok = avgMs != null && avgMs > 0; // 0ms is never a real reply
      store.quality.push({ at: Math.floor(at),
        gateway: isIPv4(q.gateway) || isIPv6(q.gateway) ? q.gateway : '',
        ok, avgMs: ok ? avgMs : null,
        jitterMs: ok ? num(q.jitterMs, 60000) : null,
        lossPercent: num(q.lossPercent, 100) == null ? 100 : num(q.lossPercent, 100) });
    }
    store.quality.sort((a, b) => a.at - b.at);
    store.quality = store.quality.slice(-QUALITY_MAX);
  }
  return store;
}
/* Counter delta with reset/wrap honesty: a decrease is a reset (0)
   unless it is a plausible 32-bit wrap; an implausibly large jump for
   the elapsed time is also treated as a reset, never a false spike. */
function counterDelta(prev, cur, elapsedSec) {
  const p = safeBytes(prev), c = safeBytes(cur), dt = Number(elapsedSec);
  if (p == null || c == null || !Number.isFinite(dt) || dt <= 0) return 0;
  const maxPlausible = dt * 12.5e9 + 1e8; // 100 Gb/s plus slack
  if (c >= p) return c - p <= maxPlausible ? c - p : 0;
  const wrap = 2 ** 32;
  if (p < wrap && p > wrap / 2) {
    const d = (wrap - p) + c;
    if (d <= maxPlausible) return d;
  }
  return 0;
}
function monthTotals(store, month) {
  const totals = {};
  for (const [day, per] of Object.entries(store.days || {})) {
    if (!day.startsWith(month)) continue;
    for (const [iface, v] of Object.entries(per)) {
      const t = totals[iface] || (totals[iface] = { rx: 0, tx: 0 });
      t.rx += v.rx; t.tx += v.tx;
    }
  }
  return totals;
}
function accumulateUsage(inputStore, interfaces, at = Date.now()) {
  const store = sanitizeUsageStore(inputStore, at);
  const alerts = [];
  let changed = false;
  const day = dayKey(at), month = day ? day.slice(0, 7) : '';
  if (!day) return { store, alerts, changed };
  for (const i of Array.isArray(interfaces) ? interfaces.slice(0, USAGE_MAX_IFACES) : []) {
    if (!i || i.loopback || !isIfaceName(i.name)) continue;
    if ((i.kind || classifyInterface(i.name, i)) === 'virtual') continue; // would double-count physical traffic
    const rx = safeBytes(i.rxBytes), tx = safeBytes(i.txBytes);
    if (rx == null || tx == null) continue;
    const prev = store.last[i.name];
    if (prev && at > prev.at) {
      const elapsed = (at - prev.at) / 1000;
      // Long gaps (app closed, machine asleep) only re-baseline: the
      // traffic in between was not observed and is not claimed.
      if (elapsed <= 300) {
        const drx = counterDelta(prev.rx, rx, elapsed);
        const dtx = counterDelta(prev.tx, tx, elapsed);
        if (drx || dtx) {
          // Split proportionally across local midnights so a sample
          // spanning a day/month boundary lands on the right days.
          const span = at - prev.at;
          let cursor = prev.at, assignedRx = 0, assignedTx = 0;
          while (cursor < at) {
            const d = new Date(cursor);
            const nextMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
            const segEnd = Math.min(at, nextMidnight);
            const last = segEnd === at;
            const shareRx = last ? drx - assignedRx : Math.floor(drx * (segEnd - cursor) / span);
            const shareTx = last ? dtx - assignedTx : Math.floor(dtx * (segEnd - cursor) / span);
            assignedRx += shareRx; assignedTx += shareTx;
            const segDay = dayKey(cursor);
            const per = store.days[segDay] || (store.days[segDay] = {});
            const row = per[i.name] || (per[i.name] = { rx: 0, tx: 0 });
            row.rx = Math.min(row.rx + shareRx, 1e18);
            row.tx = Math.min(row.tx + shareTx, 1e18);
            cursor = segEnd;
          }
          changed = true;
        }
      }
    }
    if (prev && at <= prev.at) continue; // clock moved back: keep newer baseline/history
    if (!prev || prev.rx !== rx || prev.tx !== tx || prev.at !== at) changed = true;
    store.last[i.name] = { rx, tx, at: Math.floor(at) };
  }
  const totals = monthTotals(store, month);
  for (const [iface, cap] of Object.entries(store.caps)) {
    if (!cap.monthlyBytes) continue;
    if (cap.alertedMonth !== month) { cap.alertedMonth = month; cap.alertedLevel = 0; changed = true; }
    const t = totals[iface] || { rx: 0, tx: 0 };
    const used = t.rx + t.tx;
    const percent = Math.floor(used / cap.monthlyBytes * 100);
    const level = percent >= 100 ? 100 : percent >= 80 ? 80 : 0;
    if (level > cap.alertedLevel) {
      cap.alertedLevel = level; changed = true;
      alerts.push({ iface, level, percent, usedBytes: used, capBytes: cap.monthlyBytes, month });
    }
  }
  return { store: sanitizeUsageStore(store, at), alerts, changed };
}
function usageSummary(inputStore, at = Date.now(), ifaceNames = []) {
  const store = sanitizeUsageStore(inputStore, at);
  const day = dayKey(at) || '', month = day.slice(0, 7);
  const totals = monthTotals(store, month);
  const names = [...new Set([...(Array.isArray(ifaceNames) ? ifaceNames : []),
    ...Object.keys(store.days[day] || {}), ...Object.keys(totals), ...Object.keys(store.caps)])]
    .filter(n => isIfaceName(n) && classifyInterface(n) !== 'virtual').sort().slice(0, USAGE_MAX_IFACES);
  const rows = names.map(iface => {
    const today = (store.days[day] || {})[iface] || { rx: 0, tx: 0 };
    const mon = totals[iface] || { rx: 0, tx: 0 };
    const capBytes = store.caps[iface] ? store.caps[iface].monthlyBytes : 0;
    const monthTotal = mon.rx + mon.tx;
    return { iface, todayRx: today.rx, todayTx: today.tx, todayTotal: today.rx + today.tx,
      monthRx: mon.rx, monthTx: mon.tx, monthTotal, capBytes,
      capPercent: capBytes ? Math.floor(monthTotal / capBytes * 100) : null };
  });
  // Recent daily totals (all interfaces) for a compact 14-day view.
  const recentDays = Object.keys(store.days).sort().slice(-14).map(d => {
    let rx = 0, tx = 0;
    for (const v of Object.values(store.days[d])) { rx += v.rx; tx += v.tx; }
    return { day: d, rx, tx, total: rx + tx };
  });
  return { day, month, rows, recentDays,
    note: 'Counted while NetworkForge was running (gaps over 5 minutes re-baseline), on the local calendar.' };
}
function setDataCap(inputStore, iface, monthlyBytes, at = Date.now()) {
  if (!isIfaceName(iface)) return { ok: false, error: 'Choose a valid interface.' };
  const cap = safeBytes(monthlyBytes);
  if (cap == null || cap > CAP_MAX_BYTES) {
    return { ok: false, error: 'Cap must be between 0 (off) and 100 TB per month.' };
  }
  const store = sanitizeUsageStore(inputStore, at);
  if (cap === 0) delete store.caps[iface];
  else { const month = (dayKey(at) || '').slice(0, 7); const prev = store.caps[iface];
    store.caps[iface] = { monthlyBytes: cap, alertedMonth: month,
      alertedLevel: prev && prev.alertedMonth === month ? prev.alertedLevel : 0 }; }
  return { ok: true, store };
}
function upsertWolDevice(inputStore, name, macInput, at = Date.now()) {
  const v = validateMac(macInput);
  if (!v.ok) return v;
  const store = sanitizeUsageStore(inputStore, at);
  const cleanName = cleanText(name, 40) || v.mac;
  const existing = store.wolDevices.find(d => d.mac === v.mac);
  if (existing) existing.name = cleanName;
  else {
    if (store.wolDevices.length >= WOL_MAX) {
      return { ok: false, error: `At most ${WOL_MAX} saved wake devices are kept.` };
    }
    store.wolDevices.push({ name: cleanName, mac: v.mac });
  }
  return { ok: true, store, device: { name: cleanName, mac: v.mac } };
}
function removeWolDevice(inputStore, macInput, at = Date.now()) {
  const mac = normalizeMac(macInput);
  const store = sanitizeUsageStore(inputStore, at);
  const before = store.wolDevices.length;
  store.wolDevices = store.wolDevices.filter(d => d.mac !== mac);
  return { ok: store.wolDevices.length !== before, store };
}
function addQualitySample(inputStore, sample, at = Date.now()) {
  const store = sanitizeUsageStore(inputStore, at);
  store.quality.push(sample);
  return sanitizeUsageStore(store, at);
}
function qualitySummary(samples) {
  const rows = Array.isArray(samples) ? samples : [];
  const okRows = rows.filter(q => q && q.ok && Number(q.avgMs) > 0);
  const avg = (list, key) => { const vals = list.filter(q => q[key] != null && q[key] !== '').map(q => Number(q[key]))
      .filter(v => Number.isFinite(v) && v >= 0);
    return vals.length ? Math.round(vals.reduce((a, v) => a + v, 0) / vals.length * 10) / 10 : null; };
  const sorted = okRows.map(q => Number(q.avgMs)).sort((a, b) => a - b);
  return { count: rows.length, failures: rows.length - okRows.length,
    avgMs: avg(okRows, 'avgMs'),
    p95Ms: sorted.length ? (() => { const rank = 0.95 * (sorted.length - 1);
        const lo = Math.floor(rank), hi = Math.ceil(rank);
        return Math.round((sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo)) * 10) / 10; })() : null,
    avgJitterMs: avg(okRows.filter(q => Number.isFinite(Number(q.jitterMs))), 'jitterMs'),
    avgLossPercent: rows.length ? avg(rows, 'lossPercent') : 0,
    last: rows.length ? rows[rows.length - 1] : null };
}
/* LAN discovery reads only the kernel neighbour cache (ARP + ip neigh):
   no active scanning, no external service, nothing sent on the wire. */
function parseArp(text) {
  const rows = [];
  for (const line of String(text || '').split('\n').slice(1)) {
    const p = line.trim().split(/\s+/);
    if (p.length < 6 || !isIPv4(p[0])) continue;
    const flags = parseInt(p[2], 16);
    const mac = normalizeMac(p[3]);
    if (!(flags & 0x2) || !mac || mac === '00:00:00:00:00:00') continue;
    rows.push({ ip: p[0], mac, iface: isIfaceName(p[5]) ? p[5] : '', state: 'seen' });
    if (rows.length >= 512) break;
  }
  return rows;
}
function parseIpNeigh(text) {
  const rows = [];
  for (const line of String(text || '').split('\n')) {
    const p = line.trim().split(/\s+/);
    if (p.length < 3 || !(isIPv4(p[0]) || isIPv6(p[0]))) continue;
    const devAt = p.indexOf('dev'), llAt = p.indexOf('lladdr');
    const iface = devAt >= 0 && isIfaceName(p[devAt + 1]) ? p[devAt + 1] : '';
    const mac = llAt >= 0 ? normalizeMac(p[llAt + 1]) : null;
    const state = cleanText(p[p.length - 1], 24).toLowerCase() || 'seen';
    if (!mac || mac === '00:00:00:00:00:00' || state === 'failed' || state === 'incomplete') continue; // unidentified, not a device
    rows.push({ ip: p[0], mac, iface, state });
    if (rows.length >= 512) break;
  }
  return rows;
}
function mergeLan(arpRows, neighRows) {
  const byKey = new Map();
  for (const r of [...(arpRows || []), ...(neighRows || [])]) {
    if (!r || !(isIPv4(r.ip) || isIPv6(r.ip)) || normalizeMac(r.mac) === '00:00:00:00:00:00') continue;
    const key = `${r.ip}|${r.iface || ''}`;
    const prev = byKey.get(key);
    // Neighbour-table state is richer than the ARP "seen" label.
    if (!prev || (!prev.mac && r.mac) || (prev.state === 'seen' && r.state !== 'seen')) {
      byKey.set(key, { ip: r.ip, mac: r.mac || null, iface: r.iface || '',
        state: cleanText(r.state, 24) || 'seen', macKind: r.mac ? macKind(r.mac) : 'unknown' });
    }
  }
  return [...byKey.values()]
    .sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true }))
    .slice(0, 512);
}

module.exports = { clamp, cleanText, formatBytes, formatRate, formatSpeed,
  isIPv4, isIPv6, isHostname, validateHost, validatePingRequest, validateDnsRequest,
  validateJobId, isIfaceName, DNS_TYPES,
  parseNetDev, netRates, hexToIPv4, hexToIPv6, parseProcRoute, defaultGateway, parseResolvConf,
  splitAddrPort, parseSs, parseProcNet, isListening, summarizeConnections, sortPorts, filterPorts,
  exposureLabel, parseNmcliWifi, parseIwLink, parsePingOutput, parseTracerouteOutput, shapeDnsRecords,
  DEFAULT_SETTINGS, validateSettings, ringPush, buildReportText,
  dayKey, validDayKey, emptyUsageStore, sanitizeUsageStore, usageStoreHasContent,
  mergeUsageStores, counterDelta,
  accumulateUsage, usageSummary, setDataCap, normalizeMac, validateMac, macKind,
  magicPacket, upsertWolDevice, removeWolDevice, addQualitySample, qualitySummary,
  parseArp, parseIpNeigh, mergeLan, CAP_MAX_BYTES, classifyInterface, headlineRates,
  acceptSsResult, withTimeout, qualityChartSamples };
