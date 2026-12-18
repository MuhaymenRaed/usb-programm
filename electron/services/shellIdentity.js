const fs = require('fs');
const path = require('path');

/**
 * Who Windows thinks this app is — and which icon it draws for it.
 * ─────────────────────────────────────────────────────────────────────────────
 * The taskbar does not simply use the window's icon. It takes the app's
 * AppUserModelID, looks for a Start Menu shortcut carrying the same id, and
 * draws THAT shortcut's icon. So the icon is only right when exactly one
 * shortcut claims the id and it points at our icon. Two things broke that:
 *
 *   · Running the project from source registered its own `Electron.lnk` under
 *     the same id (Electron does this the first time an app notifies), pointing
 *     at the development electron.exe. Windows found it first, and the
 *     installed Sajad Tech wore the old bolt on the taskbar while its desktop
 *     shortcut showed the portrait. Development now has an id of its own.
 *   · Electron invents a new notification CLSID on every run unless it is given
 *     one, and rewrites the Start Menu shortcut to record it — dropping the
 *     shortcut's icon as it does. The CLSID is fixed now.
 *
 * `repairShortcuts` puts right what is already on a PC: it runs on the first
 * launch after an update, and quietly again later on every launch.
 */

const APP_ID = 'iq.sajjadtech.serviceflash';
const DEV_APP_ID = `${APP_ID}.dev`;

/**
 * The identity setup registers the app under — the same GUID as `nsis.guid` in
 * electron-builder.config.js (a test keeps the two in step). It is how the app
 * recognises an installed copy of itself.
 */
const INSTALL_GUID = '5f24fa25-f919-5c35-a422-40fe9a3dd285';

/** Fixed for good: Windows stores it in the shortcut and in Action Center. */
const TOAST_CLSID = '{8E2F6A41-5B0D-4C7E-9A36-D14C7B5F2E90}';

const samePath = (a, b) =>
  Boolean(a) && Boolean(b) && path.normalize(a).toLowerCase() === path.normalize(b).toLowerCase();

/** The places whose shortcuts decide a taskbar icon: Start Menu and pins. */
function shortcutDirs(appData) {
  const pinned = path.join(appData, 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned');
  const dirs = [
    path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(pinned, 'TaskBar'),
  ];
  try {
    const implicit = path.join(pinned, 'ImplicitAppShortcuts');
    for (const entry of fs.readdirSync(implicit, { withFileTypes: true })) {
      if (entry.isDirectory()) dirs.push(path.join(implicit, entry.name));
    }
  } catch {
    /* nothing was ever pinned from a running window */
  }
  return dirs;
}

/**
 * Makes every shortcut to this app show our icon, and stops any other shortcut
 * from answering to our id. Nothing is ever deleted: a stranger keeps working,
 * it only loses a claim that was never its own.
 *
 * @param {object}   options
 * @param {object}   options.shell     Electron's `shell` (reads/writes .lnk)
 * @param {string[]} options.dirs
 * @param {string}   options.exePath   this app's executable
 * @param {string}   options.iconPath  the .ico to show
 * @returns {{ fixed: string[], released: string[] }}
 */
function repairShortcuts({ shell, dirs, exePath, iconPath }) {
  const result = { fixed: [], released: [] };

  for (const dir of dirs) {
    let names = [];
    try {
      names = fs.readdirSync(dir).filter((name) => name.toLowerCase().endsWith('.lnk'));
    } catch {
      continue; // the folder does not exist on this PC
    }

    for (const name of names) {
      const file = path.join(dir, name);
      try {
        const link = shell.readShortcutLink(file);

        if (samePath(link.target, exePath)) {
          const right = samePath(link.icon, iconPath)
            && link.appUserModelId === APP_ID
            && String(link.toastActivatorClsid || '').toUpperCase() === TOAST_CLSID;
          if (right) continue;
          const ok = shell.writeShortcutLink(file, 'update', {
            target: link.target,
            icon: iconPath,
            iconIndex: 0,
            appUserModelId: APP_ID,
            toastActivatorClsid: TOAST_CLSID,
          });
          if (ok) result.fixed.push(file);
        } else if (link.appUserModelId === APP_ID) {
          const ok = shell.writeShortcutLink(file, 'update', {
            target: link.target,
            appUserModelId: DEV_APP_ID,
          });
          if (ok) result.released.push(file);
        }
      } catch {
        /* not a readable shortcut, or not ours to write — leave it alone */
      }
    }
  }
  return result;
}

module.exports = { APP_ID, DEV_APP_ID, INSTALL_GUID, TOAST_CLSID, shortcutDirs, repairShortcuts };
