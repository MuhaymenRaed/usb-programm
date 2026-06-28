const { spawn } = require('child_process');
const path       = require('path');

/**
 * Executes an installer silently and resolves when the process exits.
 *
 * .exe files are spawned directly with the provided args.
 * .msi files are routed through msiexec.exe with /i prepended.
 *
 * windowsHide: true keeps the installer window off-screen entirely.
 * The process inherits no stdio so UAC dialogs still surface normally.
 *
 * @param {string}   installerPath - Absolute path to the downloaded installer
 * @param {string[]} args          - Silent installation arguments from the manifest
 * @returns {Promise<{ exitCode: number, rebootRequired: boolean }>}
 */
function runSilentInstall(installerPath, args) {
  return new Promise((resolve, reject) => {
    const ext  = path.extname(installerPath).toLowerCase();
    const isMsi = ext === '.msi';

    const cmd     = isMsi ? 'msiexec.exe' : installerPath;
    const cmdArgs = isMsi ? ['/i', installerPath, ...args] : args;

    const proc = spawn(cmd, cmdArgs, {
      windowsHide: true,
      detached:    false,
      stdio:       'ignore',
    });

    proc.on('error', err => {
      if (err.code === 'UNKNOWN') {
        // Spawning an EXE that requires elevation and UAC was denied
        reject(new Error('Installation cancelled — UAC prompt was denied.'));
      } else {
        reject(new Error(`Installer process error: ${err.message}`));
      }
    });

    proc.on('close', exitCode => {
      switch (exitCode) {
        case 0:
          return resolve({ exitCode, rebootRequired: false });
        case 3010:
          // Standard Windows "success but reboot required" code (common for MSIs)
          return resolve({ exitCode, rebootRequired: true });
        case 1602:
          return reject(new Error('Installation cancelled by user.'));
        case 1603:
          return reject(new Error('Fatal error during installation (exit 1603). Try running as administrator.'));
        default:
          return reject(new Error(`Installer exited with code ${exitCode}.`));
      }
    });
  });
}

module.exports = { runSilentInstall };
