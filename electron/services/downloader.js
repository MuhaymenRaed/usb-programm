const https = require('https');
const http  = require('http');
const fs    = require('fs');
const path  = require('path');
const os    = require('os');

const TEMP_DIR = path.join(os.tmpdir(), 'serviceflash');

/**
 * Downloads a file to a temporary directory, streaming to disk and
 * reporting progress. Supports cancellation via a CancellationToken.
 *
 * @param {string}            url        - Download URL (redirects followed)
 * @param {string}            filename   - Target filename
 * @param {function}          onProgress - (percent, received, total) => void
 * @param {CancellationToken} [token]    - Optional cancellation token
 * @returns {Promise<string>} Absolute path of the downloaded file
 */
async function downloadFile(url, filename, onProgress, token, maxRetries = 3, pauseController = null) {
  await fs.promises.mkdir(TEMP_DIR, { recursive: true });
  const destPath = path.join(TEMP_DIR, sanitizeFilename(filename));

  // Transient network failures (resets, dropped sockets, DNS hiccups) are
  // retried with backoff; cancellation and HTTP status errors are not.
  const RETRYABLE = /ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|ENOTFOUND|EPIPE|network/i;
  let lastErr;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await downloadAttempt(url, destPath, onProgress, token, pauseController);
    } catch (err) {
      lastErr = err;
      if (err.code === 'CANCELLED') throw err;
      if (attempt < maxRetries && RETRYABLE.test(`${err.code || ''} ${err.message || ''}`)) {
        await sleep(attempt * 1500);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function downloadAttempt(url, destPath, onProgress, token, pauseController) {
  return new Promise((resolve, reject) => {
    fetchWithRedirects(url, 0, (err, res) => {
      if (err) return reject(err);

      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`Download failed: HTTP ${res.statusCode}`));
      }

      const totalBytes = parseInt(res.headers['content-length'] ?? '0', 10);
      let received = 0;
      let settled  = false;
      let offPause = null;

      const done = (fn) => {
        if (!settled) { settled = true; if (offPause) offPause(); fn(); }
      };

      const out = fs.createWriteStream(destPath);

      // Wire pause/resume: toggle socket backpressure on the response stream.
      if (pauseController) {
        const apply = (paused) => { try { paused ? res.pause() : res.resume(); } catch {} };
        apply(pauseController.paused);
        offPause = pauseController.onChange(apply);
      }

      // Wire cancellation: destroy both streams and clean up the partial file
      if (token) {
        token.onCancel(() => {
          done(() => {
            res.destroy();
            out.destroy();
            fs.unlink(destPath, () => {});
            const err = new Error('Installation was cancelled.');
            err.code = 'CANCELLED';
            reject(err);
          });
        });
      }

      res.on('data', chunk => {
        received += chunk.length;
        if (onProgress && totalBytes > 0) {
          onProgress(
            Math.min(99, Math.round((received / totalBytes) * 100)),
            received,
            totalBytes
          );
        }
      });

      res.pipe(out);

      out.on('finish', () => {
        done(() => {
          onProgress?.(100, received, totalBytes || received);
          resolve(destPath);
        });
      });

      out.on('error', err => done(() => { fs.unlink(destPath, () => {}); reject(err); }));
      res.on('error', err => done(() => { fs.unlink(destPath, () => {}); reject(err); }));
    });
  });
}

// ── Internal helpers ──────────────────────────────────────────────────────────

const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS  = 12;

function fetchWithRedirects(url, depth, callback) {
  if (depth > MAX_REDIRECTS) {
    return callback(new Error('Too many redirects'));
  }
  const lib = url.startsWith('https') ? https : http;
  // Mimic a real browser — many CDNs (SourceForge, FossHub, Dell, AMD, …)
  // answer bare automated requests with 403/404, so send a full header set.
  const BROWSER_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
  };
  const req = lib.get(url, { headers: BROWSER_HEADERS }, res => {
    if (REDIRECT_CODES.has(res.statusCode)) {
      res.resume();
      const location = res.headers.location;
      if (!location) return callback(new Error('Redirect with no Location header'));
      const next = location.startsWith('http') ? location : new URL(location, url).href;
      return fetchWithRedirects(next, depth + 1, callback);
    }
    callback(null, res);
  });
  req.on('error', err => callback(err));
}

function sanitizeFilename(name) {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { downloadFile };
