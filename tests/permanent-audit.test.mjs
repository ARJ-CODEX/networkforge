import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
test('permanent audit: snapshot single-flight coalesces concurrent calls (real engine)', async () => {
  const engine = require('../engine.js');
  const a = engine.snapshot(); const b = engine.snapshot();
  assert.equal(a, b, 'concurrent snapshots must share one in-flight sample');
  const snap = await a;
  assert.ok(Array.isArray(snap.interfaces));
  assert.equal(typeof snap.establishedTruncated, 'boolean');
});
test('permanent audit: unique settings temp, focus preservation, truncated note', () => {
  assert.match(read('main.js'), /flag: 'wx'/);
  assert.doesNotMatch(read('main.js'), /settingsPath\(\) \+ '\.tmp'/);
  const app = read('app.js');
  assert.match(app, /captureFocus\(\$\('ifaceList'\)\)/);
  assert.match(app, /panel\.dataset\.sig === html/);
  assert.match(app, /Established list truncated at 512/);
});
