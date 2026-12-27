const fs = require('fs');
const path = require('path');

const { resolveRoot } = require('../libraryPaths');

/**
 * Software library scanner — the ONLY source of apps in this product.
 * ─────────────────────────────────────────────────────────────────────────────
 * Reads the `software/` folder that travels on the USB drive (and that setup
 * creates next to the installed executable) and turns it into the catalog.
 * Nothing here touches the network: whatever the technician puts in the folder
 * becomes installable, which is the whole point — a brand new laptop with no
 * working internet still gets a full software library.
 *
 * EXPECTED LAYOUT (everything except the folders themselves is optional)
 *
 *   software/
 *     01 - Drivers/                 ← a category (the "01 - " prefix only sorts)
 *       _category.json              ← optional {id,name,nameAr,icon,color,desc}
 *       Driver Booster/             ← an app (a folder)
 *         _app.json                 ← optional {name,desc,version,run,categories,directInstall}
 *         icon.png                  ← optional custom tile icon
 *         Setup.exe                 ← the payload
 *       Snappy Driver.exe           ← an app (a loose file)
 *     02 - Browsers/
 *       Google Chrome.exe
 *
 * Nothing has to be declared. Folder and file names are cleaned into display
 * names, versions are lifted out of the filename, and the payload of a multi
 * file app is picked heuristically (see inspectAppFolder). JSON/txt sidecars only
 * refine what auto-discovery already found.
 *
 * An app can sit on more than one shelf: `"categories": ["drivers","utilities"]`
 * in `_app.json` places the SAME entry (one copy on disk) under both. See the
 * placement pass at the bottom of scanCatalog.
 */

/* ── File classification ──────────────────────────────────────────── */

const INSTALLER_EXT = new Set(['.exe', '.msi', '.msix', '.msixbundle', '.appx', '.appxbundle']);
const ARCHIVE_EXT = new Set(['.rar', '.zip', '.7z', '.iso', '.tar', '.gz', '.tgz', '.xz', '.cab']);
const SCRIPT_EXT = new Set(['.cmd', '.bat', '.ps1', '.reg', '.vbs']);

// Sidecars and OS noise that must never become an app of their own.
const IGNORED_NAMES = new Set(['desktop.ini', 'thumbs.db', '.ds_store']);
const META_BASENAMES = new Set(['_app.json', 'app.json', '_category.json', 'category.json']);
const INFO_BASENAMES = ['info.txt', 'info.md', 'readme.txt', 'readme.md', 'about.txt'];
const ICON_BASENAMES = ['icon.png', 'icon.ico', 'icon.jpg', 'logo.png', 'logo.ico'];

// Files this app writes into the library itself. They document the folder; they
// are not library items.
const LIBRARY_FILES = new Set(['readme.txt', 'how-to-add-software.txt', '_library.json']);

/**
 * install → run the payload · run → execute as-is · reveal → show it in
 * Explorer so it can be extracted · copy → not runnable at all, so the item IS
 * the file or folder and the only thing to do with it is take a copy.
 *
 * `copy` is what makes the library general: a portable app, a driver pack, a
 * folder of documents or a licence key text file are all legitimate things to
 * carry on a service USB, and all of them are useless if the catalog only
 * admits installers.
 */
const KIND = Object.freeze({ INSTALL: 'install', REVEAL: 'reveal', RUN: 'run', COPY: 'copy' });

/** What Windows can start. Only these can be installed directly from the app. */
const canStart = (kind) => kind === KIND.INSTALL || kind === KIND.RUN;

function classify(ext) {
  if (INSTALLER_EXT.has(ext)) return KIND.INSTALL;
  if (ARCHIVE_EXT.has(ext)) return KIND.REVEAL;
  if (SCRIPT_EXT.has(ext)) return KIND.RUN;
  return KIND.COPY;
}

/* ── Direct install ───────────────────────────────────────────────── */

/**
 * Programs the admin wants installed directly from the app, instead of being
 * saved to Downloads. A program in a folder of its own says so in `_app.json`
 * (`"directInstall": true`). A loose file has no place for details, so its
 * category names it: `"directInstall": ["Google Chrome.exe"]` in
 * `_category.json`, or in `_library.json` for files next to the categories.
 */
