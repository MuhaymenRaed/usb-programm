/**
 * Lazy loader for real program icons.
 *
 * Each icon costs a Windows Shell call in the main process. Firing one per row
 * the instant a long list mounts would stutter the scroll, so requests go
 * through a small concurrency-limited queue and every result — including "this
 * app has no icon" — is memoised for the session. The main process caches to
 * disk on top of that, so the second launch is instant.
 */

const MAX_CONCURRENT = 8;

const cache = new Map(); // appId → data URL | null
const inflight = new Map(); // appId → Promise
const waiting = []; // [{ appId, resolve }]
let active = 0;

function pump() {
  while (active < MAX_CONCURRENT && waiting.length > 0) {
    const job = waiting.shift();
    active += 1;
    Promise.resolve(window.serviceFlash?.getAppIcon?.(job.appId))
      .then((dataUrl) => dataUrl || null)
      .catch(() => null)
      .then((result) => {
        cache.set(job.appId, result);
        inflight.delete(job.appId);
        active -= 1;
        job.resolve(result);
        pump();
      });
  }
}

/** Cached synchronous read — undefined means "not fetched yet". */
export function peekIcon(appId) {
  return cache.get(appId);
}

/** Queues an icon fetch. Resolves with a PNG data URL or null. */
export function loadIcon(appId) {
  if (cache.has(appId)) return Promise.resolve(cache.get(appId));
  const pending = inflight.get(appId);
  if (pending) return pending;

  const promise = new Promise((resolve) => {
    waiting.push({ appId, resolve });
    pump();
  });
  inflight.set(appId, promise);
  return promise;
}

/** Drops every memoised icon — used after a drive rescan. */
export function clearIconCache() {
  cache.clear();
}
