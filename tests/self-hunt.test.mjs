// NetworkForge self bug-hunt regressions (2026-12-24) by A.R.J.
// Each test pins a bug verified against the pre-fix source.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const core = require('../core.js');
const engine = require('../engine.js');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('IPv6: 8 explicit groups plus :: is invalid, 7 plus :: is valid', () => {
  assert.equal(core.validateHost('1:2:3:4:5:6:7:8::').ok, false);
  assert.equal(core.validateHost('::1:2:3:4:5:6:7:8').ok, false);
  assert.equal(core.validateHost('1:2:3:4:5:6:7::').ok, true);
  assert.equal(core.validateHost('::1').ok, true);
});

test('peer ports are never NaN from ss or /proc parsers', () => {
  const ss = core.parseSs('tcp ESTAB 0 0 1.2.3.4:123 5.6.7.8:abc');
  assert.equal(ss[0].peerPort, null);
  const ssBig = core.parseSs('tcp ESTAB 0 0 1.2.3.4:123 5.6.7.8:99999');
  assert.equal(ssBig[0].peerPort, null);
  const proc = core.parseProcNet(
    'h\n 0: 0100007F:0277 0100007F:ZZZZ 01 0 0 0 1000 0 123', 'tcp', false);
  assert.equal(proc[0].peerPort, null);
});

test('nmcli: escaped backslash in SSID and -- security means open', () => {
  const rows = core.parseNmcliWifi(String.raw`:Home\\Net:50:--:5180 MHz` + '\n' +
    String.raw`*:My\:Net:82:WPA2:2437 MHz`);
  const home = rows.find(r => r.signal === 50);
  assert.equal(home.ssid, String.raw`Home\Net`);
  assert.equal(home.security, 'open');
  assert.equal(rows.find(r => r.connected).ssid, 'My:Net');
});

test('ringPush with a negative or NaN cap terminates', () => {
  assert.deepEqual(core.ringPush([1, 2], 3, -1), []);
  assert.equal(core.ringPush([1, 2], 3, NaN).length, 3);
});

test('report version matches package.json and lists established/truncation', () => {
  const pkg = JSON.parse(read('package.json'));
  const report = engine.buildReport({
    at: Date.now(), hostname: 'h', gateway: null, dns: { nameservers: [] },
    interfaces: [], listening: [], listeningTotal: 3000, listeningTruncated: true,
    established: [{ proto: 'tcp', localAddress: '1.2.3.4', localPort: 5,
      peerAddress: '5.6.7.8', peerPort: 443 }],
    establishedTotal: 900, establishedTruncated: true,
    connections: { total: 1, established: 900, listening: 3000 },
    wifi: { available: false },
  });
  assert.equal(report.version, pkg.version);
  assert.equal(engine.APP_VERSION, pkg.version);
  const text = core.buildReportText(report);
  assert.match(text, /Listening ports: 3000 \(first 0 listed\)/);
  assert.match(text, /Established connections listed: 1 of 900/);
  assert.match(text, /TCP 1\.2\.3\.4:5 -> 5\.6\.7\.8:443/);
});

test('spawn: split multi-byte UTF-8 survives pipe chunking', async () => {
  const script = "const b=Buffer.from('caf\\u00e9-\\u2603','utf8');" +
    'process.stdout.write(b.subarray(0,4));' +
    'setTimeout(()=>process.stdout.write(b.subarray(4)),60);';
  const r = await engine.run(process.execPath, ['-e', script], { timeoutMs: 5000 });
  assert.equal(r.code, 0);
  assert.equal(r.out, 'café-☃');
});

test('spawn: output cap is exact, not chunk-overshot', async () => {
  const r = await engine.run(process.execPath,
    ['-e', "process.stdout.write('x'.repeat(2_200_000))"], { timeoutMs: 10000 });
  assert.equal(r.out.length, 2_000_000);
});