function namedFiles(value) {
  const names = Array.isArray(value) ? value.filter((name) => typeof name === 'string') : [];
  return new Set(names.map((name) => name.toLowerCase()));
}

/* ── Programs, or folders and archives ────────────────────────────── */

const PACKAGE_EXT = new Set(['.msi', '.msix', '.msixbundle', '.appx', '.appxbundle']);
const SETUP_FILE = /(^|[^a-z])(setup|install|installer)([^a-z]|$)/i;

/**
 * The two halves a selection is made of: what is installed or run on one side
 * ("program"), what is opened, unpacked or simply kept on the other ("files").
 *
 * A folder belongs to the second half even when there is a program somewhere
 * inside it — a portable tool is a folder to whoever put it there. It counts as
 * a program when its setup lies right on top, and whenever the admin has it
 * installed directly.
 */
function groupOfFolder({ kind, directInstall, dir, payload, content }) {
  if (!canStart(kind)) return 'files';
  if (directInstall) return 'program';

  const only = content.length === 1 ? content[0] : null;
  if (only && !only.isDirectory()) return 'program';

  const inside = path.relative(only ? path.join(dir, only.name) : dir, payload);
  const isSetup = PACKAGE_EXT.has(path.extname(inside).toLowerCase()) || SETUP_FILE.test(inside.replace(/_/g, ' '));
  return !inside.includes(path.sep) && isSetup ? 'program' : 'files';
}

/* ── Name / version cleaning ──────────────────────────────────────── */

/**
 * Splits an ordering prefix off a folder name:
 *   "01 - Drivers" · "01_Drivers" · "1. Drivers" · "02 Browsers" → order + rest
 *
 * The rules are tight on purpose. A single leading digit only counts as an
 * ordering prefix when whitespace follows the separator, so "7-Zip" keeps its
 * 7 — losing the leading digit of a product name is the kind of bug that makes
 * a technician stop trusting the list.
 */
function stripOrderPrefix(raw) {
  const match =
    /^\s*(\d{2,3})\s*[-._)]\s*(.+)$/.exec(raw) || // 01 - Drivers, 01_Drivers
    /^\s*(\d)\s*[-._)]\s+(.+)$/.exec(raw) || //     1. Drivers  (space required)
    /^\s*(\d{2})\s+(.+)$/.exec(raw); //             02 Browsers
  if (match) return { order: Number(match[1]), rest: match[2] };
  return { order: null, rest: raw };
}

// An explicit "v1.2.3" is a version; a bare dotted number is the fallback.
// A lone integer never is — "Office 2019" and "7-Zip" are names, not versions.
const VERSION_TAGGED = /\bv(\d+(?:\.\d+){0,3})\b/i;
const VERSION_BARE = /\b(\d+(?:\.\d+){1,3})\b/;

/**
 * Turns a raw file/folder name into a presentable app name, and lifts a version
 * out of it when one is embedded. Deliberately conservative — mangling a
 * technician's carefully named folder is worse than leaving some noise in.
 * Words that carry real meaning ("Portable", "Offline") are kept.
 */
function cleanName(raw) {
  const { order, rest } = stripOrderPrefix(raw);

  // Normalise separators first: \b boundaries don't see through underscores,
  // so "WinRAR_7.01_x64" has to become "WinRAR 7.01 x64" before anything else.
  const work = rest.replace(/_+/g, ' ');

  const version = (VERSION_TAGGED.exec(work) || VERSION_BARE.exec(work))?.[1] || null;

  let name = work
    .replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g, ' ') // bracketed groups
    .replace(/\b(build|rev|version)\s*[\d.]+/gi, ' ') // "Build 13901.20462"
    .replace(/\bv\d+(?:\.\d+)*\b/gi, ' ') // "v2103", "v120.0.1"
    .replace(/\b\d+(?:\.\d+){1,3}\b/g, ' ') // "7.01", "24.09"
    .replace(/\b(x64|x86|win64|win32|64\s?bit|32\s?bit|amd64|arm64)\b/gi, ' ')
    // Only strip "setup"/"installer" where they trail the name. Mid-name they
    // are usually part of the product — "Snappy Driver Installer Origin".
    .replace(/(\s+(setup|installer|install|final|latest|multilingual|repack))+\s*$/gi, ' ')
    .replace(/\s*[-–—]+\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Everything was noise (e.g. "setup.exe") — keep the original instead.
  if (name.length < 2) name = work.trim();

  return { name, version, order };
}

