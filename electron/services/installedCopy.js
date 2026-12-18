const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

/**
 * Was this copy put here by the setup — or is it a folder someone copied?
 *
 * It matters for updates. A new version goes where Windows says the app is
 * installed. Started from a copied folder (a USB stick, say), an update would
 * not touch that folder: it would quietly install a second copy on whatever PC
 * the stick happens to be in. Those copies therefore do not update themselves.
 *
 * Setup leaves two traces: its uninstaller beside the program, and the install
 * folder in the registry. The first travels along when the folder is copied;
 * the second does not, so both have to fit.
 */

const REG = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');

/**
 * Does this registry key hold this very folder? true, false, or null when
 * Windows would not say.
 *
 * The folder is handed over as the thing to find and only the exit code is
 * read. Reading the value back would go through the old console code page, which
 * turns an account name like سجاد into question marks.
 */
function registryHolds(key, folder) {
  return new Promise((resolve) => {
    execFile(REG, ['query', key, '/f', folder, '/d', '/e'], { windowsHide: true, timeout: 10000 }, (err) => {
      if (!err) resolve(true);
      else resolve(err.code === 1 ? false : null);
    });
  });
}

function hasUninstaller(folder) {
  try {
    return fs.readdirSync(folder).some((name) => /^uninstall .+\.exe$/i.test(name));
  } catch {
    return false;
  }
}

/**
 * @param {object} options
 * @param {string} options.exePath  this app's executable
 * @param {string} options.guid     the identity setup registers under
 */
async function isInstalledCopy({ exePath, guid }) {
  const folder = path.dirname(exePath);
  if (!hasUninstaller(folder)) return false;

  // For this user, or for everyone on the PC.
  const answers = await Promise.all(
    ['HKCU', 'HKLM'].map((hive) => registryHolds(`${hive}\\Software\\${guid}`, folder)),
  );
  if (answers.includes(true)) return true;
  // Some PCs forbid the registry tools. Then the uninstaller has to do.
  return answers.includes(null);
}

module.exports = { isInstalledCopy, registryHolds };
