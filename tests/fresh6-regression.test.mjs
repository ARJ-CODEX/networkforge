import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const core = createRequire(import.meta.url)('../core.js');
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('B1 chart buckets whole 1440 history into <=240, preserving peaks/failures', () => {
  const samples = Array.from({ length: 1440 }, (_, i) => ({
    at: 1_700_000_000_000 + i * 60000, gateway: '192.168.1.1',
    ok: i % 10 !== 0, avgMs: i % 10 ? (i === 5 ? 999 : 5) : null,
    jitterMs: 1, lossPercent: i % 10 ? 0 : 100 }));
  const pts = core.qualityChartSamples(samples, 240);
  assert.ok(pts.length <= 240 && pts.length >= 200);
  assert.equal(pts.reduce((a, p) => a + p.count, 0), 1440); // nothing clipped
  assert.equal(pts.reduce((a, p) => a + p.failures, 0), 144);
  assert.equal(Math.max(...pts.map(p => p.avgMs || 0)), 999); // early peak kept
  assert.equal(pts[0].at, samples[5].at); // first bucket covers oldest samples
  assert.deepEqual(core.qualityChartSamples(samples.slice(0, 2)).map(p => p.count), [1, 1]);
  assert.deepEqual(core.qualityChartSamples(null), []);
  const main = read('main.js');
  assert.match(main, /qualityChartSamples\(usageStore\.quality, 240\)/);
  assert.ok(!main.includes('slice(-240)'));
  for (const f of ['GUIDE.md', 'guide.js']) assert.match(read(f), /240 points/);
});

test('ss timeout/partial output is never accepted as complete', () => {
  assert.equal(core.acceptSsResult({ code: 0, timedOut: false }), true);
  assert.equal(core.acceptSsResult({ code: 0, timedOut: true }), false);
  assert.equal(core.acceptSsResult({ code: -1, timedOut: true }), false);
  assert.equal(core.acceptSsResult({ code: 1 }), false);
  assert.equal(core.acceptSsResult(null), false);
  const engine = read('engine.js');
  assert.match(engine, /acceptSsResult\(r\)/);
  assert.match(engine, /ss timed out, so socket data comes from \/proc/);
  assert.ok(!engine.includes('parsed.length || r.code === 0'));
});

test('quit flush is bounded even if persistence hangs', async () => {
  const started = Date.now();
  assert.equal(await core.withTimeout(new Promise(() => {}), 30, false), false);
  assert.ok(Date.now() - started < 1000);
  assert.equal(await core.withTimeout(Promise.resolve(true), 1000, false), true);
  assert.equal(await core.withTimeout(Promise.reject(new Error('x')), 1000, false), false);
  const main = read('main.js');
  assert.match(main, /withTimeout\(persistUsage\(true\), 3000/);
  assert.ok(!main.includes('persistUsage(true).catch'));
});

test('smoke covers Usage & LAN view', () => {
  const smoke = read('tools/ui-smoke.js');
  assert.match(smoke, /'usage'/);
  assert.match(smoke, /usage view renders/);
  assert.match(smoke, /LAN view renders/);
  assert.match(smoke, /quality chart and stats/);
});

test('N1 double-count: fallback, bridge names, historical virtual purge', () => {
  const h = core.headlineRates([
    { name: 'docker0', kind: 'virtual', rxRate: 800, txRate: 700 },
    { name: 'vethabc', kind: 'virtual', rxRate: 800, txRate: 700 },
    { name: 'br0', kind: 'virtual', rxRate: 800, txRate: 700 }]);
  assert.equal(h.rxRate, 800); assert.equal(h.txRate, 700); // not 2400/2100
  assert.match(h.basis, /busiest virtual/);
  for (const n of ['br0', 'podman0', 'lxcbr0', 'docker_gwbridge', 'ppp0', 'ovs-system'])
    assert.equal(core.classifyInterface(n, {}), 'virtual', n);
  const t = Date.now(), day = core.dayKey(t);
  const dirty = { last: { eth0: { rx: 1, tx: 1, at: t }, docker0: { rx: 1, tx: 1, at: t } },
    days: { [day]: { eth0: { rx: 100, tx: 0 }, docker0: { rx: 100, tx: 0 }, br0: { rx: 100, tx: 0 } } },
    caps: { docker0: { monthlyBytes: 1000 } }, quality: [] };
  const clean = core.sanitizeUsageStore(dirty, t);
  assert.deepEqual(Object.keys(clean.days[day]), ['eth0']);
  assert.deepEqual(Object.keys(clean.last), ['eth0']);
  assert.deepEqual(Object.keys(clean.caps), []);
  const sum = core.usageSummary(dirty, t, ['eth0', 'docker0', 'br0']);
  assert.deepEqual(sum.rows.map(r => r.iface), ['eth0']);
  assert.equal(sum.recentDays[0].total, 100); // not 300
});

test('N4 second sample keeps history; lone point chart stays visible', () => {
  const t = Date.now();
  let s = core.addQualitySample(null,
    { at: t, gateway: '192.168.1.1', ok: true, avgMs: 5, jitterMs: 1, lossPercent: 0 }, t);
  s = core.addQualitySample(s,
    { at: t + 60000, gateway: '192.168.1.1', ok: false, avgMs: null, lossPercent: 100 }, t + 60000);
  assert.equal(s.quality.length, 2);
  assert.equal(core.qualityChartSamples(s.quality).length, 2);
  const app = read('app.js');
  assert.ok(!app.includes('ok.length < 2'), 'chart must not blank below 2 ok samples');
  assert.ok(!app.includes('history.length < 2'));
  assert.match(app, /lone\/second sample must stay visible/);
  assert.match(app, /r\.usage && lastSnap/); // sample result applied immediately
});

test('fresh6 fuzz: chart bucketing invariants hold', () => {
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let trial = 0; trial < 200; trial++) {
    const n = Math.floor(rnd() * 2000);
    const samples = Array.from({ length: n }, (_, i) => ({
      at: i * 60000 + 1, ok: rnd() > 0.2, avgMs: 1 + rnd() * 100, lossPercent: rnd() * 100 }));
    const pts = core.qualityChartSamples(samples, 240);
    assert.ok(pts.length <= Math.max(2, Math.min(240, n || 2)));
    assert.equal(pts.reduce((a, p) => a + p.count, 0), n);
    assert.equal(pts.reduce((a, p) => a + p.failures, 0), samples.filter(q => !q.ok).length);
  }
});
