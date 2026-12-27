const { execFile, spawn } = require('child_process');
const path = require('path');

const SYSTEM32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');

/**
 * Has Windows start a program with administrator rights.
 *
 * Only the shell can do that, and it is what shows the question "Do you want to
 * allow this app to make changes to your device?". Node has no access to it;
 * PowerShell does. What to start travels in the environment rather than in the
 * script, so no path, however it is spelled, is ever read as a command.
 */
const POWERSHELL = path.join(SYSTEM32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');

const SCRIPT = `
$ErrorActionPreference = 'Stop'
try {
  if ($ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage') {
    $start = [System.Diagnostics.ProcessStartInfo]::new($env:SF_PROGRAM, $env:SF_ARGUMENTS)
    $start.Verb = $env:SF_VERB
    $start.UseShellExecute = $true
    $start.WindowStyle = 'Hidden'
    [void][System.Diagnostics.Process]::Start($start)
  } else {
    Start-Process -FilePath $env:SF_PROGRAM -ArgumentList $env:SF_ARGUMENTS -Verb $env:SF_VERB -WindowStyle Hidden
  }
  exit 0
} catch {
  $problem = $_.Exception
  while ($problem.InnerException) { $problem = $problem.InnerException }
  if ($problem.NativeErrorCode) { exit $problem.NativeErrorCode }
  exit 1
}`;

/** What Windows answers when the person chooses "No", or nobody chooses at all. */
const CANCELLED = 1223;

/** null when it was started, otherwise why not. */
function readStart(code) {
  if (code === 0) return null;
  return code === CANCELLED ? 'DECLINED' : 'NO_HELPER';
}

/** One argument the way Windows programs read it. */
function quoted(value) {
  const text = String(value);
  if (text !== '' && !/[\s"]/.test(text)) return text;
  return `"${text.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
}

/**
 * Resolves when the program was started, not when it ends. Fails with code
 * DECLINED, or NO_HELPER when it could not be started at all.
 */
function startAs({ verb = 'runas', program, args = [] }) {
  return new Promise((resolve, reject) => {
    const over = (code) => {
      const problem = readStart(code);
      if (problem) reject(Object.assign(new Error(`Not started (${code}).`), { code: problem }));
      else resolve();
    };
    const child = spawn(POWERSHELL, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT], {
      windowsHide: true,
      stdio: 'ignore',
      env: { ...process.env, SF_VERB: verb, SF_PROGRAM: program, SF_ARGUMENTS: args.map(quoted).join(' ') },
    });
    child.once('error', () => over(null));
    child.once('exit', over);
  });
}

/** The levels Windows runs administrators' programs at: high, and system. */
const ELEVATED = /\bS-1-16-(12288|16384)\b/;

/** Does this process have administrator rights already? */
function isElevated() {
  return new Promise((resolve) => {
    execFile(path.join(SYSTEM32, 'whoami.exe'), ['/groups', '/fo', 'csv', '/nh'], { windowsHide: true }, (error, groups) => {
      resolve(!error && ELEVATED.test(groups));
    });
  });
}

module.exports = { startAs, readStart, isElevated };
