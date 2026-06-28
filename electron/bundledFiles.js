const fs   = require('fs');
const path = require('path');

/**
 * Bundled files — apps whose payload ships as a compressed archive in the
 * `software/` folder that travels on the USB drive next to the app, instead of
 * being downloaded from the internet.
 *
 * Used for:
 *   • Activation tools — the raw .cmd/.ps1 scripts get deleted by Windows
 *     Defender on download, so they ship as .rar archives instead.
 *   • Large offline installers (Office, Driver Booster portable) that are too
 *     big to download every time and are carried on the USB.
 *
 * These archives are intentionally NOT packed into the installer (they'd make
 * it many GB). They live in `software/` beside the executable on the USB. When
 * a card is clicked the archive is revealed in Explorer so the user can extract
 * and run it (Defender doesn't scan archive contents on copy).
 *
 * appId → exact filename in the software/ folder.
 */
const BUNDLED_FILES = {
  'activate-windows': 'Microsoft Activation Scripts 1.4.rar',
  'activate-office':  'Microsoft Office 2019 Pro Plus v2103 Build 13901.20462.rar',
  'activate-idm':     'IDM.rar',
  'driver-booster':   'Driver Booster Portable.rar',
};

/**
 * Candidate locations for the software/ folder, most-specific first:
 *   1. next to the executable (portable / USB layout)
 *   2. packaged resources
 *   3. project root (dev)
 */
function softwareDirs() {
  const dirs = [];
  try { dirs.push(path.join(path.dirname(process.execPath), 'software')); } catch {}
  if (process.resourcesPath) dirs.push(path.join(process.resourcesPath, 'software'));
  dirs.push(path.join(__dirname, '..', 'software'));
  return dirs;
}

/** Returns the bundled archive filename for appId, or null. */
function getBundledFile(appId) {
  return BUNDLED_FILES[appId] ?? null;
}

/** Returns true when appId is served from the software/ folder. */
function hasBundledFile(appId) {
  return Object.prototype.hasOwnProperty.call(BUNDLED_FILES, appId);
}

/**
 * Resolves the absolute path of a bundled archive by searching the candidate
 * software/ folders. Returns null if the app isn't bundled or the file is
 * missing (e.g. the USB software folder wasn't shipped).
 * @param {string} appId
 * @returns {string|null}
 */
function resolveBundledPath(appId) {
  const name = getBundledFile(appId);
  if (!name) return null;
  for (const dir of softwareDirs()) {
    const full = path.join(dir, name);
    try { if (fs.existsSync(full)) return full; } catch {}
  }
  return null;
}

module.exports = { BUNDLED_FILES, getBundledFile, hasBundledFile, resolveBundledPath, softwareDirs };