test('duplicate job id is rejected while the first job keeps running', async (t) => {
  if (!engine.which(['/usr/bin/ping', '/bin/ping'])) return t.skip('ping not installed');
  const first = engine.pingTool({ host: '127.0.0.1', count: 20, jobId: 'job-dup-test' });
  const second = await engine.pingTool({ host: '127.0.0.1', count: 1, jobId: 'job-dup-test' });
  assert.equal(second.ok, false);
  assert.match(second.error, /already running/);
  assert.equal(engine.cancelJob('job-dup-test'), true);
  const done = await first;
  assert.equal(done.cancelled, true);
});

test('snapshot exposes listening cap fields (real engine)', async () => {
  const snap = await engine.snapshot();
  assert.equal(typeof snap.listeningTotal, 'number');
  assert.equal(typeof snap.listeningTruncated, 'boolean');
  assert.ok(snap.listening.length <= 2048);
  assert.ok(snap.listeningTotal >= snap.listening.length);
});

test('main: settings commit only after rename, saves serialized, load capped', () => {
  const main = read('main.js');
  assert.ok(main.indexOf('await fsp.rename(tmp, settingsPath())') <
    main.indexOf('settings = validated;'), 'commit after rename');
  assert.match(main, /settingsSaveChain/);
  assert.match(main, /st\.size > 65536/);
  assert.doesNotMatch(main, /backLawTrack|backLawBusy/);
});

test('main: export is atomic, guarded, and honestly reports failure', () => {
  const main = read('main.js');
  assert.match(main, /exportInFlight/);
  assert.match(main, /\.networkforge-export\.tmp-/);
  assert.match(main, /flag: 'wx'/);
  assert.match(main, /Could not save the report/);
  assert.doesNotMatch(main, /writeFile\(filePath/);
});

test('main: IPC sender guard, permission denial, webview/redirect blocked', () => {
  const main = read('main.js');
  assert.match(main, /isOwnSender/);
  assert.match(main, /validateSender: isOwnSender/);
  assert.match(main, /setPermissionRequestHandler/);
  assert.match(main, /will-attach-webview/);
  assert.match(main, /will-redirect/);
  assert.match(main, /webviewTag: false/);
  assert.match(read('back-law.js'), /validateSender && !validateSender\(event\)/);
});

test('engine: tool concurrency gates, bounded reads, owner key includes address', () => {
  const src = read('engine.js');
  assert.match(src, /MAX_JOBS = 4/);
  assert.match(src, /MAX_DNS = 2/);
  assert.match(src, /dnsInFlight\+\+/);
  assert.match(src, /finally \{ dnsInFlight--; \}/);
  assert.match(src, /async function readText\(p, cap = 262144\)/);
  assert.match(src, /localAddress\)\.split\('%'\)\[0\]/);
  assert.match(src, /LISTENING_CAP = 2048/);
  assert.match(src, /Math\.min\(64, pids\.length\)/);
  assert.doesNotMatch(src, /version: '1\.0\.0'/);
});

test('renderer: save/export errors revert, no duplicate history, DOM caps, focus return', () => {
  const app = read('app.js');
  assert.match(app, /Could not save settings/);
  assert.match(app, /Could not save the refresh interval/);
  assert.match(app, /renderSnap\(lastSnap, \{ record: false \}\)/);
  assert.match(app, /rows\.slice\(0, 500\)/);
  assert.match(app, /viewStack\.length > 50/);
  assert.match(app, /hadFocus/);
  assert.match(app, /exportBusy/);
  assert.match(app, /bridge is unavailable/);
});

test('CI, lockfile sync, and .gitignore cover generated artifacts', () => {
  const ci = read('.github/workflows/ci.yml');
  assert.match(ci, /npm ci/);
  assert.match(ci, /npm test/);
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  const ignore = read('.gitignore');
  for (const entry of ['node_modules/', 'dist/', 'release/', '.build-tmp/',
    '*.AppImage', '*.deb', '.env']) {
    assert.ok(ignore.includes(entry), entry);
  }
});