function slugify(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9؀-ۿ]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'item';
}

/* ── Sidecar readers (all failures are non-fatal by design) ───────── */

function readJson(file) {
  try {
    const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function readMeta(dir, names) {
  for (const name of names) {
    const file = path.join(dir, name);
    if (fs.existsSync(file)) {
      const json = readJson(file);
      if (json) return json;
    }
  }
  return null;
}

/** A plain-text info.txt/readme.txt becomes the description when no JSON exists. */
function readInfoText(dir, entries) {
  const lower = new Map(entries.map((e) => [e.name.toLowerCase(), e.name]));
  for (const candidate of INFO_BASENAMES) {
    const actual = lower.get(candidate);
    if (!actual) continue;
    try {
      const text = fs.readFileSync(path.join(dir, actual), 'utf8').replace(/^﻿/, '').trim();
      if (text) return text.slice(0, 600);
    } catch {
      /* unreadable — ignore */
    }
  }
  return null;
}

function findIcon(dir, entries) {
  const lower = new Map(entries.filter((e) => e.isFile()).map((e) => [e.name.toLowerCase(), e.name]));
  for (const candidate of ICON_BASENAMES) {
    const actual = lower.get(candidate);
    if (actual) return path.join(dir, actual);
  }
  return null;
}

/* ── Payload selection ────────────────────────────────────────────── */

/**
 * Executables that are almost never the thing you want to run, even when they
 * are the biggest binary in the folder. Portable apps in particular ship a
 * dozen helpers next to the real one.
 */
const NOISE_BINARY =
  /^(unins|uninst|setuphlp|autonts|autoupdate|update|upgrade|crash|report|helper|hlp|vcredist|vc_redist|dotnet|directx|dxsetup|register|scheduler|rtthlp|repair)/i;

/**
 * Folders that only ever hold data.
 *
 * These are excluded from the hunt for a runnable payload, so a cached
 * installer under Download/ is never mistaken for the app itself. They are NOT
 * excluded from the walk: their files still count towards the folder's size and
 * towards it having any content at all. Conflating those two jobs used to drop
 * an entire folder whose contents happened to live under data/ or downloads/.
 */
const DATA_DIRS = new Set([
  'data', 'download', 'downloads', 'cache', 'temp', 'tmp', 'log', 'logs',
  'backup', 'scandata', 'language', 'languages', 'locale', 'locales',
  'skin', 'skins', 'icons', 'help', 'docs', 'documentation', 'sample', 'samples',
]);

/** Comparison key for "is this file named after the app?" */
const identityKey = (value) =>
  String(value).toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Drops words that decorate a product name without identifying it. */
const productKey = (value) =>
  identityKey(String(value).replace(/\b(portable|setup|installer|install|x64|x86|win64|win32|full|final)\b/gi, ''));

/**
 * Scores one candidate payload. Higher wins.
 *
 * The ordering that matters, in descending weight: a real installer beats a
 * script beats an archive; a file named after the app (or after "setup") beats
 * an anonymous one; shallower beats deeper; known helper binaries are pushed
 * below everything; size is only a tiebreak, and logarithmic so a 2 GB data
 * blob can never outrank a properly named installer.
 */
function scorePayload({ base, kind, depth, size, appKey }) {
  // A plain file scores far below anything runnable: it only ever wins when
  // the folder holds nothing executable at all, and in that case the folder
  // itself becomes the item (see buildAppFromFolder).
  let score =
    kind === KIND.INSTALL ? 1000 : kind === KIND.RUN ? 450 : kind === KIND.REVEAL ? 250 : -500;
  score -= depth * 70;

  const key = productKey(base);
  if (key && appKey) {
    if (key === appKey) score += 800;
    else if (key.includes(appKey) || appKey.includes(key)) score += 420;
  }

  if (/^(setup|install|installer)\b/i.test(base)) score += 550;
  if (NOISE_BINARY.test(base)) score -= 800;

  score += Math.min(140, Math.log10(size + 1) * 18);
  return score;
}

// How deep to hunt for something runnable. A PortableApps-style layout buries
// its exe about four levels down; past this the payload search gives up.
const MAX_PAYLOAD_DEPTH = 5;
// A pure recursion guard for the size walk, far past any real app layout.
const MAX_WALK_DEPTH = 32;
// Files to stat before the measured size becomes an estimate. Only the size
// is capped — whether a folder has content at all is answered separately and
// exactly, because getting THAT wrong makes a folder disappear.
const SIZE_BUDGET = 12000;

/**
 * Does this folder contain any file at all, anywhere inside it?
 *
 * Deliberately separate from the size/payload walk and deliberately cheap: it
 * returns on the first file it sees, so the usual answer costs one readdir. It
 * observes no depth cap, no data-folder skip list and no budget, because the
 * only folder that may be dropped from the catalog is one that is genuinely
 * empty. Everything else has to appear, even if all we can say about it is its
 * name.
 */
function hasAnyFile(dir, depth = 0) {
  if (depth > MAX_WALK_DEPTH) return false;

  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }

  const subdirs = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      subdirs.push(entry.name);
    } else if (entry.isFile()) {
      const lower = entry.name.toLowerCase();
      // Our own sidecars don't make an otherwise-empty folder into content.
      if (!IGNORED_NAMES.has(lower) && !META_BASENAMES.has(lower)) return true;
    }
  }

  for (const name of subdirs) {
    if (hasAnyFile(path.join(dir, name), depth + 1)) return true;
  }
  return false;
}

