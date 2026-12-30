const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('goldenHandAdmin', Object.freeze({
  notifyAdmin: (kind, count) => ipcRenderer.send("admin-alert:show", kind, count),
  clearAdminAlerts: () => ipcRenderer.send("admin-alert:clear"),
  onAlertClick: callback => ipcRenderer.on("admin-alert:open", (_, kind) => callback(kind)),
  mapPreview: () => ipcRenderer.invoke("screens:preview"),
  pcCommand: (action,value) => ipcRenderer.send("pc:command", action,value),
  pcInterfaces: () => ipcRenderer.invoke("pc:interfaces"),
  onPcState: callback => ipcRenderer.on("pc:state", (_,state) => callback(state)),
  openLocalOperations: () => ipcRenderer.invoke("screens:here"),
  listScreens: () => ipcRenderer.invoke("screens:list"),
  setScreens: selection => ipcRenderer.invoke("screens:set", selection),
  sendScreen: (key,data) => ipcRenderer.send("screens:data", key,data),
  onScreens: callback => ipcRenderer.on("screens:changed", (_,state) => callback(state)),
  getCredentialStatus: () => ipcRenderer.invoke('admin:get-credential-status'),
  configureCredentials: () => ipcRenderer.invoke('admin:configure-credentials'),
  fetchSecureDocument: (request) => ipcRenderer.invoke('admin:fetch-secure-document', request),
  getUserCreationTimes: (request) => ipcRenderer.invoke('admin:get-user-creation-times', request),
  listDashboardUsers: (request) => ipcRenderer.invoke('admin:list-dashboard-users', request),
  saveDashboardUser: (request) => ipcRenderer.invoke('admin:save-dashboard-user', request),
  deleteUserCompletely: (request) => ipcRenderer.invoke('admin:delete-user-completely', request),
  openSeylanBank: () => ipcRenderer.invoke('portal:open-seylan'),
  openEmailComposer: (email) => ipcRenderer.invoke('contacts:open-email', email),
  pushAnnouncement: (request) => ipcRenderer.invoke('admin:push-announcement', request),
  getUpdateStatus: () => ipcRenderer.invoke('updater:get-status'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  onUpdateStatus: (callback) => {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('updater:status', (_event, state) => callback(state));
  },
}));
