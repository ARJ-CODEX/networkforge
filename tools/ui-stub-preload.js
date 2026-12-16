'use strict';
/* NetworkForge UI-smoke stub preload by A.R.J. Seeded data, including
   hostile strings that must render escaped, never as markup. */
const { contextBridge } = require('electron');
const hostile = '<script>alert(1)</script>';
let tick = 0;
function snapshot() {
  tick++;
  const rx = 2_000_000 + tick * 137_000, tx = 900_000 + tick * 61_000;
  return {
    at: Date.now(), hostname: 'smoke-' + hostile, rxRate: rx, txRate: tx,
    gateway: { gateway: '192.168.1.1', iface: 'wlan0', metric: 600 },
    dns: { nameservers: ['192.168.1.1', 'fd00::1'], search: [] },
    interfaces: [
      { name: 'wlan0', mac: 'aa:bb:cc:dd:ee:ff', state: 'up', mtu: 1500, speedMbps: 866,
        carrier: true, duplex: 'full', wireless: true, loopback: false,
        addresses: [{ family: 'IPv4', address: '192.168.1.42', prefixLength: 24 },
          { family: 'IPv6', address: 'fe80::aabb:ccff:fedd:eeff', prefixLength: 64 }],
        rxBytes: 5_000_000_000, txBytes: 2_000_000_000, rxRate: rx, txRate: tx,
        rxPackets: 4000000, txPackets: 2000000, rxErrors: 1, txErrors: 0, rxDropped: 2, txDropped: 0 },
      { name: 'eth0-' + hostile, mac: '11:22:33:44:55:66', state: 'down', mtu: 1500, speedMbps: null,
        carrier: false, duplex: null, wireless: false, loopback: false, addresses: [],
        rxBytes: 0, txBytes: 0, rxRate: 0, txRate: 0, rxPackets: 0, txPackets: 0,
        rxErrors: 0, txErrors: 0, rxDropped: 0, txDropped: 0 },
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
    ],
    established: [
      { proto: 'tcp', state: 'ESTABLISHED', localAddress: '192.168.1.42', localPort: 54321, peerAddress: '93.184.216.34', peerPort: 443, process: null, pid: null, exposure: 'Specific interface' },
    ],
    connections: { total: 12, listening: 3, established: 1, byState: { LISTEN: 3, ESTABLISHED: 1, 'TIME-WAIT': 8 }, byProto: { tcp: 10, udp: 2 } },
    socketSource: 'ss',
    wifi: { available: true, interfaces: ['wlan0'], connectedSsid: 'HomeNet',
      link: { connected: true, ssid: 'HomeNet', signalDbm: '-52', txBitrate: '866.7 MBit/s' },
      networks: [
        { connected: true, ssid: 'HomeNet', signal: 82, security: 'WPA2', frequency: '5180 MHz' },
        { connected: false, ssid: hostile, signal: 45, security: 'WPA3', frequency: '2437 MHz' },
        { connected: false, ssid: '(hidden network)', signal: 30, security: 'open', frequency: '2412 MHz' }],
      note: '' },
  };
}
let settings = { intervalMs: 1000, reducedMotion: false, showLoopback: false };
contextBridge.exposeInMainWorld('networkForge', {
  snapshot: async () => snapshot(),
  settingsGet: async () => settings,
  settingsSet: async s => { settings = { ...settings, ...s }; return settings; },
  ping: async host => /[;|&$`]/.test(host)
    ? { ok: false, error: 'Host contains characters that are not allowed in a hostname or IP address.' }
    : { ok: true, host, transmitted: 4, received: 4, lossPercent: 0, avgMs: 12.7, minMs: 12.3, maxMs: 13.1, raw: '4 packets transmitted, 4 received, 0% packet loss' },
  dns: async (host, type) => ({ ok: true, host, type, records: ['93.184.216.34'] }),
  traceroute: async host => ({ ok: true, host, tool: 'traceroute',
    hops: [{ hop: 1, host: '192.168.1.1', timesMs: [1.2], timeout: false },
      { hop: 2, host: '', timesMs: [], timeout: true }], raw: '' }),
  cancel: async () => ({ ok: true }),
  exportReport: async () => ({ ok: true, filePath: '/tmp/networkforge-report.txt' }),
  openGithub: async () => {},
});
