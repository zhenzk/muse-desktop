'use strict';

// Minimal preload: expose only what the welcome page needs.
// nodeIntegration stays off and contextIsolation stays on in main.js,
// so the page cannot reach Node or Electron internals through this API.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('museDesktop', {
  version: () => '0.7.0',
  goToMuse: () => ipcRenderer.invoke('go-to-muse'),
  // Theme: the current theme plus the full list (id/label/accent) for
  // the welcome page switcher. Themes only restyle this shell page.
  getTheme: () => ipcRenderer.invoke('get-theme'),
  setTheme: (id) => ipcRenderer.invoke('set-theme', id),
  onThemeChange: (cb) => ipcRenderer.on('theme-changed', (_event, theme) => cb(theme)),
});
