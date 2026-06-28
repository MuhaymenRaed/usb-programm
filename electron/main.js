const {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  Notification,
} = require("electron");
const path = require("path");
const fs = require("fs");
const { execFile, execFileSync } = require("child_process");

// App icon (amber bolt) used for the window, taskbar and Alt-Tab.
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
//     resources (see extraResources in package.json) and loaded from
//     resourcesPath; falls back to ./public in dev.
function resolveIconPath() {
  const dirs = app.isPackaged
    ? [process.resourcesPath, path.join(__dirname, "..", "public")]
    : [path.join(__dirname, "..", "public")];
  // Prefer the multi-size .ico on Windows; PNG elsewhere (macOS/Linux).
  const names =
    process.platform === "win32"
      ? ["icon.ico", "icon.png"]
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

const { installApp } = require("./services/installPipeline");
const {
  installViaWinget,
  isWingetAvailable,
} = require("./services/wingetInstaller");
const { hasScoopManifest } = require("./appManifestMap");
const { hasLocalManifest, getLocalManifest } = require("./localManifests");
const { hasWingetId, getWingetId } = require("./wingetMap");
const { hasBundledFile, resolveBundledPath } = require("./bundledFiles");
const { CancellationToken } = require("./services/cancellationToken");
const { PauseController } = require("./services/pauseController");
const { getSystemInfo } = require("./services/systemInfo");

// One token / pause controller per active install; keyed by appId
const activeTokens = new Map();
const activePauses = new Map();

// Whether winget is usable on this machine — probed once at startup.
let wingetReady = false;

const isDev = process.env.NODE_ENV === "development";

// Set AUMI before the app is ready — Windows locks taskbar identity at that point.
// The exe manifest (requireAdministrator) ensures only one process ever runs,
// so there is no elevation-relaunch path to break the taskbar association.
if (process.platform === "win32") {
  app.setAppUserModelId("iq.sajjadtech.serviceflash");
}

/* ── Window ───────────────────────────────────────────────────────── */

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 740,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: "#0C0C14",
    frame: false, // custom themed title bar (see TitleBar.jsx)
    // Pass the icon file path (multi-size .ico on Windows) so the taskbar shows
    // our icon instead of Electron's default. Only set it when we actually found
    // a file — an empty/invalid icon forces Electron's default.
    ...(APP_ICON_PATH ? { icon: APP_ICON_PATH } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false, // renderer uses window.serviceFlash (preload) only
      sandbox: false,
    },
  });

  if (isDev) {
    mainWindow.loadURL("http://localhost:5173");
  } else {
    mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }

  // Reassert the icon after the window exists (helps the taskbar pick it up).
  if (APP_ICON_PATH) mainWindow.setIcon(APP_ICON_PATH);

  // Keep the renderer's maximize/restore button in sync with the real state
  mainWindow.on("maximize", () =>
    mainWindow.webContents.send("window:maximized", true),
  );
  mainWindow.on("unmaximize", () =>
    mainWindow.webContents.send("window:maximized", false),
  );

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  // Probe winget once; the install handler routes through it when available.
  wingetReady = await isWingetAvailable();

  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

/* ── IPC handlers ─────────────────────────────────────────────────── */

ipcMain.handle("usb:get-status", async () => {
  return {
    connected: true,
    driveId: "SF-2026-PRO",
    label: "Service Flash USB 2026",
  };
});

/* ── Custom title-bar window controls ─────────────────────────────── */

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

/** Shows a native OS notification (used for download/install status). */
ipcMain.handle("app:notify", async (_event, { title, body } = {}) => {
  if (!Notification.isSupported())
    return { ok: false, error: "Notifications not supported" };
  new Notification({
    title: title || "Service Flash",
    body: body || "",
  }).show();
  return { ok: true };
});

/**
 * Applies (or reverts) a safe, fully-reversible SSD/NVMe latency tweak:
 * sets "AHCI Link Power Management — HIPM/DIPM" on the active power scheme
 * to Active (0) for maximum performance, or back to its low-power default (1).
 * Edits only the current user's active scheme — no driver changes, no reboot.
 */
const PWR_SUB_DISK = "0012ee47-9041-4b5d-9b77-535fba8b1442";
const PWR_AHCI_LPM = "dab60367-53fe-4fbc-825e-521d069d2456";

function runPowercfg(args) {
  return new Promise((resolve, reject) => {
    execFile(
      "powercfg",
      args,
      { windowsHide: true },
      (err, _stdout, stderr) => {
        if (err) return reject(new Error((stderr || err.message).trim()));
        resolve();
      },
    );
  });
}

ipcMain.handle("system:set-nvme-opt", async (_event, enabled) => {
  if (process.platform !== "win32") {
    return { ok: false, error: "Only available on Windows" };
  }
  const value = enabled ? "0" : "1"; // 0 = Active (performance), 1 = Low power
  try {
    await runPowercfg([
      "/setacvalueindex",
      "SCHEME_CURRENT",
      PWR_SUB_DISK,
      PWR_AHCI_LPM,
      value,
    ]);
    await runPowercfg([
      "/setdcvalueindex",
      "SCHEME_CURRENT",
      PWR_SUB_DISK,
      PWR_AHCI_LPM,
      value,
    ]);
    await runPowercfg(["/setactive", "SCHEME_CURRENT"]);
    return { ok: true, applied: enabled };
  } catch (err) {
    console.error("[nvme-opt]", err.message);
    return { ok: false, error: err.message };
  }
});

