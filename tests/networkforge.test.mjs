// NetworkForge unit and static tests by A.R.J. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const core = createRequire(import.meta.url)('../core.js');
const root = new URL('..', import.meta.url).pathname;
const read = f => fs.readFileSync(root + f, 'utf8');

/* ---------- Host validation: valid ---------- */
for (const [host, kind] of [['127.0.0.1', 'ipv4'], ['192.168.1.1', 'ipv4'], ['0.0.0.0', 'ipv4'],
  ['255.255.255.255', 'ipv4'], ['::1', 'ipv6'], ['fe80::1', 'ipv6'],
  ['2001:db8:85a3::8a2e:370:7334', 'ipv6'], ['::', 'ipv6'], ['localhost', 'hostname'],
  ['example.com', 'hostname'], ['a-b.example.co.uk', 'hostname'], ['host123', 'hostname']]) {
  test(`validateHost accepts ${host}`, () => {
    const v = core.validateHost(host);
    assert.equal(v.ok, true, JSON.stringify(v)); assert.equal(v.kind, kind);
  });
}
test('validateHost trims and lowercases hostnames', () => {
  assert.deepEqual(core.validateHost('  EXAMPLE.com '), { ok: true, host: 'example.com', kind: 'hostname' });
});

/* ---------- Host validation: hostile / invalid ---------- */
const hostile = [
  '127.0.0.1; rm -rf /', 'example.com && id', 'example.com | cat /etc/passwd',
  '$(id)', '`id`', 'example.com\nid', 'exam ple.com', '-oProxyCommand=id', '--help',
  '-c', 'example.com/../../etc/passwd', 'http://example.com', 'example.com:80',
  'user@example.com', "example.com'", 'example.com"', 'example.com\\id',
  '999.1.1.1', '1.2.3.4.5', '01.2.3.4', '256.256.256.256', '1.2.3',
  'gggg::1', '12345::1', '1:2:3:4:5:6:7:8:9', ':::1', ':1:2:3:4:5:6:7',
  '-bad.com', 'bad-.com', '.example.com', 'example..com', 'exa_mple.com',
  'a'.repeat(254), 'a'.repeat(64) + '.com', '', '   ', '*', '?', '~root',
  'example.com#frag', 'example.com?x=1', '[::1]', '::ffff:127.0.0.1', 'fe80::1%eth0',
];
for (const host of hostile) {
  test(`validateHost rejects ${JSON.stringify(host).slice(0, 48)}`, () => {
    assert.equal(core.validateHost(host).ok, false);
  });
}
for (const bad of [null, undefined, 42, {}, [], true]) {
  test(`validateHost rejects non-string ${String(bad)}`, () => assert.equal(core.validateHost(bad).ok, false));
}
test('ping request bounds', () => {
  assert.equal(core.validatePingRequest({ host: '127.0.0.1', count: 1 }).ok, true);
  assert.equal(core.validatePingRequest({ host: '127.0.0.1', count: 20 }).ok, true);
  assert.equal(core.validatePingRequest({ host: '127.0.0.1' }).count, 4);
  for (const count of [0, 21, -1, 2.5, 'x', NaN, Infinity]) {
    assert.equal(core.validatePingRequest({ host: '127.0.0.1', count }).ok, false, String(count));
  }
});
test('dns request types allowlist', () => {
  for (const type of core.DNS_TYPES) assert.equal(core.validateDnsRequest({ host: 'example.com', type }).ok, true);
  assert.equal(core.validateDnsRequest({ host: 'example.com', type: 'a' }).type, 'A');
  for (const type of ['AXFR', 'ANY', 'A;id', '', 'SRV']) {
    assert.equal(core.validateDnsRequest({ host: 'example.com', type }).ok, false, type);
  }
});
test('job id validation', () => {
  assert.equal(core.validateJobId({ jobId: 'job-123-abc' }), 'job-123-abc');
  for (const jobId of ['', 'a b', 'a;id', 'x'.repeat(65), 42, null]) {
    assert.equal(core.validateJobId({ jobId }), null);
  }
});
test('interface name validation', () => {
  for (const ok of ['eth0', 'wlan0', 'enp3s0', 'host0', 'lo', 'br-1234abcd']) assert.equal(core.isIfaceName(ok), true, ok);
  for (const bad of ['-eth0', 'eth 0', 'eth0;id', '../etc', 'a..b', '']) assert.equal(core.isIfaceName(bad), false, bad);
});

