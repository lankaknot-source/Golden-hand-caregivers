const path = require('node:path');

function attachDisplays(main, { BrowserWindow, screen, ipcMain }) {
  const windows = new Map();
  const sources = ['map', 'operations'];
  const owner = main.webContents;
  const trusted = (e) => e.sender === owner && e.senderFrame === owner.mainFrame;
  function state() {
    const laptop = screen.getDisplayMatching(main.getBounds()).id;
    return [...screen.getAllDisplays()]
      .sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y)
      .map(({ id, label, size }) => ({
        id,
        label,
        width: size.width,
        height: size.height,
        main: id === laptop,
        view:
          windows.get('here')?.id === id ? 'operations' : sources.find((key) => windows.get(key)?.id === id),
      }));
  }
  function notify() {
    if (!owner.isDestroyed()) owner.send('screens:changed', state());
  }
  function stop(key) {
    const item = windows.get(key);
    windows.delete(key);
    if (item && !item.win.isDestroyed()) item.win.destroy();
  }
  function clear() {
    stop('here');
    sources.forEach(stop);
  }
  function refresh() {
    const targets = state();
    for (const [key, { id }] of windows) {
      if (!targets.some((d) => d.id === id && d.main === (key === 'here'))) stop(key);
    }
    notify();
  }
  function configure(event, selection) {
    if (!trusted(event)) throw Error('Only the dashboard can manage screens.');
    const used = new Set();
    const targets = state();
    for (const key of sources) {
      const id = selection[key];
      if (id == null) continue;
      if (used.has(id) || !targets.some((d) => !d.main && d.id === id))
        throw Error('Choose separate external displays.');
      used.add(id);
    }
    stop('here');
    for (const key of sources) if (windows.get(key)?.id !== selection[key]) stop(key);
    for (const key of sources) {
      const id = selection[key];
      if (id == null || windows.has(key)) continue;
      const display = screen.getAllDisplays().find((d) => d.id === id);
      openWall(key, display);
    }
    return state();
  }
  function openWall(key, display) {
    const here = key === 'here';
    const win = new BrowserWindow({
      ...display.bounds,
      ...(here ? { parent: main, modal: true } : {}),
      show: false,
      frame: false,
      backgroundColor: '#051222',
      webPreferences: {
        preload: path.join(__dirname, 'wall-preload.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    windows.set(key, { win, id: display.id });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.on('before-input-event', (_, input) => {
      if (input.key === 'Escape') win.close();
    });
    win.on('closed', () => {
      if (windows.get(key)?.win === win) {
        windows.delete(key);
        notify();
      }
    });
    win.webContents.on('render-process-gone', () => win.destroy());
    win.once('ready-to-show', () => {
      if (win.isDestroyed()) return;
      win.setFullScreen(true);
      if (here) win.show();
      else win.showInactive();
      notify();
    });
    return win.loadFile(path.join(__dirname, 'wall.html'), { hash: key }).catch((error) => {
      if (!win.isDestroyed()) {
        win.destroy();
        if (here) throw error;
      }
    });
  }
  async function openHere(event) {
    if (!trusted(event)) throw Error('Only the dashboard can open Live Operations.');
    const current = windows.get('here')?.win;
    if (current) current.focus();
    else await openWall('here', screen.getDisplayMatching(main.getBounds()));
    return state();
  }
  function send(event, key, data) {
    if (!trusted(event) || !sources.includes(key)) return;
    if (key === 'operations') windows.get('here')?.win.webContents.send('wall:data', data);
    windows.get(key)?.win.webContents.send('wall:data', data);
  }
  ipcMain.handle('screens:preview', async (event) => {
    const win = windows.get('map')?.win;
    if (!trusted(event) || !win || win.isDestroyed()) return null;
    const image = await win.webContents.capturePage();
    if (windows.get('map')?.win !== win || image.isEmpty()) return null;
    return image.resize({ width: 540 }).toDataURL();
  });
  ipcMain.handle('screens:list', (e) => (trusted(e) ? state() : []));
  ipcMain.handle('screens:set', configure);
  ipcMain.handle('screens:here', openHere);
  ipcMain.on('screens:data', send);
  const changes = ['display-added', 'display-removed', 'display-metrics-changed'];
  changes.forEach((type) => screen.on(type, refresh));
  main.on('moved', refresh);
  owner.on('did-start-loading', clear);
  owner.on('render-process-gone', clear);
  main.once('closed', () => {
    clear();
    changes.forEach((type) => screen.removeListener(type, refresh));
    ipcMain.removeHandler('screens:preview');
    ipcMain.removeHandler('screens:list');
    ipcMain.removeHandler('screens:set');
    ipcMain.removeHandler('screens:here');
    ipcMain.removeListener('screens:data', send);
  });
}
module.exports = { attachDisplays };
