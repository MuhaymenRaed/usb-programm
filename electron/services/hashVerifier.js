const crypto = require('crypto');
const fs     = require('fs');

/**
 * Verifies the hash of a downloaded file against the expected value from the
 * Scoop manifest. Streams the file to avoid loading it entirely into memory.
 *
 * @param {string}          filePath - Absolute path to the downloaded file
 * @param {HashInfo|null}   expected - { algorithm, value } from scoopFetcher, or null
 * @returns {Promise<VerifyResult>}
 *
 * @typedef {{ algorithm: 'sha256'|'md5'|'sha1', value: string }} HashInfo
 * @typedef {{ ok: boolean, skipped?: boolean, actual?: string, expected?: string, algorithm?: string }} VerifyResult
 */
async function verifyHash(filePath, expected) {
  if (!expected) {
    return { ok: true, skipped: true };
  }

  const algorithm = normalizeAlgorithm(expected.algorithm);
  const actual    = await computeHash(filePath, algorithm);
  const ok        = actual.toLowerCase() === expected.value.toLowerCase();

  return { ok, actual, expected: expected.value, algorithm };
}

// ── Internal helpers ──────────────────────────────────────────────────────────

const SUPPORTED = new Set(['sha256', 'md5', 'sha1']);

function normalizeAlgorithm(raw) {
  const lower = (raw ?? '').toLowerCase();
  return SUPPORTED.has(lower) ? lower : 'sha256';
}

function computeHash(filePath, algorithm) {
  return new Promise((resolve, reject) => {
    const hash   = crypto.createHash(algorithm);
    const stream = fs.createReadStream(filePath);

    stream.on('data', chunk => hash.update(chunk));
    stream.on('end',  ()    => resolve(hash.digest('hex')));
    stream.on('error', err  => reject(new Error(`Hash computation failed: ${err.message}`)));
  });
}

module.exports = { verifyHash };
