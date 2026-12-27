const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  net,
  powerSaveBlocker,
  screen,
  shell,
  Notification,
} = require("electron");
const path = require("path");
const fs = require("fs");
const { fileURLToPath } = require("url");

// App icon (the Sajad Tech portrait) used for the window, taskbar and Alt-Tab.
//
// We resolve the on-disk icon FILE PATH and hand that straight to Electron
// rather than a nativeImage. Why this matters on Windows:
//  1. The taskbar wants a small (16/32/48px) icon. A nativeImage built from a
//     single 256px PNG gives the taskbar only one oversized image, and Windows
//     then falls back to electron.exe's own icon — the "still showing the
//     Electron icon" bug. The multi-resolution .ico lets Windows pick the right
//     size, so we prefer .ico on Windows.
//  2. In a packaged build the electron files live inside app.asar, which can't
//     supply an icon to the OS, so the .ico/.png are shipped as unpacked
//     resources (see extraResources in electron-builder.config.js) and loaded
//     from resourcesPath; falls back to ./public in dev.
//  3. Windows caches icons by file path. The packaged icon therefore has a name
//     of its own: under the old name, a PC that once cached the previous icon
//     went on drawing it. A future redesign should ship under a new name too.
function resolveIconPath() {
  const dirs = app.isPackaged
    ? [process.resourcesPath, path.join(__dirname, "..", "public")]
    : [path.join(__dirname, "..", "public")];
  // Prefer the multi-size .ico on Windows; PNG elsewhere (macOS/Linux).
  const names =
    process.platform === "win32"
      ? ["sajad-tech.ico", "icon.ico", "icon.png"]
      : ["icon.png", "icon.ico"];
  for (const dir of dirs) {
    for (const name of names) {
      const file = path.join(dir, name);
      if (fs.existsSync(file)) return file;
    }
  }
  return null;
}
const APP_ICON_PATH = resolveIconPath();

/** The name people see — title bar, notifications, error boxes. */
const PRODUCT_NAME = "Sajad Tech";

/**
 * Pin where settings live, once and for all.
 *
 * Electron derives userData from package.json (`productName`, else `name`),
 * so renaming the product — which is exactly what the Sajad Tech rebrand
 * did — would silently move it, and every technician would lose their theme,
 * language and preferences on the next update. Every version so far stored
 * them under the package name, so that is the folder, forever.
 * (Development keeps Electron's default, which is the same folder unless a
 * harness overrides it.)
 */
const USER_DATA_DIR_NAME = "service-flash-usb";
if (app.isPackaged) {
  app.setPath("userData", path.join(app.getPath("appData"), USER_DATA_DIR_NAME));
}

const { CancellationToken } = require("./services/cancellationToken");
const { Downloads } = require("./services/downloads");
const { Installs, clearLeftovers } = require("./services/installs");
const { recogniseSetup } = require("./services/setup/setupType");
const { createSetupHosts } = require("./setupHosts");
const {
  APP_ID,
  DEV_APP_ID,
  INSTALL_GUID,
  TOAST_CLSID,
  shortcutDirs,
  repairShortcuts,
} = require("./services/shellIdentity");
const { getSystemInfo } = require("./services/systemInfo");
const { scanCatalog, getOfflineApp } = require("./services/offlineCatalog");
const { getFileIconDataUrl } = require("./services/fileIcons");
const library = require("./services/library");
const { Updates, readFeed } = require("./services/updates");
const { createLog } = require("./services/logFile");
const { isInstalledCopy } = require("./services/installedCopy");
const updateConfig = require("./updateConfig");

const isDev = process.env.NODE_ENV === "development";

/**
 * Nothing in the main process may fail silently.
 *
 * A packaged Electron app has no console: when main throws, the process exits
 * and the user sees a shortcut that does nothing at all — no window, no error,
 * nothing to report. (That is exactly what a stray newline inside a string
 * literal once did to this app: `require` threw before the first window was
 * ever created.) A message box costs nothing while everything
 * works, and turns "it just doesn't open" into a sentence someone can act on.
 */
function reportFatal(scope, err) {
  const detail = `${scope}: ${err?.stack || err?.message || err}`;
  console.error(detail);
  try {
    dialog.showErrorBox(`${PRODUCT_NAME} could not start`, detail);
  } catch {
    /* the dialog module itself is unavailable — the log line is all we have */
  }
}

process.on("uncaughtException", (err) => reportFatal("Unexpected error", err));
process.on("unhandledRejection", (err) => console.error("[unhandledRejection]", err));

