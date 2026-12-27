'use strict';
/* NetworkForge persistent usage store. Bounded, atomic, local only.
   A corrupt or oversized file falls back to an empty store and the bad
   file is kept aside (never silently overwritten) when possible. */
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const core = require('./core');

const MAX_STORE_BYTES = 4 * 1024 * 1024;

async function loadUsageStore(file) {
  let st;
  try { st = await fsp.stat(file); }
  catch (e) {
    if (e && e.code === 'ENOENT') return { store: core.emptyUsageStore(), recovered: false };
    // Transient read error (permissions, I/O): history may be intact.
    // Block saves so it is never overwritten or renamed away.
    return { store: core.emptyUsageStore(), recovered: true, blocked: true };
  }
  if (!st.isFile()) return { store: core.emptyUsageStore(), recovered: true, blocked: true };
  let body = null, corrupt = st.size > MAX_STORE_BYTES;
  if (!corrupt) {
    try { body = await fsp.readFile(file, 'utf8'); }
    catch (e) {
      if (e && e.code === 'ENOENT') return { store: core.emptyUsageStore(), recovered: false };
      return { store: core.emptyUsageStore(), recovered: true, blocked: true };
    }
    try { return { store: core.sanitizeUsageStore(JSON.parse(body)), recovered: false }; }
    catch { corrupt = true; }
  }
  // Genuinely corrupt/oversized: preserve aside, never silently overwrite.
  try { await fsp.rename(file, `${file}.corrupt-${Date.now()}`); }
  catch { return { store: core.emptyUsageStore(), recovered: true, blocked: true }; }
  return { store: core.emptyUsageStore(), recovered: true };
}

let saveChain = Promise.resolve();
function saveUsageStore(file, store, opts = {}) {
  const runSave = async () => {
    let clean = core.sanitizeUsageStore(store);
    /* Multi-instance guard: a writer holding no history (e.g. a second
       instance that never loaded the live store) must never flush its
       empty store over live history/WoL/quality. Merge with what is on
       disk instead. Legitimate deletions still stick: they are saved
       from a loaded store that retains other content, or pass
       allowEmpty from the owning instance. */
    if (!opts.allowEmpty && !core.usageStoreHasContent(clean)) {
      const existing = await loadUsageStore(file).catch(() => null);
      if (existing && !existing.blocked && core.usageStoreHasContent(existing.store)) {
        clean = core.mergeUsageStores(existing.store, clean);
      }
    }
    const body = JSON.stringify(clean);
    if (Buffer.byteLength(body) > MAX_STORE_BYTES) throw new Error('usage store too large');
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
    try {
      await fsp.writeFile(tmp, body, { mode: 0o600, flag: 'wx' });
      await fsp.rename(tmp, file);
    } catch (e) {
      await fsp.rm(tmp, { force: true }).catch(() => {});
      throw e;
    }
    return clean;
  };
  const result = saveChain.then(runSave, runSave);
  saveChain = result.catch(() => {});
  return result;
}

module.exports = { loadUsageStore, saveUsageStore, MAX_STORE_BYTES };