/* ---------- Parsers ---------- */
test('parseNetDev + netRates with counter reset', () => {
  const text = `Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo:    1000      10    0    0    0     0          0         0     1000      10    0    0    0     0       0          0
  eth0:  500000     500    1    2    0     0          0         0   250000     250    3    4    0     0       0          0
  bad line here
  eth1: not numbers at all in this row for sure yes ok fine then more
`;
  const rows = core.parseNetDev(text);
  assert.equal(rows.length, 2);
  assert.equal(rows[1].rxBytes, 500000); assert.equal(rows[1].txErrors, 3);
  const next = core.parseNetDev(text.replace('500000', '700000').replace('250000', '100'));
  const rated = core.netRates(rows, next, 2);
  assert.equal(rated[1].rxRate, 100000);
  assert.equal(rated[1].txRate, 0); // reset: no false spike
  assert.equal(core.netRates(rows, next, 0)[1].rxRate, 0);
});
test('parseProcRoute + defaultGateway (little-endian hex)', () => {
  const text = `Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT
eth0\t00000000\t0101A8C0\t0003\t0\t0\t100\t00000000\t0\t0\t0
eth0\t0001A8C0\t00000000\t0001\t0\t0\t100\t00FFFFFF\t0\t0\t0
wlan0\t00000000\t0100A8C0\t0003\t0\t0\t600\t00000000\t0\t0\t0
`;
  const routes = core.parseProcRoute(text);
  assert.equal(routes.length, 3);
  assert.deepEqual(core.defaultGateway(routes), { gateway: '192.168.1.1', iface: 'eth0', metric: 100 });
  assert.equal(core.defaultGateway([]), null);
  assert.equal(core.hexToIPv4('0100007F'), '127.0.0.1');
  assert.equal(core.hexToIPv4('zzzz'), null);
});
test('parseResolvConf', () => {
  const r = core.parseResolvConf('# comment\nnameserver 192.168.1.1\nnameserver fd00::1 # inline\nnameserver 999.1.1.1\nsearch example.com bad_host\nnameserver 192.168.1.1\n');
  assert.deepEqual(r.nameservers, ['192.168.1.1', 'fd00::1']);
  assert.deepEqual(r.search, ['example.com']);
  assert.deepEqual(core.parseResolvConf(''), { nameservers: [], search: [] });
});
test('parseSs listening, established, IPv6, process', () => {
  const text = `tcp LISTEN 0 4096 127.0.0.1:631 0.0.0.0:* users:(("cupsd",pid=1234,fd=7))
tcp LISTEN 0 4096 [::]:22 [::]:* users:(("sshd",pid=999,fd=3))
udp UNCONN 0 0 0.0.0.0:5353 0.0.0.0:*
tcp ESTAB 0 0 192.168.1.5:54321 93.184.216.34:443 users:(("browser",pid=555,fd=20))
garbage line
tcp LISTEN 0 4096 0.0.0.0:notaport 0.0.0.0:*
`;
  const rows = core.parseSs(text);
  assert.equal(rows.length, 4);
  assert.equal(rows[0].process, 'cupsd'); assert.equal(rows[0].pid, 1234);
  assert.equal(rows[1].localAddress, '::'); assert.equal(rows[1].localPort, 22);
  assert.equal(rows[2].process, null);
  assert.equal(rows.filter(core.isListening).length, 3);
  const summary = core.summarizeConnections(rows);
  assert.equal(summary.established, 1); assert.equal(summary.listening, 3);
  assert.equal(summary.byProto.tcp, 3); assert.equal(summary.byProto.udp, 1);
});
test('parseProcNet tcp/udp + hexToIPv6', () => {
  const tcp = `  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 0100007F:0277 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 12345 1 0000000000000000 100 0 0 10 0
   1: 0501A8C0:D431 22D8B85D:01BB 01 00000000:00000000 00:00000000 00000000  1000        0 12346 1 0000000000000000 100 0 0 10 0
`;
  const rows = core.parseProcNet(tcp, 'tcp', false);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].localAddress, '127.0.0.1'); assert.equal(rows[0].localPort, 631);
  assert.equal(rows[0].state, 'LISTEN'); assert.equal(rows[0].inode, '12345');
  assert.equal(rows[1].state, 'ESTABLISHED'); assert.equal(rows[1].peerPort, 443);
  const udp = tcp.replace(' 0A ', ' 07 ');
  assert.equal(core.parseProcNet(udp, 'udp', false)[0].state, 'LISTEN');
  // ::1 in /proc form: three zero words + 01000000 little-endian word.
  assert.equal(core.hexToIPv6('00000000000000000000000001000000'), '::1');
  assert.equal(core.hexToIPv6('00000000000000000000000000000000'), '::');
  assert.equal(core.hexToIPv6('bad'), null);
});
test('exposureLabel', () => {
  assert.equal(core.exposureLabel('127.0.0.1'), 'This device only');
  assert.equal(core.exposureLabel('::1'), 'This device only');
  assert.equal(core.exposureLabel('0.0.0.0'), 'All interfaces');
  assert.equal(core.exposureLabel('::'), 'All interfaces');
  assert.equal(core.exposureLabel('192.168.1.5'), 'Specific interface');
});
test('filterPorts + sortPorts', () => {
  const rows = [
    { proto: 'tcp', localPort: 443, localAddress: '0.0.0.0', process: 'web', state: 'LISTEN' },
    { proto: 'udp', localPort: 53, localAddress: '127.0.0.53', process: null, state: 'UNCONN' },
    { proto: 'tcp', localPort: 22, localAddress: '::', process: 'sshd', state: 'LISTEN' }];
  assert.deepEqual(core.sortPorts(rows).map(r => r.localPort), [22, 53, 443]);
  assert.equal(core.filterPorts(rows, '443', 'all').length, 1);
  assert.equal(core.filterPorts(rows, 'ssh', 'all').length, 1);
  assert.equal(core.filterPorts(rows, '', 'udp').length, 1);
  assert.equal(core.filterPorts(rows, 'zzz', 'all').length, 0);
});
test('parseNmcliWifi with escaped colon in SSID', () => {
  const text = '*:HomeNet:82:WPA2:5180 MHz\n:My\\:Net:45:WPA3:2437 MHz\n::30::2412 MHz\nbad\n';
  const rows = core.parseNmcliWifi(text);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].ssid, 'HomeNet'); assert.equal(rows[0].connected, true);
  assert.equal(rows[1].ssid, 'My:Net');
  assert.equal(rows[2].ssid, '(hidden network)'); assert.equal(rows[2].security, 'open');
});
test('parseIwLink', () => {
  const link = core.parseIwLink('Connected to aa:bb:cc:dd:ee:ff (on wlan0)\n\tSSID: HomeNet\n\tfreq: 5180\n\tsignal: -52 dBm\n\ttx bitrate: 866.7 MBit/s\n');
  assert.equal(link.connected, true); assert.equal(link.ssid, 'HomeNet');
  assert.equal(link.signalDbm, '-52');
  assert.deepEqual(core.parseIwLink('Not connected.'), { connected: false });
  assert.equal(core.parseIwLink(''), null);
});
test('parsePingOutput', () => {
  const out = `PING example.com (93.184.216.34) 56(84) bytes of data.
64 bytes from 93.184.216.34: icmp_seq=1 ttl=55 time=12.3 ms
64 bytes from 93.184.216.34: icmp_seq=2 ttl=55 time=13.1 ms

--- example.com ping statistics ---
4 packets transmitted, 2 received, 50% packet loss, time 3005ms
rtt min/avg/max/mdev = 12.300/12.700/13.100/0.400 ms
`;
  const p = core.parsePingOutput(out);
  assert.equal(p.replies, 2); assert.equal(p.transmitted, 4); assert.equal(p.received, 2);
  assert.equal(p.lossPercent, 50); assert.equal(p.avgMs, 12.7);
  assert.equal(core.parsePingOutput('').replies, 0);
});
test('parseTracerouteOutput', () => {
  const out = `traceroute to example.com (93.184.216.34), 20 hops max
 1  192.168.1.1  1.234 ms
 2  10.0.0.1  5.678 ms
 3  * * *
 4  93.184.216.34  12.0 ms
`;
  const hops = core.parseTracerouteOutput(out);
  assert.equal(hops.length, 4);
  assert.equal(hops[0].host, '192.168.1.1'); assert.deepEqual(hops[0].timesMs, [1.234]);
  assert.equal(hops[2].timeout, true);
});
test('shapeDnsRecords', () => {
  assert.deepEqual(core.shapeDnsRecords('A', [{ address: '1.2.3.4', ttl: 60 }]).records, ['1.2.3.4']);
  assert.deepEqual(core.shapeDnsRecords('MX', [{ exchange: 'mail.example.com', priority: 10 }]).records,
    ['mail.example.com (priority 10)']);
  assert.deepEqual(core.shapeDnsRecords('TXT', [['v=spf1 ', '-all']]).records, ['v=spf1 -all']);
  assert.deepEqual(core.shapeDnsRecords('NS', ['ns1.example.com']).records, ['ns1.example.com']);
});
test('settings validation', () => {
  assert.deepEqual(core.validateSettings(null), { intervalMs: 2000, reducedMotion: false, showLoopback: false, qualitySampling: false });
  assert.deepEqual(core.validateSettings({ intervalMs: 1234, reducedMotion: 'yes', showLoopback: 1 }),
    { intervalMs: 2000, reducedMotion: false, showLoopback: false, qualitySampling: false });
  assert.deepEqual(core.validateSettings({ intervalMs: 5000, reducedMotion: true, showLoopback: true }),
    { intervalMs: 5000, reducedMotion: true, showLoopback: true, qualitySampling: false });
});
test('formatting', () => {
  assert.equal(core.formatBytes(0), '0 B'); assert.equal(core.formatBytes(1536), '1.5 KB');
  assert.equal(core.formatRate(1048576), '1.0 MB/s');
  assert.equal(core.formatSpeed(1000), '1 Gb/s'); assert.equal(core.formatSpeed(100), '100 Mb/s');
  assert.equal(core.formatSpeed(null), 'not reported'); assert.equal(core.formatSpeed(-1), 'not reported');
});
test('report text contains key facts and no public IP claim', () => {
  const text = core.buildReportText({
    generatedAt: '2026-12-16T00:00:00Z', hostname: 'testbox',
    gateway: { gateway: '192.168.1.1', iface: 'eth0' },
    dns: { nameservers: ['192.168.1.1'] },
    interfaces: [{ name: 'eth0', state: 'up', mac: 'aa:bb:cc:dd:ee:ff', mtu: 1500, speedMbps: 1000,
      addresses: [{ family: 'IPv4', address: '192.168.1.5', prefixLength: 24 }],
      rxBytes: 1000, txBytes: 500, rxRate: 10, txRate: 5 }],
    listening: [{ proto: 'tcp', localAddress: '127.0.0.1', localPort: 631, process: 'cupsd', pid: 42 }],
    connections: { total: 3, established: 1, listening: 1 },
    wifi: { available: false } });
  assert.match(text, /NetworkForge report/); assert.match(text, /192\.168\.1\.1 via eth0/);
  assert.match(text, /TCP 127\.0\.0\.1:631 \(This device only\) — cupsd \(PID 42\)/);
  assert.match(text, /No data was sent over the network/);
});
test('ringPush caps history', () => {
  let h = [];
  for (let i = 0; i < 400; i++) h = core.ringPush(h, i, 300);
  assert.equal(h.length, 300); assert.equal(h[0], 100);
});

