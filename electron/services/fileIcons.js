const { app, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { readExeIcon } = require('./exeIcon');

/**
 * Real program icons for the offline catalog.
 *
 * Tiles show the actual icon baked into each installer (Chrome's globe, WinRAR's
 * books…) instead of a generic glyph, which is what makes the list read like the
 * technician's own software shelf. The sharp original is read out of the program
 * file itself (see exeIcon.js); only when that is not possible — an .msi, say —
 * is Windows asked, whose copy is small. Either way it is cached twice over:
 *
 *   1. on disk in userData/icon-cache-2 (survives restarts)
 *   2. in memory, capped, so scrolling a long list never re-reads the disk
 *
 * Requests are lazy: only rows the user actually scrolls to ask for an icon.
 */

/** Enough for the largest icon view on a 200 % display. */
const ICON_PX = 160;

/** Give the folder a new name when icons are produced differently. */
const CACHE_DIR = 'icon-cache-2';
const OLD_CACHE_DIRS = ['icon-cache']; // 48 px icons, up to version 2.2

const MEM_LIMIT = 400;
const memCache = new Map(); // cacheKey → data URL
const inflight = new Map(); // cacheKey → Promise<string|null>

let cacheDir = null;
function getCacheDir() {
  if (cacheDir) return cacheDir;
  try {
    cacheDir = path.join(app.getPath('userData'), CACHE_DIR);
    fs.mkdirSync(cacheDir, { recursive: true });
    for (const name of OLD_CACHE_DIRS) {
      fs.rm(path.join(app.getPath('userData'), name), { recursive: true, force: true }, () => {});
    }
  } catch {
    cacheDir = null; // read-only profile — memory cache still works
  }
  return cacheDir;
}

/** Cache key ties the icon to the exact file revision it was taken from. */
function cacheKey(filePath) {
  let stamp = '';
  try {
    const st = fs.statSync(filePath);
    stamp = `${st.size}:${Math.floor(st.mtimeMs)}`;
  } catch {
    return null;
  }
  return crypto.createHash('sha1').update(`${filePath}|${stamp}`).digest('hex');
}

function rememberInMemory(key, dataUrl) {
  if (memCache.size >= MEM_LIMIT) {
    // Map keeps insertion order — drop the oldest entry.
    memCache.delete(memCache.keys().next().value);
  }
  memCache.set(key, dataUrl);
}

function toDataUrl(buffer) {
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

function readFromDisk(key) {
  const dir = getCacheDir();
  if (!dir) return null;
  try {
    return toDataUrl(fs.readFileSync(path.join(dir, `${key}.png`)));
  } catch {
    return null;
  }
}

function writeToDisk(key, buffer) {
  const dir = getCacheDir();
  if (!dir) return;
  fs.writeFile(path.join(dir, `${key}.png`), buffer, () => {});
}

/** Scales a picture down to tile size, keeping its proportions. Never up. */
function toTile(image) {
  if (!image || image.isEmpty()) return null;
  const { width, height } = image.getSize();
  const side = Math.max(width, height);
  const sized = side > ICON_PX
    ? image.resize({
        width: Math.max(1, Math.round((width * ICON_PX) / side)),
        height: Math.max(1, Math.round((height * ICON_PX) / side)),
        quality: 'best',
      })
    : image;
  return sized.toPNG();
}

/** Loads a sidecar icon.png/.ico shipped next to the app, resized for a tile. */
function loadSidecar(iconFile) {
  try {
    return toTile(nativeImage.createFromPath(iconFile));
  } catch {
    return null;
  }
}

/**
 * The icon inside a program file.
 * @returns {Promise<Buffer|false|null>} PNG — false when the program has none
 *   (Windows would show a blank white window; a lettered tile says more) —
 *   null when it could not be read and Windows should be asked instead.
 */
async function loadEmbedded(filePath) {
  if (path.extname(filePath).toLowerCase() !== '.exe') return null;
  const found = await readExeIcon(filePath, ICON_PX);
  if (!found) return null;
  if (found.none) return false;
  try {
    return toTile(
      found.png
        ? nativeImage.createFromBuffer(found.png)
        : nativeImage.createFromBitmap(found.bitmap, { width: found.width, height: found.height }),
    );
  } catch {
    return null;
  }
}

/**
 * Returns a PNG data URL for an app's icon, or null when none can be produced.
 * A sidecar icon file always wins over the icon embedded in the executable.
 *
 * @param {string}  filePath  Installer/executable to extract the icon from
 * @param {string} [iconFile] Optional icon.png/.ico shipped beside the app
 * @returns {Promise<string|null>}
 */
async function getFileIconDataUrl(filePath, iconFile) {
  const source = iconFile && fs.existsSync(iconFile) ? iconFile : filePath;
  if (!source) return null;

  const key = cacheKey(source);
  if (!key) return null;

  const cached = memCache.get(key);
  if (cached !== undefined) return cached;

  const pending = inflight.get(key);
  if (pending) return pending;

  const job = (async () => {
    const onDisk = readFromDisk(key);
    if (onDisk) {
      rememberInMemory(key, onDisk);
      return onDisk;
    }

    let png = null;
    if (source !== filePath) png = loadSidecar(source);

    if (!png) png = await loadEmbedded(filePath);

    if (png === null) {
      try {
        const image = await app.getFileIcon(filePath, { size: 'large' });
        if (image && !image.isEmpty()) png = image.toPNG();
      } catch {
        /* shell refused (network path, deleted file) — fall through to null */
      }
    }

    if (!png) {
      rememberInMemory(key, null);
      return null;
    }

    const dataUrl = toDataUrl(png);
    rememberInMemory(key, dataUrl);
    writeToDisk(key, png);
    return dataUrl;
  })().finally(() => inflight.delete(key));

  inflight.set(key, job);
  return job;
}

module.exports = { getFileIconDataUrl };