// Set AUMI before the app is ready — Windows locks taskbar identity at that point.
// Never change this id: Windows ties taskbar pins and notifications to it, and
// the installer derives its upgrade identity from the same appId.
// Running from source gets an id of its own, so a development run can never
// answer for the installed app on the taskbar (see services/shellIdentity.js).
if (process.platform === "win32") {
  app.setAppUserModelId(app.isPackaged ? APP_ID : DEV_APP_ID);
  if (app.isPackaged) app.setToastActivatorCLSID(TOAST_CLSID);
}

/**
 * Makes the Start Menu and taskbar shortcuts show our icon.
 *
 * Reading shortcuts costs a noticeable moment, and only the first launch after
 * an update has anything to repair — so that one launch does it before the
 * window exists (the taskbar picks its icon when the window appears), and every
 * other launch checks later, once the app is idle.
 */
function repairTaskbarIdentity() {
  if (process.platform !== "win32" || !app.isPackaged || !APP_ICON_PATH) return;

  const marker = path.join(app.getPath("userData"), "shell-identity.json");
  const run = () => {
    try {
      const { fixed, released } = repairShortcuts({
        shell,
        dirs: shortcutDirs(app.getPath("appData")),
        exePath: process.execPath,
        iconPath: APP_ICON_PATH,
      });
      if (fixed.length + released.length > 0) {
        console.log("[identity] shortcuts fixed:", fixed, "released:", released);
      }
      fs.writeFileSync(marker, JSON.stringify({ version: app.getVersion() }));
    } catch (err) {
      console.warn("[identity]", err.message);
    }
  };

  let seen = null;
  try {
    seen = JSON.parse(fs.readFileSync(marker, "utf8")).version;
  } catch {
    /* never ran here */
  }
  if (seen === app.getVersion()) setTimeout(run, 4000);
  else run();
}

/* ── Window ───────────────────────────────────────────────────────── */

let mainWindow;

/** The one page this app consists of. */
const DEV_URL = "http://localhost:5173";
const INDEX_FILE = path.join(__dirname, "..", "dist", "index.html");

const WINDOW_STATE_FILE = () => path.join(app.getPath("userData"), "window-state.json");

/**
 * The window's size and place, fitted to the screen it opens on.
 *
 * A fixed 1240×780 with a 940×600 minimum is larger than the usable area of a
 * 1366×768 laptop at 125 % scaling (about 1093×580 once the taskbar is
 * subtracted) — the window opened taller than the screen and could not be
 * shrunk to fit. So the default is a share of the work area, the minimum never
 * exceeds it, and the last size and position are remembered — but only reused
 * while they still land on a screen that exists.
 */
function windowBounds() {
  const area = screen.getPrimaryDisplay().workArea;
  const min = { width: Math.min(820, area.width), height: Math.min(540, area.height) };
  const fallback = {
    width: Math.max(min.width, Math.min(1280, Math.round(area.width * 0.88))),
    height: Math.max(min.height, Math.min(820, Math.round(area.height * 0.9))),
  };

  let saved = null;
  try {
    saved = JSON.parse(fs.readFileSync(WINDOW_STATE_FILE(), "utf8"));
  } catch {
    /* first run, or unreadable — use the default */
  }

  if (saved && Number.isFinite(saved.width) && Number.isFinite(saved.height)) {
    const display = screen.getDisplayMatching({
      x: saved.x ?? area.x,
      y: saved.y ?? area.y,
      width: saved.width,
      height: saved.height,
    });
    const wa = display.workArea;
    const width = Math.min(Math.max(saved.width, min.width), wa.width);
    const height = Math.min(Math.max(saved.height, min.height), wa.height);
    const onScreen = Number.isFinite(saved.x) && Number.isFinite(saved.y) &&
      saved.x >= wa.x - 40 && saved.y >= wa.y - 10 &&
      saved.x + 120 <= wa.x + wa.width && saved.y + 40 <= wa.y + wa.height;
    return {
      min,
      bounds: onScreen ? { x: saved.x, y: saved.y, width, height } : { width, height },
      maximized: Boolean(saved.maximized),
    };
  }

  return { min, bounds: fallback, maximized: false };
}

function rememberWindowState(win) {
  if (!win || win.isDestroyed() || win.isMinimized()) return;
  try {
    const maximized = win.isMaximized();
    const bounds = maximized ? win.getNormalBounds() : win.getBounds();
    fs.writeFileSync(WINDOW_STATE_FILE(), JSON.stringify({ ...bounds, maximized }));
  } catch {
    /* a lost window size is not worth an error */
  }
}

