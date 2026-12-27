/**
 * electron-builder configuration.
 *
 * The software library is placed into the packaged folder by hand in the
 * `afterPack` hook rather than declared as `extraFiles`. Two reasons, both
 * discovered the hard way:
 *
 *   1. `extraFiles` with a glob filter copies NOTHING for a nested layout.
 *      electron-builder tests directories against the same pattern list while
 *      it walks, so `**​/_category.json` never matches the folder `01 - Drivers`,
 *      the walk never descends into it, and the file inside is never seen. A
 *      build shipped with no `software` folder at all — the installed app then
 *      had no categories on a fresh machine and no way to explain why.
 *   2. Everything copied through `extraFiles` goes through the Windows
 *      code-signing transformer. That means electron-builder tries to sign
 *      every third-party `.exe` in the library — hundreds of them for a single
 *      portable app. It is slow, and with a certificate configured it would
 *      re-sign other people's installers, destroying their signatures.
 *
 * `afterPack` runs after the extra-file copy and before signing, and the signer
 * only walks the top level of the output folder plus `resources/`, so a
 * `library-seed/` directory placed there is left strictly alone. NSIS packs the
 * folder afterwards, so the library still ships inside the installer.
 *
 *   npm run dist        → setup WITH the whole software/ library inside it.
 *                         This is the default on purpose: the product is a
 *                         service drive, and a setup that installs the app but
 *                         none of the software is not the product.
 *   npm run dist:lite   → setup with the empty category scaffold only (small,
 *                         easy to send — ideal for updating a PC that
 *                         already has its library). The technician fills the library
 *                         afterwards from the Library page, or by dropping a
 *                         software/ folder next to the installed exe.
 *                         This is also the setup that updates are made of: it is
 *                         what the release workflow publishes on GitHub.
 */
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { updateFeed } = require('./scripts/update-feed.cjs');
const { notesFor } = require('./scripts/changelog.cjs');

// Opt OUT explicitly. Anything else — including an unset variable — ships the
// library, because "I built the installer and the categories were empty" is a
// far worse failure than a large file.
const bundleLibrary = process.env.SF_BUNDLE_LIBRARY !== '0';

// installer.nsh reads this while the setup is compiled (see sfDropInstallerCopy).
process.env.SF_SETUP_KIND = bundleLibrary ? 'full' : 'lite';

/*
 * ── Updates ──
 *
 * Every setup carries the address of the GitHub repository its updates come from
 * (scripts/update-feed.cjs explains where it is found). Built without one, the app
 * works exactly as before and says in Settings that this build has no updates.
 * The release workflow will not build without one.
 */
const feed = updateFeed();
if (feed) {
  console.log(`[build] updates from github.com/${feed.owner}/${feed.repo} (from ${feed.source})`);
} else if (process.env.CI) {
  throw new Error('No GitHub repository to publish updates to: see docs/RELEASING.md.');
} else {
  console.warn('[build] no GitHub repository found: this setup will not update itself (docs/RELEASING.md).');
}

const version = require('./package.json').version;

const SOFTWARE_DIR = path.join(__dirname, 'software');
const LIBRARY_ROOT_FILES = ['_library.json', 'README.txt'];

const exists = (target) => {
  try {
    return fs.existsSync(target);
  } catch {
    return false;
  }
};

/** Total bytes under a directory — only so the build can report what it made. */
function measure(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += measure(full);
    else if (entry.isFile()) {
      try {
        total += fs.statSync(full).size;
      } catch {
        /* vanished mid-build — not worth failing over */
      }
    }
  }
  return total;
}

/**
 * Copies the library into `<packed>/library-seed`, i.e. `$INSTDIR\library-seed`
 * once installed.
 *
 * Not into `software/` directly, on purpose. On an update, `software/` already
 * holds the technician's own library; unpacking over it would overwrite their
 * files with ours. Instead the app takes in only what is missing on its first
 * run (electron/services/library.js — absorbShippedLibrary) and deletes the
 * seed. A fresh install ends up with exactly the same `software/` as before.
 */
