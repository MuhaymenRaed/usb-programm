const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

const { resolveRoot, resetRoot, canWrite, isDevelopment } = require('../libraryPaths');
const { scanCatalog, getOfflineApp, slugify, cleanName, programIn } = require('./offlineCatalog');
const { isScript, recogniseSetup, whoInstalls } = require('./setup/setupType');

/**
 * The writable software library.
 * ─────────────────────────────────────────────────────────────────────────────
 * `offlineCatalog.js` READS the software/ folder. This module OWNS it: it
 * provisions the folder at first run, and it is the only place that writes into
 * it — adding an app, creating a category, removing something that was added by
 * mistake.
 *
 * Two ways in, one storage format:
 *
 *   1. The admin drops a file on the Library dashboard (or picks one), fills in
 *      name / description / icon / categories, and the app copies the payload
 *      into `software/<category>/<App Name>/` next to an `_app.json`.
 *   2. The admin copies a folder into `software/` in Explorer.
 *
 * Both end up as the same thing on disk, which is the point: nothing here is a
 * private database. The folder IS the library, so a technician can rearrange it
 * with Explorer on a machine that has never run this app, and a drive that gets
 * cloned carries everything with it.
 *
 * One app can appear under several categories without being copied twice — the
 * extra shelves are declared as `"categories": [...]` in `_app.json` and the
 * scanner places the same entry on each (see offlineCatalog's placement pass).
 */

/* ── Updates: the library shipped inside the setup ─────────────────── */

/**
 * Where setup unpacks the library it carries: `$INSTDIR\library-seed`.
 *
 * Setup never writes into `software/` itself. That folder belongs to the
 * technician — it holds every program they added, and an update must not
 * overwrite a single file of it. So the installer drops what it carries beside
 * it, and the app moves in only what is missing, the first time it runs. A
 * fresh install therefore gets the whole library (nothing is there yet), and
 * an update over an existing one gets exactly the programs that are new.
 */
const SEED_DIR_NAME = 'library-seed';

function shippedSeedDir() {
  if (isDevelopment()) return null;
  return path.join(path.dirname(process.execPath), SEED_DIR_NAME);
}

const isDirSync = (target) => {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
};

const hasEntries = (target) => {
  try {
    return fs.readdirSync(target).length > 0;
  } catch {
    return false;
  }
};

/**
 * Recursive, non-destructive merge: anything missing from `dest` is moved in
 * (a rename — instant on the same drive), folders that exist on both sides are
 * merged one level down, and a file that already exists is left exactly as the
 * technician has it.
 */
async function mergeMissing(src, dest, stats) {
  let entries;
  try {
    entries = await fsp.readdir(src, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);

    let existing = null;
    try {
      existing = await fsp.stat(to);
    } catch {
      /* not there yet — move it in */
    }

    if (!existing) {
      try {
        await fsp.rename(from, to);
        stats.moved += 1;
      } catch {
        // Another drive (EXDEV), or a file the virus scanner still holds open
        // right after setup wrote it (EPERM/EBUSY): copying still works.
        try {
          await fsp.cp(from, to, { recursive: true, force: false, errorOnExist: false });
          stats.copied += 1;
        } catch (err) {
          stats.failed += 1;
          console.warn('[library] could not take in', from, '-', err.message);
        }
      }
    } else if (existing.isDirectory() && entry.isDirectory()) {
      await mergeMissing(from, to, stats);
    } else {
      stats.kept += 1;
    }
  }
}

/**
 * Takes in the library a setup shipped, then removes the shipped copy.
 *
 * Safe to run on every launch: with no `library-seed` folder it does nothing,
 * and if anything could not be taken in, the folder is kept so the next launch
 * finishes the job instead of losing it.
 */
async function absorbShippedLibrary() {
  const seed = shippedSeedDir();
  if (!seed || !isDirSync(seed)) return { ok: true, absorbed: false };

  const root = ensureRoot();
  if (!root) return { ok: false, absorbed: false, error: 'No writable software folder.' };

  const stats = { moved: 0, copied: 0, kept: 0, failed: 0 };
  await mergeMissing(seed, root, stats);

  if (stats.failed === 0) {
    await fsp.rm(seed, { recursive: true, force: true }).catch(() => {});
  }
  console.log('[library] shipped library taken in:', JSON.stringify(stats));
  return { ok: stats.failed === 0, absorbed: true, ...stats };
}

/**
 * Finishes an update that was interrupted halfway.
 *
 * While it replaces the old version, setup parks the library beside the
 * install folder (`<install dir>.library-update`) so that no uninstaller —
 * including old ones written before the library lived here — can touch it,
 * and puts it back as its last step (see build/installer.nsh). If setup was
 * killed in between, the library would otherwise look gone; this puts it back.
 * It only ever moves the folder into an empty place, never over real content.
 */
function recoverInterruptedUpdate() {
  if (isDevelopment()) return { recovered: false };

  const exeDir = path.dirname(process.execPath);
  const parked = `${exeDir}.library-update`;
  if (!isDirSync(parked)) return { recovered: false };

  const live = path.join(exeDir, 'software');
  if (isDirSync(live) && hasEntries(live)) {
    console.warn('[library] found a parked library next to a non-empty one; leaving both:', parked);
    return { recovered: false, conflict: true };
  }

  try {
    if (isDirSync(live)) fs.rmdirSync(live);
    fs.renameSync(parked, live);
    resetRoot();
    console.log('[library] restored the library parked by an interrupted update.');
    return { recovered: true };
  } catch (err) {
    console.error('[library] could not restore the parked library:', err.message);
    return { recovered: false, error: err.message };
  }
}

/* ── Default scaffold ─────────────────────────────────────────────── */

