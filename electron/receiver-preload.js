const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('wall', {
  subscribe: (callback) => {
    ipcRenderer.on('wall:data', (_, snapshot) => callback(snapshot));
  },
});
contextBridge.exposeInMainWorld('receiver', {
  join: (address) => ipcRenderer.send('receiver:join', address),
  onState: (callback) => {
    ipcRenderer.on('receiver:state', (_, state) => callback(state));
  },
});
