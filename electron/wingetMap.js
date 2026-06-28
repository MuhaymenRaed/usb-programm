/**
 * Maps internal app IDs → Windows Package Manager (winget) package IDs.
 *
 * winget is the primary install engine: it resolves the current download URL,
 * verifies the publisher hash, and runs the correct silent-install arguments
 * for each installer type. Every ID below was verified to resolve against the
 * live `winget` source (`winget show --id <id> -e`). A wrong ID fails at
 * runtime, so verify the same way before adding one.
 *
 * Apps that are NOT here (activation scripts, the debloater, NirSoft zip,
 * vendor-CDN drivers, Scoop-only apps) fall back to localManifests.js /
 * appManifestMap.js. Download-only scripts must stay out of this map.
 *
 * Kept in sync with the curated catalog (src/data/catalog.js).
 */

const WINGET_MAP = {
  // ── Drivers ───────────────────────────────────────────────────────
  'intel-driver':         'Intel.IntelDriverAndSupportAssistant',
  'snappy-driver':        'GlennDelahoy.SnappyDriverInstallerOrigin',
  'driver-booster':       'IObit.DriverBooster',

  // ── Browsers ──────────────────────────────────────────────────────
  'chrome':               'Google.Chrome',
  'firefox':              'Mozilla.Firefox',
  'opera':                'Opera.Opera',
  'brave':                'Brave.Brave',

  // ── Download managers ─────────────────────────────────────────────
  'fdm':                  'SoftDeluxe.FreeDownloadManager',
  'eagleget':             'EagleGet.EagleGet',
  'transmission':         'Transmission.Transmission',
  'aria2':                'aria2.aria2',
  'yt-dlp':               'yt-dlp.yt-dlp',

  // ── Remote & cloud ────────────────────────────────────────────────
  'anydesk':              'AnyDeskSoftwareGmbH.AnyDesk',
  'teamviewer':           'TeamViewer.TeamViewer',
  'rustdesk':             'RustDesk.RustDesk',
  'parsec':               'Parsec.Parsec',
  'google-drive':         'Google.GoogleDrive',
  'dropbox':              'Dropbox.Dropbox',
  'megasync':             'Mega.MEGASync',
  'nextcloud':            'Nextcloud.NextcloudDesktop',

  // ── Messaging ─────────────────────────────────────────────────────
  'telegram':             'Telegram.TelegramDesktop',
  'discord':              'Discord.Discord',
  'zoom':                 'Zoom.Zoom',
  'slack':                'SlackTechnologies.Slack',
  'trillian':             'CeruleanStudios.Trillian',

  // ── Testing & diagnostics ─────────────────────────────────────────
  'prime95':              'MersenneResearch.Prime95',
  'cpu-z':                'CPUID.CPU-Z',
  'hwmonitor':            'CPUID.HWMonitor',
  'coretemp':             'ALCPU.CoreTemp',
  'msiafterburner':       'Guru3D.Afterburner',
  'speccy':               'Piriform.Speccy',

  // ── System tools & uninstallers ───────────────────────────────────
  'sysinternals':         'Microsoft.Sysinternals',
  'geekuninstaller':      'GeekUninstaller.GeekUninstaller',
  'bulk-crap-uninstaller':'Klocman.BulkCrapUninstaller',
  'recuva':               'Piriform.Recuva',
  'ccleaner':             'Piriform.CCleaner',
  'bleachbit':            'BleachBit.BleachBit',

  // ── Utilities ─────────────────────────────────────────────────────
  'everything':           'voidtools.Everything',
  'sharex':               'ShareX.ShareX',
  'greenshot':            'Greenshot.Greenshot',
  'screentogif':          'NickeManarin.ScreenToGif',
  'windows-terminal':     'Microsoft.WindowsTerminal',
  'sumatrapdf':           'SumatraPDF.SumatraPDF',
  'teracopy':             'CodeSector.TeraCopy',
  'imgburn':              'LIGHTNINGUK.ImgBurn',
  'cdburnerxp':           'PowerSoftware.AnyBurn',
  'windirstat':           'WinDirStat.WinDirStat',
  'glary':                'Glarysoft.GlaryUtilities',
  'tightvnc':             'GlavSoft.TightVNC',
  '7zip':                 '7zip.7zip',
  'peazip':               'Giorgiotani.Peazip',
  'winrar':               'RARLab.WinRAR',
  'bandizip':             'Bandisoft.Bandizip',
  'avira':                'Avira.Avira',

  // ── Media & design ────────────────────────────────────────────────
  'mpc-hc':               'clsid2.mpc-hc',
  'potplayer':            'Daum.PotPlayer',
  'musicbee':             'MusicBee.MusicBee',
  'obs-studio':           'OBSProject.OBSStudio',
  'handbrake':            'HandBrake.HandBrake',
  'paint.net':            'dotPDNLLC.paintdotnet',
  'blender':              'BlenderFoundation.Blender',
  'irfanview':            'IrfanSkiljan.IrfanView',
};

/** Returns the winget package ID for appId, or null. */
function getWingetId(appId) {
  return WINGET_MAP[appId] ?? null;
}

/** Returns true when appId has a winget package mapping. */
function hasWingetId(appId) {
  return Object.prototype.hasOwnProperty.call(WINGET_MAP, appId);
}

module.exports = { WINGET_MAP, getWingetId, hasWingetId };