/**
 * The categories created the first time the app runs after setup. The numeric
 * folder prefix only orders the list; `id` is written explicitly so it can
 * never drift when someone renames the folder's display part.
 */
const DEFAULT_CATEGORIES = [
  { id: 'drivers', folder: '01 - Drivers', name: 'Drivers', nameAr: 'التعريفات', icon: 'ti-cpu', color: '#5fa8f0', desc: 'Chipset, network, audio and graphics drivers', descAr: 'تعريفات الشرائح والشبكة والصوت وكرت الشاشة' },
  { id: 'browsers', folder: '02 - Browsers', name: 'Browsers', nameAr: 'المتصفحات', icon: 'ti-world', color: '#6f9bf5', desc: 'Web browsers and download managers', descAr: 'متصفحات الإنترنت وبرامج التحميل' },
  { id: 'office', folder: '03 - Office & Documents', name: 'Office & Documents', nameAr: 'المكتب والمستندات', icon: 'ti-file-text', color: '#e8734a', desc: 'Office suites, PDF readers and document tools', descAr: 'حزم المكتب وقارئات PDF وأدوات المستندات' },
  { id: 'media', folder: '04 - Media & Design', name: 'Media & Design', nameAr: 'الوسائط والتصميم', icon: 'ti-photo', color: '#b085e0', desc: 'Players, editors and design software', descAr: 'المشغّلات وبرامج التحرير والتصميم' },
  { id: 'files', folder: '05 - Compression & Files', name: 'Compression & Files', nameAr: 'الضغط والملفات', icon: 'ti-file-zip', color: '#d9a441', desc: 'Archivers, file managers and disk tools', descAr: 'برامج الضغط وإدارة الملفات والأقراص' },
  { id: 'security', folder: '06 - Security', name: 'Security', nameAr: 'الحماية', icon: 'ti-shield-lock', color: '#45c07d', desc: 'Antivirus, cleanup and privacy tools', descAr: 'مكافحة الفيروسات والتنظيف والخصوصية' },
  { id: 'developer', folder: '07 - Developer Tools', name: 'Developer Tools', nameAr: 'أدوات المطوّرين', icon: 'ti-code', color: '#4fc3d9', desc: 'Runtimes, editors and programming tools', descAr: 'بيئات التشغيل والمحرّرات وأدوات البرمجة' },
  { id: 'communication', folder: '08 - Communication', name: 'Communication', nameAr: 'التواصل', icon: 'ti-message-circle', color: '#7c9ef0', desc: 'Messaging, mail and remote support', descAr: 'المراسلة والبريد والدعم عن بُعد' },
  { id: 'utilities', folder: '09 - Utilities', name: 'Utilities', nameAr: 'الأدوات المساعدة', icon: 'ti-tool', color: '#9aa3b2', desc: 'Runtimes, benchmarks and small helpers', descAr: 'مكتبات التشغيل وأدوات القياس والمساعدات' },
  { id: 'gaming', folder: '10 - Gaming', name: 'Gaming', nameAr: 'الألعاب', icon: 'ti-device-gamepad-2', color: '#e5645c', desc: 'Game launchers and gaming utilities', descAr: 'منصّات الألعاب والأدوات المرافقة' },
  { id: 'activation', folder: '11 - Activation', name: 'Activation', nameAr: 'التفعيل', icon: 'ti-key', color: '#e9a33c', desc: 'Windows and Office activation tools', descAr: 'أدوات تفعيل ويندوز وأوفيس' },
];

const LIBRARY_MARKER = '_library.json';
const LIBRARY_VERSION = 1;

const README_TEXT = [
  'Sajad Tech — software library',
  '=============================',
  '',
  'Everything in this folder is offered in the app: to be saved to the Downloads',
  'folder, or installed by the app itself (see INSTALLING DIRECTLY). Add software',
  'either from the app (Library ▸ Add an application) or straight from Explorer —',
  'both produce the same layout, and the app picks up either one on a rescan.',
  '',
  'LAYOUT',
  '',
  '  software/',
  '    01 - Drivers/            <- a category (the "01 - " prefix only sorts it)',
  '      _category.json         <- optional {id,name,nameAr,icon,color,desc}',
  '      Driver Booster/        <- an app (a folder)',
  '        _app.json            <- optional metadata, see below',
  '        icon.png             <- optional custom tile icon',
  '        Setup.exe            <- the program, or the setup that installs it',
  '      Snappy Driver.exe      <- an app (a single loose file) also works',
  '',
  'Nothing has to be declared: folder and file names are cleaned into display',
  'names automatically, and the icon is read out of the installer itself.',
  '',
  '_app.json (every field optional)',
  '',
  '  {',
  '    "name": "Driver Booster",',
  '    "nameAr": "درايفر بوستر",',
  '    "desc": "Finds and updates missing device drivers.",',
  '    "descAr": "يبحث عن تعريفات الأجهزة الناقصة ويحدّثها.",',
  '    "version": "11.5",',
  '    "categories": ["drivers", "utilities"],   <- appears under BOTH, one copy',
  '    "icon": "icon.png",',
  '    "run": "Setup.exe",                       <- which file, if there are more',
  '    "directInstall": true,                    <- installed by the app itself',
  '    "hidden": false',
  '  }',
  '',
  'INSTALLING DIRECTLY',
  '',
  'A program with "directInstall": true is not saved to the Downloads folder. The',
  'app installs it, one program after another, and nobody has to press Next. The',
  'switch "Install directly from the app" in the app writes the same line.',
  '',
  'A single loose file has no _app.json. The _category.json of its category names',
  'it instead (for a file next to the categories, _library.json does):',
  '',
  '  "directInstall": ["Snappy Driver.exe"]',
  '',
  'The app knows how nearly every setup installs without asking. If one needs',
  'switches of its own, write them into its _app.json, and they are used instead:',
  '',
  '  "silentArgs": ["/S", "/norestart"]',
  '',
  'This folder is never removed by the uninstaller — the library belongs to the',
  'technician, not to the app.',
  '',
  '',
  'مكتبة البرامج',
  '=============',
  '',
  'كل ما يوضع في هذا المجلد يظهر داخل التطبيق: يُحفظ في مجلد التنزيلات، أو يثبّته',
  'التطبيق بنفسه. يمكن الإضافة من داخل التطبيق (المكتبة ◂ إضافة برنامج) أو بنسخ',
  'المجلدات هنا مباشرة، والنتيجة واحدة. أضف مجلد البرنامج داخل مجلد الفئة، ثم اضغط',
  '"إعادة فحص" في التطبيق.',
  '',
  'التثبيت المباشر: فعّل "تثبيته مباشرة من التطبيق" للبرنامج داخل التطبيق، فيثبّته',
  'التطبيق بنفسه، برنامجاً بعد آخر، دون أن يضغط أحد "التالي". وهذا ما يكتبه السطر',
  'التالي في ملف _app.json أيضاً:',
  '',
  '  "directInstall": true',
  '',
].join('\r\n');