function createWindow() {
  const { min, bounds, maximized } = windowBounds();

  mainWindow = new BrowserWindow({
    ...bounds,
    minWidth: min.width,
    minHeight: min.height,
    title: PRODUCT_NAME,
    backgroundColor: "#141316",
    frame: false, // the page header is the title bar (TopBar.jsx + WindowControls.jsx)
    show: false, // revealed on ready-to-show — no white flash
    autoHideMenuBar: true,
    // Pass the icon file path (multi-size .ico on Windows) so the taskbar shows
    // our icon instead of Electron's default. Only set it when we actually found
    // a file — an empty/invalid icon forces Electron's default.
    ...(APP_ICON_PATH ? { icon: APP_ICON_PATH } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false, // renderer uses window.serviceFlash (preload) only
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false, // keep progress bars smooth when minimised
    },
  });

  mainWindow.once("ready-to-show", () => {
    if (maximized) mainWindow.maximize();
    mainWindow.show();
  });

  // Remember size and place for next time — on close, and (debounced) as the
  // window is moved, so a crash or a power cut does not lose it either.
  let saveTimer = null;
  const saveSoon = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => rememberWindowState(mainWindow), 600);
  };
  mainWindow.on("resize", saveSoon);
  mainWindow.on("move", saveSoon);
  mainWindow.on("close", (event) => {
    clearTimeout(saveTimer);
    rememberWindowState(mainWindow);
    // Quitting mid-copy would leave half a setup file in Downloads that looks
    // like a whole one, or a list of programs only half installed. Ask, then
    // stop cleanly.
    if (downloads.active > 0 || installs.unfinished) {
      event.preventDefault();
      confirmQuit(mainWindow);
    }
  });

  // A window that never paints looks identical to a window that never opened.
  // Show it anyway after a moment so the failure is visible and reportable.
  const revealTimer = setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) mainWindow.show();
  }, 5000);
  mainWindow.once("closed", () => clearTimeout(revealTimer));

  if (isDev) {
    mainWindow.loadURL(DEV_URL);
  } else if (!fs.existsSync(INDEX_FILE)) {
    reportFatal("The interface is missing", new Error(`${INDEX_FILE} was not installed.`));
  } else {
    mainWindow.loadFile(INDEX_FILE);
  }

  mainWindow.webContents.on("did-fail-load", (_event, code, description, url) => {
    // -3 is ERR_ABORTED, which every cancelled sub-resource reports; only a
    // failure of the page itself is worth surfacing.
    if (code === -3) return;
    reportFatal("The interface failed to load", new Error(`${description} (${code}) — ${url}`));
  });

  // Reassert the icon after the window exists (helps the taskbar pick it up),
  // and say what a pin made from this window should show and launch.
  if (APP_ICON_PATH) mainWindow.setIcon(APP_ICON_PATH);
  if (APP_ICON_PATH && process.platform === "win32" && app.isPackaged) {
    mainWindow.setAppDetails({
      appId: APP_ID,
      appIconPath: APP_ICON_PATH,
      appIconIndex: 0,
      relaunchCommand: `"${process.execPath}"`,
      relaunchDisplayName: PRODUCT_NAME,
    });
  }

  // Keep the renderer's maximize/restore button in sync with the real state
  mainWindow.on("maximize", () =>
    mainWindow.webContents.send("window:maximized", true),
  );
  mainWindow.on("unmaximize", () =>
    mainWindow.webContents.send("window:maximized", false),
  );

  // Never let the renderer navigate away or spawn browser windows — every
  // outbound link goes through the OS default browser instead.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  // The window shows the app's own page and nothing else. A file dropped
  // anywhere outside the Library drop zone would otherwise open in its place —
  // and a page opened here would be handed the app's bridge to the main process.
  // The drop zone reads the paths and handles them itself.
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!isOurPage(url)) event.preventDefault();
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

/** What the page is written in right now: "ar" or "en". */
const interfaceLanguage = (win) =>
  win.webContents.executeJavaScript("document.documentElement.lang").catch(() => "en");