test('overflow audit covers the minimum window size', () => {
  assert.match(read('tools/ui-overflow.js'), /\[380, 560, ''\]/);
  assert.match(read('tools/ui-overflow.js'), /\[380, 560, '22px'\]/);
  assert.match(read('style.css'), /\.detail-head h2\{overflow-wrap:anywhere/);
});

/* Reviewer claims verified FALSE against source 2026-12-24 (MiniMax
   DO NOT SEND round): no code change was needed; these tests pin the
   already-correct behaviour so it cannot silently regress. */
test('review pin B1: a failed probe is never a 0 ms / OK reading', () => {
  const lost = core.parsePingOutput(
    '4 packets transmitted, 0 received, 100% packet loss\n');
  assert.equal(lost.received, 0);
  assert.equal(lost.lossPercent, 100);
  assert.equal(lost.avgMs, null); // never a default zero
  const hop = core.parseTracerouteOutput(' 1  * * *\n')[0];
  assert.deepEqual(hop.timesMs, []);
  assert.equal(hop.timeout, true);
  const eng = read('engine.js');
  // Timeout/cancel/no-reply all return ok:false before the ok:true path.
  assert.ok(eng.indexOf("error: 'Ping timed out.'") <
    eng.indexOf('return { ok: true, host: v.host, ...parsed, raw }'));
  assert.match(eng, /r\.code !== 0 && parsed\.replies === 0/);
  const app = read('app.js');
  assert.match(app, /r\.avgMs != null \? `, average/); // avg omitted when absent
  assert.match(app, /class="error">\$\{esc\(r\.error \|\| 'Ping failed\.'\)\}/);
  assert.match(app, /'no reply'/);
  assert.doesNotMatch(app, /0 ms|'OK'|"OK"/);
});

test('review pin B2: no import of saved hosts/profiles exists to commit early', () => {
  for (const f of ['app.js', 'main.js', 'preload.js', 'index.html']) {
    assert.doesNotMatch(read(f), /import|saved hosts|host profile/i, f);
  }
  // The only persisted state is settings: validated, then committed
  // only after the atomic rename succeeds.
  const main = read('main.js');
  assert.ok(main.indexOf('const validated = core.validateSettings(next);') <
    main.indexOf('settings = validated;'));
  assert.deepEqual(core.validateSettings({ intervalMs: 'junk' }),
    { intervalMs: 2000, reducedMotion: false, showLoopback: false, qualitySampling: false });
});

test('review pin B3: export success is gated on the completed write', () => {
  const main = read('main.js');
  const cancelAt = main.indexOf('if (canceled || !filePath) return { ok: false, canceled: true };');
  const writeAt = main.indexOf('await fsp.writeFile(tmp, body');
  const renameAt = main.indexOf('await fsp.rename(tmp, filePath);');
  const okAt = main.indexOf('return { ok: true, filePath };');
  assert.ok(cancelAt > -1 && cancelAt < writeAt && writeAt < renameAt && renameAt < okAt,
    'cancel returns first; ok:true only after write + rename');
  assert.match(main, /return \{ ok: false, error: `Could not save the report:/);
  const app = read('app.js');
  assert.match(app, /if \(r\.ok\) toast\('Report saved to ' \+ r\.filePath\);/);
  assert.match(app, /else if \(!r\.canceled\) toast\(r\.error \|\| 'Export failed\.'\);/);
});

test('review pin B4: no host editor; Escape cannot drop dirty settings', () => {
  for (const f of ['app.js', 'index.html']) {
    assert.doesNotMatch(read(f), /host editor|edit host|saved host/i, f);
  }
  const app = read('app.js');
  // The only global Escape handler closes the navigation drawer; the
  // settings checkboxes keep their (unsaved) values in the DOM and the
  // dirty state is reported to the main-process exit guard.
  assert.match(app, /if \(e\.key === 'Escape'\) closeDrawer\(\);/);
  assert.match(app, /backLawWatch\(window\.networkForge/);
  assert.match(app, /Network settings have unsaved changes\./);
  // In the confirm dialog itself, Escape resolves as "keep" (false).
  assert.match(app, /if \(e\.key === 'Escape'\) \{ e\.preventDefault\(\); e\.stopPropagation\(\); done\(false\); \}/);
});

test('review pin: CHANGELOG latest entry matches package version', () => {
  const pkg = JSON.parse(read('package.json'));
  const top = read('CHANGELOG.md').match(/^## (\d+\.\d+\.\d+)/m);
  assert.ok(top, 'CHANGELOG has a version heading');
  assert.equal(top[1], pkg.version);
});