/**
 * Walks an app folder once, returning both the file to run and the folder's
 * total size.
 *
 * It has to go deep. A PortableApps-style download unpacks to
 * `App Name/App Name/App/AppName/AppName.exe` — four levels down — and an
 * earlier single-level lookahead simply dropped such folders from the catalog
 * without a word. Anything runnable anywhere in the tree is now found, and the
 * scoring above decides which one it is.
 *
 * Three separate limits, because they answer three different questions:
 *   · MAX_PAYLOAD_DEPTH / DATA_DIRS — where a *payload* may be found
 *   · SIZE_BUDGET / MAX_WALK_DEPTH  — how long we spend measuring
 *   · hasAnyFile (above)            — whether the folder has content at all
 * Only the last one can remove a folder from the catalog, and it is exact.
 */
function inspectAppFolder(dir, explicitRun, files = SIZE_BUDGET) {
  const appKey = productKey(path.basename(dir));
  const budget = { files };

  let best = null;
  let bestScore = -Infinity;
  let totalSize = 0;

  const walk = (current, depth, inData) => {
    if (depth > MAX_WALK_DEPTH || budget.files <= 0) return;

    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }

    const subdirs = [];

    for (const entry of entries) {
      if (budget.files-- <= 0) break;
      const lower = entry.name.toLowerCase();

      if (entry.isDirectory()) {
        // Descend into data folders too — their bytes are part of the download,
        // so leaving them out understated a 900 MB folder as a few hundred.
        if (!lower.startsWith('.')) {
          subdirs.push({ name: entry.name, data: inData || DATA_DIRS.has(lower) });
        }
        continue;
      }
      if (!entry.isFile()) continue;
      if (IGNORED_NAMES.has(lower) || META_BASENAMES.has(lower)) continue;

      const full = path.join(current, entry.name);
      let size = 0;
      try {
        size = fs.statSync(full).size;
      } catch {
        /* stat can fail on a disconnected drive — treat as size 0 */
      }
      totalSize += size;

      // Counted above no matter what; only eligible to BE the payload here.
      if (inData || depth > MAX_PAYLOAD_DEPTH) continue;

      // basename() only strips an extension it matches exactly, so the stripping
      // uses the original casing while classify() gets the lowercased form.
      const ext = path.extname(entry.name);
      const kind = classify(ext.toLowerCase());
      const score = scorePayload({
        base: path.basename(entry.name, ext),
        kind,
        depth,
        size,
        appKey,
      });
      if (score > bestScore) {
        bestScore = score;
        best = { file: full, kind };
      }
    }

    for (const sub of subdirs) walk(path.join(current, sub.name), depth + 1, sub.data);
  };

  if (explicitRun) {
    const forced = path.join(dir, explicitRun);
    if (fs.existsSync(forced)) {
      best = { file: forced, kind: classify(path.extname(forced).toLowerCase()) };
      bestScore = Infinity;
    }
  }

  // The walk runs even when `run` is explicit — the folder size still has to be
  // measured, and the Infinity score keeps the forced choice unbeatable.
  walk(dir, 0, false);

  return { payload: best, size: totalSize, empty: !hasAnyFile(dir) };
}

