'use strict';
/* NetworkForge UI-smoke stub preload by A.R.J. Seeded data, including
   hostile strings that must render escaped, never as markup. Extended
   2026-12-17 for the visual overflow audit (tools/ui-overflow.js): long
   unbroken interface/SSID/process names, full IPv6 addresses and huge
   rates/counts, while keeping every value tools/ui-smoke.js asserts. */
const { contextBridge } = require('electron');
const hostile = '<script>alert(1)</script>';
const LONG = 'VeryLongUnbrokenLabelThatMustNeverOverflowItsFrame1234567890';
const IPV6 = '2001:0db8:85a3:0000:0000:8a2e:0370:7334';
let tick = 0;
function snapshot() {
  tick++;
  const rx = 2_000_000 + tick * 137_000, tx = 900_000 + tick * 61_000;
  return {
    at: Date.now(), hostname: 'smoke-' + hostile, rxRate: rx, txRate: tx,
    gateway: { gateway: '192.168.1.1', iface: 'wlan0', metric: 600 },
    dns: { nameservers: [IPV6, '192.168.1.1'], search: [] },
    interfaces: [
      { name: 'wlan0', mac: 'aa:bb:cc:dd:ee:ff', state: 'up', mtu: 1500, speedMbps: 866,
        carrier: true, duplex: 'full', wireless: true, loopback: false,
        addresses: [{ family: 'IPv4', address: '192.168.1.42', prefixLength: 24 },
          { family: 'IPv6', address: 'fe80::aabb:ccff:fedd:eeff', prefixLength: 64 }],
        rxBytes: 9_876_543_210_987_654, txBytes: 8_765_432_109_876_543, rxRate: 9_876_543_210_987, txRate: 8_765_432_109_876,
        rxPackets: 123456789012, txPackets: 98765432109, rxErrors: 1, txErrors: 0, rxDropped: 2, txDropped: 0 },
      { name: 'eth0-' + hostile, mac: '11:22:33:44:55:66', state: 'down', mtu: 1500, speedMbps: null,
        carrier: false, duplex: null, wireless: false, loopback: false, addresses: [],
        rxBytes: 0, txBytes: 0, rxRate: 0, txRate: 0, rxPackets: 0, txPackets: 0,
        rxErrors: 0, txErrors: 0, rxDropped: 0, txDropped: 0 },
      { name: LONG, mac: 'aa:bb:cc:dd:ee:ff', state: 'up', mtu: 9000, speedMbps: 100000,
        carrier: true, duplex: 'full', wireless: false, loopback: false,
        addresses: [{ family: 'IPv6', address: IPV6, prefixLength: 64 }],
        rxBytes: 9_876_543_210_987_654, txBytes: 1, rxRate: 9_876_543_210_987, txRate: 1,
        rxPackets: 123456789012, txPackets: 1, rxErrors: 123456, txErrors: 654321, rxDropped: 12345, txDropped: 54321 },
      { name: 'lo', mac: '00:00:00:00:00:00', state: 'unknown', mtu: 65536, speedMbps: null,
        carrier: false, duplex: null, wireless: false, loopback: true,
        addresses: [{ family: 'IPv4', address: '127.0.0.1', prefixLength: 8 }],
        rxBytes: 1000, txBytes: 1000, rxRate: 0, txRate: 0, rxPackets: 10, txPackets: 10,
        rxErrors: 0, txErrors: 0, rxDropped: 0, txDropped: 0 },
    ],
    listening: [
      { proto: 'tcp', state: 'LISTEN', localAddress: '127.0.0.1', localPort: 631, peerAddress: '0.0.0.0', peerPort: null, process: 'cupsd', pid: 1234, exposure: 'This device only' },
      { proto: 'tcp', state: 'LISTEN', localAddress: '0.0.0.0', localPort: 22, peerAddress: '0.0.0.0', peerPort: null, process: null, pid: null, exposure: 'All interfaces' },
      { proto: 'udp', state: 'LISTEN', localAddress: '192.168.1.42', localPort: 5353, peerAddress: '0.0.0.0', peerPort: null, process: hostile, pid: 42, exposure: 'Specific interface' },
      { proto: 'tcp', state: 'LISTEN', localAddress: IPV6, localPort: 12345, peerAddress: '::', peerPort: null, process: LONG, pid: 123456789, exposure: 'All interfaces' },
    ],
    established: [
      { proto: 'tcp', state: 'ESTABLISHED', localAddress: '192.168.1.42', localPort: 54321, peerAddress: '93.184.216.34', peerPort: 443, process: null, pid: null, exposure: 'Specific interface' },
      { proto: 'tcp', state: 'ESTABLISHED', localAddress: IPV6, localPort: 65535, peerAddress: IPV6, peerPort: 443, process: LONG, pid: 123456789, exposure: 'Specific interface' },
    ],
    connections: { total: 1234567, listening: 4, established: 123456, byState: { LISTEN: 4, ESTABLISHED: 123456, 'TIME-WAIT': 654321 }, byProto: { tcp: 1234566, udp: 1 } },
    socketSource: 'ss',
    wifi: { available: true, interfaces: ['wlan0'], connectedSsid: 'HomeNet',
      link: { connected: true, ssid: 'HomeNet', signalDbm: '-52', txBitrate: '866.7 MBit/s' },
      networks: [
        { connected: true, ssid: 'HomeNet', signal: 82, security: 'WPA2', frequency: '5180 MHz' },
        { connected: false, ssid: hostile, signal: 45, security: 'WPA3', frequency: '2437 MHz' },
        { connected: false, ssid: '(hidden network)', signal: 30, security: 'open', frequency: '2412 MHz' },
        { connected: false, ssid: LONG, signal: 100, security: 'WPA3-Enterprise-' + LONG, frequency: '7125 MHz' }],
      note: '' },
    lan: [
      { ip: '192.168.1.1', mac: 'aa:bb:cc:dd:ee:ff', iface: 'wlan0', state: 'reachable', macKind: 'factory assigned' },
      { ip: IPV6, mac: '02:11:22:33:44:55', iface: LONG, state: 'stale', macKind: 'locally administered (often randomised)' },
      { ip: '192.168.1.99', mac: null, iface: 'wlan0', state: hostile, macKind: 'unknown' }],
    usage: { recovered: false,
      summary: { day: '2026-12-27', month: '2026-12',
        rows: [
          { iface: 'wlan0', todayRx: 123456789012, todayTx: 9876543210, todayTotal: 133333333222,
            monthRx: 987654321098, monthTx: 12345678901, monthTotal: 999999999999,
            capBytes: 1073741824000, capPercent: 93 },
          { iface: LONG, todayRx: 0, todayTx: 0, todayTotal: 0, monthRx: 0, monthTx: 0,
            monthTotal: 0, capBytes: 0, capPercent: null }],
        recentDays: [{ day: '2026-12-27', rx: 1, tx: 2, total: 123456789012 }] },
      wolDevices: [{ name: hostile, mac: 'aa:bb:cc:dd:ee:ff' }, { name: LONG, mac: '02:11:22:33:44:55' }],
      quality: { samples: Array.from({length: 30}, (_, i) => ({ at: Date.now() - (29 - i) * 60000, count: 1, failures: i % 7 === 0 ? 1 : 0,
          gateway: '192.168.1.1', ok: i % 7 !== 0, avgMs: 1 + i, jitterMs: 0.5, lossPercent: i % 7 === 0 ? 100 : 0 })),
        summary: { count: 1234, failures: 12, avgMs: 12.3, p95Ms: 45.6, avgJitterMs: 1.2,
          avgLossPercent: 3.4, last: { at: Date.now(), gateway: '192.168.1.1', ok: true, avgMs: 9.9 } } } },
    usageAlerts: [],
  };
}
let settings = { intervalMs: 1000, reducedMotion: false, showLoopback: false, qualitySampling: false };
contextBridge.exposeInMainWorld('networkForge', {
  snapshot: async () => snapshot(),
  settingsGet: async () => settings,
  settingsSet: async s => { settings = { ...settings, ...s }; return settings; },
  ping: async host => /[;|&$`]/.test(host)
    ? { ok: false, error: 'Host contains characters that are not allowed in a hostname or IP address.' }
    : { ok: true, host, transmitted: 4, received: 4, lossPercent: 0, avgMs: 12.7, minMs: 12.3, maxMs: 13.1, raw: '4 packets transmitted, 4 received, 0% packet loss' },
  dns: async (host, type) => ({ ok: true, host, type, records: ['93.184.216.34', IPV6, LONG + '.example.com'] }),
  traceroute: async host => ({ ok: true, host, tool: 'traceroute',
    hops: [{ hop: 1, host: '192.168.1.1', timesMs: [1.2], timeout: false },
      { hop: 2, host: '', timesMs: [], timeout: true },
      { hop: 30, host: LONG + '.example.com', timesMs: [12345.6], timeout: false }], raw: '' }),
  cancel: async () => ({ ok: true }),
  exportReport: async () => ({ ok: true, filePath: '/tmp/networkforge-report.txt' }),
  usageCap: async () => ({ ok: true }),
  wakeOnLan: async () => ({ ok: true, note: 'Wake packet sent.' }),
  wolSave: async (name, mac) => ({ ok: true, device: { name, mac } }),
  wolRemove: async () => ({ ok: true }),
  qualitySample: async () => ({ ok: true, sample: { avgMs: 1.2, jitterMs: 0.3, lossPercent: 0 } }),
  openGithub: async () => {},
});
