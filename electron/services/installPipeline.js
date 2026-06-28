const path = require('path');
const fs   = require('fs');

const { fetchManifest, extractDownloadInfo } = require('./scoopFetcher');
const { downloadFile }                       = require('./downloader');
const { verifyHash }                         = require('./hashVerifier');
const { runSilentInstall }                   = require('./silentInstaller');
const { getManifestUrl }                     = require('../appManifestMap');
const { getLocalManifest, hasLocalManifest } = require('../localManifests');

// Map the host CPU architecture to Scoop manifest arch keys so downloads
// pick the right installer on 64-bit, 32-bit and ARM Windows alike.
const HOST_ARCH =
  process.arch === 'ia32' ? '32bit' : process.arch === 'arm64' ? 'arm64' : '64bit';

const STAGE = Object.freeze({
  FETCHING:    'fetching_manifest',
  DOWNLOADING: 'downloading',
  VERIFYING:   'verifying',
  INSTALLING:  'installing',
  DONE:        'done',
  CANCELLED:   'cancelled',
  ERROR:       'error',
});

/**
 * Full download → verify → install pipeline for a single app.
 *
 * Source priority:
 *   1. localManifests.js  — direct URL, no GitHub fetch needed
 *   2. Scoop manifest     — fetched from GitHub raw with retry
 *
 * @param {string}            appId
 * @param {string}            appName     Display name forwarded in progress events
 * @param {function}          onProgress  ({ appId, appName, stage, percent, message }) => void
 * @param {CancellationToken} [token]
 * @param {{ downloadsDir?: string }} [options]
 * @returns {Promise<{ success: boolean, version: string, rebootRequired?: boolean, downloaded?: boolean, filePath?: string }>}
 */
async function installApp(appId, appName, onProgress, token, options = {}) {
  const emit = (stage, percent, message, extra) =>
    onProgress?.({ appId, appName, stage, percent, message, ...extra });

  // ── Stage 1: Resolve download info ────────────────────────────────
  token?.throwIfCancelled();
  emit(STAGE.FETCHING, 0, 'Resolving download info…');

  let info;

  if (hasLocalManifest(appId)) {
    // Local manifest — no network call required for metadata
    info = getLocalManifest(appId);
    emit(STAGE.FETCHING, 100, `Using direct download (v${info.version})`);

  } else {
    // Scoop manifest — fetch JSON from GitHub
    const manifestUrl = getManifestUrl(appId);
    if (!manifestUrl) throw new Error(`No download source configured for "${appId}".`);

    try {
      const manifest = await fetchManifest(manifestUrl);
      token?.throwIfCancelled();
      info = extractDownloadInfo(manifest, HOST_ARCH);
    } catch (err) {
      if (err.code === 'CANCELLED') throw err;
      throw new Error(`Manifest fetch failed: ${err.message}`);
    }
    emit(STAGE.FETCHING, 100, `Found v${info.version}`);
  }

  // ── Stage 2: Download ─────────────────────────────────────────────
  token?.throwIfCancelled();

  let filename;
  try {
    filename = decodeURIComponent(path.basename(new URL(info.url).pathname));
  } catch {
    filename = `${appId}-setup.exe`;
  }
  if (!filename || filename === '/' || filename.length < 3) filename = `${appId}-setup.exe`;

  // Archives/portables can't be silently installed — running them would fail
  // with "spawn UNKNOWN". Hand them to the user (reveal in Downloads) instead.
  const isArchive = /\.(zip|7z|rar|tar|gz|tgz|xz|msix|msixbundle|appx)$/i.test(filename);
  const downloadOnly = info.download === true || isArchive;

  // Installers from extensionless URLs (…/installer, …/download, /file/mb-windows)
  // need a runnable extension so Windows can execute them after download.
  if (!downloadOnly && !/\.(exe|msi|bat|cmd)$/i.test(filename)) filename += '.exe';

  emit(STAGE.DOWNLOADING, 0, `Downloading ${filename}…`, { pausable: true });

  let installerPath = null;
  try {
    installerPath = await downloadFile(
      info.url,
      filename,
      (percent, received, total) =>
        emit(STAGE.DOWNLOADING, percent, `${formatBytes(received)} / ${formatBytes(total)}`, { pausable: true }),
      token,
      3,
      options.pauseController
    );
  } catch (err) {
    if (err.code === 'CANCELLED') throw err;
    throw new Error(`Download failed: ${err.message}`);
  }

  // ── Download-only (archives, scripts, portables) ──────────────────
  // These can't be silently installed — hand the file to the user instead:
  // move it into Downloads and let the UI reveal it in Explorer.
  if (downloadOnly) {
    token?.throwIfCancelled();
    let finalPath = installerPath;
    if (options.downloadsDir) {
      finalPath = path.join(options.downloadsDir, filename);
      try {
        await fs.promises.rename(installerPath, finalPath);
      } catch {
        // Cross-volume move — fall back to copy + delete
        await fs.promises.copyFile(installerPath, finalPath);
        fs.unlink(installerPath, () => {});
      }
    }
    emit(STAGE.DONE, 100, 'Saved to Downloads');
    return { success: true, version: info.version, downloaded: true, filePath: finalPath };
  }

  try {
    // ── Stage 3: Verify hash ────────────────────────────────────────
    token?.throwIfCancelled();
    emit(STAGE.VERIFYING, 0, 'Verifying integrity…');

    let hashResult;
    try {
      hashResult = await verifyHash(installerPath, info.hash);
    } catch {
      hashResult = { ok: true, skipped: true };
    }

    if (hashResult.skipped) {
      emit(STAGE.VERIFYING, 100, 'Integrity check skipped');
    } else if (!hashResult.ok) {
      throw new Error(
        `Integrity check failed — file may be corrupted.\n` +
        `Expected: ${hashResult.expected}\nActual: ${hashResult.actual}`
      );
    } else {
      emit(STAGE.VERIFYING, 100, `${hashResult.algorithm.toUpperCase()} verified ✓`);
    }

    // ── Stage 4: Silent install ─────────────────────────────────────
    token?.throwIfCancelled();
    emit(STAGE.INSTALLING, 0, 'Installing silently…');
    const result = await runSilentInstall(installerPath, info.args);

    const doneMsg = result.rebootRequired ? 'Installed — restart required' : 'Installation complete';
    emit(STAGE.DONE, 100, doneMsg);
    return { success: true, version: info.version, rebootRequired: result.rebootRequired };

  } finally {
    if (installerPath) fs.unlink(installerPath, () => {});
  }
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '…';
  if (bytes < 1024)         return `${bytes} B`;
  if (bytes < 1048576)      return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

module.exports = { installApp, STAGE };
