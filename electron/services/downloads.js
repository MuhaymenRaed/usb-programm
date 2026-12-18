const fs = require('fs');

const { CancellationToken } = require('./cancellationToken');
const { JobQueue } = require('./jobQueue');

/**
 * Downloads — the one thing the app does with a program.
 * ─────────────────────────────────────────────────────────────────────────────
 * Whatever is selected is copied, unchanged, from the library into the user's
 * Downloads folder. The app never runs anything. It used to offer "Install" as
 * well, which meant executing the file: for a driver script that put a bare
 * command window in front of the technician and held up everything queued
 * behind it. Now the files land in Downloads and the technician opens what they
 * want from there.
 *
 * Every state change goes out through `emit` as plain data — a stage and some
 * numbers, never a sentence — so the interface can word it in its own language:
 *
 *   { appId, appName, stage, percent, copied?, total?, fileName?, error? }
 *   stage: queued → preparing → copying → done | error | cancelled
 */
class Downloads {
  /**
   * @param {object}   options
   * @param {function} options.copy        (appId, destRoot, onProgress, token) => { path, name, bytes }
   * @param {function} options.folder      () => the Downloads folder
   * @param {function} options.emit        (event) => void
   * @param {number}   [options.concurrency=2]  A USB stick reads two files at
   *        once about as fast as one; more only makes it seek.
   */
  constructor({ copy, folder, emit, concurrency = 2 }) {
    this.copy = copy;
    this.folder = folder;
    this.emit = emit;
    this.queue = new JobQueue({ concurrency });
    this.tokens = new Map(); // appId → CancellationToken, while running
    this.finished = new Map(); // appId → where it was saved
  }

  get active() {
    return this.queue.size;
  }

  /**
   * Queues a selection and returns as soon as it is accepted; each app then
   * reports itself through `emit`.
   */
  start(apps) {
    const list = (Array.isArray(apps) ? apps : []).filter((entry) => entry && entry.appId);
    let queued = 0;

    for (const { appId, appName } of list) {
      if (this.queue.has(appId)) continue;
      queued += 1;
      this.emit({ appId, appName, stage: 'queued', percent: 0 });
      this.queue
        .add(appId, () => this.run(appId, appName))
        .catch((err) => console.error(`[downloads] "${appId}":`, err.message));
    }
    return { ok: queued > 0, queued, total: list.length };
  }

  async run(appId, appName) {
    const token = new CancellationToken();
    this.tokens.set(appId, token);
    try {
      const result = await this.copy(
        appId,
        this.folder(),
        (progress) => this.emit({ appId, appName, ...progress }),
        token,
      );
      this.finished.set(appId, result.path);
      this.emit({
        appId,
        appName,
        stage: 'done',
        percent: 100,
        fileName: result.name,
        total: result.bytes,
      });
      return { ok: true };
    } catch (err) {
      if (err.code === 'CANCELLED') {
        this.emit({ appId, appName, stage: 'cancelled', percent: 0 });
        return { ok: false, cancelled: true };
      }
      console.error(`[downloads] "${appId}":`, err.message);
      this.emit({ appId, appName, stage: 'error', percent: 0, error: `${err.code || ''} ${err.message}`.trim() });
      return { ok: false };
    } finally {
      this.tokens.delete(appId);
    }
  }

  cancel(appId, appName) {
    if (this.queue.drop(appId)) {
      this.emit({ appId, appName, stage: 'cancelled', percent: 0 });
      return { ok: true };
    }
    const token = this.tokens.get(appId);
    if (!token) return { ok: false };
    token.cancel();
    return { ok: true };
  }

  cancelAll() {
    for (const appId of this.queue.dropAll()) {
      this.emit({ appId, stage: 'cancelled', percent: 0 });
    }
    for (const token of this.tokens.values()) token.cancel();
    return { ok: true };
  }

  /** Resolves once nothing is running — cancelled copies have cleaned up. */
  async idle(timeoutMs = 5000) {
    const until = Date.now() + timeoutMs;
    while (this.active > 0 && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  /** Where a finished download is, or null if it has since been moved. */
  locate(appId) {
    const saved = this.finished.get(appId);
    return saved && fs.existsSync(saved) ? saved : null;
  }
}

module.exports = { Downloads };