/** Enough to come across the program; the size of the folder is not asked for. */
const GLANCE = 1500;

/**
 * The program a file or a folder stands for, before it is in the library: the
 * file itself, or the one in the folder that would be run. null when there is
 * nothing Windows could start.
 */
function programIn(target) {
  const found = fs.statSync(target).isDirectory()
    ? inspectAppFolder(target, null, GLANCE).payload
    : { file: target, kind: classify(path.extname(target).toLowerCase()) };
  return found && canStart(found.kind) ? found.file : null;
}

/* ── Scanning ─────────────────────────────────────────────────────── */

/** Normalised extra category ids declared in _app.json ("categories": [...]). */
function readExtraCategories(meta) {
  if (!Array.isArray(meta.categories)) return null;
  const ids = meta.categories
    .filter((value) => typeof value === 'string')
    .map((value) => slugify(value))
    .filter(Boolean);
  return ids.length ? [...new Set(ids)] : null;
}

function buildAppFromFolder(dir, entryName, categoryId, skipped) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }

  const meta = readMeta(dir, ['_app.json', 'app.json']) || {};
  if (meta.hidden === true) return null;

  const { payload, size, empty } = inspectAppFolder(dir, meta.run);

  // A genuinely empty folder is the only thing that cannot become an item.
  // It is reported rather than dropped in silence — a folder that was copied
  // in but never appears in the list is the most confusing thing this scanner
  // can do.
  if (empty) {
    skipped?.push({ name: meta.name || cleanName(entryName).name, dir, reason: 'empty' });
    return null;
  }

  // Nothing runnable inside: the FOLDER is the item. That is the right answer
  // for a portable app, a driver pack or a folder of documents — there is no
  // installer to run, but the whole thing can be opened or copied out.
  const runnable = payload && payload.kind !== KIND.COPY;
  const target = runnable ? payload.file : dir;
  const kind = runnable ? payload.kind : KIND.COPY;

  const auto = cleanName(entryName);
  const name = meta.name || auto.name;

  const kindInUse = meta.mode || kind;
  const directInstall = meta.directInstall === true && canStart(kindInUse);
  const ownIcon = meta.icon ? path.basename(String(meta.icon)).toLowerCase() : null;
  const content = entries.filter((entry) => !isLibraryNoise(entry.name) && entry.name.toLowerCase() !== ownIcon);

  return {
    id: `sw:${categoryId}/${slugify(name)}`,
    name,
    nameAr: meta.nameAr || null,
    desc: meta.desc || readInfoText(dir, entries) || null,
    descAr: meta.descAr || null,
    version: meta.version || auto.version || null,
    kind: kindInUse,
    canInstall: canStart(kindInUse),
    directInstall,
    group: groupOfFolder({ kind: kindInUse, directInstall, dir, payload: target, content }),
    payload: target,
    dir,
    size,
    // `dir` is this app's own folder — so it can be removed as a unit. For a
    // loose file (below) `dir` is the shared category folder, which must never
    // be deleted on an app's behalf.
    folderApp: true,
    iconFile: meta.icon ? path.join(dir, meta.icon) : findIcon(dir, entries),
    silentArgs: Array.isArray(meta.silentArgs) ? meta.silentArgs : null,
    order: typeof meta.order === 'number' ? meta.order : auto.order,
    offline: true,
    // Home shelf; `categoryIds` grows during the placement pass.
    categoryId,
    categoryIds: [categoryId],
    extraCategories: readExtraCategories(meta),
    // Added through the in-app Library dashboard (rather than by hand in
    // Explorer) — the only apps the dashboard offers to remove again.
    managed: meta.managed === true,
    addedAt: typeof meta.addedAt === 'string' ? meta.addedAt : null,
  };
}

/**
 * Files that are the library's own bookkeeping rather than its contents.
 *
 * This matters much more now that every extension is accepted: without it the
 * README this app writes, an app's icon.png and its info.txt would all show up
 * as installable items of their own.
 */
