'use strict';
/* NetworkForge main process by A.R.J. Least-privilege IPC, no shell,
   sandboxed renderer, tracked child processes killed on quit. */
const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const { installBackLaw } = require('./back-law');
const fsp = require('fs/promises');
const path = require('path');
const core = require('./core');
const engine = require('./engine');
const { loadUsageStore, saveUsageStore } = require('./usage-store');
const crypto = require('crypto');

let win = null;
let settings = core.validateSettings(null);
let usageStore = core.emptyUsageStore();
let usageRecovered = false;
let usageSaveBlocked = false;
let lastUsageSaveAt = 0;
let usageDirty = false;
let usageLoaded = false;
function usagePath() { return path.join(app.getPath('userData'), 'usage.json'); }
let persistChain = Promise.resolve();
function persistUsage(force = false) {
  if (usageSaveBlocked) return Promise.resolve(false);
  /* Never flush before the live store is loaded, and never write when
     nothing changed: force only bypasses the throttle. A second
     instance (single-instance lock refused) quits with an unloaded
     empty store; flushing it would erase history and saved WoL. */
  if (!usageLoaded) return Promise.resolve(false);
  if (!usageDirty) return Promise.resolve(true);
  if (!force && Date.now() - lastUsageSaveAt < 10000) return Promise.resolve(true);
  const runSave = async () => {
    const snapshotStore = usageStore; usageDirty = false;
    try { await saveUsageStore(usagePath(), snapshotStore, { allowEmpty: true });
      lastUsageSaveAt = Date.now(); return true;
    } catch { usageDirty = true; return false; }
  };
  const result = persistChain.then(runSave, runSave);
  persistChain = result.catch(() => {});
  return result;
}
const SAVE_FAIL = 'Kept for this session only: the usage file could not be written (storage may be full or read-only).';
function usageView(at = Date.now(), ifaceNames = []) {
  return { summary: core.usageSummary(usageStore, at, ifaceNames),
    wolDevices: usageStore.wolDevices,
    quality: { samples: core.qualityChartSamples(usageStore.quality, 240),
      summary: core.qualitySummary(usageStore.quality) },
    recovered: usageRecovered };
}
async function enrichedSnapshot() {
  const snap = await engine.snapshot();
  const result = core.accumulateUsage(usageStore, snap.interfaces, snap.at);
  usageStore = result.store;
  if (result.changed) usageDirty = true;
  await persistUsage(result.alerts.length > 0);
  snap.usage = usageView(snap.at, snap.interfaces.filter(i => i.physical).map(i => i.name));
  snap.usageAlerts = result.alerts;
  return snap;
}

function settingsPath() { return path.join(app.getPath('userData'), 'settings.json'); }
async function loadSettings() {
  try {
    // A corrupt or planted oversized settings file must not exhaust
    // memory: anything beyond a small cap falls back to defaults.
    const st = await fsp.stat(settingsPath());
    if (!st.isFile() || st.size > 65536) throw new Error('settings file too large');
    settings = core.validateSettings(JSON.parse(await fsp.readFile(settingsPath(), 'utf8')));
  } catch { settings = core.validateSettings(null); }
  return settings;
}
/* Saves are serialized (rename order can never resurrect an older save)
   and the in-memory settings commit only after the rename succeeds, so a
   failed write (e.g. storage full) never reports or keeps false state. */