/** What closing the app would cut short right now, and what becomes of it. */
function unfinishedWork(ar) {
  const cancelled = ar
    ? "إغلاق البرنامج الآن يلغي التنزيلات التي لم تكتمل."
    : "Closing now cancels the downloads that have not finished.";
  const leftOut = ar
    ? "ما يُثبَّت الآن لن يتوقف، أما البرامج التي بعده فلن تُثبَّت."
    : "What is being installed right now is not interrupted, but the programs after it will not be installed.";

  if (!installs.unfinished) {
    return {
      message: ar ? "ما زال التنزيل جارياً" : "Downloads are still running",
      detail: cancelled,
      buttons: ar ? ["متابعة التنزيل", "إغلاق وإلغاء"] : ["Keep downloading", "Close and cancel"],
    };
  }
  return {
    message: ar ? "ما زال تثبيت البرامج جارياً" : "Programs are still being installed",
    detail: downloads.active > 0 ? `${leftOut}\n${cancelled}` : leftOut,
    buttons: ar ? ["متابعة التثبيت", "إغلاق على أي حال"] : ["Keep installing", "Close anyway"],
  };
}

let askingToQuit = false;

async function confirmQuit(win) {
  if (askingToQuit) return;
  askingToQuit = true;
  try {
    const ar = (await interfaceLanguage(win)) === "ar";
    const { response } = await dialog.showMessageBox(win, {
      type: "warning",
      title: PRODUCT_NAME,
      ...unfinishedWork(ar),
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (response !== 1) return;
    downloads.cancelAll();
    installs.stopAll();
    await Promise.all([downloads.idle(), installs.idle()]);
    if (!win.isDestroyed()) win.destroy();
  } finally {
    askingToQuit = false;
  }
}

const sendToWindow = (channel, payload) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
};

// Single instance: a second launch focuses the existing window instead of
// starting a rival copy that would fight over the library and the queues.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
}

/**
 * Gets the library ready, once per launch, before anything reads it:
 *
 *   1. finish an update that was interrupted while the library was parked
 *   2. take in whatever the setup shipped (only what is missing — the
 *      technician's own files are never overwritten)
 *   3. provision the category scaffold on a first run
 *
 * The catalog handlers wait for this, so the first list the window shows is
 * already the complete one instead of an empty library that fills in later.
 */
let libraryReady = Promise.resolve();

async function prepareLibrary() {
  try {
    library.recoverInterruptedUpdate();
    await library.absorbShippedLibrary();
    const result = library.ensureLibrary();
    if (!result.ok) console.warn("[library]", result.error);
  } catch (err) {
    console.error("[library] startup failed:", err.message);
  }
}

app.whenReady().then(() => {
  libraryReady = prepareLibrary();
  repairTaskbarIdentity();

  try {
    createWindow();
  } catch (err) {
    reportFatal("The main window could not be created", err);
    return;
  }

  // Warm the scan and start watching once the library is in place. Apps copied
  // into the folder from Explorer then show up on their own.
  libraryReady.then(() => {
    try {
      scanCatalog({ force: true });
      library.watchLibrary(() => sendToWindow("catalog:changed"));
    } catch (err) {
      console.error("[library] watch failed:", err.message);
    }
  });

  startUpdates();
  // Copies of setups that were still running when the app was last closed.
  setTimeout(() => clearLeftovers(SETUP_FOLDER), 15000);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", (event) => {
  // Quitting to make way for a setup that then could not be started.
  if (updates.refusesToQuit()) {
    event.preventDefault();
    return;
  }
  library.stopWatching();
});

/* ── Calls only our own page may make ─────────────────────────────── */

/**
 * These can close the app or have programs installed, so only our own page may
 * ask — not a frame that found its way into it, nor a page the window was sent
 * to. And not even our page says what is run: an update is what the updater has
 * verified, and a program is named by its place in the library, where the admin
 * has to have marked it (services/installs.js).
 */
function isOurPage(url) {
  if (isDev) return url.startsWith(DEV_URL);
  try {
    // As paths, not as text: the same file can be spelled differently in a URL.
    return path.normalize(fileURLToPath(url)).toLowerCase() === path.normalize(INDEX_FILE).toLowerCase();
  } catch {
    return false;
  }
}

function handleFromPage(channel, run) {
  ipcMain.handle(channel, async (event, ...args) => {
    const frame = event.senderFrame;
    const isMain = Boolean(frame) && frame === mainWindow?.webContents.mainFrame;
    if (!isMain || !isOurPage(frame.url)) {
      console.warn(`[${channel}] refused: not from our page`);
      return null;
    }
    return run(...args);
  });
}

/* ── Downloads ────────────────────────────────────────────────────── */