/* ---------- Static / security posture ---------- */
test('renderer is sandboxed with narrow IPC and CSP connect-src none', () => {
  const main = read('main.js'), html = read('index.html'), preload = read('preload.js');
  assert.match(main, /contextIsolation: true/);
  assert.match(main, /nodeIntegration: false/);
  assert.match(main, /sandbox: true/);
  assert.match(html, /connect-src 'none'/);
  assert.match(preload, /contextBridge\.exposeInMainWorld\('networkForge'/);
  assert.doesNotMatch(preload, /ipcRenderer\.send\(|require\('fs'\)|child_process/);
});
test('no shell execution anywhere in app code', () => {
  for (const f of ['main.js', 'engine.js', 'core.js', 'app.js', 'preload.js']) {
    const src = read(f);
    assert.doesNotMatch(src, /shell:\s*true/, f);
    assert.doesNotMatch(src, /\bexec\(|\bexecSync\(/, f);
  }
  assert.match(read('engine.js'), /shell: false/);
});
test('child processes are tracked and killed on quit/cancel', () => {
  const engine = read('engine.js'), main = read('main.js');
  assert.match(engine, /children\.add\(child\)/);
  assert.match(engine, /function killAllChildren/);
  assert.match(engine, /function cancelJob/);
  assert.match(main, /before-quit.*killAllChildren/s);
  assert.match(main, /window-all-closed/);
});
test('no administrator escalation, no fake checkout or wallet', () => {
  for (const f of ['main.js', 'engine.js', 'app.js', 'index.html']) {
    assert.doesNotMatch(read(f), /sudo|pkexec/, f);
  }
  const html = read('index.html');
  assert.match(html, /no checkout, no wallet address/);
  assert.doesNotMatch(html, /0x[0-9a-fA-F]{40}|bc1[a-z0-9]{20,}/);
});
test('proprietary A.R.J license, FORGE only, English docs', () => {
  assert.match(read('LICENSE'), /A\.R\.J Proprietary License/);
  assert.doesNotMatch(read('LICENSE'), /MIT/);
  for (const f of ['README.md', 'GUIDE.md', 'index.html', 'RELEASE_NOTES.md']) {
    assert.doesNotMatch(read(f), /ARJO/, f);
  }
  assert.match(read('README.md'), /FORGE brand/);
  assert.match(read('CONTRIBUTORS.md'), /Owner: A\.R\.J/);
});
test('package targets are AppImage and deb only', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.author, 'A.R.J');
  assert.deepEqual(pkg.build.linux.target.map(t => t.target).sort(), ['AppImage', 'deb']);
  assert.equal(pkg.build.appId, 'com.arj.networkforge');
});
test('guide covers tools, data safety, troubleshooting', () => {
  const guide = read('GUIDE.md');
  for (const section of ['Install and start', 'Overview', 'Interfaces', 'Ports and connections',
    'Wi-Fi', 'Tools: ping', 'Tools: DNS lookup', 'Tools: traceroute', 'Data safety',
    'Troubleshooting', 'Pro and sponsorship', 'License']) {
    assert.ok(guide.includes('## ' + section), section);
  }
});
test('reduced motion and readable type in CSS', () => {
  const css = read('style.css');
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /body\.reduced-motion/);
  assert.match(css, /font-size:16px/);
});

/* ---- GameBoost-pattern audit regressions (2026-12-17) ---- */
test('CSP: Wi-Fi signal width via CSSOM, no inline style attributes', () => {
  for (const f of ['app.js', 'index.html', 'guide.js']) {
    assert.ok(!read(f).includes('style="'), f + ' must not emit inline style attributes');
  }
  assert.match(read('index.html'), /style-src 'self'/);
  assert.ok(!read('index.html').includes('unsafe-inline'));
  assert.match(read('app.js'), /data-pct=/);
  assert.match(read('app.js'), /fill\.style\.width/);
});
test('spawn: engine timeout group-kills grandchildren and settles promptly', async () => {
  const engine = createRequire(import.meta.url)('../engine.js');
  const t0 = Date.now();
  const r = await engine.run('/bin/sh', ['-c', 'sleep 30 & echo $!; wait'],
    { timeoutMs: 300 });
  assert.ok(Date.now() - t0 < 4000, 'run settled after timeout');
  assert.equal(r.timedOut, true);
  const grandchild = Number(r.out.trim());
  assert.ok(Number.isInteger(grandchild) && grandchild > 1);
  let gone = false;
  for (let i = 0; i < 30 && !gone; i++) {
    try { process.kill(grandchild, 0); } catch { gone = true; }
    if (!gone) await new Promise(res => setTimeout(res, 100));
  }
  assert.equal(gone, true, 'grandchild removed by process-group kill');
  assert.ok(!read('engine.js').includes('.unref('), 'no unref escalation timers');
});
