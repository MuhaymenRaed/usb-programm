const https = require('https');

// ── In-memory manifest cache (per session) ────────────────────────────────────
const manifestCache = new Map();

/**
 * Fetches and parses a raw Scoop manifest JSON from GitHub.
 * Retries up to `maxRetries` times with exponential backoff on rate-limit errors.
 *
 * @param {string} url - Raw GitHub URL to the manifest JSON
 * @param {number} maxRetries
 * @returns {Promise<object>} Parsed manifest object
 */
async function fetchManifest(url, maxRetries = 3) {
  if (manifestCache.has(url)) return manifestCache.get(url);

  let lastError;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const json = await httpGet(url);
      const manifest = JSON.parse(json);
      manifestCache.set(url, manifest);
      return manifest;
    } catch (err) {
      lastError = err;
      // 403 = GitHub unauthenticated rate limit, 429 = explicit rate limit
      if (err.statusCode === 403 || err.statusCode === 429) {
        await sleep(attempt * 2000); // 2s, 4s, 6s
        continue;
      }
      throw err; // Non-rate-limit errors are not retried
    }
  }
  throw lastError;
}

/**
 * Extracts download info from a parsed Scoop manifest for the host CPU
 * architecture, falling back across arches so it works on 64-bit, 32-bit
 * and ARM Windows. Handles both flat and architecture-keyed manifests.
 *
 * @param {object} manifest
 * @param {'64bit'|'32bit'|'arm64'} [arch]  Preferred architecture
 * @returns {{ url: string, hash: HashInfo|null, args: string[], version: string }}
 */
function extractDownloadInfo(manifest, arch = '64bit') {
  const archMap = manifest.architecture;
  // Prefer the host arch, then fall back so a single-arch manifest still works.
  const archBlock =
    archMap?.[arch] ?? archMap?.['64bit'] ?? archMap?.['32bit'] ?? archMap?.['arm64'] ?? null;

  const rawUrl  = archBlock?.url  ?? manifest.url;
  const rawHash = archBlock?.hash ?? manifest.hash;

  const url = normalizeUrl(rawUrl);
  if (!url) throw new Error('Scoop manifest has no download URL.');

  return {
    url,
    hash:    normalizeHash(rawHash),
    args:    extractInstallerArgs(manifest, archBlock),
    version: manifest.version ?? 'unknown',
  };
}

// ── Internal helpers ──────────────────────────────────────────────────────────

function httpGet(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'ServiceFlash/1.0' } }, (res) => {
      // Follow redirects
      if (res.statusCode === 301 || res.statusCode === 302) {
        return httpGet(res.headers.location).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        const err = new Error(`HTTP ${res.statusCode} fetching manifest: ${url}`);
        err.statusCode = res.statusCode;
        res.resume(); // drain body
        return reject(err);
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end',  () => resolve(body));
      res.on('error', reject);
    });
    req.on('error', reject);
  });
}

/**
 * Scoop allows `url` to be a string or an array (installer + data files).
 * We always want the first entry (the installer itself).
 */
function normalizeUrl(raw) {
  if (!raw) return null;
  return Array.isArray(raw) ? raw[0] : raw;
}

/**
 * Normalises Scoop hash strings into { algorithm, value }.
 * Formats seen in the wild:
 *   "sha256:abc..."   explicit prefix
 *   "md5:abc..."
 *   "sha1:abc..."
 *   "abc..."          bare hex — Scoop default is SHA-256
 *
 * @typedef {{ algorithm: 'sha256'|'md5'|'sha1', value: string }} HashInfo
 * @param {string|string[]|null|undefined} raw
 * @returns {HashInfo|null}
 */
function normalizeHash(raw) {
  if (!raw) return null;
  // Array of hashes corresponds to array of URLs; take first
  const str = Array.isArray(raw) ? raw[0] : raw;
  if (typeof str !== 'string') return null;

  if (str.startsWith('sha256:')) return { algorithm: 'sha256', value: str.slice(7) };
  if (str.startsWith('md5:'))    return { algorithm: 'md5',    value: str.slice(4) };
  if (str.startsWith('sha1:'))   return { algorithm: 'sha1',   value: str.slice(5) };
  // Bare hex — SHA-256 by Scoop convention
  return { algorithm: 'sha256', value: str };
}

/**
 * Determines silent install arguments using a four-level precedence:
 *  1. Explicit args in architecture-specific installer block
 *  2. Explicit args in top-level installer block
 *  3. `innosetup: true` flag → standard Inno Setup silence flags
 *  4. URL extension heuristic (.msi → msiexec flags, else NSIS defaults)
 */
const SILENT_ARGS = {
  innosetup: ['/VERYSILENT', '/NORESTART', '/SUPPRESSMSGBOXES', '/SP-'],
  nsis:      ['/S'],
  msi:       ['/quiet', '/norestart', 'ALLUSERS=1'],
};

function extractInstallerArgs(manifest, arch64) {
  if (arch64?.installer?.args) return arch64.installer.args;
  if (manifest.installer?.args) return manifest.installer.args;
  if (manifest.innosetup)       return SILENT_ARGS.innosetup;

  const url = normalizeUrl(arch64?.url ?? manifest.url) ?? '';
  if (url.toLowerCase().endsWith('.msi')) return SILENT_ARGS.msi;

  return SILENT_ARGS.nsis;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

module.exports = { fetchManifest, extractDownloadInfo };