/* ── Paths & safety ───────────────────────────────────────────────── */

// Characters Windows forbids in a file name. Spaces and hyphens are kept on
// purpose — "Driver Booster" has to stay two words.
const INVALID_FS_CHARS = /[<>:"/\\|?*]/g;
const RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Turns a display name into a folder name Windows will actually accept. */
function safeFolderName(raw, fallback = 'New App') {
  const cleaned = String(raw || '')
    .replace(/[\p{Cc}\p{Cf}]/gu, '') // control & bidi-format characters
    .replace(INVALID_FS_CHARS, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, ''); // Windows silently drops trailing dots and spaces
  if (!cleaned || RESERVED_NAMES.test(cleaned)) return fallback;
  return cleaned.slice(0, 80);
}

/** Guards every write: a crafted name must not be able to escape the library. */
function isInside(root, target) {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** `Name`, `Name (2)`, `Name (3)`… — never overwrites an existing app. */
function uniqueDir(parent, name) {
  let candidate = path.join(parent, name);
  let n = 2;
  while (fs.existsSync(candidate) && n < 200) {
    candidate = path.join(parent, `${name} (${n++})`);
  }
  return candidate;
}

/**
 * The library root, created when it does not exist yet.
 *
 * Thin wrapper over the shared resolver in libraryPaths so the writer and the
 * scanner are guaranteed to agree on which folder is "the library". They used
 * to resolve it independently with different rules, which silently split the
 * app in two: categories were provisioned into one folder and read from
 * another.
 */
function ensureRoot() {
  return resolveRoot({ create: true });
}

/**
 * Can software actually be added, or is this library read-only?
 *
 * A read-only root is a real, working state — a write-protected USB stick, or a
 * per-machine install whose `software` folder sits under Program Files. The
 * catalog still reads perfectly; only the Add form has to say so up front
 * rather than letting the admin fill it in and fail on the last click.
 */
function isWritable() {
  const root = resolveRoot();
  return Boolean(root) && canWrite(root);
}


/* ── Provisioning ─────────────────────────────────────────────────── */

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

/**
 * Creates the library scaffold: the category folders, their `_category.json`
 * and the README that explains the layout to whoever opens the folder next.
 *
 * Runs once, right after setup installs the app. The `_library.json` marker
 * makes it idempotent — a technician who deletes "10 - Gaming" because this
 * drive is for offices must not find it back on the next launch.
 */
function ensureLibrary() {
  const root = ensureRoot();
  if (!root) return { ok: false, root: null, error: 'No writable software folder could be created.' };

  const marker = path.join(root, LIBRARY_MARKER);
  if (fs.existsSync(marker)) return { ok: true, root, provisioned: false };

  for (const category of DEFAULT_CATEGORIES) {
    const dir = path.join(root, category.folder);
    try {
      fs.mkdirSync(dir, { recursive: true });
      const metaFile = path.join(dir, '_category.json');
      if (!fs.existsSync(metaFile)) {
        writeJson(metaFile, {
          id: category.id,
          name: category.name,
          nameAr: category.nameAr,
          desc: category.desc,
          descAr: category.descAr,
          icon: category.icon,
          color: category.color,
        });
      }
    } catch (err) {
      console.error(`[library] could not create "${category.folder}":`, err.message);
    }
  }

  try {
    const readme = path.join(root, 'README.txt');
    if (!fs.existsSync(readme)) fs.writeFileSync(readme, README_TEXT, 'utf8');
  } catch {
    /* non-fatal — the folders are what matter */
  }

  try {
    writeJson(marker, { version: LIBRARY_VERSION, provisionedAt: new Date().toISOString() });
  } catch {
    /* without the marker we would re-scaffold next launch; harmless */
  }

  return { ok: true, root, provisioned: true };
}

/* ── Categories ───────────────────────────────────────────────────── */

/**
 * Every category the admin can file an app under, including empty folders that
 * hold no app yet — those are exactly the ones a picker has to offer.
 */
function listCategories() {
  const catalog = scanCatalog();
  return (catalog.allCategories || catalog.categories || []).map((category) => ({
    id: category.id,
    name: category.name,
    nameAr: category.nameAr || null,
    icon: category.icon || null,
    color: category.color || null,
    count: category.apps.length,
  }));
}

/** Resolves a category id to its folder on disk, or null when unknown. */
function categoryDir(categoryId) {
  const catalog = scanCatalog();
  const found = (catalog.allCategories || []).find((category) => category.id === categoryId);
  return found ? found.dir : null;
}

/** The next free "NN - " ordering prefix, so new folders sort after the rest. */
function nextOrderPrefix(root) {
  let highest = 0;
  try {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const match = /^\s*(\d{1,3})\s*[-._)]/.exec(entry.name);
      if (match) highest = Math.max(highest, Number(match[1]));
    }
  } catch {
    /* unreadable root — start from 1 */
  }
  return String(Math.min(highest + 1, 999)).padStart(2, '0');
}

