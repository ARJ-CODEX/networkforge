'use strict';
/* NetworkForge preload by A.R.J. Narrow, explicit bridge only. */
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('networkForge', {
  reportExitState: state => { ipcRenderer.invoke('back-law:state', state).catch(() => {}); },
  snapshot: () => ipcRenderer.invoke('nf:snapshot'),
  settingsGet: () => ipcRenderer.invoke('nf:settings-get'),
  settingsSet: s => ipcRenderer.invoke('nf:settings-set', s),
  ping: (host, count, jobId) => ipcRenderer.invoke('nf:ping', { host, count, jobId }),
  dns: (host, type) => ipcRenderer.invoke('nf:dns', { host, type }),
  traceroute: (host, jobId) => ipcRenderer.invoke('nf:traceroute', { host, jobId }),
  cancel: jobId => ipcRenderer.invoke('nf:cancel', { jobId }),
  exportReport: kind => ipcRenderer.invoke('nf:export', { kind }),
  usageCap: (iface, monthlyBytes) => ipcRenderer.invoke('nf:usage-cap', { iface, monthlyBytes }),
  wakeOnLan: mac => ipcRenderer.invoke('nf:wol', { mac }),
  wolSave: (name, mac) => ipcRenderer.invoke('nf:wol-save', { name, mac }),
  wolRemove: mac => ipcRenderer.invoke('nf:wol-remove', { mac }),
  qualitySample: () => ipcRenderer.invoke('nf:quality-sample'),
  openGithub: () => ipcRenderer.invoke('nf:open-github'),
});
