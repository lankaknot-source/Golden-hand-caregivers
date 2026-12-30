const { alertTypes } = require('./alert-rules');
function attachAlerts(main, { ipcMain, Notification }, icon) {
  const owner = main.webContents;
  const active = new Set();
  const trusted = (e) =>
    e.sender === owner && e.senderFrame === owner.mainFrame && e.senderFrame.url.startsWith('file:');
  function clear() {
    for (const notification of active) {
      active.delete(notification);
      notification.close();
    }
  }
  function notify(event, kind, total) {
    if (
      !trusted(event) ||
      typeof kind !== 'string' ||
      !Object.hasOwn(alertTypes, kind) ||
      !Notification.isSupported()
    )
      return;
    const [label, body, , urgent] = alertTypes[kind];
    const n = new Notification({
      title: label + (Number.isSafeInteger(total) && total > 1 ? ' × ' + total : ''),
      body,
      icon,
      silent: true,
      urgency: urgent ? 'critical' : 'normal',
    });
    active.add(n);
    n.on('click', () => {
      if (!active.has(n) || main.isDestroyed()) return;
      if (main.isMinimized()) main.restore();
      main.show();
      main.focus();
      owner.send('admin-alert:open', kind);
    });
    n.on('close', () => active.delete(n));
    n.on('failed', (_, error) => {
      active.delete(n);
      console.warn('Desktop notification unavailable', error);
    });
    n.show();
    if (active.size > 20) {
      const oldest = active.values().next().value;
      active.delete(oldest);
      oldest.close();
    }
  }
  const reset = (e) => {
    if (trusted(e)) clear();
  };
  ipcMain.on('admin-alert:show', notify);
  ipcMain.on('admin-alert:clear', reset);
  owner.on('did-start-loading', clear);
  main.once('closed', () => {
    clear();
    ipcMain.removeListener('admin-alert:show', notify);
    ipcMain.removeListener('admin-alert:clear', reset);
  });
}
module.exports = { attachAlerts };