let settingsSaveChain = Promise.resolve();
function saveSettings(next) {
  const runSave = async () => {
    const validated = core.validateSettings(next);
    await fsp.mkdir(path.dirname(settingsPath()), { recursive: true });
    // Unique exclusive temp per save: a planted symlink at a fixed temp
    // name can never redirect the write.
    const tmp = `${settingsPath()}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
    try {
      await fsp.writeFile(tmp, JSON.stringify(validated, null, 2), { mode: 0o600, flag: 'wx' });
      await fsp.rename(tmp, settingsPath());
    } catch (e) { await fsp.rm(tmp, { force: true }).catch(() => {}); throw e; }
    settings = validated;
    return settings;
  };
  const result = settingsSaveChain.then(runSave, runSave);
  settingsSaveChain = result.catch(() => {});
  return result;
}

/* Back law (2026-12-17): closing the window asks Stay / Exit first,
   with stronger wording while work is running; a confirmed exit runs
   cleanup and waits for it, leaving no zombie processes. */
function isOwnSender(event) {
  const frameUrl = event && event.senderFrame && event.senderFrame.url;
  return !!win && event.sender === win.webContents &&
    typeof frameUrl === 'string' && frameUrl.startsWith('file://') &&
    frameUrl.endsWith('/index.html');
}
const backLaw = installBackLaw({
  app, dialog, ipcMain, appName: 'NetworkForge', validateSender: isOwnSender,
  runningDetail: 'A network tool (ping, DNS, or traceroute) is still running.',
  getRunning: () => engine.activeJobCount() > 0,
  cleanup: async () => {
    // Bounded flush: a hung filesystem must not hang exit forever.
    await core.withTimeout(persistUsage(true), 3000, false);
    await core.withTimeout(engine.killAllChildrenAndWait(), 3000, false);
    engine.killAllChildren();
  },
});
function createWindow() {
  win = new BrowserWindow({
    width: 1220, height: 840, minWidth: 380, minHeight: 560,
    backgroundColor: '#0a0a0c', title: 'NetworkForge',
    icon: path.join(__dirname, 'icon-512.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      webviewTag: false },
  });
  win.removeMenu();
  backLaw.guard(win);
  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (['https://github.com/ARJ-CODEX', 'https://arj-apps.pages.dev', 'https://arj-donate.pages.dev'].includes(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('will-redirect', e => e.preventDefault());
  win.webContents.on('will-attach-webview', e => e.preventDefault());
  // No web permission (camera, microphone, notifications, ...) is ever
  // needed by this local monitor.
  win.webContents.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  win.on('closed', () => { win = null; });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(async () => {
    await loadSettings();
    const loadedUsage = await loadUsageStore(usagePath());
    usageStore = loadedUsage.store; usageRecovered = loadedUsage.recovered; usageSaveBlocked = !!loadedUsage.blocked; usageLoaded = true;
    // Only this app's own window, on its local index page, may use IPC.
    const handle = (channel, fn) => ipcMain.handle(channel, (event, input) => {
      if (!isOwnSender(event)) throw new Error('Rejected IPC from an unexpected sender.');
      return fn(input);
    });
    handle('nf:snapshot', () => enrichedSnapshot());
    handle('nf:usage-cap', async input => {
      const r = core.setDataCap(usageStore, input && input.iface, input && input.monthlyBytes);
      if (!r.ok) return r;
      usageStore = r.store; usageDirty = true;
      if (!await persistUsage(true)) return { ok: false, error: SAVE_FAIL, usage: usageView() };
      return { ok: true, usage: usageView() };
    });
    handle('nf:wol', input => engine.wakeOnLan(input));
    handle('nf:wol-save', async input => {
      const r = core.upsertWolDevice(usageStore, input && input.name, input && input.mac);
      if (!r.ok) return r;
      usageStore = r.store; usageDirty = true;
      if (!await persistUsage(true)) return { ok: false, error: SAVE_FAIL, usage: usageView() };
      return { ok: true, device: r.device, usage: usageView() };
    });
    handle('nf:wol-remove', async input => {
      const r = core.removeWolDevice(usageStore, input && input.mac);
      if (!r.ok) return { ok: false, error: 'That saved device was not found.' };
      usageStore = r.store; usageDirty = true;
      if (!await persistUsage(true)) return { ok: false, error: SAVE_FAIL, usage: usageView() };
      return { ok: true, usage: usageView() };
    });
    handle('nf:quality-sample', async () => {
      const snap = await engine.snapshot();
      const gateway = snap.gateway && snap.gateway.gateway;
      const r = await engine.qualitySample(gateway);
      usageStore = core.addQualitySample(usageStore, r.sample);
      usageDirty = true;
      const saved = await persistUsage(true);
      return { ...r, ...(saved ? {} : { ok: false, error: SAVE_FAIL }), usage: usageView() };
    });
    handle('nf:settings-get', () => settings);
    handle('nf:settings-set', input => saveSettings(input));
    handle('nf:ping', input => engine.pingTool(input));
    handle('nf:dns', input => engine.dnsTool(input));
    handle('nf:traceroute', input => engine.tracerouteTool(input));
    handle('nf:cancel', input => {
      const jobId = core.validateJobId(input);
      return { ok: jobId ? engine.cancelJob(jobId) : false };
    });
    let exportInFlight = false;
    handle('nf:export', async input => {
      const kind = input && input.kind;
      if (!['json', 'text'].includes(kind)) return { ok: false, error: 'Invalid export type.' };
      if (exportInFlight) return { ok: false, error: 'An export is already in progress.' };
      exportInFlight = true;
      try {
        // The report is generated in the main process from fresh system data,
        // never from renderer-supplied content.
        const snap = await enrichedSnapshot();
        const report = engine.buildReport(snap, {
          usage: snap.usage.summary, quality: snap.usage.quality });
        const { canceled, filePath } = await dialog.showSaveDialog(win, {
          title: 'Export NetworkForge report',
          defaultPath: kind === 'json' ? 'networkforge-report.json' : 'networkforge-report.txt',
          filters: [{ name: kind === 'json' ? 'JSON' : 'Text', extensions: [kind === 'json' ? 'json' : 'txt'] }],
        });
        if (canceled || !filePath) return { ok: false, canceled: true };
        const body = kind === 'json' ? JSON.stringify(report, null, 2) + '\n' : core.buildReportText(report);
        // Atomic save: write a unique exclusive temp file beside the target
        // and rename, so a failed write (storage full, permission) never
        // truncates an existing report or leaves a partial one claiming
        // success. The temp file is removed on every failure path.
        const tmp = path.join(path.dirname(filePath),
          `.networkforge-export.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`);
        try {
          await fsp.writeFile(tmp, body, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
          await fsp.chmod(tmp, 0o600);
          await fsp.rename(tmp, filePath);
        } catch (e) {
          await fsp.rm(tmp, { force: true }).catch(() => {});
          return { ok: false, error: `Could not save the report: ${e && e.message || e}` };
        }
        return { ok: true, filePath };
      } finally { exportInFlight = false; }
    });
    handle('nf:open-github', async () => {
      try { await shell.openExternal('https://github.com/ARJ-CODEX'); return { ok: true }; }
      catch (e) { return { ok: false, error: String(e && e.message || e) }; }
    });
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
}
let quitFlushed = false;
app.on('before-quit', e => {
  /* The lock-refused second instance must quit immediately without
     touching the live store. */
  if (!gotLock || quitFlushed) return;
  e.preventDefault();
  core.withTimeout(persistUsage(true), 3000, false).finally(() => {
    quitFlushed = true; engine.killAllChildren(); app.quit();
  });
});
app.on('window-all-closed', () => {
  engine.killAllChildren();
  if (process.platform !== 'darwin') app.quit();
});