/**
 * Creates a new category folder with its metadata sidecar.
 * Returns the existing one untouched when the id is already taken.
 *
 * `id` can be given explicitly, which matters when the display name would
 * slugify to something else — "Office & Documents" is the folder label, but
 * `office` is what every `_app.json` refers to.
 */
function createCategory({ id: wantedId, name, nameAr, icon, color } = {}) {
  const label = String(name || '').trim();
  if (!label) return { ok: false, error: 'A category name is required.' };

  const root = ensureRoot();
  if (!root) return { ok: false, error: 'No writable software folder.' };

  const id = slugify(wantedId || label);
  const existing = categoryDir(id);
  if (existing) return { ok: true, id, dir: existing, created: false };

  const folder = `${nextOrderPrefix(root)} - ${safeFolderName(label, 'Category')}`;
  const dir = path.join(root, folder);
  if (!isInside(root, dir)) return { ok: false, error: 'Invalid category name.' };

  try {
    fs.mkdirSync(dir, { recursive: true });
    writeJson(path.join(dir, '_category.json'), {
      id,
      name: label,
      nameAr: nameAr || null,
      icon: icon || 'ti-folder',
      color: color || null,
    });
  } catch (err) {
    return { ok: false, error: err.message };
  }

  scanCatalog({ force: true });
  return { ok: true, id, dir, created: true };
}

/* ── Copying ──────────────────────────────────────────────────────── */

// Below this, a plain copyFile (a single kernel-level CopyFileEx on Windows) is
// both faster and simpler than streaming. Above it, the copy takes long enough
// that a real progress bar is worth the streaming overhead.
const STREAM_THRESHOLD = 32 * 1024 * 1024;
const COPY_CHUNK = 4 * 1024 * 1024;
// Only a guard against a folder without end. Big setups go a dozen levels deep,
// and a file left behind is one the setup asks for half-way through.
const MAX_COPY_DEPTH = 64;

function cancelledError() {
  const err = new Error('Cancelled');
  err.code = 'CANCELLED';
  return err;
}

/**
 * Walks a source list into a flat plan of files, and their total byte count.
 *
 * `rootName` renames the top-level entry in the copy (used on export, where the
 * destination may already hold something with that name).
 */
function planCopy(sources, rootName) {
  const files = [];
  let total = 0;

  const walk = (absolute, relative, depth) => {
    let stat;
    try {
      stat = fs.statSync(absolute);
    } catch {
      return;
    }
    if (stat.isFile()) {
      files.push({ src: absolute, rel: relative, size: stat.size });
      total += stat.size;
      return;
    }
    if (!stat.isDirectory() || depth > MAX_COPY_DEPTH) return;
    let entries;
    try {
      entries = fs.readdirSync(absolute, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      // Symlinks are skipped: following one could copy half the drive, or walk
      // straight back out of the library.
      if (entry.isSymbolicLink()) continue;
      walk(path.join(absolute, entry.name), path.join(relative, entry.name), depth + 1);
    }
  };

  for (const source of sources) {
    walk(source, sources.length === 1 && rootName ? rootName : path.basename(source), 0);
  }
  return { files, total };
}

function copyStream(src, dest, onBytes, token) {
  return new Promise((resolve, reject) => {
    const read = fs.createReadStream(src, { highWaterMark: COPY_CHUNK });
    const write = fs.createWriteStream(dest);
    let settled = false;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      read.destroy();
      write.destroy();
      reject(err);
    };

    const unsubscribe = token?.onCancel ? token.onCancel(() => fail(cancelledError())) : null;

    read.on('data', (chunk) => onBytes(chunk.length));
    read.on('error', fail);
    write.on('error', fail);
    write.on('finish', () => {
      if (settled) return;
      settled = true;
      unsubscribe?.();
      resolve();
    });

    read.pipe(write);
  });
}

/**
 * Copies a planned file list into `destRoot`, reporting progress as it goes.
 * Cancellation is checked between files and inside a large one.
 */
async function copyPlan(plan, destRoot, onProgress, token) {
  let copied = 0;
  let lastEmit = 0;

  const report = (force) => {
    const now = Date.now();
    // A progress event per 4 MB chunk would flood the IPC channel; ~8/s is
    // plenty for a smooth bar.
    if (!force && now - lastEmit < 120) return;
    lastEmit = now;
    onProgress?.({ copied, total: plan.total });
  };

  for (const file of plan.files) {
    token?.throwIfCancelled?.();

    const dest = path.join(destRoot, file.rel);
    if (!isInside(destRoot, dest)) continue;

    await fsp.mkdir(path.dirname(dest), { recursive: true });

    if (file.size < STREAM_THRESHOLD) {
      await fsp.copyFile(file.src, dest);
      copied += file.size;
      report(false);
    } else {
      await copyStream(file.src, dest, (bytes) => {
        copied += bytes;
        report(false);
      }, token);
    }
  }

  report(true);
  return copied;
}

/* ── Looking at what is about to be added ─────────────────────────── */

