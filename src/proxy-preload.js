'use strict';

// Preload for the proxy settings dialog (src/proxy-dialog.html).
// Only that local page gets this bridge; the main process also
// checks that IPC senders really are the dialog window.

const { contextBridge, ipcRenderer } = require('electron');

if (window.location.protocol === 'file:') contextBridge.exposeInMainWorld('proxyDialog', {
  init: () => ipcRenderer.invoke('proxy-dialog-init'),
  submit: (values) => ipcRenderer.invoke('proxy-dialog-submit', values),
  cancel: () => ipcRenderer.invoke('proxy-dialog-cancel'),
  browse: (kind) => ipcRenderer.invoke('proxy-dialog-browse', kind),
});
