// NetworkForge real-usage simulation by A.R.J.
// Real sockets, real traffic, real system tables, real tools where the
// environment allows them. Run: node tests/simulate.mjs
import net from 'node:net';
import dgram from 'node:dgram';
import { createRequire } from 'node:module';
const core = createRequire(import.meta.url)('../core.js');
const engine = createRequire(import.meta.url)('../engine.js');
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const t0 = Date.now();

/* 1) Real listening TCP + UDP sockets owned by this process. */
const tcpServer = net.createServer(sock => { sock.on('data', d => sock.write(d)); });
await new Promise(r => tcpServer.listen(0, '127.0.0.1', r));
const tcpPort = tcpServer.address().port;
const udp = dgram.createSocket('udp4');
await new Promise(r => udp.bind(0, '127.0.0.1', r));
const udpPort = udp.address().port;
// Many extra listeners, like a busy desktop.
const extraServers = [];
for (let i = 0; i < 40; i++) {
  const s = net.createServer();
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  extraServers.push(s);
}
let snap = await engine.snapshot();
const tcpRow = snap.listening.find(p => p.proto === 'tcp' && p.localPort === tcpPort);
check('own TCP listener visible with process and PID',
  !!tcpRow && tcpRow.pid === process.pid && !!tcpRow.process,
  tcpRow ? `${tcpRow.localAddress}:${tcpRow.localPort} ${tcpRow.process} pid=${tcpRow.pid} exposure=${tcpRow.exposure}` : 'missing');
check('own listener labelled this-device-only', tcpRow && tcpRow.exposure === 'This device only');
const udpRow = snap.listening.find(p => p.proto === 'udp' && p.localPort === udpPort);
check('own UDP listener visible', !!udpRow, udpRow ? `pid=${udpRow.pid}` : 'missing');
check('many listeners tracked', snap.listening.length >= 42, `listening=${snap.listening.length}`);

/* 2) Interfaces, gateway, DNS from the real system. */
check('interfaces reported with MAC/state/MTU',
  snap.interfaces.length >= 1 && snap.interfaces.every(i => i.name && i.state && i.mtu > 0),
  snap.interfaces.map(i => `${i.name}:${i.state}`).join(','));
const withAddr = snap.interfaces.filter(i => i.addresses.length);
check('interfaces carry IP addresses', withAddr.length >= 1,
  withAddr.map(i => `${i.name}=${i.addresses.map(a => a.address).join('/')}`).join(' '));
check('gateway shape honest', snap.gateway === null ||
  (core.isIPv4(snap.gateway.gateway) && core.isIfaceName(snap.gateway.iface)),
  JSON.stringify(snap.gateway));
check('DNS servers are valid IPs', snap.dns.nameservers.every(n => core.isIPv4(n) || core.isIPv6(n)),
  snap.dns.nameservers.join(','));
check('Wi-Fi shape honest (present or plainly absent)',
  typeof snap.wifi.available === 'boolean' &&
  (snap.wifi.available || /No wireless|not/.test(snap.wifi.note || '')),
  snap.wifi.available ? `ssid=${snap.wifi.connectedSsid}` : snap.wifi.note);

/* 3) Established connections + real traffic and rate measurement. */
const clients = [];
for (let i = 0; i < 30; i++) {
  const c = net.connect(tcpPort, '127.0.0.1');
  c.on('error', () => {});
  clients.push(c);
}
await sleep(600);
snap = await engine.snapshot();
check('established connections counted', snap.connections.established >= 30,
  `established=${snap.connections.established} total=${snap.connections.total}`);
const before = new Map(snap.interfaces.map(i => [i.name, i.rxBytes + i.txBytes]));
const payload = Buffer.alloc(1024 * 1024, 65);
let echoed = 0;
clients[0].on('data', d => { echoed += d.length; });
const transferStart = Date.now();
for (let i = 0; i < 24; i++) clients[0].write(payload); // 24 MB up, echoed back
while (echoed < 24 * 1024 * 1024 && Date.now() - transferStart < 20000) await sleep(100);
check('24 MB echo transfer completed', echoed >= 24 * 1024 * 1024,
  `echoed=${(echoed / 1048576).toFixed(1)}MB in ${Date.now() - transferStart}ms`);
await sleep(1100);
snap = await engine.snapshot();
const moved = snap.interfaces.map(i => ({ name: i.name, delta: (i.rxBytes + i.txBytes) - (before.get(i.name) || 0),
  rxRate: i.rxRate, txRate: i.txRate }));
check('interface byte counters moved with traffic', moved.some(m => m.delta > 10 * 1024 * 1024),
  moved.map(m => `${m.name}:+${(m.delta / 1048576).toFixed(1)}MB rx=${core.formatRate(m.rxRate)} tx=${core.formatRate(m.txRate)}`).join(' '));

