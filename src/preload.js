'use strict';

// Minimal preload: expose only what the welcome page needs.
// nodeIntegration stays off and contextIsolation stays on in main.js,
// so the page cannot reach Node or Electron internals through this API.

const { contextBridge, ipcRenderer } = require('electron');

// Only the local welcome page gets the bridge. Remote pages loaded in
// the same window (muse.ai, Meta auth) must not see window.museDesktop
// at all — before v0.7.3 the bridge was exposed on every page, so any
// script running on muse.ai could call goToMuse()/setTheme(). The main
// process also verifies the IPC sender (see isWelcomeSender in main.js).
if (window.location.protocol === 'file:') contextBridge.exposeInMainWorld('museDesktop', {
  // The version lives in package.json; the main process reports it
  // via app.getVersion(). Asking over IPC keeps this bridge from
  // drifting out of sync with the real release version.
  version: () => ipcRenderer.invoke('get-version'),
  goToMuse: () => ipcRenderer.invoke('go-to-muse'),
  // Theme: the current theme plus the full list (id/label/accent) for
  // the welcome page switcher. Themes only restyle this shell page.
  getTheme: () => ipcRenderer.invoke('get-theme'),
  setTheme: (id) => ipcRenderer.invoke('set-theme', id),
  onThemeChange: (cb) => ipcRenderer.on('theme-changed', (_event, theme) => cb(theme)),
});
