const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('serviceFlash', {
  // Downloads an app in-app via its manifest: installers are silently
  // installed, archives/scripts are saved to Downloads and revealed.
  // appName is forwarded into every progress event so the panel can show it.
  downloadAndInstall: (appId, appName) =>
    ipcRenderer.invoke('app:download-install', appId, appName),

  // Cancels an in-progress install for the given appId
  cancelInstall: (appId) => ipcRenderer.invoke('app:cancel-install', appId),

  // Pauses / resumes an in-progress direct download (winget isn't pausable)
  pauseInstall:  (appId) => ipcRenderer.invoke('app:pause-install', appId),
  resumeInstall: (appId) => ipcRenderer.invoke('app:resume-install', appId),

  /**
   * Subscribes to install progress events for all apps.
   * Returns a cleanup function — always call it in useEffect's return.
   *
   * Event payload: { appId, appName, stage, percent, message }
   * Stages: fetching_manifest | downloading | verifying | installing
   *         | done | cancelled | error
   */
  onInstallProgress: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('install:progress', handler);
    return () => ipcRenderer.removeListener('install:progress', handler);
  },

  getSystemInfo: () => ipcRenderer.invoke('system:get-info'),
  getUsbStatus: () => ipcRenderer.invoke('usb:get-status'),

  // Custom title-bar window controls (frameless window)
  windowControls: {
    minimize:       () => ipcRenderer.invoke('window:minimize'),
    maximizeToggle: () => ipcRenderer.invoke('window:maximize-toggle'),
    close:          () => ipcRenderer.invoke('window:close'),
    isMaximized:    () => ipcRenderer.invoke('window:is-maximized'),
    onMaximizeChange: (callback) => {
      const handler = (_e, isMax) => callback(isMax);
      ipcRenderer.on('window:maximized', handler);
      return () => ipcRenderer.removeListener('window:maximized', handler);
    },
  },

  // Shows a native OS notification (gated by the Notifications setting)
  notify: (payload) => ipcRenderer.invoke('app:notify', payload),

  // Applies/reverts the reversible SSD/NVMe link-power performance tweak
  setNvmeOptimization: (enabled) => ipcRenderer.invoke('system:set-nvme-opt', enabled),

  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  platform:     process.platform,
});
