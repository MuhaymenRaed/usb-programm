/**
 * Local manifest registry — normalized download info for apps that are not
 * published in the Scoop buckets but have a stable, verified direct-download URL.
 *
 * Shape matches scoopFetcher.extractDownloadInfo():
 *   { url, hash, args, version, download? }
 *
 * download: true  → the file is downloaded and revealed in the user's Downloads
 *                   folder instead of being silently installed. Use this for
 *                   archives (.zip) and scripts (.cmd/.ps1) that can't be run
 *                   with silent installer flags.
 *
 * Every URL below was verified to return HTTP 200 (following redirects). When a
 * vendor URL goes stale, fix or remove it here — a broken entry is a 404 for the
 * user. hash: null → integrity check skipped (acceptable for official CDNs).
 */

const LOCAL_MANIFESTS = {

  // ── Drivers ──────────────────────────────────────────────────────────────
  // IObit Driver Booster — stable installer on IObit's CDN.
  'driver-booster': {
    version: 'latest',
    url:  'https://cdn.iobit.com/dl/driver_booster_setup.exe',
    hash: null,
    args: ['/verysilent', '/sp-', '/norestart'],
  },

  // NVIDIA App — official driver/GeForce manager (NVIDIA CDN keeps builds long-term).
  'nvidia-app': {
    version: '11.0.4.526',
    url:  'https://us.download.nvidia.com/nvapp/client/11.0.4.526/NVIDIA_app_v11.0.4.526.exe',
    hash: null,
    args: [],
  },

  // Intel Driver & Support Assistant — stable redirect to the latest installer.
  'intel-driver': {
    version: 'latest',
    url:  'https://dsadata.intel.com/installer',
    hash: null,
    args: ['/VERYSILENT', '/NORESTART'],
  },

  // ── Activation (download-only scripts) ───────────────────────────────────
  // Microsoft Activation Scripts — official All-In-One .cmd on GitHub.
  // Activates both Windows and Office; downloaded for the user to run.
  'activate-windows': {
    version: 'AIO',
    url:  'https://raw.githubusercontent.com/massgravel/Microsoft-Activation-Scripts/master/MAS/All-In-One-Version-KL/MAS_AIO.cmd',
    hash: null,
    args: [],
    download: true,
  },
  'activate-office': {
    version: 'AIO',
    url:  'https://raw.githubusercontent.com/massgravel/Microsoft-Activation-Scripts/master/MAS/All-In-One-Version-KL/MAS_AIO.cmd',
    hash: null,
    args: [],
    download: true,
  },

  // IDM Activation Script — downloads, installs & activates IDM (official
  // GitHub repo). Backs the IDM + Activation card.
  'activate-idm': {
    version: 'IAS',
    url:  'https://raw.githubusercontent.com/WindowsAddict/IDM-Activation-Script/master/IAS.cmd',
    hash: null,
    args: [],
    download: true,
  },

  // ── Cloud storage ────────────────────────────────────────────────────────
  'google-drive': {
    version: 'latest',
    url:  'https://dl.google.com/drive-file-stream/GoogleDriveSetup.exe',
    hash: null,
    args: ['--silent'],
  },
  'dropbox': {
    version: 'latest',
    url:  'https://www.dropbox.com/download?plat=win',
    hash: null,
    args: [],
  },

  // ── Utilities ────────────────────────────────────────────────────────────
  // TeraCopy — Code Sector keeps a stable latest installer URL (winget fallback).
  'teracopy': {
    version: 'latest',
    url:  'https://www.codesector.com/files/teracopy.exe',
    hash: null,
    args: ['/VERYSILENT', '/NORESTART'],
  },

  // ── Security ─────────────────────────────────────────────────────────────
  // Avira Free Antivirus — official web installer stub (winget fallback).
  'avira': {
    version: 'latest',
    url:  'https://package.avira.com/package/oeavira/win/int/avira_de_av/avira_de_av__ws.exe',
    hash: null,
    args: [],
  },

  // ── Testing / diagnostics ────────────────────────────────────────────────
  // NirSoft BatteryInfoView — portable zip, download-only.
  'battery-info': {
    version: 'latest',
    url:  'https://www.nirsoft.net/utils/batteryinfoview.zip',
    hash: null,
    args: [],
    download: true,
  },

  // ── Tweaking (download-only script) ──────────────────────────────────────
  // Windows10Debloater — official PowerShell script on GitHub.
  'win10-debloater': {
    version: 'latest',
    url:  'https://raw.githubusercontent.com/Sycnex/Windows10Debloater/master/Windows10Debloater.ps1',
    hash: null,
    args: [],
    download: true,
  },
};

/**
 * Returns the local manifest for appId, or null if not found.
 * @param {string} appId
 * @returns {{ url: string, hash: null, args: string[], version: string, download?: boolean }|null}
 */
function getLocalManifest(appId) {
  return LOCAL_MANIFESTS[appId] ?? null;
}

/**
 * Returns true if appId has a local manifest.
 * @param {string} appId
 */
function hasLocalManifest(appId) {
  return Object.prototype.hasOwnProperty.call(LOCAL_MANIFESTS, appId);
}

module.exports = { getLocalManifest, hasLocalManifest };
