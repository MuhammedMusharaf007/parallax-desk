const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('parallaxDesktop', {
  isElectron: true,
  platform: process.platform,
  getSystemInfo: () => ipcRenderer.invoke('desktop:getSystemInfo'),
  scanWindowsApps: () => ipcRenderer.invoke('desktop:scanWindowsApps'),
  launchApp: (target, targetType) => ipcRenderer.invoke('desktop:launchApp', target, targetType),
  pickAppShortcut: () => ipcRenderer.invoke('desktop:pickAppShortcut'),
  windowControl: (action) => ipcRenderer.invoke('desktop:windowControl', action),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('desktop:setAutoLaunch', enabled),
  getAutoLaunch: () => ipcRenderer.invoke('desktop:getAutoLaunch'),
  onRecenterShortcut: (handler) => {
    const listener = () => handler();
    ipcRenderer.on('desktop:recenter', listener);
    return () => ipcRenderer.removeListener('desktop:recenter', listener);
  },
  onWindowStateChange: (handler) => {
    const listener = (_event, state) => handler(state);
    ipcRenderer.on('desktop:windowState', listener);
    return () => ipcRenderer.removeListener('desktop:windowState', listener);
  },
});