const downloads = new Downloads({
  copy: library.exportApp,
  folder: () => app.getPath("downloads"),
  emit: (event) => sendToWindow("downloads:progress", event),
});

/** Copies a selection into the Downloads folder: [{ appId, appName }, …]. */
ipcMain.handle("downloads:start", async (_event, apps) => downloads.start(apps));

/** Stops one download, whether it is waiting or already copying. */
ipcMain.handle("downloads:cancel", async (_event, appId, appName) =>
  downloads.cancel(appId, appName),
);

ipcMain.handle("downloads:cancel-all", async () => downloads.cancelAll());

/** Opens the Downloads folder itself. */
ipcMain.handle("downloads:open-folder", async () => {
  const error = await shell.openPath(app.getPath("downloads"));
  return { ok: !error, error };
});

/**
 * Opens Explorer with one finished download selected. It only ever selects the
 * file — what to do with it is the technician's call.
 */
ipcMain.handle("downloads:reveal", async (_event, appId) => {
  const saved = downloads.locate(appId);
  if (!saved) return { ok: false, missing: true };
  shell.showItemInFolder(saved);
  return { ok: true };
});

/* ── Direct installs ──────────────────────────────────────────────── */

const LOG_FOLDER = path.join(app.getPath("userData"), "logs");

/**
 * Where setups are copied to before they run. In its long form: %TEMP% can be
 * spelled C:\Users\SAJJAD~1\…, and Windows reports running programs the long way.
 */
const SETUP_FOLDER = (() => {
  const folder = path.join(app.getPath("temp"), "sajad-tech-setup");
  try {
    fs.mkdirSync(folder, { recursive: true });
    return fs.realpathSync.native(folder);
  } catch {
    return folder;
  }
})();

let awakeId = null;
const installLog = createLog(LOG_FOLDER, "installs");

const installs = new Installs({
  find: getOfflineApp,
  copy: library.copyForSetup,
  recognise: recogniseSetup,
  hosts: createSetupHosts(),
  folder: SETUP_FOLDER,
  emit: (event, data) => {
    if (event === "state") showOnTaskbar(data);
    sendToWindow(`installs:${event}`, data);
  },
  awake: (on) => {
    if (on) awakeId = powerSaveBlocker.start("prevent-app-suspension");
    else powerSaveBlocker.stop(awakeId);
  },
  log: (text) => installLog.info(text),
});

let calledForHelp = false;

/** For whoever works in another window meanwhile: how far it is, on the taskbar. */
function showOnTaskbar({ active, items }) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const needsSomebody = items.some(({ stage }) => stage === "attention");
  const over = items.filter((item) => item.over).length;
  mainWindow.setProgressBar(active ? Math.max(0.02, over / items.length) : -1, { mode: needsSomebody ? "paused" : "normal" });

  if (needsSomebody && !calledForHelp && !mainWindow.isFocused()) {
    mainWindow.flashFrame(true);
    mainWindow.once("focus", () => mainWindow?.flashFrame(false));
  }
  calledForHelp = needsSomebody;
}

handleFromPage("installs:get", () => installs.state());
handleFromPage("installs:start", (ids) => installs.start(ids));
handleFromPage("installs:retry", (ids, options) => installs.retry(ids, { byHand: options?.byHand === true }));
handleFromPage("installs:skip", (id) => installs.skip(id));
handleFromPage("installs:stop", () => installs.stopAll());
handleFromPage("installs:release", (id) => installs.release(id));
handleFromPage("installs:show", (id) => installs.show(id));
handleFromPage("installs:clear", () => installs.clear());

/* ── IPC: catalog ─────────────────────────────────────────────────── */

/** Strips absolute paths — the renderer never needs them. */
const toClientApp = (entry) => ({
  id: entry.id,
  name: entry.name,
  nameAr: entry.nameAr,
  desc: entry.desc,
  descAr: entry.descAr,
  version: entry.version,
  kind: entry.kind,
  group: entry.group,
  canInstall: entry.canInstall,
  directInstall: entry.directInstall,
  size: entry.size,
  categoryId: entry.categoryId,
  categoryIds: entry.categoryIds,
  managed: entry.managed,
  addedAt: entry.addedAt,
  removable: entry.folderApp === true,
  offline: true,
});

const toClientCategory = (category) => ({
  id: category.id,
  name: category.name,
  nameAr: category.nameAr,
  desc: category.desc,
  descAr: category.descAr,
  icon: category.icon,
  color: category.color,
  apps: category.apps.map(toClientApp),
});

