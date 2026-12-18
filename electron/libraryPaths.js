const fs = require('fs');
const path = require('path');

const PROJECT_DIR = path.join(__dirname, '..', 'software');

/**
 * True when Electron is running this project from source (`npm run dev`) rather
 * than from a packaged build.
 *
 * `process.defaultApp` is set by Electron when it was launched with a path
 * argument instead of being packaged; the execPath test is a fallback for
 * launchers that clear it.
 */
function isDevelopment() {
  return Boolean(process.defaultApp) || /node_modules[\/]electron[\/]/i.test(process.execPath);
}

/**
 * Where the software library can live, most-specific first.
 *
 *   1. next to the executable — both the portable/USB layout and the
 *      `$INSTDIR\software` folder the NSIS installer creates and fills
 *   2. packaged resources — a library shipped inside the installer
 *   3. the user's own AppData — the last resort that is writable on every
 *      account, so an install under Program Files (where a standard user
 *      cannot write next to the exe) still ends up with a working library
 *      instead of silently having nowhere to put one
 *   4. the project root — development
 *
 * In development that order is wrong and actively harmful: Electron runs from
 * `node_modules/electron/dist`, so "next to the executable" would create the
 * library inside node_modules — invisible to the developer, wiped by the next
 * `npm install`, and the reason a folder added to `software/` at the project
 * root would appear to be ignored. So development gets the project folder and
 * nothing else.
 */
function softwareDirs() {
  // An explicit override wins everywhere. The test suite uses it so it drives
  // this exact resolution code rather than a stand-in, and it doubles as the
  // escape hatch for pointing a build at a library that lives somewhere else.
  const override = process.env.SF_LIBRARY_DIR;
  if (override) return [path.resolve(override)];

  if (isDevelopment()) return [PROJECT_DIR];

  const dirs = [];
  try {
    dirs.push(path.join(path.dirname(process.execPath), 'software'));
  } catch {
    /* execPath is always set in Electron; belt and braces */
  }
  if (process.resourcesPath) dirs.push(path.join(process.resourcesPath, 'software'));

  const appData = process.env.LOCALAPPDATA || process.env.APPDATA;
  if (appData) dirs.push(path.join(appData, 'Service Flash USB', 'software'));

  dirs.push(PROJECT_DIR);
  return dirs;
}

/** Can this process actually create files here? */
function canWrite(dir) {
  const probe = path.join(dir, `.sf-write-${process.pid}`);
  try {
    fs.writeFileSync(probe, '');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function isDir(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function hasContent(dir) {
  try {
    return fs.readdirSync(dir).length > 0;
  } catch {
    return false;
  }
}

let resolved;

/**
 * THE library root — one decision, shared by the reader and the writer.
 *
 * This has to be a single function. It used to be two: the scanner took the
 * first candidate that *existed* while the writer took the first that was
 * *writable*. Whenever those differed — most obviously a per-machine install
 * where setup created `$INSTDIR\software` that a standard user cannot write to
 * — the writer provisioned the categories into one folder and the scanner read
 * a different, empty one. The app came up with no categories at all and no
 * error to explain it.
 *
 * Preference order, and why:
 *   1. exists and is writable      — the normal case, everything works
 *   2. exists and is not empty     — a read-only library (shipped in the
 *                                    installer, or a write-protected USB): far
 *                                    better to show its contents than to
 *                                    silently start a fresh empty one elsewhere
 *   3. can be created and written  — nothing there yet, so make it
 *   4. exists                      — empty and read-only; still the root, so
 *                                    the UI can say so instead of showing null
 */
function resolveRoot({ create = false } = {}) {
  if (resolved !== undefined) return resolved;

  const candidates = softwareDirs();

  for (const dir of candidates) {
    if (isDir(dir) && canWrite(dir)) return (resolved = dir);
  }
  for (const dir of candidates) {
    if (isDir(dir) && hasContent(dir)) return (resolved = dir);
  }

  if (create) {
    for (const dir of candidates) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        if (canWrite(dir)) return (resolved = dir);
      } catch {
        /* cannot create here — try the next */
      }
    }
  }

  for (const dir of candidates) {
    if (isDir(dir)) return (resolved = dir);
  }

  // Only cache a definite answer once we were allowed to create one; otherwise
  // a scan that ran before provisioning would pin "nowhere" for the session.
  if (create) resolved = null;
  return null;
}

/** Is the resolved root one we can actually add software to? */
function isRootWritable() {
  const root = resolveRoot();
  return Boolean(root) && canWrite(root);
}

/** Forget the cached root (tests, and after the folder is provisioned). */
function resetRoot() {
  resolved = undefined;
}

module.exports = {
  softwareDirs,
  isDevelopment,
  resolveRoot,
  isRootWritable,
  resetRoot,
  canWrite,
};