/* 4) Snapshot cost over a monitoring session (history ring included). */
let history = [];
const sampleTimes = [];
for (let i = 0; i < 10; i++) {
  const s0 = performance.now();
  const s = await engine.snapshot();
  sampleTimes.push(performance.now() - s0);
  history = core.ringPush(history, { at: s.at, rx: s.rxRate, tx: s.txRate }, 300);
  await sleep(200);
}
const avgSample = sampleTimes.reduce((a, b) => a + b, 0) / sampleTimes.length;
check('snapshot session completed', history.length === 10,
  `avg=${avgSample.toFixed(1)}ms max=${Math.max(...sampleTimes).toFixed(1)}ms`);

/* 5) Report export content (JSON + text) from real data. */
const report = engine.buildReport(snap);
const json = JSON.stringify(report);
check('JSON report round-trips with owner/brand',
  JSON.parse(json).owner === 'A.R.J' && JSON.parse(json).brand === 'FORGE', `bytes=${json.length}`);
const text = core.buildReportText(report);
check('text report lists real interface and ports',
  text.includes(snap.interfaces[0].name) && text.includes(String(tcpPort)), `bytes=${text.length}`);

/* 6) Tools: hostile input rejected before anything runs. */
for (const host of ['127.0.0.1; id', '$(id)', '-oProxyCommand=id', 'example.com | id', 'a b']) {
  const r = await engine.pingTool({ host, count: 1 });
  check(`ping rejects hostile host ${JSON.stringify(host)}`, r.ok === false && !!r.error);
  const d = await engine.dnsTool({ host, type: 'A' });
  check(`dns rejects hostile host ${JSON.stringify(host)}`, d.ok === false);
  const tr = await engine.tracerouteTool({ host });
  check(`traceroute rejects hostile host ${JSON.stringify(host)}`, tr.ok === false && !tr.unavailable);
}
check('no child processes after hostile inputs', engine.activeChildCount() === 0,
  `children=${engine.activeChildCount()}`);

/* 7) Tools: real runs (environment may honestly refuse ICMP / lack traceroute). */
const ping = await engine.pingTool({ host: '127.0.0.1', count: 2, jobId: 'sim-ping' });
check('ping loopback succeeds or honestly reports socket refusal',
  ping.ok === true || /ICMP socket|not installed/.test(ping.error || ''),
  ping.ok ? `avg=${ping.avgMs}ms loss=${ping.lossPercent}%` : ping.error);
const dnsRes = await engine.dnsTool({ host: 'localhost', type: 'A' });
check('DNS lookup localhost', dnsRes.ok === true && dnsRes.records.length >= 1,
  JSON.stringify(dnsRes.records || dnsRes.error));
const dnsBad = await engine.dnsTool({ host: 'example.com', type: 'AXFR' });
check('DNS rejects non-allowlisted type', dnsBad.ok === false);
const trace = await engine.tracerouteTool({ host: '127.0.0.1', jobId: 'sim-trace' });
check('traceroute runs or honestly reports missing tool',
  trace.ok === true || trace.unavailable === true || !!trace.error,
  trace.ok ? `hops=${trace.hops.length} via ${trace.tool}` : trace.error);

/* 8) Cancellation: a long child is killed, nothing is left behind. */
const sleepPath = engine.which(['/bin/sleep', '/usr/bin/sleep']);
if (sleepPath) {
  const started = Date.now();
  const pending = engine.run(sleepPath, ['30'], { timeoutMs: 60000, jobId: 'sim-cancel' });
  await sleep(300);
  check('cancel reports a running job', engine.cancelJob('sim-cancel') === true);
  const r = await pending;
  check('cancelled job ends promptly and is marked cancelled',
    r.cancelled === true && Date.now() - started < 5000, `elapsed=${Date.now() - started}ms`);
  check('cancelling an unknown job is a no-op', engine.cancelJob('no-such-job') === false);
} else {
  check('sleep binary available for cancel test', false, 'not found');
}

/* 9) Cleanup: close everything, verify no orphans of ours remain. */
for (const c of clients) c.destroy();
for (const s of extraServers) s.close();
tcpServer.close(); udp.close();
await sleep(700);
snap = await engine.snapshot();
check('listeners gone after close', !snap.listening.some(p => p.localPort === tcpPort));
check('no child processes remain', engine.activeChildCount() === 0,
  `children=${engine.activeChildCount()}`);

console.log(JSON.stringify({ durationSec: +((Date.now() - t0) / 1000).toFixed(1),
  checks: results.length, avgSampleMs: +avgSample.toFixed(1),
  maxSampleMs: +Math.max(...sampleTimes).toFixed(1),
  interfaces: snap.interfaces.map(i => i.name), socketSource: snap.socketSource }, null, 2));
const failed = results.filter(r => !r.ok);
console.log(failed.length ? `SIMULATION FAILED: ${failed.map(f => f.name).join('; ')}` : 'SIMULATION ALL PASS');
process.exit(failed.length ? 1 : 0);