/**
 * The catalog scanned from the software folder.
 *
 * `categories` is what the UI lists; `allCategories` keeps the empty shelves as
 * well, because those are exactly the ones the Add Application form must offer.
 */
ipcMain.handle("catalog:get", async (_event, { force = false } = {}) => {
  await libraryReady;
  try {
    const catalog = scanCatalog({ force });
    return {
      ok: catalog.ok,
      root: catalog.root,
      // A read-only library still lists and installs; only the Add form has to
      // know, so it can say so instead of failing on the last click.
      writable: library.isWritable(),
      error: catalog.error || null,
      appCount: catalog.appCount,
      scannedAt: catalog.scannedAt,
      // Folders that look like an app but hold nothing runnable. Reported so a
      // technician is never left wondering why a folder they copied in is not
      // in the list.
      skipped: (catalog.skipped || []).map((entry) => ({
        name: entry.name,
        folder: path.basename(entry.dir),
        reason: entry.reason,
      })),
      categories: catalog.categories.map(toClientCategory),
      allCategories: catalog.allCategories.map((category) => ({
        id: category.id,
        name: category.name,
        nameAr: category.nameAr,
        icon: category.icon,
        color: category.color,
        count: category.apps.length,
      })),
    };
  } catch (err) {
    console.error("[catalog:get]", err.message);
    return { ok: false, writable: false, error: err.message, categories: [], allCategories: [], appCount: 0 };
  }
});

/**
 * Extracts the real program icon for one app (lazy, cached — see fileIcons).
 *
 * Only installers are worth asking the Shell about: an .exe or .msi carries the
 * product's own icon, which is what makes the list read like a software shelf.
 * Archives and scripts do not — Windows hands back the icon of whatever is
 * registered for .rar or .cmd, so every archive would look identical. Those
 * return null and the UI draws a lettered tile from the app's name instead,
 * which at least tells them apart. An icon the admin chose always wins.
 */
ipcMain.handle("catalog:get-icon", async (_event, appId) => {
  try {
    const entry = getOfflineApp(appId);
    if (!entry) return null;
    if (entry.iconFile) return await getFileIconDataUrl(entry.payload, entry.iconFile);
    if (entry.kind !== "install") return null;
    return await getFileIconDataUrl(entry.payload, null);
  } catch {
    return null;
  }
});

/** Opens the software folder itself, so the technician can add to it. */
ipcMain.handle("catalog:open-folder", async () => {
  const root = library.ensureRoot();
  if (!root) return { ok: false, error: "No software folder found." };
  await shell.openPath(root);
  return { ok: true, path: root };
});

/** Shows one app's folder in Explorer. */
ipcMain.handle("catalog:reveal-app", async (_event, appId) => {
  const entry = getOfflineApp(appId);
  if (!entry) return { ok: false, error: "That app is no longer in the library." };
  shell.showItemInFolder(entry.payload);
  return { ok: true };
});

/* ── IPC: library (writing) ───────────────────────────────────────── */

ipcMain.handle("library:status", async () => {
  await libraryReady;
  const root = library.ensureRoot();
  const catalog = scanCatalog();
  return {
    ok: Boolean(root),
    root,
    writable: library.isWritable(),
    appCount: catalog.appCount,
    categoryCount: catalog.allCategories.length,
  };
});

ipcMain.handle("library:categories", async () => library.listCategories());

/** Windows' own multi-select file dialog. */
ipcMain.handle("library:pick-files", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Choose files to add to the library",
    properties: ["openFile", "multiSelections", "dontAddToRecent"],
    // Anything at all can live in the library, so "All files" is the default
    // filter; the installer list is only a convenience for narrowing down.
    filters: [
      { name: "All files", extensions: ["*"] },
      {
        name: "Installers & archives",
        extensions: ["exe", "msi", "msix", "msixbundle", "appx", "appxbundle", "zip", "rar", "7z", "iso", "cmd", "bat", "ps1", "reg"],
      },
    ],
  });
  return result.canceled ? [] : result.filePaths;
});

/** For apps that are a whole folder (installer + data + docs). */
ipcMain.handle("library:pick-folder", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Choose an app folder to add",
    properties: ["openDirectory", "dontAddToRecent"],
  });
  return result.canceled ? [] : result.filePaths;
});

