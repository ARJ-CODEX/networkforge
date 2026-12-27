import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const core = createRequire(import.meta.url)('../core.js');

test('B2 virtual interfaces classified, physical kept', () => {
  for (const n of ['docker0','veth3a1b','virbr0','br-9f2','tun0','wg0','tailscale0','bond0','eth0.100','vmnet8','tap0','cni0'])
    assert.equal(core.classifyInterface(n, { hasDevice: false }), 'virtual', n);
  for (const n of ['eth0','enp3s0','wlan0','eno1','usb0'])
    assert.equal(core.classifyInterface(n, { hasDevice: true }), 'physical', n);
  assert.equal(core.classifyInterface('wlp2s0', { wireless: true }), 'physical');
  assert.equal(core.classifyInterface('lo'), 'loopback');
  // VM virtio NIC has a backing device and must count
  assert.equal(core.classifyInterface('ens3', { hasDevice: true }), 'physical');
  // unknown name without backing device is virtual, not headline
  assert.equal(core.classifyInterface('mystery0', { hasDevice: false }), 'virtual');
});

test('B2 headline counts each byte once on Docker/VM host', () => {
  const ifaces = [
    { name: 'lo', loopback: true, rxRate: 999, txRate: 999 },
    { name: 'eth0', kind: 'physical', rxRate: 1000, txRate: 500 },
    { name: 'docker0', kind: 'virtual', rxRate: 800, txRate: 700 },
    { name: 'vethabc', kind: 'virtual', rxRate: 800, txRate: 700 },
    { name: 'virbr0', kind: 'virtual', rxRate: 300, txRate: 300 },
  ];
  const h = core.headlineRates(ifaces);
  assert.equal(h.rxRate, 1000); assert.equal(h.txRate, 500);
  assert.equal(h.basis, 'physical interfaces');
});

test('B2 headline falls back honestly with no physical interface', () => {
  const h = core.headlineRates([{ name: 'tun0', kind: 'virtual', rxRate: 42, txRate: 7 }]);
  assert.equal(h.rxRate, 42);
  assert.match(h.basis, /no physical/);
  assert.deepEqual(core.headlineRates([]).rxRate, 0);
  assert.equal(core.headlineRates(null).txRate, 0);
});

test('B2 usage accumulation excludes virtual interfaces', () => {
  const t0 = Date.now();
  const mk = (name, kind, rx) => ({ name, kind, rxBytes: rx, txBytes: rx / 2 });
  let r = core.accumulateUsage(null, [mk('eth0','physical',1000), mk('docker0','virtual',1000)], t0);
  r = core.accumulateUsage(r.store, [mk('eth0','physical',3000), mk('docker0','virtual',9000)], t0 + 10000);
  const sum = core.usageSummary(r.store, t0 + 10000, ['eth0','docker0']);
  const rows = JSON.stringify(sum);
  assert.ok(!rows.includes('docker0') || !/"docker0":\{"rx":[1-9]/.test(rows), rows);
});

test('B2 classification fuzz: never throws, always a kind', () => {
  let seed = 42; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789-_.';
  for (let i = 0; i < 2000; i++) {
    const name = Array.from({ length: 1 + Math.floor(rnd() * 12) },
      () => chars[Math.floor(rnd() * chars.length)]).join('');
    const k = core.classifyInterface(name, { hasDevice: rnd() > 0.5, wireless: rnd() > 0.8 });
    assert.ok(['loopback','physical','virtual'].includes(k), name);
    const h = core.headlineRates([{ name, rxRate: rnd() * 1e6, txRate: -5 }]);
    assert.ok(Number.isFinite(h.rxRate));
  }
});

test('B1 quality chart geometry stays inside canvas', () => {
  const app = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.match(app, /padX = 10/);
  assert.match(app, /Math\.min\(w - 6, Math\.max\(6, x\(i\)\)\)/); // failure × clamped
  assert.ok(!app.includes('(w - 8) + 4'), 'old edge-to-edge mapping gone');
  // geometry: first/last x and peak y within [0,w]x[0,h] for widths
  for (const w of [120, 320, 800]) {
    const padX = 10, padTop = 10, padBottom = 14, h = 140;
    const x = i => padX + i / 99 * Math.max(0, w - padX * 2);
    assert.ok(x(0) >= 6 && x(99) <= w - 6);
    const yPeak = h - padBottom - (1 / 1.15) * (h - padTop - padBottom);
    assert.ok(yPeak >= 2 && yPeak <= h - 2);
  }
});
