import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const core = require('../core.js');
const engine = require('../engine.js');
const store = require('../usage-store.js');
const T0 = new Date(2026, 11, 27, 12, 0, 0).getTime(); // local noon
const iface = (rx, tx, name = 'wlan0') => ({ name, loopback: false, rxBytes: rx, txBytes: tx });

test('usage: first sample baselines, later deltas accumulate per day/month', () => {
  let r = core.accumulateUsage(null, [iface(1000, 500)], T0);
  assert.equal(core.usageSummary(r.store, T0).rows.length, 0);
  r = core.accumulateUsage(r.store, [iface(3000, 1500)], T0 + 2000);
  r = core.accumulateUsage(r.store, [iface(3500, 1500)], T0 + 4000);
  const sum = core.usageSummary(r.store, T0 + 4000, ['wlan0']);
  assert.equal(sum.rows[0].todayRx, 2500);
  assert.equal(sum.rows[0].todayTx, 1000);
  assert.equal(sum.rows[0].monthTotal, 3500);
  assert.equal(sum.day, '2026-12-27');
});

test('usage: loopback and invalid interfaces never counted', () => {
  let r = core.accumulateUsage(null, [
    { name: 'lo', loopback: true, rxBytes: 0, txBytes: 0 },
    { name: '-bad;rm', loopback: false, rxBytes: 0, txBytes: 0 },
    iface(0, 0)], T0);
  r = core.accumulateUsage(r.store, [
    { name: 'lo', loopback: true, rxBytes: 99999, txBytes: 99999 },
    iface(100, 50)], T0 + 2000);
  const rows = core.usageSummary(r.store, T0).rows;
  assert.deepEqual(rows.map(x => x.iface), ['wlan0']);
  assert.equal(rows[0].todayTotal, 150);
});

test('usage: counter reset, wrap, implausible jump, long gap (boundary)', () => {
  assert.equal(core.counterDelta(1000, 500, 2), 0); // reset
  assert.equal(core.counterDelta(2 ** 32 - 100, 50, 2), 150); // 32-bit wrap
  assert.equal(core.counterDelta(0, 10 ** 15, 2), 0); // implausible spike
  assert.equal(core.counterDelta(100, 100, 2), 0);
  assert.equal(core.counterDelta(NaN, 100, 2), 0);
  assert.equal(core.counterDelta(0, 100, 0), 0);
  assert.equal(core.counterDelta(0, 100, -5), 0);
  let r = core.accumulateUsage(null, [iface(0, 0)], T0);
  r = core.accumulateUsage(r.store, [iface(10 ** 9, 0)], T0 + 7 * 3600e3); // >6h gap
  assert.equal(core.usageSummary(r.store, T0).rows.length, 0);
});

test('usage: sample spanning local midnight splits across days/months', () => {
  const before = new Date(2026, 11, 31, 23, 59, 58).getTime();
  let r = core.accumulateUsage(null, [iface(0, 0)], before);
  r = core.accumulateUsage(r.store, [iface(4000, 2000)], before + 4000);
  assert.equal(r.store.days['2026-12-31'].wlan0.rx, 2000);
  assert.equal(r.store.days['2027-01-01'].wlan0.rx, 2000);
  assert.equal(r.store.days['2027-01-01'].wlan0.tx, 1000);
});

test('caps: 80/100 alerts once per level per month, reset next month', () => {
  let r = core.accumulateUsage(null, [iface(0, 0)], T0);
  const capped = core.setDataCap(r.store, 'wlan0', 10000, T0);
  assert.equal(capped.ok, true);
  r = core.accumulateUsage(capped.store, [iface(7900, 0)], T0 + 2000);
  assert.equal(r.alerts.length, 0);
  r = core.accumulateUsage(r.store, [iface(8100, 0)], T0 + 4000);
  assert.deepEqual(r.alerts.map(a => a.level), [80]);
  r = core.accumulateUsage(r.store, [iface(9000, 0)], T0 + 6000);
  assert.equal(r.alerts.length, 0); // no repeat
  r = core.accumulateUsage(r.store, [iface(10500, 0)], T0 + 8000);
  assert.deepEqual(r.alerts.map(a => a.level), [100]);
  const jan = new Date(2027, 0, 2, 12).getTime();
  r = core.accumulateUsage(r.store, [iface(10500, 0)], jan); // baseline gap
  r = core.accumulateUsage(r.store, [iface(19000, 0)], jan + 2000);
  assert.deepEqual(r.alerts.map(a => a.level), [80]); // new month alerts again
  assert.equal(core.setDataCap(r.store, 'wlan0', 0, jan).store.caps.wlan0, undefined);
  assert.equal(core.setDataCap(r.store, 'wlan0', -1).ok, false);
  assert.equal(core.setDataCap(r.store, 'wlan0', core.CAP_MAX_BYTES + 1).ok, false);
  assert.equal(core.setDataCap(r.store, '../etc', 100).ok, false);
});