/**
 * Picks an icon and returns it as a data URL alongside its path.
 *
 * The renderer cannot preview a `file://` image — the CSP forbids it, and
 * rightly so — so the preview is produced here. It is downscaled to tile size
 * first: a 4 MB photo would otherwise cross the IPC boundary in full.
 */
ipcMain.handle("library:pick-icon", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Choose an icon",
    properties: ["openFile", "dontAddToRecent"],
    filters: [{ name: "Images", extensions: ["png", "ico", "jpg", "jpeg", "webp", "bmp"] }],
  });
  const filePath = result.canceled ? null : result.filePaths[0] || null;
  if (!filePath) return null;

  let dataUrl = null;
  try {
    const image = nativeImage.createFromPath(filePath);
    if (!image.isEmpty()) {
      const sized = image.getSize().width > 128
        ? image.resize({ width: 128, height: 128, quality: "good" })
        : image;
      dataUrl = sized.toDataURL();
    }
  } catch {
    /* unreadable image — the path still works, only the preview is missing */
  }
  return { path: filePath, dataUrl };
});

/**
 * Returns a preview of what the user just dropped or picked, so the form can
 * pre-fill the name and show the size without the renderer touching the disk.
 */
ipcMain.handle("library:inspect", async (_event, paths) => library.inspect(paths));

let addToken = null;

/**
 * Copies an app into the library and writes its `_app.json`.
 * Progress is pushed on 'library:progress' because a multi-gigabyte folder
 * takes long enough that a silent await would look like a freeze.
 */
ipcMain.handle("library:add", async (_event, payload = {}) => {
  if (addToken) return { ok: false, error: "Another app is still being added." };

  const token = new CancellationToken();
  addToken = token;

  try {
    return await library.withoutWatching(() =>
      library.addApp(payload, (progress) => sendToWindow("library:progress", progress), token),
    );
  } catch (err) {
    if (err.code === "CANCELLED") {
      sendToWindow("library:progress", { stage: "cancelled", percent: 0, message: "Cancelled" });
      return { ok: false, cancelled: true };
    }
    console.error("[library:add]", err.message);
    sendToWindow("library:progress", { stage: "error", percent: 0, message: err.message });
    return { ok: false, error: err.message };
  } finally {
    addToken = null;
    sendToWindow("catalog:changed");
  }
});

/**
 * Copies SEVERAL apps in, one app per dropped item.
 *
 * Same token and same progress channel as `library:add` — to the renderer this
 * is one long job with a per-item message, which is what the footer bar already
 * knows how to show.
 */
ipcMain.handle("library:add-many", async (_event, payload = {}) => {
  if (addToken) return { ok: false, error: "Another import is still running." };

  const token = new CancellationToken();
  addToken = token;

  try {
    return await library.withoutWatching(() =>
      library.addApps(payload, (progress) => sendToWindow("library:progress", progress), token),
    );
  } catch (err) {
    if (err.code === "CANCELLED") {
      sendToWindow("library:progress", { stage: "cancelled", percent: 0, message: "Cancelled" });
      return { ok: false, cancelled: true, ...(err.partial || {}) };
    }
    console.error("[library:add-many]", err.message);
    sendToWindow("library:progress", { stage: "error", percent: 0, message: err.message });
    return { ok: false, error: err.message };
  } finally {
    addToken = null;
    sendToWindow("catalog:changed");
  }
});

ipcMain.handle("library:cancel-add", async () => {
  if (!addToken) return { ok: false, error: "Nothing is being added." };
  addToken.cancel();
  return { ok: true };
});

ipcMain.handle("library:create-category", async (_event, meta = {}) => {
  const result = await library.withoutWatching(() => library.createCategory(meta));
  if (result.ok) sendToWindow("catalog:changed");
  return result;
});

/** Has the app install these programs itself, or saves them to Downloads again. */
handleFromPage("library:set-direct-install", async (ids, on) => {
  // Nothing has to be told: the page asks for the list again when this is done,
  // and only it can change this.
  return library.withoutWatching(() => library.setDirectInstall(ids, on === true));
});
handleFromPage("library:who-installs", (id) => library.whoInstallsApp(id));

ipcMain.handle("library:remove-app", async (_event, appId) => {
  const result = await library.withoutWatching(() => library.removeApp(appId));
  if (result.ok) sendToWindow("catalog:changed");
  return result;
});

/* ── Updates of the app itself ────────────────────────────────────── */

const updateFeed = app.isPackaged ? readFeed(process.resourcesPath) : null;

