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
  const times = [...s.matchAll(/time[=<]([\d.]+)\s*ms/g)].map(m => Number(m[1]));
  const stats = s.match(/(\d+) packets transmitted, (\d+)(?: packets)? received(?:, \+\d+ errors)?, ([\d.]+)% packet loss/);
  const rtt = s.match(/rtt min\/avg\/max\/mdev = ([\d.]+)\/([\d.]+)\/([\d.]+)\/([\d.]+) ms/);
  return { replies: times.length, timesMs: times.slice(0, 64),
    transmitted: stats ? Number(stats[1]) : null, received: stats ? Number(stats[2]) : null,
    lossPercent: stats ? Number(stats[3]) : null,
    minMs: rtt ? Number(rtt[1]) : null, avgMs: rtt ? Number(rtt[2]) : null,
    maxMs: rtt ? Number(rtt[3]) : null };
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
const DEFAULT_SETTINGS = Object.freeze({ intervalMs: 2000, reducedMotion: false, showLoopback: false });
function validateSettings(input) {
  const s = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {};
  const intervals = [1000, 2000, 3000, 5000, 10000];
  return { intervalMs: intervals.includes(Number(s.intervalMs)) ? Number(s.intervalMs) : 2000,
    reducedMotion: s.reducedMotion === true, showLoopback: s.showLoopback === true };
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
  lines.push('', 'Generated locally by NetworkForge. No data was sent over the network to create this report.');
  return lines.join('\n') + '\n';
}

module.exports = { clamp, cleanText, formatBytes, formatRate, formatSpeed,
  isIPv4, isIPv6, isHostname, validateHost, validatePingRequest, validateDnsRequest,
  validateJobId, isIfaceName, DNS_TYPES,
  parseNetDev, netRates, hexToIPv4, hexToIPv6, parseProcRoute, defaultGateway, parseResolvConf,
  splitAddrPort, parseSs, parseProcNet, isListening, summarizeConnections, sortPorts, filterPorts,
  exposureLabel, parseNmcliWifi, parseIwLink, parsePingOutput, parseTracerouteOutput, shapeDnsRecords,
  DEFAULT_SETTINGS, validateSettings, ringPush, buildReportText };
