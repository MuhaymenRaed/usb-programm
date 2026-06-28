const { spawn } = require('child_process');
const fs        = require('fs');
const path      = require('path');

/**
 * Installs an app through the Windows Package Manager (winget).
 *
 * winget downloads the current installer, verifies the publisher hash and runs
 * the correct silent arguments itself, so this module only has to launch it,
 * stream progress and interpret the exit code. When the host app runs elevated
 * (see main.js relaunch-as-admin), winget installs machine-wide with no UAC
 * prompt and no "needs administrator" (1603) failures.
 */

let cachedWingetExe;

/**
 * Resolves a usable winget executable path.
 * Prefers the per-user App-Execution alias, then the packaged WindowsApps
 * location, then bare `winget` (resolved via PATH at spawn time).
 * @returns {string|null}
 */
function resolveWingetExe() {
  if (cachedWingetExe !== undefined) return cachedWingetExe;

  const candidates = [];
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps', 'winget.exe'));
  }
  // Machine-wide install location (readable when elevated)
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const windowsApps = path.join(programFiles, 'WindowsApps');
  try {
    const dirs = fs.readdirSync(windowsApps)
      .filter((d) => d.startsWith('Microsoft.DesktopAppInstaller_'));
    for (const d of dirs) candidates.push(path.join(windowsApps, d, 'winget.exe'));
  } catch { /* not readable without elevation — fine, alias usually works */ }

  for (const c of candidates) {
    try { if (fs.existsSync(c)) { cachedWingetExe = c; return c; } } catch { /* ignore */ }
  }
  // Last resort: rely on PATH (works in most shells/elevated sessions).
  cachedWingetExe = 'winget';
  return cachedWingetExe;
}

/** Quick availability probe used at startup. */
function isWingetAvailable() {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    try {
      const proc = spawn(resolveWingetExe(), ['--version'], { windowsHide: true });
      proc.on('error', () => finish(false));
      proc.on('close', (code) => finish(code === 0));
      setTimeout(() => { try { proc.kill(); } catch {} finish(false); }, 8000);
    } catch { finish(false); }
  });
}

const STAGE = Object.freeze({
  FETCHING:    'fetching_manifest',
  DOWNLOADING: 'downloading',
  INSTALLING:  'installing',
  DONE:        'done',
  ERROR:       'error',
});

// winget HRESULT exit codes that mean "nothing to do / already current".
// Treated as success so the user sees the app is present, not an error.
const BENIGN_CODES = new Set([
  -1978335189, // 0x8A15002B  no applicable update
  -1978335212, // 0x8A150014  no applicable installer (often already installed)
  -1978334972, // 0x8A150104  already installed (reported by some flows)
]);

/**
 * Runs `winget install` for a package id, streaming progress.
 *
 * @param {string}            wingetId   Verified winget package id
 * @param {string}            appId
 * @param {string}            appName
 * @param {function}          onProgress ({ appId, appName, stage, percent, message }) => void
 * @param {CancellationToken} [token]
 * @returns {Promise<{ success: true, version: string }>}
 */
function installViaWinget(wingetId, appId, appName, onProgress, token) {
  return new Promise((resolve, reject) => {
    const emit = (stage, percent, message) =>
      onProgress?.({ appId, appName, stage, percent, message });

    emit(STAGE.FETCHING, 100, 'Preparing winget…');

    const args = [
      'install',
      '--id', wingetId,
      '-e',
      '--source', 'winget',
      '--silent',
      '--accept-package-agreements',
      '--accept-source-agreements',
      '--disable-interactivity',
    ];

    let proc;
    try {
      proc = spawn(resolveWingetExe(), args, { windowsHide: true });
    } catch (err) {
      return reject(new Error(`Could not start winget: ${err.message}`));
    }

    let output = '';
    let lastPercent = 0;
    let installing = false;
    let killedByCancel = false;

    if (token) {
      token.onCancel(() => {
        killedByCancel = true;
        // Kill the whole winget process tree so the download/installer stops.
        try { spawn('taskkill', ['/pid', String(proc.pid), '/t', '/f'], { windowsHide: true }); } catch {}
        try { proc.kill(); } catch {}
      });
    }

    const handleChunk = (buf) => {
      const text = buf.toString();
      output += text;
      if (output.length > 20000) output = output.slice(-20000); // cap memory

      // winget prints download percentages; surface them on the progress bar.
      const matches = text.match(/(\d{1,3})%/g);
      if (matches && matches.length) {
        const p = parseInt(matches[matches.length - 1], 10);
        if (!isNaN(p) && p >= lastPercent && p <= 100) {
          lastPercent = p;
          emit(STAGE.DOWNLOADING, Math.min(99, p), `Downloading… ${p}%`);
        }
      }
      // Once the installer launches, winget logs an "Installing"/"Starting" line.
      if (!installing && /installing|starting package install/i.test(text)) {
        installing = true;
        emit(STAGE.INSTALLING, 100, 'Installing…');
      }
    };

    proc.stdout?.on('data', handleChunk);
    proc.stderr?.on('data', handleChunk);

    proc.on('error', (err) => {
      reject(new Error(`winget failed to launch: ${err.message}`));
    });

    proc.on('close', (code) => {
      if (killedByCancel) {
        const err = new Error('Installation was cancelled.');
        err.code = 'CANCELLED';
        return reject(err);
      }
      const alreadyInstalled = /already installed|No available upgrade|no newer version/i.test(output);
      if (code === 0 || BENIGN_CODES.has(code) || alreadyInstalled) {
        emit(STAGE.DONE, 100, alreadyInstalled ? 'Already installed — up to date' : 'Installation complete');
        return resolve({ success: true, version: 'latest' });
      }
      // Surface the most useful line winget printed.
      const tail = output.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-3).join(' — ');
      reject(new Error(tail || `winget exited with code ${code}.`));
    });
  });
}

module.exports = { installViaWinget, isWingetAvailable, resolveWingetExe };
