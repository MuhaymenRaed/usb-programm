/**
 * Maps internal app IDs → Scoop bucket + manifest name.
 *
 * This is the universal fallback that makes every catalog app installable
 * WITHOUT winget. winget is tried first when available (see main.js); when it
 * is missing or fails, the direct pipeline downloads straight from the Scoop
 * manifest's URL — installers run silently, portable/zip apps are saved to
 * Downloads. So every app must resolve to either a local manifest
 * (localManifests.js) OR a Scoop manifest here — otherwise it shows "no source".
 *
 * Every name below was verified to exist in the live ScoopInstaller buckets.
 * Most desktop GUI apps live in `extras`; `main` is mostly CLI tools.
 * Verify against the bucket file list before adding — a wrong name 404s.
 */

const BUCKET_RAW_BASE = {
  main:   'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket',
  extras: 'https://raw.githubusercontent.com/ScoopInstaller/Extras/master/bucket',
};

const APP_MANIFEST_MAP = {

  // ── Drivers ───────────────────────────────────────────────────────
  'snappy-driver': { bucket: 'extras', name: 'snappy-driver-installer-origin' },

  // ── Browsers ──────────────────────────────────────────────────────
  'chrome':   { bucket: 'extras', name: 'googlechrome' },
  'firefox':  { bucket: 'extras', name: 'firefox' },
  'opera':    { bucket: 'extras', name: 'opera' },
  'brave':    { bucket: 'extras', name: 'brave' },

  // ── Download managers ─────────────────────────────────────────────
  'fdm':          { bucket: 'extras', name: 'freedownloadmanager' },
  'eagleget':     { bucket: 'extras', name: 'eagleget' },
  'transmission': { bucket: 'extras', name: 'transmission' },
  'aria2':        { bucket: 'main',   name: 'aria2' },
  'yt-dlp':       { bucket: 'main',   name: 'yt-dlp' },

  // ── Remote & cloud ────────────────────────────────────────────────
  'anydesk':    { bucket: 'extras', name: 'anydesk' },
  'teamviewer': { bucket: 'extras', name: 'teamviewer' },
  'rustdesk':   { bucket: 'extras', name: 'rustdesk' },
  'parsec':     { bucket: 'extras', name: 'parsec' },
  'megasync':   { bucket: 'extras', name: 'megasync' },
  'nextcloud':  { bucket: 'extras', name: 'nextcloud' },

  // ── Messaging ─────────────────────────────────────────────────────
  'telegram': { bucket: 'extras', name: 'telegram' },
  'discord':  { bucket: 'extras', name: 'discord' },
  'zoom':     { bucket: 'extras', name: 'zoom' },
  'slack':    { bucket: 'extras', name: 'slack' },
  'trillian': { bucket: 'extras', name: 'trillian' },

  // ── Testing & diagnostics ─────────────────────────────────────────
  'prime95':        { bucket: 'extras', name: 'prime95' },
  'cpu-z':          { bucket: 'extras', name: 'cpu-z' },
  'hwmonitor':      { bucket: 'extras', name: 'hwmonitor' },
  'coretemp':       { bucket: 'extras', name: 'coretemp' },
  'msiafterburner': { bucket: 'extras', name: 'msiafterburner' },
  'speccy':         { bucket: 'extras', name: 'speccy' },
  'pc-monitor':     { bucket: 'extras', name: 'librehardwaremonitor' },

  // ── Tweaking / system tools / uninstallers / cleanup ──────────────
  'sysinternals':          { bucket: 'extras', name: 'sysinternals' },
  'privacy-dashboard':     { bucket: 'extras', name: 'wpd' },
  'geekuninstaller':       { bucket: 'extras', name: 'geekuninstaller' },
  'bulk-crap-uninstaller': { bucket: 'extras', name: 'bulk-crap-uninstaller' },
  'recuva':                { bucket: 'extras', name: 'recuva' },
  'ccleaner':              { bucket: 'extras', name: 'ccleaner' },
  'bleachbit':             { bucket: 'extras', name: 'bleachbit' },

  // ── Utilities ─────────────────────────────────────────────────────
  'everything':       { bucket: 'extras', name: 'everything' },
  'sharex':           { bucket: 'extras', name: 'sharex' },
  'greenshot':        { bucket: 'extras', name: 'greenshot' },
  'screentogif':      { bucket: 'extras', name: 'screentogif' },
  'windows-terminal': { bucket: 'extras', name: 'windows-terminal' },
  'sumatrapdf':       { bucket: 'extras', name: 'sumatrapdf' },
  'launchy':          { bucket: 'extras', name: 'launchy' },
  'imgburn':          { bucket: 'extras', name: 'imgburn' },
  'cdburnerxp':       { bucket: 'extras', name: 'cdburnerxp' },
  'windirstat':       { bucket: 'extras', name: 'windirstat' },
  'glary':            { bucket: 'extras', name: 'glary-utilities' },
  'tightvnc':         { bucket: 'extras', name: 'tightvnc' },

  // ── Compression ───────────────────────────────────────────────────
  '7zip':     { bucket: 'main',   name: '7zip' },
  'peazip':   { bucket: 'extras', name: 'peazip' },
  'winrar':   { bucket: 'extras', name: 'winrar' },
  'bandizip': { bucket: 'extras', name: 'bandizip' },

  // ── Media & design ────────────────────────────────────────────────
  'mpc-hc':     { bucket: 'extras', name: 'mpc-hc' },
  'potplayer':  { bucket: 'extras', name: 'potplayer' },
  'musicbee':   { bucket: 'extras', name: 'musicbee' },
  'obs-studio': { bucket: 'extras', name: 'obs-studio' },
  'handbrake':  { bucket: 'extras', name: 'handbrake' },
  'paint.net':  { bucket: 'extras', name: 'paint.net' },
  'blender':    { bucket: 'extras', name: 'blender' },
  'irfanview':  { bucket: 'extras', name: 'irfanview' },
};

/**
 * Returns the raw GitHub URL for a manifest, or null if the app uses
 * a local manifest only.
 * @param {string} appId
 * @returns {string|null}
 */
function getManifestUrl(appId) {
  const entry = APP_MANIFEST_MAP[appId];
  if (!entry) return null;
  return `${BUCKET_RAW_BASE[entry.bucket]}/${entry.name}.json`;
}

/** Returns true when appId has a Scoop manifest entry. */
function hasScoopManifest(appId) {
  return Object.prototype.hasOwnProperty.call(APP_MANIFEST_MAP, appId);
}

module.exports = { APP_MANIFEST_MAP, getManifestUrl, hasScoopManifest };