async function copyLibrary(context) {
  const dest = path.join(context.appOutDir, 'library-seed');

  if (!exists(SOFTWARE_DIR)) {
    console.warn('[build] no software/ folder — the app will create the category scaffold on first run.');
    return;
  }

  await fsp.rm(dest, { recursive: true, force: true });

  if (bundleLibrary) {
    await fsp.cp(SOFTWARE_DIR, dest, { recursive: true });
    const bytes = measure(dest);
    console.log(`[build] library bundled: ${(bytes / 1024 ** 3).toFixed(2)} GB in ${dest}`);
    return;
  }

  // Scaffold only: the category folders and their sidecars, no programs. Named
  // file by file so a path either exists at build time or it does not — no
  // glob semantics to guess at.
  await fsp.mkdir(dest, { recursive: true });
  let copied = 0;

  for (const name of LIBRARY_ROOT_FILES) {
    const from = path.join(SOFTWARE_DIR, name);
    if (!exists(from)) continue;
    await fsp.copyFile(from, path.join(dest, name));
    copied += 1;
  }

  for (const entry of fs.readdirSync(SOFTWARE_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const sidecar = path.join(SOFTWARE_DIR, entry.name, '_category.json');
    if (!exists(sidecar)) continue;
    const dir = path.join(dest, entry.name);
    await fsp.mkdir(dir, { recursive: true });
    await fsp.copyFile(sidecar, path.join(dir, '_category.json'));
    copied += 1;
  }

  console.log(`[build] scaffold only — ${copied} file(s), no programs.`);
}

/*
 * ── Identity: what makes every new setup an UPDATE of the installed app ──
 *
 * Setup finds the copy already installed through a GUID derived from appId,
 * reads its install folder from the registry, removes the old program files
 * and puts the new ones in the same place. Three values decide whether that
 * happens, and none of them may ever change:
 *
 *   appId           → the upgrade GUID (also pinned below as nsis.guid), the
 *                     taskbar identity and the notification identity
 *   executableName  → the .exe file name. Setup checks for the running app by
 *                     this name, taskbar pins point at it, and — easy to miss —
 *                     the install folder must contain it: change it and an
 *                     update would install into a NEW sub-folder, leaving the
 *                     library behind in the old one.
 *   package.json name → where settings live (main.js pins it as well)
 *
 * The brand people see — window, shortcuts, Start menu, Apps & features, Task
 * Manager — is productName, and that can change freely. That is how the app
 * became Sajad Tech while every v2.0 install still updates in place.
 */
module.exports = {
  appId: 'iq.sajjadtech.serviceflash',
  productName: 'Sajad Tech',
  executableName: 'Service Flash USB',
  copyright: 'Copyright © 2026 Sajad Tech',
  // The icons reach the app through dist/ (Vite copies public/) and through
  // extraResources below — listing them here as well only packed a third copy.
  files: ['dist/**/*', 'electron/**/*', 'package.json'],
  // PowerShell runs this one, and it cannot look inside app.asar.
  asarUnpack: ['electron/services/setup/watcher.ps1'],

  afterPack: copyLibrary,

  extraResources: [
    { from: 'public/icon.png', to: 'icon.png' },
    // Shipped under its own name because Windows caches icons by path: under
    // the old one, PCs that had cached the previous icon kept drawing it. Give
    // a redesigned icon a new name here, in main.js and in installer.nsh.
    { from: 'public/icon.ico', to: 'sajad-tech.ico' },
  ],

  directories: { buildResources: 'public', output: 'release' },

  // owner/repo are only ever the real ones (see above). A setup that carries the
  // library is never published as an update, so it writes no latest.yml — but it
  // still knows where updates come from, and takes the next one like any other.
  publish: feed
    ? {
      provider: 'github',
      owner: feed.owner,
      repo: feed.repo,
      releaseType: 'release',
      ...(bundleLibrary ? { publishAutoUpdate: false } : {}),
    }
    : null,

  // This version's notes from CHANGELOG.md travel in latest.yml: the app shows
  // them as "What's new" before anything is downloaded.
  releaseInfo: notesFor(version) ? { releaseNotes: notesFor(version) } : {},

  // A bundled library is mostly already-compressed program data: LZMA would
  // spend a long time achieving almost nothing, and every minute of that is
  // paid again on the technician's machine while the setup unpacks.
  compression: bundleLibrary ? 'store' : 'normal',

  win: {
    target: 'nsis',
    icon: 'public/icon.ico',
    // asInvoker, deliberately. Setups that need administrator rights run from a
    // helper that asks for them once per list (electron/setupHelper.js), so the
    // app itself does not need them — and demanding them up front cost far more
    // than it bought. It put a UAC prompt in front of every launch, made the app
    // unusable on an account without administrator rights, and silently broke
    // drag-and-drop, because Windows refuses to pass drops from a normal Explorer
    // window to an elevated one.
    requestedExecutionLevel: 'asInvoker',
  },

  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    // Per-user install → $INSTDIR is writable without UAC, which is what lets
    // the app add software to its own library, extract icons and write
    // _app.json exactly as it does when run from source.
    perMachine: false,
    installerIcon: 'public/icon.ico',
    uninstallerIcon: 'public/icon.ico',
    installerHeaderIcon: 'public/icon.ico',
    // Generated from the brand portrait by `npm run brand`.
    installerSidebar: 'build/installerSidebar.bmp',
    uninstallerSidebar: 'build/installerSidebar.bmp',
    installerHeader: 'build/installerHeader.bmp',
    // The GUID electron-builder derives from appId, written out so the upgrade
    // identity can never move, even if appId were edited by mistake.
    guid: '5f24fa25-f919-5c35-a422-40fe9a3dd285',
    // The old shortcuts ("Sajad Service USB") are removed by the previous
    // version's uninstaller during the update and recreated under this name.
    shortcutName: 'Sajad Tech',
    uninstallDisplayName: 'Sajad Tech',
    include: 'build/installer.nsh',
    deleteAppDataOnUninstall: false,
    // The lite setup is what updates are made of: with a blockmap beside it, an
    // installed copy downloads only the parts that changed. Hashing a multi-
    // gigabyte setup with the library into one would cost minutes for nothing.
    differentialPackage: !bundleLibrary,
    // GitHub turns spaces in file names into dots, so the published names have none.
    artifactName: bundleLibrary ? 'Sajad-Tech-Setup-${version}-with-library.${ext}' : 'Sajad-Tech-Setup-${version}.${ext}',
  },
};
