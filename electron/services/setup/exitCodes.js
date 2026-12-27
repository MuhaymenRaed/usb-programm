/**
 * What a setup's exit code says.
 * ─────────────────────────────────────────────────────────────────────────────
 * Every installer ends with a number, and most of them borrow Windows
 * Installer's. The answer here is one of a few outcomes the queue can act on:
 *
 *   done      installed · `restart` when Windows has to restart to finish ·
 *             `already` when the same or a newer version was there before
 *   busy      Windows Installer is working for someone else — wait and repeat
 *   closed    a person closed the setup before it was through
 *   declined  Windows asked for permission and the answer was no
 *   failed    with a `reason` the interface can put into words, and the `code`
 *
 * Sources: Microsoft "Windows Installer error codes" and "Error codes for
 * wusa.exe", Inno Setup "Setup Exit Codes", NSIS manual 3.2.
 */

/** Codes that mean the same thing whichever installer reports them. */
const COMMON = new Map([
  [0, { result: 'done' }],
  [3010, { result: 'done', restart: true }], // ERROR_SUCCESS_REBOOT_REQUIRED
  [1641, { result: 'done', restart: true }], // ERROR_SUCCESS_REBOOT_INITIATED
  [1638, { result: 'done', already: true }], // ERROR_PRODUCT_VERSION
  [1618, { result: 'busy' }], //               ERROR_INSTALL_ALREADY_RUNNING
  [1602, { result: 'closed' }], //             ERROR_INSTALL_USEREXIT
  [1223, { result: 'declined' }], //           ERROR_CANCELLED (the UAC prompt)
]);

const REASONS = new Map([
  [1612, 'damaged'], // the source of the package is missing
  [1619, 'damaged'], // the package could not be opened
  [1620, 'damaged'], // the package is not valid
  [1636, 'damaged'], // the patch could not be opened
  [1625, 'blocked'], // forbidden by system policy
  [1643, 'blocked'], // the patch is forbidden by policy
  [1260, 'blocked'], // software restriction policy
  [1633, 'wrong-pc'], // not for this processor
  [1150, 'wrong-pc'], // needs a newer Windows
  [5100, 'wrong-pc'], // Microsoft runtimes: this PC does not meet the requirements
  [193, 'wrong-pc'], //  not a program this Windows can run
  [216, 'wrong-pc'], //  the same, for a 64-bit program on 32-bit Windows
]);

/** Installers whose small numbers mean something of their own. */
const BY_TYPE = {
  inno: new Map([
    [2, { result: 'closed' }], // Cancel, before anything was installed
    [5, { result: 'closed' }], // Cancel, or Abort, while installing
    [7, { result: 'failed', reason: 'setup' }],
    [8, { result: 'failed', reason: 'restart-first' }],
  ]),
  msu: new Map([
    [0x00240006, { result: 'done', already: true }], // WU_S_ALREADY_INSTALLED
    [0x80240017, { result: 'failed', reason: 'wrong-pc' }], // WU_E_NOT_APPLICABLE
  ]),
};

/** 0x8007xxxx is an ordinary Windows code in an HRESULT envelope. */
function unwrap(code) {
  const unsigned = code >>> 0;
  return unsigned >>> 16 === 0x8007 ? unsigned & 0xffff : unsigned;
}

/** 0xCxxxxxxx: Windows itself ended the process — a crash or a missing DLL. */
const isCrash = (code) => code >>> 28 === 0xc;

/**
 * @param {number|null} raw              the exit code; null when there was none
 * @param {object}      [context]
 * @param {string}      [context.type]   the installer technology (setupType.js)
 * @param {boolean}     [context.window] it was running with its window open
 */
function readExitCode(raw, { type, window = false } = {}) {
  if (raw === null || raw === undefined) return { result: 'failed', reason: 'ended', code: null };

  const code = unwrap(raw);
  if (isCrash(code)) return { result: 'failed', reason: 'crashed', code };

  // An ordinary program returns whatever it likes when it is closed.
  if (type === 'program') return { result: 'done' };
  // A batch file ends with the code of whatever ran last in it — often a
  // harmless "nothing to delete". Told, but not called a failure.
  if (type === 'script') return code === 0 ? { result: 'done' } : { result: 'done', code };

  const own = BY_TYPE[type]?.get(code);
  if (own) return own.result === 'failed' ? { ...own, code } : { ...own };

  const known = COMMON.get(code);
  if (known) return { ...known };

  // NSIS says 1 when Cancel was pressed — which takes a window to press it in.
  if (type === 'nsis' && code === 1 && window) return { result: 'closed' };

  return { result: 'failed', reason: REASONS.get(code) || 'setup', code };
}

module.exports = { readExitCode };