const updates = new Updates({
  version: app.getVersion(),
  config: updateConfig,
  load: () => require("electron-updater"),
  emit: (state) => sendToWindow("updates:state", state),
  log: createLog(LOG_FOLDER, "updates"),
  file: path.join(app.getPath("userData"), "updates.json"),
  busy: () => {
    if (installs.unfinished) return "installs";
    if (downloads.active > 0) return "downloads";
    return addToken ? "library" : null;
  },
  isOnline: () => net.isOnline(),
  beforeInstall: prepareToUpdate,
  cacheDir: updateFeed?.updaterCacheDirName && process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, updateFeed.updaterCacheDirName)
    : null,
});

/** Where updates do not apply, says why; everywhere else, starts looking. */
async function startUpdates() {
  let off = null;
  if (!app.isPackaged) off = "dev";
  else if (!updateFeed) off = "unconfigured";
  else if (!(await isInstalledCopy({ exePath: process.execPath, guid: INSTALL_GUID }))) off = "portable";
  updates.start({ off });
}

/** Saves what is only in memory, and says that the app will come back. */
async function prepareToUpdate({ version }) {
  // The helper is this program too, and the setup cannot replace what is running.
  await installs.letGo();
  if (!mainWindow || mainWindow.isDestroyed()) return;
  rememberWindowState(mainWindow);
  mainWindow.webContents.session.flushStorageData();

  if (!Notification.isSupported()) return;
  const ar = (await interfaceLanguage(mainWindow)) === "ar";
  new Notification({
    title: ar ? `جارٍ تثبيت الإصدار ${version}` : `Installing version ${version}`,
    body: ar ? "سيُفتح البرنامج من جديد وحده بعد لحظات." : "The app opens again by itself in a moment.",
    silent: true,
    ...(APP_ICON_PATH ? { icon: APP_ICON_PATH } : {}),
  }).show();
}

handleFromPage("updates:get", () => updates.state);
handleFromPage("updates:check", () => updates.check());
handleFromPage("updates:download", () => updates.download());
handleFromPage("updates:cancel", () => updates.cancel());
handleFromPage("updates:install", () => updates.install());
handleFromPage("updates:later", () => updates.later());

/* ── IPC: window & system ─────────────────────────────────────────── */

ipcMain.handle("usb:get-status", async () => {
  const catalog = scanCatalog();
  return {
    connected: catalog.ok,
    driveId: "SF-2026-PRO",
    label: `${PRODUCT_NAME} USB`,
    root: catalog.root,
    appCount: catalog.appCount,
  };
});

ipcMain.handle("window:minimize", () => {
  mainWindow?.minimize();
});

ipcMain.handle("window:maximize-toggle", () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
    return false;
  }
  mainWindow.maximize();
  return true;
});

ipcMain.handle("window:close", () => {
  mainWindow?.close();
});

ipcMain.handle("window:is-maximized", () => Boolean(mainWindow?.isMaximized()));

/** Shows a native OS notification (used when downloads and installs finish). */
ipcMain.handle("app:notify", async (_event, { title, body } = {}) => {
  if (!Notification.isSupported())
    return { ok: false, error: "Notifications not supported" };
  const notification = new Notification({
    title: title || PRODUCT_NAME,
    body: body || "",
    ...(APP_ICON_PATH ? { icon: APP_ICON_PATH } : {}),
  });
  // Clicking it comes back to the finished list.
  notification.on("click", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  notification.show();
  return { ok: true };
});

/** Returns full hardware/OS info gathered via PowerShell CIM queries. */
ipcMain.handle("system:get-info", async () => {
  try {
    return { ok: true, data: await getSystemInfo() };
  } catch (err) {
    console.error("[system:get-info]", err.message);
    return { ok: false, error: err.message };
  }
});

// Opens a contact/reference link (website, map, email, phone) in the OS default
// app. Used only by the About page — never for software downloads.
//
// `tel:` is on the list because the support card is the point of that page: on
// a Windows tablet or a machine with Phone Link or Skype installed the number
// dials, and everywhere else the OS simply declines. Blocking the scheme, as
// this used to, made the phone rows look clickable and do nothing at all.
ipcMain.handle("shell:open-external", async (_event, url) => {
  const target = String(url);
  if (!/^(https?|mailto|tel):/i.test(target)) return { ok: false, error: "Blocked" };
  try {
    await shell.openExternal(target);
    return { ok: true };
  } catch (err) {
    // No handler registered for tel:/mailto: — not an error worth a dialog.
    return { ok: false, error: err.message };
  }
});