/**
 * What the Add form shows for the files and folders that were dropped or chosen:
 * a name and a version read from the file name, the size, and in `by` who would
 * install it if it were installed directly (setup/setupType.js) — null for what
 * can only be downloaded.
 */
async function inspect(paths) {
  const list = (Array.isArray(paths) ? paths : []).filter((target) => typeof target === 'string');
  const items = await Promise.all(list.map(async (target) => {
    try {
      const stat = await fsp.stat(target);
      const directory = stat.isDirectory();
      const name = path.basename(target);
      const ext = directory ? '' : path.extname(name);
      const auto = cleanName(path.basename(name, ext));
      const program = programIn(target);
      const found = program && (await recogniseSetup(program));
      return {
        path: target,
        name,
        directory,
        size: stat.isFile() ? stat.size : 0,
        suggestedName: auto.name,
        suggestedVersion: auto.version,
        ext: ext.toLowerCase(),
        by: found ? whoInstalls(found) : null,
      };
    } catch {
      return null; // vanished between drop and inspect
    }
  }));
  return items.filter(Boolean);
}

/**
 * Who would install a program that is in the library already: 'itself', 'app',
 * 'person' — or null when it can only be downloaded.
 */
async function whoInstallsApp(appId) {
  const entry = getOfflineApp(appId);
  if (!entry?.canInstall) return null;
  const found = await recogniseSetup(entry.payload).catch(() => null);
  if (!found) return null;
  const written = !isScript(found) && entry.silentArgs?.length > 0;
  return whoInstalls(found, { switches: written ? entry.silentArgs : null });
}

/* ── Adding an app ────────────────────────────────────────────────── */

const IMAGE_EXT = new Set(['.png', '.ico', '.jpg', '.jpeg', '.webp', '.bmp']);

/** Copies the chosen icon in beside the payload; returns its file name. */
function copyIcon(iconPath, destDir) {
  const ext = path.extname(String(iconPath || '')).toLowerCase();
  if (!IMAGE_EXT.has(ext)) return null;
  const name = `icon${ext}`;
  try {
    fs.copyFileSync(iconPath, path.join(destDir, name));
    return name;
  } catch {
    return null;
  }
}

/**
 * Adds one app to the library.
 *
 * @param {object}   input
 * @param {string[]} input.sources      Files and/or folders to copy in
 * @param {string}   input.name         Display name (required)
 * @param {string[]} input.categories   Category ids — the first is the shelf it
 *                                      physically lives on, the rest are extra
 *                                      placements recorded in _app.json
 * @param {string}  [input.desc]        Description; auto-generated when blank
 * @param {string}  [input.iconPath]    Image to use as the tile icon
 * @param {boolean} [input.directInstall] Install it directly from the app instead
 *                                      of saving it to Downloads
 * @param {function}[onProgress]        ({ stage, percent, message })
 * @param {object}  [token]             CancellationToken
 */
