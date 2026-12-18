/**
 * Stamps the app icon (the Sajad Tech portrait) onto the development electron.exe.
 *
 * Why this exists
 * ---------------
 * A packaged build gets the icon for free: electron-builder embeds
 * public/icon.ico into the shipped .exe, so Windows shows our icon in the
 * taskbar, Alt-Tab and the Start menu.
 *
 * `npm run dev` runs node_modules/electron/dist/electron.exe instead, and that
 * binary still carries Electron's own atom icon. BrowserWindow's `icon` option
 * fixes the window and Alt-Tab, but the Windows taskbar button resolves its
 * image from the running executable whenever the app's AppUserModelID has no
 * registered shortcut — which is exactly the situation in development. The
 * result is our icon everywhere except the one place you look most.
 *
 * So we patch the icon resource of the dev binary directly, once, and record a
 * marker so later runs are a stat and a hash rather than a rewrite.
 *
 * Nothing here is allowed to fail the build. A missing binary, a locked file
 * (Electron already running), an unexpected platform — all of them warn and
 * exit 0. The icon is a nicety; `npm run dev` must still start without it.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const ICON = path.join(ROOT, 'public', 'icon.ico');
const ELECTRON_EXE = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const MARKER = path.join(ROOT, 'node_modules', '.electron-dev-icon');

function note(message) {
  // One quiet line. This runs on every `npm run dev`, so it must not shout.
  console.log(`[dev-icon] ${message}`);
}

function main() {
  if (process.platform !== 'win32') return; // Only Windows reads exe icons.

  if (!fs.existsSync(ICON)) return note('public/icon.ico missing — skipped.');
  if (!fs.existsSync(ELECTRON_EXE)) return note('electron not installed yet — skipped.');

  // The marker ties the stamp to both the icon we used and the binary we
  // stamped, so `npm install` pulling a fresh electron re-triggers the stamp.
  const stamp = crypto
    .createHash('sha1')
    .update(fs.readFileSync(ICON))
    .update(String(fs.statSync(ELECTRON_EXE).size))
    .digest('hex');

  try {
    if (fs.readFileSync(MARKER, 'utf8').trim() === stamp) return; // Already done.
  } catch {
    /* No marker yet — fall through and stamp. */
  }

  const rcedit = path.join(
    ROOT,
    'node_modules',
    'rcedit',
    'bin',
    process.arch === 'ia32' ? 'rcedit.exe' : 'rcedit-x64.exe',
  );
  if (!fs.existsSync(rcedit)) return note('rcedit not installed — skipped.');

  try {
    execFileSync(rcedit, [ELECTRON_EXE, '--set-icon', ICON], { stdio: 'pipe' });
  } catch (err) {
    // Overwhelmingly this is "the file is in use" because a dev Electron is
    // still open. Say so plainly instead of dumping a Win32 error.
    const reason = /EBUSY|EPERM|access|used by another/i.test(String(err.stderr || err.message))
      ? 'electron.exe is running — close it and rerun to apply'
      : String(err.stderr || err.message).trim().split('\n')[0];
    return note(`could not set the dev icon (${reason}).`);
  }

  // The size changes after stamping, so recompute the marker from the new file.
  const settled = crypto
    .createHash('sha1')
    .update(fs.readFileSync(ICON))
    .update(String(fs.statSync(ELECTRON_EXE).size))
    .digest('hex');

  try {
    fs.writeFileSync(MARKER, settled);
  } catch {
    /* Marker is an optimisation; losing it only costs one extra stamp. */
  }

  note('app icon applied to the development electron.exe.');
}

try {
  main();
} catch (err) {
  note(`skipped (${err.message}).`);
}
