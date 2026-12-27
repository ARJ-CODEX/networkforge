import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require_ = createRequire(import.meta.url);
const core = require_('../core.js');
const { loadUsageStore, saveUsageStore } = require_('../usage-store.js');
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

function liveStore() {
  const t = Date.now(), day = core.dayKey(t);
  const s = core.emptyUsageStore();
  s.days[day] = { eth0: { rx: 1000, tx: 2000 } };
  s.caps.eth0 = { monthlyBytes: 10_000_000, alertedMonth: day.slice(0, 7), alertedLevel: 0 };
  s.wolDevices = [{ name: 'PC', mac: 'aa:bb:cc:dd:ee:ff' }];
  s.quality = [{ at: t, gateway: '192.168.1.1', ok: true, avgMs: 5, jitterMs: 1, lossPercent: 0 }];
  s.last.eth0 = { rx: 5000, tx: 6000, at: t };
  return s;
}
const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nf7-')), 'usage.json');

test('second-instance empty flush never clears live history/WoL/quality/caps', async () => {
  const f = tmpFile();
  await saveUsageStore(f, liveStore());
  // The exact fresh6 bug: lock-refused instance force-flushes empty store.
  await saveUsageStore(f, core.emptyUsageStore());
  const after = (await loadUsageStore(f)).store;
  assert.equal(core.usageStoreHasContent(after), true);
  assert.equal(Object.values(after.days)[0].eth0.rx, 1000);
  assert.equal(after.wolDevices.length, 1);
  assert.equal(after.quality.length, 1);
  assert.equal(after.caps.eth0.monthlyBytes, 10_000_000);
});

test('baseline-only stale writer merges instead of erasing content', async () => {
  const f = tmpFile();
  await saveUsageStore(f, liveStore());
  const stale = core.emptyUsageStore();
  stale.last.eth0 = { rx: 9000, tx: 9000, at: Date.now() + 1000 };
  await saveUsageStore(f, stale);
  const after = (await loadUsageStore(f)).store;
  assert.equal(after.wolDevices.length, 1);
  assert.equal(after.quality.length, 1);
  assert.equal(after.last.eth0.rx, 9000); // newer baseline merged in
});

test('mergeUsageStores unions without regression; deletions from loaded store stick', async () => {
  const a = liveStore();
  const b = core.emptyUsageStore();
  const day = Object.keys(a.days)[0];
  b.days[day] = { eth0: { rx: 500, tx: 3000 }, wlan0: { rx: 7, tx: 8 } };
  b.wolDevices = [{ name: 'NAS', mac: '10:22:33:44:55:66' }];
  b.quality = [...a.quality,
    { at: Date.now() + 60000, gateway: '192.168.1.1', ok: false, avgMs: null, jitterMs: null, lossPercent: 100 }];
  const m = core.mergeUsageStores(a, b);
  assert.deepEqual(m.days[day].eth0, { rx: 1000, tx: 3000 }); // max, no regression
  assert.deepEqual(m.days[day].wlan0, { rx: 7, tx: 8 });
  assert.equal(m.wolDevices.length, 2);
  assert.equal(m.quality.length, 2); // duplicate sample de-duplicated
  assert.equal(core.usageStoreHasContent(core.emptyUsageStore()), false);
  // Legitimate WoL removal saved by owning instance is not resurrected.
  const f = tmpFile();
  await saveUsageStore(f, liveStore());
  const removed = core.removeWolDevice(liveStore(), 'aa:bb:cc:dd:ee:ff').store;
  await saveUsageStore(f, removed, { allowEmpty: true });
  assert.equal((await loadUsageStore(f)).store.wolDevices.length, 0);
});

test('main: lock-refused instance cannot flush; force never writes unloaded/clean store', () => {
  const main = read('main.js');
  assert.match(main, /requestSingleInstanceLock\(\)/);
  assert.match(main, /if \(!gotLock \|\| quitFlushed\) return;/);
  assert.match(main, /if \(!usageLoaded\) return Promise\.resolve\(false\);/);
  assert.match(main, /if \(!usageDirty\) return Promise\.resolve\(true\);/);
  assert.ok(!main.includes('if (!usageDirty && !force)'),
    'force must not bypass the dirty check (fresh6 empty-flush root cause)');
  assert.match(main, /usageLoaded = true;/);
});