/**
 * Downloads every app in-app via its Scoop/local manifest:
 *   • installers (.exe/.msi) → download → verify → silent install
 *   • archives/scripts        → download → reveal in the Downloads folder
 * Nothing ever opens a browser tab and nothing depends on a USB drive.
 * Progress events are pushed to the requesting window via 'install:progress'.
 * A CancellationToken is stored so app:cancel-install can abort mid-flight.
 */
ipcMain.handle("app:download-install", async (event, appId, appName) => {
  const sender = event.sender;

  // Prevent duplicate simultaneous installs of the same app
  if (activeTokens.has(appId)) {
    return {
      ok: false,
      error: `${appName || appId} is already being installed.`,
    };
  }

  const emit = (data) => {
    if (!sender.isDestroyed()) sender.send("install:progress", data);
  };

  // ── Bundled archives (ship in the USB software/ folder) ─────────────
  // Activation kits + large offline installers (Office, Driver Booster).
  // Reveal the .rar in Explorer so the user can extract & run it — no copy
  // of multi-GB files, no internet, no Defender deleting raw scripts.
  if (hasBundledFile(appId)) {
    emit({ appId, appName, stage: "fetching_manifest", percent: 30, message: "Locating file…" });
    const filePath = resolveBundledPath(appId);
    if (!filePath) {
      emit({
        appId, appName, stage: "error", percent: 0,
        message: "File not found in the software folder on this drive.",
      });
      return { ok: false, source: "bundled", error: "missing" };
    }
    shell.showItemInFolder(filePath);
    emit({ appId, appName, stage: "done", percent: 100, message: "Opened — extract the archive to run" });
    return { ok: true, source: "bundled", downloaded: true, filePath };
  }

  // Download-only scripts/archives (debloater, NirSoft zip) must NOT go
  // through winget — they are handed to the user.
  const localManifest = getLocalManifest(appId);
  const isDownloadOnly = localManifest?.download === true;
  const canWinget = wingetReady && hasWingetId(appId) && !isDownloadOnly;
  const canDirect = hasLocalManifest(appId) || hasScoopManifest(appId);

  if (!canWinget && !canDirect) {
    emit({
      appId,
      appName,
      stage: "error",
      percent: 0,
      message: `No download source configured for "${appName || appId}".`,
    });
    return { ok: false, source: "none" };
  }

  const token = new CancellationToken();
  activeTokens.set(appId, token);

  try {
    // Primary engine: winget (resolves URL, verifies hash, silent + elevated).
    if (canWinget) {
      try {
        const result = await installViaWinget(
          getWingetId(appId),
          appId,
          appName,
          emit,
          token,
        );
        return { ok: true, source: "winget", ...result };
      } catch (err) {
        if (err.code === "CANCELLED") throw err;
        if (!canDirect) throw err;
        // winget hiccup → fall back to the direct/Scoop pipeline below.
        console.warn(
          `[winget] "${appId}" failed, falling back to direct: ${err.message}`,
        );
        emit({
          appId,
          appName,
          stage: "fetching_manifest",
          percent: 5,
          message: "Trying direct source…",
        });
      }
    }

    const pause = new PauseController();
    activePauses.set(appId, pause);
    const result = await installApp(appId, appName, emit, token, {
      downloadsDir: app.getPath("downloads"),
      pauseController: pause,
    });
    // Archives/scripts are downloaded, not installed — reveal them for the user
    if (result.downloaded && result.filePath)
      shell.showItemInFolder(result.filePath);
    return {
      ok: true,
      source: hasScoopManifest(appId) ? "scoop" : "local",
      ...result,
    };
  } catch (err) {
    if (err.code === "CANCELLED") {
      emit({
        appId,
        appName,
        stage: "cancelled",
        percent: 0,
        message: "Cancelled",
      });
      return { ok: false, cancelled: true };
    }
    console.error(`[download-install] "${appId}":`, err.message);
    emit({ appId, appName, stage: "error", percent: 0, message: err.message });
    return { ok: false, error: err.message };
  } finally {
    activeTokens.delete(appId);
    activePauses.delete(appId);
  }
});

/** Cancels an in-progress install. */
ipcMain.handle("app:cancel-install", async (_event, appId) => {
  const token = activeTokens.get(appId);
  if (!token) return { ok: false, error: "No active install to cancel." };
  token.cancel();
  return { ok: true };
});

/** Pauses an in-progress direct download (winget installs aren't pausable). */
ipcMain.handle("app:pause-install", async (_event, appId) => {
  const pause = activePauses.get(appId);
  if (!pause) return { ok: false, error: "This install cannot be paused." };
  pause.pause();
  return { ok: true };
});

/** Resumes a paused direct download. */
ipcMain.handle("app:resume-install", async (_event, appId) => {
  const pause = activePauses.get(appId);
  if (!pause) return { ok: false, error: "No paused install to resume." };
  pause.resume();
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

// Opens a contact/reference link (website, map, email) in the OS default app.
// Used only by the About page — never for software downloads.
ipcMain.handle("shell:open-external", async (event, url) => {
  await shell.openExternal(url);
  return { ok: true };
});