function isLibraryNoise(name) {
  const lower = String(name).toLowerCase();
  // Hidden entries only. A leading underscore used to be treated as ours too,
  // which quietly rejected perfectly ordinary content like "_Archived Pack.zip"
  // or "_Old Drivers"; the sidecars we write are matched by exact name below.
  if (lower.startsWith('.')) return true;
  if (IGNORED_NAMES.has(lower) || META_BASENAMES.has(lower) || LIBRARY_FILES.has(lower)) return true;
  if (ICON_BASENAMES.includes(lower) || INFO_BASENAMES.includes(lower)) return true;
  return false;
}

function buildAppFromFile(dir, entryName, categoryId, direct) {
  if (isLibraryNoise(entryName)) return null;

  const ext = path.extname(entryName).toLowerCase();
  const kind = classify(ext);
  const full = path.join(dir, entryName);
  const auto = cleanName(path.basename(entryName, path.extname(entryName)));

  let size = 0;
  try {
    size = fs.statSync(full).size;
  } catch {
    /* ignore */
  }

  return {
    id: `sw:${categoryId}/${slugify(auto.name)}`,
    name: auto.name,
    nameAr: null,
    desc: null,
    descAr: null,
    version: auto.version,
    kind,
    canInstall: canStart(kind),
    directInstall: canStart(kind) && direct.has(entryName.toLowerCase()),
    group: canStart(kind) ? 'program' : 'files',
    payload: full,
    dir,
    folderApp: false,
    iconFile: null,
    silentArgs: null,
    size,
    order: auto.order,
    offline: true,
    categoryId,
    categoryIds: [categoryId],
    extraCategories: null,
    managed: false,
    addedAt: null,
  };
}

/** Explicit `order` first, then alphabetical — used for apps and categories. */
function byOrderThenName(a, b) {
  if (a.order != null && b.order != null && a.order !== b.order) return a.order - b.order;
  if (a.order != null && b.order == null) return -1;
  if (a.order == null && b.order != null) return 1;
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}

/**
 * Scans one category folder. An empty folder is still returned: it is a real
 * shelf the admin can file an app under from the Library dashboard, and it may
 * yet receive an app by reference during the placement pass.
 */
function scanCategory(root, folderName, skipped) {
  const dir = path.join(root, folderName);
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }

  const meta = readMeta(dir, ['_category.json', 'category.json']) || {};
  if (meta.hidden === true) return null;

  const auto = cleanName(folderName);
  const name = meta.name || auto.name;
  const id = slugify(meta.id || name);
  const direct = namedFiles(meta.directInstall);

  const apps = [];
  const seen = new Set();

  for (const entry of entries) {
    const lower = entry.name.toLowerCase();
    // Only hidden entries and this app's own sidecars are skipped outright.
    // Matching every `_`-prefixed name here dropped real folders, and the
    // per-entry builders below already filter the sidecars by exact name.
    if (
      lower.startsWith('.') ||
      IGNORED_NAMES.has(lower) ||
      META_BASENAMES.has(lower) ||
      LIBRARY_FILES.has(lower)
    ) {
      continue;
    }

    const app = entry.isDirectory()
      ? buildAppFromFolder(path.join(dir, entry.name), entry.name, id, skipped)
      : buildAppFromFile(dir, entry.name, id, direct);

    if (!app) continue;
    // Two entries can clean down to the same name; keep ids unique.
    let uniqueId = app.id;
    let n = 2;
    while (seen.has(uniqueId)) uniqueId = `${app.id}-${n++}`;
    app.id = uniqueId;
    seen.add(uniqueId);
    apps.push(app);
  }

  apps.sort(byOrderThenName);

  return {
    id,
    name,
    nameAr: meta.nameAr || null,
    desc: meta.desc || readInfoText(dir, entries) || null,
    descAr: meta.descAr || null,
    icon: meta.icon || null,
    color: meta.color || null,
    order: typeof meta.order === 'number' ? meta.order : auto.order,
    dir,
    apps,
  };
}

/**
 * Places apps on the extra shelves they asked for in `_app.json`.
 *
 * The SAME app object is pushed onto each target category — one copy on disk,
 * one id, several appearances. Sharing the reference is what keeps a
 * multi-category app cheap: no duplicated scan, no duplicated icon extraction,
 * and install state (which is keyed by id) stays in lockstep everywhere the
 * row is shown.
 */