test('sanitize: corrupt/hostile store shapes never throw and stay bounded (fuzz)', () => {
  let seed = 42;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const junk = [null, undefined, 42, 'x', [], { days: [] }, { days: { '2026-02-30': { wlan0: { rx: 1, tx: 1 } } } },
    { days: { '2026-12-27': { wlan0: { rx: -5, tx: 'x' }, 'bad name': { rx: 1, tx: 1 } } } },
    { caps: { wlan0: { monthlyBytes: Infinity, alertedLevel: 55 } } },
    { quality: [{ at: 'x' }, null, { at: T0, ok: true, avgMs: -1, lossPercent: 999 }] },
    { wolDevices: [{ mac: 'zz' }, { mac: 'aa:bb:cc:dd:ee:ff', name: '<b>x</b>' }] }];
  for (const j of junk) {
    const s = core.sanitizeUsageStore(j, T0);
    assert.equal(s.version, 1);
    assert.ok(JSON.stringify(s).length < 100000);
  }
  for (let i = 0; i < 2000; i++) {
    const days = {};
    for (let d = 0; d < 20; d++) {
      days[`2026-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 31)).padStart(2, '0')}`] =
        { wlan0: { rx: rnd() * 1e15, tx: rnd() * -1e5 } };
    }
    const s = core.sanitizeUsageStore({ days, quality: Array.from({ length: 50 }, () =>
      ({ at: T0 - rnd() * 1e9, ok: rnd() > .5, avgMs: rnd() * 1e6, lossPercent: rnd() * 200 })) }, T0);
    for (const per of Object.values(s.days)) for (const v of Object.values(per)) {
      assert.ok(v.rx >= 0 && v.tx >= 0);
    }
    assert.ok(s.quality.length <= 1440);
  }
  // Clock-back safety: stored days are never dropped for being future;
  // retention is count-bounded only.
  const s = core.sanitizeUsageStore({ days: {
    '2020-01-01': { wlan0: { rx: 1, tx: 1 } },
    '2030-01-01': { wlan0: { rx: 1, tx: 1 } },
    '2026-12-27': { wlan0: { rx: 1, tx: 1 } } } }, T0);
  assert.deepEqual(Object.keys(s.days).sort(), ['2020-01-01', '2026-12-27', '2030-01-01']);
});

