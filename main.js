'use strict';
/* NetworkForge main process by A.R.J. Least-privilege IPC, no shell,
   sandboxed renderer, tracked child processes killed on quit. */
const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const { installBackLaw, killChildrenAndWait, waitUntil } = require('./back-law');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const core = require('./core');
const engine = require('./engine');
const crypto = require('crypto');

let win = null;
let settings = core.validateSettings(null);

function settingsPath() { return path.join(app.getPath('userData'), 'settings.json'); }
async function loadSettings() {
  try { settings = core.validateSettings(JSON.parse(await fsp.readFile(settingsPath(), 'utf8'))); }
  catch { settings = core.validateSettings(null); }
  return settings;
}
async function saveSettings(next) {
  settings = core.validateSettings(next);
  await fsp.mkdir(path.dirname(settingsPath()), { recursive: true });
  // Unique exclusive temp per save: concurrent saves (or a planted symlink
  // at a fixed temp name) can never overwrite each other's pending record.
  const tmp = `${settingsPath()}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  try {
    await fsp.writeFile(tmp, JSON.stringify(settings, null, 2), { mode: 0o600, flag: 'wx' });
    await fsp.rename(tmp, settingsPath());
  } catch (e) { await fsp.rm(tmp, { force: true }).catch(() => {}); throw e; }
  return settings;
}

/* Back law (2026-12-17): closing the window asks Stay / Exit first,
   with stronger wording while work is running; a confirmed exit runs
   cleanup and waits for it, leaving no zombie processes. */
let backLawBusy = 0;
function backLawTrack(fn) {
  backLawBusy++;
  return Promise.resolve().then(fn).finally(() => { backLawBusy--; });
}
const backLaw = installBackLaw({
  app, dialog, ipcMain, appName: 'NetworkForge',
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
      contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.removeMenu();
  backLaw.guard(win);
  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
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
    ipcMain.handle('nf:snapshot', () => engine.snapshot());
    ipcMain.handle('nf:settings-get', () => settings);
    ipcMain.handle('nf:settings-set', (_e, input) => saveSettings(input));
    ipcMain.handle('nf:ping', (_e, input) => engine.pingTool(input));
    ipcMain.handle('nf:dns', (_e, input) => engine.dnsTool(input));
    ipcMain.handle('nf:traceroute', (_e, input) => engine.tracerouteTool(input));
    ipcMain.handle('nf:cancel', (_e, input) => {
      const jobId = core.validateJobId(input);
      return { ok: jobId ? engine.cancelJob(jobId) : false };
    });
    ipcMain.handle('nf:export', async (_e, input) => {
      const kind = input && input.kind;
      if (!['json', 'text'].includes(kind)) return { ok: false, error: 'Invalid export type.' };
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
      await fsp.writeFile(filePath, body, 'utf8');
      return { ok: true, filePath };
    });
    ipcMain.handle('nf:open-github', () => shell.openExternal('https://github.com/ARJ-CODEX'));
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
}
app.on('before-quit', () => engine.killAllChildren());
app.on('window-all-closed', () => {
  engine.killAllChildren();
  if (process.platform !== 'darwin') app.quit();
});
