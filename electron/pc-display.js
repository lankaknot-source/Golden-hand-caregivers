const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { privateAddress, interfaces, createHost, createReceiver } = require('./operations-link');

function attachPcDisplay(main, { BrowserWindow, ipcMain, screen }) {
  const owner = main.webContents;
  const index = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
  const trusted = (e) =>
    e.sender === owner && e.senderFrame === owner.mainFrame && e.senderFrame.url.split('#')[0] === index;
  let viewer;
  const host = createHost((state) => {
    if (!owner.isDestroyed()) owner.send('pc:state', state);
  });
  function send(event, key, data) {
    if (key === 'operations' && trusted(event)) host.publish(data);
  }
  function openViewer() {
    if (viewer) return viewer.focus();
    const win = (viewer = new BrowserWindow({
      ...screen.getPrimaryDisplay().bounds,
      frame: false,
      show: false,
      backgroundColor: '#031122',
      webPreferences: {
        preload: path.join(__dirname, 'receiver-preload.js'),
        sandbox: true,
        contextIsolation: true,
        partition: 'operations-display',
        nodeIntegration: false,
        backgroundThrottling: false,
        autoplayPolicy: 'no-user-gesture-required',
      },
    }));
    const content = win.webContents;
    const push = (key, value) => {
      if (!content.isDestroyed()) content.send(key, value);
    };
    const receiver = createReceiver(
      (state) => push('receiver:state', state),
      (data) => push('wall:data', data),
    );
    function join(e, address) {
      if (e.sender !== content || e.senderFrame !== content.mainFrame) return;
      if (address === null) return receiver.clear();
      if (!privateAddress(address)) return receiver.clear('invalid');
      receiver.join(address);
    }
    ipcMain.on('receiver:join', join);
    content.setWindowOpenHandler(() => ({ action: 'deny' }));
    content.on('will-navigate', (e) => e.preventDefault());
    content.on('did-start-loading', () => receiver.clear());
    content.on('before-input-event', (_, input) => {
      if (input.key === 'Escape') win.close();
    });
    content.on('render-process-gone', () => win.destroy());
    win.once('closed', () => {
      viewer = undefined;
      ipcMain.removeListener('receiver:join', join);
      receiver.clear();
      if (!main.isDestroyed()) main.show();
    });
    win.once('ready-to-show', () => {
      if (win.isDestroyed() || main.isDestroyed()) return;
      win.setFullScreen(true);
      win.show();
      main.hide();
    });
    win.loadFile(path.join(__dirname, 'wall.html'), { hash: 'receiver' }).catch(() => {
      if (!win.isDestroyed()) win.destroy();
    });
  }
  ipcMain.handle('pc:interfaces', (e) => (trusted(e) ? interfaces() : []));
  function command(e, action, value) {
    if (!trusted(e)) return;
    if (action === 'open') openViewer();
    if (action === 'stop') host.stop();
    if (action === 'approve') host.approve(value);
    if (action === 'deny') host.deny(value);
    if (action === 'start') {
      if (!interfaces().some((d) => d.address === value)) return host.stop('error');
      host.start(value);
    }
  }
  ipcMain.on('pc:command', command);
  ipcMain.on('screens:data', send);
  function close() {
    host.stop();
    viewer?.destroy();
  }
  owner.on('did-start-loading', close);
  owner.on('render-process-gone', close);
  main.once('closed', () => {
    close();
    ipcMain.removeHandler('pc:interfaces');
    ipcMain.removeListener('pc:command', command);
    ipcMain.removeListener('screens:data', send);
  });
}
module.exports = { attachPcDisplay };
