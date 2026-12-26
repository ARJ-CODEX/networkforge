'use strict';
/* NetworkForge main process by A.R.J. Least-privilege IPC, no shell,
   sandboxed renderer, tracked child processes killed on quit. */
const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const { installBackLaw } = require('./back-law');
const fsp = require('fs/promises');
const path = require('path');
const core = require('./core');
const engine = require('./engine');
const crypto = require('crypto');

let win = null;
let settings = core.validateSettings(null);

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
    await engine.killAllChildrenAndWait();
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
    // Only this app's own window, on its local index page, may use IPC.
    const handle = (channel, fn) => ipcMain.handle(channel, (event, input) => {
      if (!isOwnSender(event)) throw new Error('Rejected IPC from an unexpected sender.');
      return fn(input);
    });
    handle('nf:snapshot', () => engine.snapshot());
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
        const report = engine.buildReport(await engine.snapshot());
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
          await fsp.writeFile(tmp, body, { encoding: 'utf8', flag: 'wx' });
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
app.on('before-quit', () => engine.killAllChildren());
app.on('window-all-closed', () => {
  engine.killAllChildren();
  if (process.platform !== 'darwin') app.quit();
});
