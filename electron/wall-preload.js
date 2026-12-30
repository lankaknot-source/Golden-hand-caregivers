const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('wall', {
  subscribe: (callback) => ipcRenderer.on('wall:data', (_, snapshot) => callback(snapshot)),
});
