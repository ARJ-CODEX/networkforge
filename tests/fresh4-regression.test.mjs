import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const core = require('../core.js');
const engine = require('../engine.js');
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('fresh4: normal LAN export always carries incomplete-list caveat', () => {
  const report = engine.buildReport({ at: Date.now(), hostname: 'h', gateway: null, dns: {}, interfaces: [], listening: [], connections: {}, wifi: { available: false }, lan: [], lanNote: '' });
  assert.match(report.lanNote, /may not appear; the list may be incomplete/);
  assert.match(core.buildReportText(report), /Local network note:.*may be incomplete/);
  assert.match(core.buildReportText({ lan: [{ ip: '192.168.1.2' }] }), /Local network note:.*without active scanning/);
  assert.match(read('engine.js'), /let note = 'Devices are read from the neighbour cache only/);
});

test('fresh4 B1: Wi-Fi query cached, single-flight, never rescans', async () => {
  const e = read('engine.js');
  assert.match(e, /WIFI_CACHE_MS = 30000/);
  assert.match(e, /'dev', 'wifi', 'list', '--rescan', 'no'/);
  assert.match(e, /wifiInFlight/);
  const a = engine.wifiInfo([{ name: 'wlan0', wireless: true }]);
  const b = engine.wifiInfo([{ name: 'wlan0', wireless: true }]);
  assert.equal(a, b);
  const r1 = await a;
  const r2 = await engine.wifiInfo([{ name: 'wlan0', wireless: true }]);
  assert.equal(r1, r2, 'cached result reused within 30s');
});

test('fresh4 B2: UI/docs messages match actual Wi-Fi behaviour', () => {
  assert.match(read('engine.js'), /nearby-network list needs nmcli; iw only reports the current link/);
  for (const f of ['GUIDE.md', 'guide.js']) {
    assert.match(read(f), /never requests a Wi-Fi rescan/);
    assert.match(read(f), /at most every 30 seconds/);
  }
});
