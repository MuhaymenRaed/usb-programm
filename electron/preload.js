const { contextBridge, ipcRenderer, webUtils } = require('electron');

/**
 * The only bridge between the renderer and Node. Everything is a narrow,
 * named call — no ipcRenderer, no require, no remote module in the page.
 */
contextBridge.exposeInMainWorld('serviceFlash', {
  /* ── Catalog (scanned from the software/ library folder) ─────────── */

  // { ok, root, categories:[{ id, name, apps:[…] }], allCategories, appCount }
  getCatalog: (options) => ipcRenderer.invoke('catalog:get', options),
  // Real program icon as a PNG data URL, or null. Lazy + cached in main.
  getAppIcon: (appId) => ipcRenderer.invoke('catalog:get-icon', appId),
  openSoftwareFolder: () => ipcRenderer.invoke('catalog:open-folder'),
  revealApp: (appId) => ipcRenderer.invoke('catalog:reveal-app', appId),

  /**
   * Fires when the software folder changes on disk — either because someone
   * copied a folder in from Explorer, or because the Library dashboard just
   * wrote to it. Returns a cleanup function.
   */
  onCatalogChanged: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('catalog:changed', handler);
    return () => ipcRenderer.removeListener('catalog:changed', handler);
  },

  /* ── Library (adding software) ──────────────────────────────────── */

  library: {
    status: () => ipcRenderer.invoke('library:status'),
    categories: () => ipcRenderer.invoke('library:categories'),

    // Windows' own dialogs — multi-select files, a folder, or an icon image.
    pickFiles: () => ipcRenderer.invoke('library:pick-files'),
    pickFolder: () => ipcRenderer.invoke('library:pick-folder'),
    pickIcon: () => ipcRenderer.invoke('library:pick-icon'),

    // [{ path, name, directory, size, suggestedName, suggestedVersion, ext, by }]
    // `by`: who would install it — 'itself', 'app', 'person', or null when it can
    // only be downloaded.
    inspect: (paths) => ipcRenderer.invoke('library:inspect', paths),

    // { sources, name, nameAr, desc, descAr, version, categories[], iconPath,
    //   directInstall }
    add: (payload) => ipcRenderer.invoke('library:add', payload),

    // Several apps in one pass — one app per item, sharing one set of
    // categories: { items: [{ sources, name, version, desc, directInstall }],
    // categories[] }
    // Resolves with { ok, added:[…], failed:[{ name, error }], count }.
    addMany: (payload) => ipcRenderer.invoke('library:add-many', payload),

    cancelAdd: () => ipcRenderer.invoke('library:cancel-add'),

    createCategory: (meta) => ipcRenderer.invoke('library:create-category', meta),
    removeApp: (appId) => ipcRenderer.invoke('library:remove-app', appId),

    // Has the app install these programs itself (true), or saves them to
    // Downloads again (false). Resolves with { ok, changed, failed:[{ name, reason }] }.
    setDirectInstall: (appIds, on) => ipcRenderer.invoke('library:set-direct-install', appIds, on),
    // Who would install one of them: 'itself', 'app', 'person', or null.
    whoInstalls: (appId) => ipcRenderer.invoke('library:who-installs', appId),

    // { stage, percent, copied, total, message } while a copy runs
    onProgress: (callback) => {
      const handler = (_event, data) => callback(data);
      ipcRenderer.on('library:progress', handler);
      return () => ipcRenderer.removeListener('library:progress', handler);
    },

    /**
     * The real paths of dropped Files.
     *
     * `File.path` was removed from Electron in v32; `webUtils.getPathForFile`
     * is the supported replacement and has to be called here in the preload,
     * because the renderer has no access to the module.
     *
     * Takes an ARRAY of File, never the `DataTransfer.files` FileList itself.
     * contextBridge clones every argument on the way over and knows how to
     * carry a File, but a FileList is not a structure it can reproduce: it
     * arrived here as a plain non-iterable object and the loop below threw
     * "files is not iterable" on every single drop — which is why dropping
     * software onto the Library page did nothing at all. The renderer converts
     * with Array.from(); the coercion here makes the boundary safe either way.
     */
    pathsFromDrop: (files) => {
      const list = Array.isArray(files) ? files : Array.from(files || []);
      const out = [];
      for (const file of list) {
        try {
          const filePath = webUtils.getPathForFile(file);
          if (filePath) out.push(filePath);
        } catch {
          /* not a real filesystem entry (e.g. dragged text) — skip */
        }
      }
      return out;
    },
  },

  /* ── Downloads ──────────────────────────────────────────────────── */

  downloads: {
    // Copies a selection into the Downloads folder: [{ appId, appName }, …].
    // Resolves as soon as it is accepted; progress follows on onProgress.
    start: (apps) => ipcRenderer.invoke('downloads:start', apps),
    cancel: (appId, appName) => ipcRenderer.invoke('downloads:cancel', appId, appName),
    cancelAll: () => ipcRenderer.invoke('downloads:cancel-all'),

    openFolder: () => ipcRenderer.invoke('downloads:open-folder'),
    // Explorer, with that download selected. { ok:false, missing:true } when it
    // has been moved or deleted since.
    reveal: (appId) => ipcRenderer.invoke('downloads:reveal', appId),

    /**
     * Progress for every download. Returns a cleanup function.
     *
     * { appId, appName, stage, percent, copied?, total?, fileName?, error? }
     * stage: queued | preparing | copying | done | cancelled | error
     */
    onProgress: (callback) => {
      const handler = (_event, data) => callback(data);
      ipcRenderer.on('downloads:progress', handler);
      return () => ipcRenderer.removeListener('downloads:progress', handler);
    },
  },

  /* ── Direct installs (programs the admin marked) ────────────────── */

  installs: {
    // The whole list as it is now: { active, asking, items: [{ id, name, nameAr,
    // by, stage, over, copied, total, … }] } — see electron/services/installs.js.
    get: () => ipcRenderer.invoke('installs:get'),

    // Programs by their id in the library. What is not marked is not accepted.
    start: (appIds) => ipcRenderer.invoke('installs:start', appIds),
    // Once more, for what did not install. { byHand: true } opens its window.
    retry: (appIds, options) => ipcRenderer.invoke('installs:retry', appIds, options),

    skip: (appId) => ipcRenderer.invoke('installs:skip', appId),
    // Starts nothing more; what is being installed finishes.
    stop: () => ipcRenderer.invoke('installs:stop'),
    // Goes on with the others while this program stays open.
    release: (appId) => ipcRenderer.invoke('installs:release', appId),
    // Brings a setup's window to the front.
    show: (appId) => ipcRenderer.invoke('installs:show', appId),
    // Forgets a list that is over.
    clear: () => ipcRenderer.invoke('installs:clear'),

    /** Every change, as the whole list. Returns a cleanup function. */
    onState: (callback) => {
      const handler = (_event, state) => callback(state);
      ipcRenderer.on('installs:state', handler);
      return () => ipcRenderer.removeListener('installs:state', handler);
    },
    /** The many small steps of copying one: { id, copied, total }. */
    onProgress: (callback) => {
      const handler = (_event, step) => callback(step);
      ipcRenderer.on('installs:progress', handler);
      return () => ipcRenderer.removeListener('installs:progress', handler);
    },
  },

  /* ── Updates of the app itself ──────────────────────────────────── */

  updates: {
    // Each of these only says "go": which version, from where and which file to
    // run is decided in the main process and never comes from the page.
    get: () => ipcRenderer.invoke('updates:get'),
    check: () => ipcRenderer.invoke('updates:check'),
    download: () => ipcRenderer.invoke('updates:download'),
    cancel: () => ipcRenderer.invoke('updates:cancel'),
    // Closes the app, installs and opens it again. { ok:false, busy } while
    // programs are being copied or installed: busy is 'installs', 'downloads' or
    // 'library'.
    install: () => ipcRenderer.invoke('updates:install'),
    later: () => ipcRenderer.invoke('updates:later'),

    /**
     * Every change — a version found, progress, finished, failed, checked — as
     * one complete state (see electron/services/updates.js). Returns a cleanup
     * function.
     */
    onState: (callback) => {
      const handler = (_event, state) => callback(state);
      ipcRenderer.on('updates:state', handler);
      return () => ipcRenderer.removeListener('updates:state', handler);
    },
  },

  /* ── System ─────────────────────────────────────────────────────── */

  getSystemInfo: () => ipcRenderer.invoke('system:get-info'),
  getUsbStatus: () => ipcRenderer.invoke('usb:get-status'),

  // Custom title-bar window controls (frameless window)
  windowControls: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximizeToggle: () => ipcRenderer.invoke('window:maximize-toggle'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    onMaximizeChange: (callback) => {
      const handler = (_e, isMax) => callback(isMax);
      ipcRenderer.on('window:maximized', handler);
      return () => ipcRenderer.removeListener('window:maximized', handler);
    },
  },

  // Shows a native OS notification (gated by the Notifications setting)
  notify: (payload) => ipcRenderer.invoke('app:notify', payload),

  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  platform: process.platform,
});
