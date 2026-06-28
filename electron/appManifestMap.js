/**
 * Maps internal app IDs → Scoop bucket + manifest name.
 *
 * Bucket names verified against the live ScoopInstaller/Main and
 * ScoopInstaller/Extras buckets (most desktop GUI apps live in `extras`;
 * `main` is mostly CLI tooling). Do NOT add an entry unless the manifest
 * file actually exists in that bucket — a wrong name 404s at install time.
 *
 * Apps absent from this map and from localManifests.js fall back to the
 * USB installer path (INSTALLER_MAP in main.js).
 */

const BUCKET_RAW_BASE = {
  main:   'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket',
  extras: 'https://raw.githubusercontent.com/ScoopInstaller/Extras/master/bucket',
};

// Tertiary fallback only — these are the curated apps that have NO winget
// package, so the install pipeline resolves them from Scoop. Everything else
// installs via winget (electron/wingetMap.js); vendor drivers and scripts use
// localManifests.js. Keep this list tiny and verified.
const APP_MANIFEST_MAP = {
  'pc-monitor':        { bucket: 'extras', name: 'openhardwaremonitor' },
  'privacy-dashboard': { bucket: 'extras', name: 'w10privacy' },
  'launchy':           { bucket: 'extras', name: 'launchy' },
};

/**
 * Returns the raw GitHub URL for a manifest, or null if the app uses
 * a local manifest or is USB-only.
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
