'use strict';

// Minimal preload: expose only what the welcome page needs.
// nodeIntegration stays off and contextIsolation stays on in main.js,
// so the page cannot reach Node or Electron internals through this API.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('museDesktop', {
  version: () => '0.6.0',
  goToMuse: () => ipcRenderer.invoke('go-to-muse'),
});
