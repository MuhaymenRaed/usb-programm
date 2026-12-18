/**
 * Identity for an app that has no icon of its own.
 *
 * Most software a technician drops into the library is a bare `Setup.exe` with
 * a generic Windows icon, or an archive with none at all. Rather than a wall of
 * identical grey boxes, each app gets a lettered tile: the first character of
 * its name over a colour derived from that same name.
 *
 * The colour is a pure function of the name, so it is stable across restarts,
 * across rescans and across the two themes — the eye learns "Photoshop is the
 * purple P" and that stays true. Only the hue is derived here; saturation and
 * lightness live in CSS so light and dark can each pick a readable pair.
 */

/**
 * FNV-1a. Small, fast, and far better distributed across short strings than
 * summing char codes — which would map "VLC" and "CLV" to the same hue.
 */
function hash(value) {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// 24 evenly spaced hues. Snapping to a wheel keeps neighbouring tiles clearly
// different instead of two near-identical blues, and skipping the muddy
// yellow-green band (70–95°) keeps every tile legible.
const HUE_STEPS = 24;

function hueFor(seed) {
  const raw = (hash(seed) % HUE_STEPS) * (360 / HUE_STEPS);
  return raw >= 70 && raw <= 95 ? (raw + 40) % 360 : raw;
}

/**
 * The character to show. Skips punctuation and separators so "7-Zip" gives 7,
 * "_Winrar" gives W, and an Arabic name gives its first Arabic letter.
 * `Array.from` iterates by code point, so an emoji or a surrogate pair is not
 * sliced in half.
 */
function initialFor(name) {
  for (const char of Array.from(String(name || '').trim())) {
    if (/[\p{L}\p{N}]/u.test(char)) return char.toLocaleUpperCase();
  }
  return '?';
}

const cache = new Map();
const CACHE_LIMIT = 600;

/**
 * @param {string} name
 * @returns {{ initial: string, hue: number }}
 */
export function appIdentity(name) {
  const key = String(name || '');
  const cached = cache.get(key);
  if (cached) return cached;

  const identity = { initial: initialFor(key), hue: hueFor(key.toLowerCase()) };

  // A library of a few hundred apps never reaches this, but a search that
  // rebuilds rows constantly should not grow the map forever.
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(key, identity);
  return identity;
}
