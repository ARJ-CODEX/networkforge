import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const core = require('../core.js');
const store = require('../usage-store.js');

test('fresh3: clock moved back never loses usage/quality history', () => {
  const now = Date.parse('2026-01-10T12:00:00');
  const s = core.emptyUsageStore();
  s.days['2026-06-01'] = { eth0: { rx: 900, tx: 100 } };
  s.quality = [{ at: now + 86400000 * 30, gateway: '192.168.1.1', ok: true, avgMs: 2, jitterMs: 0.1, lossPercent: 0 }];
  const clean = core.sanitizeUsageStore(s, now);
  assert.equal(clean.days['2026-06-01'].eth0.rx, 900);
  assert.equal(clean.quality.length, 1);
  // Accumulating with an earlier clock keeps the newer baseline.
  let r = core.accumulateUsage(null, [{ name: 'eth0', rxBytes: 1000, txBytes: 0 }], now + 10000);
  r = core.accumulateUsage(r.store, [{ name: 'eth0', rxBytes: 5000, txBytes: 0 }], now);
  assert.equal(r.store.last.eth0.at, now + 10000);
  assert.equal(r.store.last.eth0.rx, 1000);
});

test('fresh3: read error blocks saves and never renames history away', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nf-fresh3-'));
  try {
    const file = path.join(dir, 'usage.json');
    fs.mkdirSync(file); // stat ok, read fails EISDIR: transient-style error
    const r = await store.loadUsageStore(file);
    assert.equal(r.blocked, true);
    assert.ok(fs.statSync(file).isDirectory(), 'original untouched');
    assert.ok(!fs.readdirSync(dir).some(n => n.includes('.corrupt-')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('fresh3: LAN zero MAC is not a device; export carries caveat', () => {
  assert.equal(core.parseIpNeigh('192.168.1.5 dev eth0 lladdr 00:00:00:00:00:00 REACHABLE').length, 0);
  assert.equal(core.mergeLan([], [{ ip: '192.168.1.5', mac: '00:00:00:00:00:00', iface: 'eth0', state: 'reachable' }]).length, 0);
  const text = core.buildReportText({ lan: [], lanNote: 'device list may be incomplete' });
  assert.match(text, /Local network note: device list may be incomplete/);
});

test('fresh3 N1: healthy gateway in non-English locale parses as healthy', () => {
  const de = core.parsePingOutput(
    '64 Bytes von 192.168.1.1: icmp_seq=1 ttl=64 Zeit=1,23 ms\n' +
    '64 Bytes von 192.168.1.1: icmp_seq=2 ttl=64 Zeit=1,10 ms\n' +
    '3 Pakete gesendet, 3 empfangen, 0% Paketverlust, Zeit 2003ms\n' +
    'rtt min/avg/max/mdev = 1,000/1,230/1,500/0,100 ms');
  assert.equal(de.replies, 2);
  assert.equal(de.lossPercent, 0);
  assert.equal(de.avgMs, 1.23);
  const fr = core.parsePingOutput('64 octets de 192.168.1.1: icmp_seq=1 ttl=64 temps=0,456 ms\n' +
    '3 paquets transmis, 3 recus, 0% perte');
  assert.equal(fr.replies, 1);
  assert.ok(fr.avgMs > 0);
  assert.equal(fr.lossPercent, 0);
});

test('fresh3 N2: p95 is a percentile, not the max', () => {
  const q = core.qualitySummary(Array.from({ length: 20 }, (_, i) =>
    ({ ok: true, avgMs: i + 1, jitterMs: 0, lossPercent: 0 })));
  assert.equal(q.p95Ms, 19.1);
  assert.ok(q.p95Ms < 20);
});