test('store file: round-trip, corrupt kept aside, oversized rejected', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nf-usage-'));
  try {
    const file = path.join(dir, 'usage.json');
    let r = core.accumulateUsage(null, [iface(0, 0)], T0);
    r = core.accumulateUsage(r.store, [iface(5000, 2500)], T0 + 2000);
    await store.saveUsageStore(file, r.store);
    const loaded = await store.loadUsageStore(file);
    assert.equal(loaded.recovered, false);
    assert.equal(core.usageSummary(loaded.store, T0).rows[0].todayTotal, 7500);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    fs.writeFileSync(file, '{corrupt!!');
    const bad = await store.loadUsageStore(file);
    assert.equal(bad.recovered, true);
    assert.deepEqual(bad.store, core.emptyUsageStore());
    assert.ok(fs.readdirSync(dir).some(n => n.includes('.corrupt-')));
    fs.writeFileSync(file, 'x'.repeat(store.MAX_STORE_BYTES + 1));
    assert.equal((await store.loadUsageStore(file)).recovered, true);
    // Concurrent saves serialize; final file is valid JSON.
    await Promise.all(Array.from({ length: 20 }, (_, i) =>
      store.saveUsageStore(file, core.setDataCap(r.store, 'wlan0', 1000 + i, T0).store)));
    JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(!fs.readdirSync(dir).some(n => n.includes('.tmp-')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('MAC validation, magic packet bytes, saved devices bounds', () => {
  assert.equal(core.validateMac('AA-BB-CC-DD-EE-FF').mac, 'aa:bb:cc:dd:ee:ff');
  assert.equal(core.validateMac('aabbccddeeff').ok, true);
  for (const bad of ['', 'aa:bb:cc', 'zz:bb:cc:dd:ee:ff', '00:00:00:00:00:00',
    'ff:ff:ff:ff:ff:ff', '01:00:5e:00:00:01', 'aa:bb:cc:dd:ee:ff;rm', 42, null]) {
    assert.equal(core.validateMac(bad).ok, false, String(bad));
  }
  const pkt = core.magicPacket('aa:bb:cc:dd:ee:ff');
  assert.equal(pkt.length, 102);
  assert.ok([...pkt.slice(0, 6)].every(b => b === 0xff));
  for (let i = 0; i < 16; i++) {
    assert.deepEqual([...pkt.slice(6 + i * 6, 12 + i * 6)], [0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff]);
  }
  assert.equal(core.magicPacket('bad'), null);
  assert.match(core.macKind('02:11:22:33:44:55'), /locally/);
  let s = core.emptyUsageStore();
  for (let i = 0; i < 32; i++) {
    const mac = `aa:bb:cc:dd:ee:${i.toString(16).padStart(2, '0')}`;
    const r = core.upsertWolDevice(s, `dev${i}`, mac, T0);
    assert.equal(r.ok, true); s = r.store;
  }
  assert.equal(core.upsertWolDevice(s, 'one-more', 'aa:bb:cc:dd:ee:ff', T0).ok, false);
  const renamed = core.upsertWolDevice(s, 'renamed', 'aa:bb:cc:dd:ee:00', T0);
  assert.equal(renamed.ok, true);
  assert.equal(renamed.store.wolDevices.length, 32);
  assert.equal(core.removeWolDevice(s, 'aa:bb:cc:dd:ee:00', T0).ok, true);
  assert.equal(core.removeWolDevice(s, 'aa:bb:cc:dd:ee:ff', T0).ok, false);
});

test('LAN parsers: ARP incomplete skipped, neigh merged, hostile bounded', () => {
  const arp = `IP address       HW type     Flags       HW address            Mask     Device
192.168.1.1      0x1         0x2         aa:bb:cc:dd:ee:ff     *        wlan0
192.168.1.2      0x1         0x0         00:00:00:00:00:00     *        wlan0
999.1.1.1        0x1         0x2         aa:bb:cc:dd:ee:ff     *        wlan0`;
  assert.deepEqual(core.parseArp(arp).map(r => r.ip), ['192.168.1.1']);
  const neigh = `192.168.1.1 dev wlan0 lladdr aa:bb:cc:dd:ee:ff REACHABLE
192.168.1.3 dev wlan0 FAILED
fe80::1 dev eth0 lladdr 02:11:22:33:44:55 router STALE
garbage line here`;
  const merged = core.mergeLan(core.parseArp(arp), core.parseIpNeigh(neigh));
  assert.equal(merged.length, 2);
  assert.equal(merged.find(r => r.ip === '192.168.1.1').state, 'reachable');
  const many = Array.from({ length: 5000 }, (_, i) =>
    `10.0.${Math.floor(i / 250)}.${i % 250} dev eth0 lladdr aa:bb:cc:dd:ee:ff STALE`).join('\n');
  assert.ok(core.parseIpNeigh(many).length <= 512);
  assert.ok(core.mergeLan([], core.parseIpNeigh(many)).length <= 512);
});

test('quality: summary math, failed never 0ms, history bounded', () => {
  const samples = [
    { at: T0, gateway: '192.168.1.1', ok: true, avgMs: 10, jitterMs: 2, lossPercent: 0 },
    { at: T0 + 1, gateway: '192.168.1.1', ok: true, avgMs: 20, jitterMs: 4, lossPercent: 33.3 },
    { at: T0 + 2, gateway: '192.168.1.1', ok: false, avgMs: null, jitterMs: null, lossPercent: 100 }];
  const q = core.qualitySummary(samples);
  assert.equal(q.count, 3); assert.equal(q.failures, 1);
  assert.equal(q.avgMs, 15); assert.equal(q.avgJitterMs, 3);
  assert.equal(core.qualitySummary([]).avgMs, null);
  let s = core.emptyUsageStore();
  for (let i = 0; i < 1500; i++) {
    s = core.addQualitySample(s, { at: T0 + i, gateway: '192.168.1.1', ok: true, avgMs: 1, jitterMs: 0, lossPercent: 0 }, T0 + 2000);
  }
  assert.equal(s.quality.length, 1440);
  const parsed = core.parsePingOutput('3 packets transmitted, 3 received, 0% packet loss\nrtt min/avg/max/mdev = 1.0/2.0/3.0/0.5 ms');
  assert.equal(parsed.jitterMs, 0.5);
});

test('engine: WoL validates before sending; quality unavailable is honest', async () => {
  assert.equal((await engine.wakeOnLan({ mac: 'not-a-mac' })).ok, false);
  assert.equal((await engine.wakeOnLan({ mac: '01:00:5e:00:00:01' })).ok, false);
  const noGw = await engine.qualitySample('');
  assert.equal(noGw.ok, false);
  assert.equal(noGw.unavailable, true);
  assert.equal(noGw.sample.ok, false);
  assert.equal(noGw.sample.avgMs, null);
  const lanResult = await engine.lanDevices();
  assert.ok(Array.isArray(lanResult.rows) && lanResult.rows.length <= 512);
  assert.equal(typeof lanResult.note, 'string');
  for (const d of lanResult.rows) assert.ok(d.ip && d.state && d.mac);
  assert.ok(engine.subnetBroadcasts().includes('255.255.255.255'));
  assert.equal(engine.activeChildCount(), 0);
});

test('report includes usage, LAN, quality; settings carry quality toggle', () => {
  let r = core.accumulateUsage(null, [iface(0, 0)], T0);
  r = core.accumulateUsage(r.store, [iface(2048, 1024)], T0 + 2000);
  const summary = core.usageSummary(r.store, T0);
  const text = core.buildReportText({ generatedAt: 'x', hostname: 'h', interfaces: [],
    listening: [], connections: {}, usage: summary,
    lan: [{ ip: '192.168.1.1', mac: 'aa:bb:cc:dd:ee:ff', iface: 'wlan0', state: 'reachable' }],
    quality: { summary: core.qualitySummary([{ at: T0, ok: true, avgMs: 5, jitterMs: 1, lossPercent: 0 }]) } });
  assert.match(text, /Data usage/);
  assert.match(text, /192\.168\.1\.1/);
  assert.match(text, /Gateway quality history/);
  assert.equal(core.validateSettings({ qualitySampling: true }).qualitySampling, true);
  assert.equal(core.validateSettings({ qualitySampling: 'yes' }).qualitySampling, false);
  assert.equal(core.validateSettings(null).qualitySampling, false);
});

test('perf: accumulate+summary on a full 400-day store stays fast (low-end)', () => {
  const days = {};
  for (let d = 0; d < 400; d++) {
    const day = core.dayKey(T0 - d * 86400000);
    days[day] = { wlan0: { rx: 1e9, tx: 1e8 }, eth0: { rx: 2e9, tx: 2e8 } };
  }
  const full = core.sanitizeUsageStore({ days,
    quality: Array.from({ length: 1440 }, (_, i) => ({ at: T0 - i * 60000, gateway: '192.168.1.1', ok: true, avgMs: 5, jitterMs: 1, lossPercent: 0 })) }, T0);
  const start = performance.now();
  let s = full;
  for (let i = 0; i < 100; i++) {
    s = core.accumulateUsage(s, [iface(1e12 + i * 1000, 1e11)], T0 + i * 2000).store;
    core.usageSummary(s, T0, ['wlan0', 'eth0']);
  }
  const ms = performance.now() - start;
  assert.ok(ms < 3000, `100 accumulate+summary rounds took ${ms.toFixed(0)}ms`);
});

test('wiring: IPC, preload, view, icons law, no credit text, package files', () => {
  const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const main = read('main.js'), preload = read('preload.js'), html = read('index.html'),
    app = read('app.js'), pkg = JSON.parse(read('package.json'));
  for (const ch of ['nf:usage-cap', 'nf:wol', 'nf:wol-save', 'nf:wol-remove', 'nf:quality-sample']) {
    assert.ok(main.includes(ch), ch);
  }
  for (const fn of ['usageCap', 'wakeOnLan', 'wolSave', 'wolRemove', 'qualitySample']) {
    assert.ok(preload.includes(fn) && app.includes(fn), fn);
  }
  assert.ok(html.includes('id="view-usage"') && html.includes('data-view="usage"'));
  assert.ok(pkg.build.files.includes('usage-store.js'));
  assert.equal((html.match(/arj-links/g) || []).length, 1); // menu-only icons
  assert.ok(html.includes('© A.R.J'));
  for (const src of [html, app, read('guide.js'), JSON.stringify(pkg)]) {
    assert.ok(!src.includes('By A.R.J'));
  }
  assert.match(read('GUIDE.md'), /Usage and LAN/);
  assert.match(read('guide.js'), /Usage and LAN/);
});

test('review fresh2: 0ms quality fabricated never stored or averaged', () => {
  const s = core.sanitizeUsageStore({ quality: [
    { at: T0, ok: true, avgMs: 0, jitterMs: 0, lossPercent: 0 },
    { at: T0 + 1, ok: true, avgMs: 10, jitterMs: null, lossPercent: 0 }] }, T0 + 2);
  assert.equal(s.quality[0].ok, false); assert.equal(s.quality[0].avgMs, null);
  const q = core.qualitySummary(s.quality);
  assert.equal(q.avgMs, 10); assert.equal(q.avgJitterMs, null); assert.equal(q.failures, 1);
});
test('review fresh2: LAN incomplete dropped, duplicates merged', () => {
  const neigh = core.parseIpNeigh([
    '192.168.1.5 dev wlan0 INCOMPLETE',
    '192.168.1.6 dev wlan0 lladdr aa:bb:cc:dd:ee:01 STALE',
    '192.168.1.6 dev wlan0 lladdr aa:bb:cc:dd:ee:01 REACHABLE'].join('\n'));
  assert.deepEqual(neigh.map(r => r.ip), ['192.168.1.6', '192.168.1.6']);
  const merged = core.mergeLan([{ ip: '192.168.1.6', mac: 'aa:bb:cc:dd:ee:01', iface: 'wlan0', state: 'seen' }], neigh);
  assert.equal(merged.length, 1);
});
test('review fresh2: cap re-save does not duplicate alert; gap >5min not counted', () => {
  let r = core.accumulateUsage(null, [iface(0, 0)], T0);
  r = core.accumulateUsage(core.setDataCap(r.store, 'wlan0', 10000, T0).store, [iface(9000, 0)], T0 + 2000);
  assert.equal(r.alerts.length, 1);
  const resaved = core.setDataCap(r.store, 'wlan0', 10000, T0 + 3000).store;
  r = core.accumulateUsage(resaved, [iface(9500, 0)], T0 + 4000);
  assert.equal(r.alerts.length, 0);
  let g = core.accumulateUsage(null, [iface(0, 0)], T0);
  g = core.accumulateUsage(g.store, [iface(10 ** 7, 0)], T0 + 3600e3);
  assert.equal(core.usageSummary(g.store, T0).rows.length, 0);
});
test('review fresh2: export 0600, quit flush awaited, corrupt preserve blocks save, chart failures', () => {
  const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const main = read('main.js'), app = read('app.js'), us = read('usage-store.js');
  assert.match(main, /mode: 0o600/); assert.match(main, /chmod\(tmp, 0o600\)/);
  assert.match(main, /before-quit[\s\S]*preventDefault/);
  assert.match(main, /usageSaveBlocked/); assert.match(us, /blocked: true/);
  assert.match(app, /red ×/); assert.match(app, /shownCapAlerts/); assert.match(app, /lanNote/);
});