function placeExtraCategories(categories) {
  const byId = new Map();
  for (const category of categories) {
    if (!byId.has(category.id)) byId.set(category.id, category);
  }

  const touched = new Set();

  for (const category of categories) {
    // Snapshot: mirrors pushed below must not feed this loop.
    for (const app of [...category.apps]) {
      // Only the home shelf drives placement; a mirror would loop forever.
      if (app.categoryId !== category.id || !app.extraCategories) continue;

      for (const wanted of app.extraCategories) {
        if (wanted === app.categoryId) continue;
        const target = byId.get(wanted);
        if (!target || target.apps.includes(app)) continue;
        target.apps.push(app);
        app.categoryIds.push(target.id);
        touched.add(target);
      }
    }
  }

  for (const category of touched) category.apps.sort(byOrderThenName);
}

/**
 * The software/ folder to scan, or null when there is none.
 *
 * Delegates to the shared resolver so the scanner can never end up reading a
 * different folder from the one the library writer provisions into.
 */
function findRoot() {
  return resolveRoot();
}

let cache = null;

const emptyScan = (root, error) => ({
  ok: false,
  root: root || null,
  error: error || null,
  categories: [],
  allCategories: [],
  appCount: 0,
  skipped: [],
  scannedAt: Date.now(),
});

/**
 * Scans the software folder into { ok, root, categories, allCategories, … }.
 *
 * `categories` is what the UI lists (shelves that hold something); the picker
 * in the Library dashboard uses `allCategories`, which keeps empty shelves too.
 *
 * Cached until `force` is passed. The folder only changes when someone edits
 * the drive, and both the Rescan button and the folder watcher force a refresh
 * when that happens.
 */
function scanCatalog({ force = false } = {}) {
  if (cache && !force) return cache;

  const root = findRoot();
  if (!root) {
    cache = emptyScan(null);
    return cache;
  }

  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch (err) {
    cache = emptyScan(root, err.message);
    return cache;
  }

  const allCategories = [];
  const looseFiles = [];
  const skipped = [];

  for (const entry of entries) {
    const lower = entry.name.toLowerCase();
    if (lower.startsWith('.') || lower.startsWith('_') || IGNORED_NAMES.has(lower)) continue;

    if (entry.isDirectory()) {
      const category = scanCategory(root, entry.name, skipped);
      if (category) allCategories.push(category);
    } else if (!isLibraryNoise(entry.name)) {
      looseFiles.push(entry.name);
    }
  }

  // Installers dropped straight into software/ rather than into a category
  // (what happens when someone is in a hurry) still show up, under "Other".
  if (looseFiles.length) {
    const direct = namedFiles(readJson(path.join(root, '_library.json'))?.directInstall);
    const apps = looseFiles
      .map((file) => buildAppFromFile(root, file, 'other', direct))
      .filter(Boolean)
      .sort(byOrderThenName);
    if (apps.length) {
      allCategories.push({
        id: 'other',
        name: 'Other Software',
        nameAr: 'برامج أخرى',
        desc: null,
        descAr: null,
        icon: 'ti-package',
        color: null,
        order: 999,
        dir: root,
        apps,
      });
    }
  }

  placeExtraCategories(allCategories);
  allCategories.sort(byOrderThenName);

  const unique = new Set();
  for (const category of allCategories) {
    for (const app of category.apps) unique.add(app.id);
  }

  cache = {
    ok: true,
    root,
    error: null,
    allCategories,
    categories: allCategories.filter((category) => category.apps.length > 0),
    appCount: unique.size,
    skipped,
    scannedAt: Date.now(),
  };
  return cache;
}

/** Drops the cached scan; the next read re-reads the disk. */
function invalidate() {
  cache = null;
}

/** Looks up a scanned app by its `sw:category/app` id. */
function getOfflineApp(appId) {
  if (typeof appId !== 'string' || !appId.startsWith('sw:')) return null;
  const catalog = scanCatalog();
  for (const category of catalog.allCategories) {
    const found = category.apps.find((a) => a.id === appId);
    if (found) return { ...found, categoryName: category.name };
  }
  return null;
}

const isOfflineId = (appId) => typeof appId === 'string' && appId.startsWith('sw:');

module.exports = {
  scanCatalog,
  invalidate,
  getOfflineApp,
  isOfflineId,
  findRoot,
  programIn,
  KIND,
  cleanName,
  slugify,
};