async function addApp(input = {}, onProgress, token) {
  const sources = (Array.isArray(input.sources) ? input.sources : []).filter(
    (file) => typeof file === 'string' && fs.existsSync(file),
  );
  if (sources.length === 0) throw new Error('Choose at least one file or folder to add.');

  const displayName = String(input.name || '').trim() || cleanName(path.basename(sources[0], path.extname(sources[0]))).name;
  if (!displayName) throw new Error('An app name is required.');

  const wanted = (Array.isArray(input.categories) ? input.categories : [])
    .map((id) => slugify(String(id)))
    .filter(Boolean);
  const unique = [...new Set(wanted)];
  if (unique.length === 0) throw new Error('Choose at least one category.');

  const root = ensureRoot();
  if (!root) throw new Error('No writable software folder — connect the drive or run as administrator.');
  // Fail here with a sentence that names the folder, rather than several
  // hundred megabytes later with a bare EPERM from the middle of a copy.
  if (!canWrite(root)) {
    throw new Error(`The software folder is read-only (${root}) — unlock the drive, or run the app as administrator.`);
  }

  // Every selected category must exist as a folder, otherwise the extra
  // placements would silently point at nothing.
  for (const id of unique) {
    if (categoryDir(id)) continue;
    // A shelf the picker offered but that no longer exists on disk (someone
    // deleted the folder in Explorer mid-form). Recreate it under the id the
    // form asked for, so the reference in _app.json still resolves.
    const label = String(input.categoryNames?.[id] || id).trim();
    const created = createCategory({ id, name: label });
    if (!created.ok) throw new Error(`Could not create the category "${label}".`);
  }

  const primaryDir = categoryDir(unique[0]);
  if (!primaryDir) throw new Error('The selected category no longer exists — rescan and try again.');

  const destDir = uniqueDir(primaryDir, safeFolderName(displayName));
  if (!isInside(root, destDir)) throw new Error('Invalid app name.');

  onProgress?.({ stage: 'preparing', percent: 0, message: 'Measuring files…' });
  const plan = planCopy(sources);
  if (plan.files.length === 0) throw new Error('Nothing to copy — the selection is empty.');

  await fsp.mkdir(destDir, { recursive: true });

  try {
    token?.throwIfCancelled?.();

    await copyPlan(plan, destDir, ({ copied, total }) => {
      onProgress?.({
        stage: 'copying',
        percent: total > 0 ? Math.min(99, Math.round((copied / total) * 100)) : 0,
        copied,
        total,
        message: 'Copying into the software folder…',
      });
    }, token);

    token?.throwIfCancelled?.();
    onProgress?.({ stage: 'finishing', percent: 99, message: 'Writing app details…' });

    const iconFile = input.iconPath ? copyIcon(input.iconPath, destDir) : null;

    // A single dropped file gets an explicit `run`, so the payload is exact
    // rather than whatever the folder heuristics would pick later.
    const single = sources.length === 1 && plan.files.length === 1 ? plan.files[0].rel : null;

    writeJson(path.join(destDir, '_app.json'), {
      name: displayName,
      nameAr: String(input.nameAr || '').trim() || null,
      desc: String(input.desc || '').trim() || null,
      descAr: String(input.descAr || '').trim() || null,
      version: String(input.version || '').trim() || null,
      categories: unique,
      icon: iconFile,
      run: single,
      directInstall: input.directInstall === true,
      managed: true,
      addedAt: new Date().toISOString(),
    });
  } catch (err) {
    // A half-copied app in the library is worse than no app: it would show up
    // in the list and fail at install time.
    await fsp.rm(destDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }

  // A batch rescans once at the end instead of once per app — on a fifty-item
  // drop that is the difference between a snappy import and a minute of the
  // scanner re-walking a library that grows under it.
  const catalog = input.deferScan ? { allCategories: [] } : scanCatalog({ force: true });
  const added = (catalog.allCategories || [])
    .flatMap((category) => category.apps)
    .find((app) => app.dir === destDir);

  onProgress?.({ stage: 'done', percent: 100, message: 'Added to the library' });

  return {
    ok: true,
    appId: added?.id || null,
    name: displayName,
    categories: unique,
    dir: destDir,
    bytes: plan.total,
  };
}

/**
 * Adds SEVERAL apps in one pass — one app per item, not one app made of many
 * files.
 *
 * This is the other half of what a drop can mean. Dropping `Setup.exe` plus its
 * `data/` folder is one program; dropping twelve installers is twelve programs,
 * and making the admin fill the same form twelve times is the difference
 * between a usable tool and a chore. So the metadata for each one is derived
 * from its own file name (the caller passes what `inspect` already worked out)
 * and the only thing actually chosen by hand is the shelf they all land on.
 *
 * One failure never sinks the batch: each item is independent, the rest carry
 * on, and the caller is told exactly which ones did not make it.
 *
 * @param {object}   batch
 * @param {object[]} batch.items       Per-app inputs, same shape as addApp's
 * @param {string[]} batch.categories  Shared category ids
 * @param {function}[onProgress]       ({ stage, percent, index, count, … })
 * @param {object}  [token]            CancellationToken
 */
async function addApps(batch = {}, onProgress, token) {
  const items = (Array.isArray(batch.items) ? batch.items : []).filter(
    (item) => item && Array.isArray(item.sources) && item.sources.length > 0,
  );
  if (items.length === 0) throw new Error('Choose at least one file or folder to add.');

  const count = items.length;
  const added = [];
  const failed = [];

  // Overall progress is weighted per item rather than per byte: a folder's size
  // is only known once it has been walked, and walking every item up front
  // would stall the whole batch behind a scan it is about to do anyway.
  const share = 100 / count;

  for (let index = 0; index < count; index += 1) {
    const item = items[index];
    const label = String(item.name || '').trim() || path.basename(item.sources[0]);

    try {
      token?.throwIfCancelled?.();

      const result = await addApp(
        {
          ...item,
          categories: item.categories || batch.categories,
          categoryNames: batch.categoryNames,
          deferScan: true,
        },
        (progress) => {
          const within = Math.max(0, Math.min(100, progress.percent ?? 0));
          onProgress?.({
            ...progress,
            index: index + 1,
            count,
            currentName: label,
            batch: true,
            percent: Math.min(99, Math.round(index * share + (within * share) / 100)),
            message: `${label} — ${index + 1}/${count}`,
          });
        },
        token,
      );
      added.push({ name: result.name, appId: result.appId, bytes: result.bytes });
    } catch (err) {
      if (err.code === 'CANCELLED') {
        // Whatever already landed stays: those apps are complete and usable,
        // and silently deleting them would be a nastier surprise than a short
        // batch. The caller reports how far it got.
        scanCatalog({ force: true });
        const cancelled = new Error('Cancelled');
        cancelled.code = 'CANCELLED';
        cancelled.partial = { added, failed };
        throw cancelled;
      }
      failed.push({ name: label, error: err.message });
    }
  }

  scanCatalog({ force: true });
  onProgress?.({
    stage: 'done',
    percent: 100,
    index: count,
    count,
    batch: true,
    message: `${added.length}/${count} added to the library`,
  });

  return { ok: added.length > 0, added, failed, count };
}

/* ── Direct install, switched on or off later ─────────────────────── */

/** The details written in a file, {} without one, null when they are damaged. */
function readDetails(file) {
  if (!fs.existsSync(file)) return {};
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Says which programs install directly from the app (see offlineCatalog.js for
 * where that is written). Only the one detail changes; everything else in those
 * files stays as it is, and a file that cannot be read is never replaced.
 *
 * @returns {{ ok: boolean, changed: number, failed: { name: string, reason: string }[] }}
 *          reason: gone | not-a-program | unreadable | read-only
 */
function setDirectInstall(appIds, on) {
  const failed = [];
  const looseFiles = new Map(); // details file → the entries it names
  let changed = 0;

  const attempt = (entries, write) => {
    try {
      const reason = write();
      if (reason) failed.push(...entries.map((entry) => ({ name: entry.name, reason })));
      else changed += entries.length;
    } catch {
      failed.push(...entries.map((entry) => ({ name: entry.name, reason: 'read-only' })));
    }
  };

  for (const appId of Array.isArray(appIds) ? appIds : []) {
    const entry = getOfflineApp(appId);
    if (!entry) {
      failed.push({ name: String(appId), reason: 'gone' });
    } else if (!entry.canInstall) {
      failed.push({ name: entry.name, reason: 'not-a-program' });
    } else if (entry.folderApp) {
      attempt([entry], () => {
        const file = path.join(entry.dir, '_app.json');
        // Details can also be in `app.json`, which `_app.json` takes over from.
        const details = readDetails(fs.existsSync(file) ? file : path.join(entry.dir, 'app.json'));
        if (!details) return 'unreadable';
        writeJson(file, { ...details, directInstall: on === true });
        return null;
      });
    } else {
      const atRoot = path.resolve(entry.dir) === path.resolve(resolveRoot() || '');
      const file = path.join(entry.dir, atRoot ? LIBRARY_MARKER : '_category.json');
      looseFiles.set(file, [...(looseFiles.get(file) || []), entry]);
    }
  }

  for (const [file, entries] of looseFiles) {
    attempt(entries, () => {
      const dir = path.dirname(file);
      const details = readDetails(fs.existsSync(file) ? file : path.join(dir, 'category.json'));
      if (!details) return 'unreadable';
      const names = entries.map((entry) => path.basename(entry.payload));
      const given = new Set(names.map((name) => name.toLowerCase()));
      const others = (Array.isArray(details.directInstall) ? details.directInstall : []).filter(
        (name) => typeof name === 'string' && !given.has(name.toLowerCase()) && fs.existsSync(path.join(dir, name)),
      );
      writeJson(file, { ...details, directInstall: on === true ? [...others, ...names] : others });
      return null;
    });
  }

  scanCatalog({ force: true });
  return { ok: changed > 0 && failed.length === 0, changed, failed };
}

/* ── Exporting (the "download" side) ──────────────────────────────── */

// Bookkeeping this app writes around an item. It was never uploaded, so it is
// never handed back.
const EXPORT_SKIP = new Set(['_app.json', 'app.json']);

/**
 * Destinations promised to a copy that is still running.
 *
 * Downloads overlap, and a name is only "taken" on disk once its first byte is
 * written. Two programs whose files share a name (both `setup.exe`, say) would
 * otherwise both be told the name is free and write over each other.
 */
const claimed = new Set();

/**
 * `Setup.exe` → `Setup (2).exe` — keeps the extension where it belongs — and
 * holds the name until `release()` is called.
 */
function claimName(parent, name, { folder = false } = {}) {
  const ext = folder ? '' : path.extname(name);
  const base = folder ? name : path.basename(name, ext);
  let candidate = name;
  for (let n = 2; ; n += 1) {
    const key = path.join(parent, candidate).toLowerCase();
    if (!claimed.has(key) && !fs.existsSync(path.join(parent, candidate))) {
      claimed.add(key);
      return { name: candidate, release: () => claimed.delete(key) };
    }
    candidate = `${base} (${n})${ext}`;
  }
}

/**
 * Works out what to hand back for an item — exactly what went in.
 *
 * A managed app folder is a wrapper: `Driver Booster/{_app.json, icon.png,
 * Driver Booster Portable/}`. Copying that wrapper out would return the
 * metadata and bury the real folder one level deeper than it started. So the
 * sidecars are dropped, and when a single thing remains, THAT is what was
 * uploaded and it is returned on its own — same name, same shape.
 */
function exportSources(entry) {
  if (!entry.folderApp) return { sources: [entry.payload], bare: true };

  let entries = [];
  try {
    entries = fs.readdirSync(entry.dir, { withFileTypes: true });
  } catch {
    return { sources: [entry.dir], bare: true };
  }

  // Only an icon this app copied in is dropped; one the uploader put there
  // themselves is part of their files.
  const ourIcon = entry.managed && entry.iconFile ? path.basename(entry.iconFile).toLowerCase() : null;

  const keep = entries
    .filter((item) => {
      const lower = item.name.toLowerCase();
      return !EXPORT_SKIP.has(lower) && lower !== ourIcon;
    })
    .map((item) => path.join(entry.dir, item.name));

  if (keep.length === 0) return { sources: [entry.dir], bare: true };
  return { sources: keep, bare: keep.length === 1 };
}

/**
 * Copies an item OUT of the library and onto the machine, byte for byte and
 * name for name — no unpacking, no installer, no extra folder around it.
 *
 * That is the whole contract: whatever was put in comes back out unchanged.
 * Reuses the planner and copier from `addApp`, so a 5 GB download gets the same
 * real progress bar and the same cancellation as a 5 GB upload.
 */
async function exportApp(appId, destRoot, onProgress, token) {
  const entry = getOfflineApp(appId);
  if (!entry) throw new Error('That item is no longer in the library.');

  const source = entry.folderApp ? entry.dir : entry.payload;
  if (!source || !fs.existsSync(source)) {
    throw new Error('The files are missing from the software folder — reconnect the drive and rescan.');
  }

  await fsp.mkdir(destRoot, { recursive: true });
  onProgress?.({ stage: 'preparing', percent: 0 });

  const { sources, bare } = exportSources(entry);

  // `bare`: one item, so it lands in the destination under its own name.
  // Otherwise the several uploaded items are grouped in a folder named after
  // the app, because they have to go somewhere.
  const wanted = bare ? path.basename(sources[0]) : safeFolderName(entry.name, 'Download');
  const claim = claimName(destRoot, wanted, { folder: !bare || isDirSync(sources[0]) });
  const finalPath = path.join(destRoot, claim.name);
  const copyRoot = bare ? destRoot : finalPath;

  try {
    const plan = bare ? planCopy(sources, claim.name) : planCopy(sources);
    if (plan.files.length === 0) throw new Error('There is nothing to copy.');
    await fsp.mkdir(copyRoot, { recursive: true });

    await copyPlan(plan, copyRoot, ({ copied, total }) => {
      onProgress?.({
        stage: 'copying',
        percent: total > 0 ? Math.min(99, Math.round((copied / total) * 100)) : 0,
        copied,
        total,
      });
    }, token);

    // Windows Security deletes some tools the moment they are written. Saying
    // "downloaded" about a file that is no longer there would be a lie.
    if (!fs.existsSync(finalPath)) throw new Error('Removed by Windows Security after copying.');

    return { ok: true, path: finalPath, name: claim.name, bytes: plan.total };
  } catch (err) {
    // A half-copied download is worse than none — the user would not know. Only
    // ever this item's own path, never destRoot: that is the user's Downloads.
    await fsp.rm(finalPath, { recursive: true, force: true }).catch(() => {});
    throw err;
  } finally {
    claim.release();
  }
}

/**
 * Copies what a setup needs into a folder of its own, from where it is run.
 *
 * The same files a download hands over, but laid out as they are in the library
 * and always complete: a setup looks for its data beside itself.
 *
 * @returns {{ file: string, dir: string, bytes: number }} `file` is what to run.
 * Fails with code MISSING (not in the library any more), REMOVED (the antivirus
 * took it away again) or CANCELLED — and then leaves nothing behind.
 */
async function copyForSetup(appId, destDir, onProgress, token) {
  const problem = (code, message) => Object.assign(new Error(message), { code });

  const entry = getOfflineApp(appId);
  if (!entry || !fs.existsSync(entry.payload)) {
    throw problem('MISSING', 'The files are missing from the software folder.');
  }

  const plan = planCopy(exportSources(entry).sources);
  const file = path.join(destDir, entry.folderApp ? path.relative(entry.dir, entry.payload) : path.basename(entry.payload));

  try {
    await fsp.mkdir(destDir, { recursive: true });
    await copyPlan(plan, destDir, onProgress, token);
    token?.throwIfCancelled?.();
    if (!fs.existsSync(file)) throw problem('REMOVED', 'Removed by Windows Security after copying.');
    return { file, dir: destDir, bytes: plan.total };
  } catch (err) {
    await fsp.rm(destDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
    throw err;
  }
}

/* ── Removing ─────────────────────────────────────────────────────── */

/**
 * Deletes an app that lives in its own folder inside the library.
 *
 * Only folder apps qualify. For a loose installer dropped straight into a
 * category, `dir` is the CATEGORY folder — deleting that would take the whole
 * shelf with it, so those are refused and handled in Explorer instead.
 */
async function removeApp(appId) {
  const entry = getOfflineApp(appId);
  if (!entry) return { ok: false, error: 'That app is not in the library any more.' };

  const root = ensureRoot();
  if (!root) return { ok: false, error: 'The software folder is not writable.' };

  if (!entry.folderApp) {
    return { ok: false, error: 'This is a single file inside a category — delete it from Explorer.' };
  }

  const dir = entry.dir;
  if (!dir || !isInside(root, dir) || path.resolve(dir) === path.resolve(root)) {
    return { ok: false, error: 'That app is outside the library folder.' };
  }
  // Depth guard: an app folder is always software/<category>/<app>, never a
  // category folder itself.
  if (path.relative(root, dir).split(path.sep).length < 2) {
    return { ok: false, error: 'That folder is a category, not an app.' };
  }

  try {
    await fsp.rm(dir, { recursive: true, force: true });
  } catch (err) {
    return { ok: false, error: err.message };
  }

  scanCatalog({ force: true });
  return { ok: true, removed: entry.name };
}

/* ── Watching ─────────────────────────────────────────────────────── */

let watcher = null;
let watchTimer = null;
let muted = 0;

/**
 * Watches the library folder so apps copied in from Explorer appear without
 * anyone pressing Rescan — the second way in, as promised in the README.
 *
 * Recursive watching is a single OS handle on Windows, so this costs nothing
 * while idle. Copying a big folder fires hundreds of events, hence the debounce:
 * one rescan once the dust settles, not one per file.
 */
function watchLibrary(onChange, { debounceMs = 1500 } = {}) {
  stopWatching();
  const root = ensureRoot();
  if (!root) return null;

  try {
    watcher = fs.watch(root, { recursive: true, persistent: false }, () => {
      if (muted > 0) return; // our own writes — the caller rescans explicitly
      clearTimeout(watchTimer);
      watchTimer = setTimeout(() => {
        scanCatalog({ force: true });
        onChange?.();
      }, debounceMs);
    });
    watcher.on('error', () => stopWatching());
  } catch (err) {
    console.warn('[library] folder watch unavailable:', err.message);
    watcher = null;
  }
  return watcher;
}

function stopWatching() {
  clearTimeout(watchTimer);
  watchTimer = null;
  try {
    watcher?.close();
  } catch {
    /* already gone */
  }
  watcher = null;
}

/** Suppresses watch events while the app itself writes to the library. */
async function withoutWatching(work) {
  muted += 1;
  try {
    return await work();
  } finally {
    // Let the last filesystem events drain before listening again, otherwise
    // our own copy triggers the rescan we just did by hand.
    setTimeout(() => {
      muted = Math.max(0, muted - 1);
    }, 400);
  }
}

module.exports = {
  DEFAULT_CATEGORIES,
  absorbShippedLibrary,
  recoverInterruptedUpdate,
  ensureLibrary,
  ensureRoot,
  isWritable,
  listCategories,
  createCategory,
  addApp,
  addApps,
  setDirectInstall,
  whoInstallsApp,
  inspect,
  exportApp,
  copyForSetup,
  removeApp,
  safeFolderName,
  watchLibrary,
  stopWatching,
  withoutWatching,
};
