/**
 * Job queue — the engine behind "select ten apps and walk away".
 *
 * `concurrency` is how many jobs run at once; the rest wait their turn and can
 * be dropped without ever having started.
 */

/** Counting semaphore. acquire() resolves with the matching release function. */
class Semaphore {
  constructor(limit) {
    this.limit = Math.max(1, limit);
    this.active = 0;
    this.waiting = [];
  }

  acquire() {
    return new Promise((resolve) => {
      const grant = () => {
        this.active += 1;
        let released = false;
        resolve(() => {
          if (released) return; // double-release must not free two slots
          released = true;
          this.active -= 1;
          const next = this.waiting.shift();
          if (next) next();
        });
      };
      if (this.active < this.limit) grant();
      else this.waiting.push(grant);
    });
  }
}

class JobQueue {
  constructor({ concurrency = 2 } = {}) {
    this.slots = new Semaphore(concurrency);
    this.pending = new Map(); // id → drop()
    this.running = new Set(); // id
  }

  get size() {
    return this.pending.size + this.running.size;
  }

  has(id) {
    return this.pending.has(id) || this.running.has(id);
  }

  /**
   * Queues a job and resolves with the runner's result, or with
   * `{ ok: false, cancelled: true }` when it was dropped before starting.
   */
  add(id, runner) {
    if (this.has(id)) return Promise.resolve({ ok: false, duplicate: true });

    return new Promise((resolve, reject) => {
      let dropped = false;
      this.pending.set(id, () => {
        dropped = true;
        this.pending.delete(id);
        resolve({ ok: false, cancelled: true });
      });

      this.slots.acquire().then(async (release) => {
        if (dropped) {
          release();
          return;
        }
        this.pending.delete(id);
        this.running.add(id);
        try {
          resolve(await runner());
        } catch (err) {
          reject(err);
        } finally {
          this.running.delete(id);
          release();
        }
      });
    });
  }

  /** Drops a job that has not started. Returns false if it already has. */
  drop(id) {
    const drop = this.pending.get(id);
    if (!drop) return false;
    drop();
    return true;
  }

  /** Drops every job that has not started and returns their ids. */
  dropAll() {
    const ids = [...this.pending.keys()];
    ids.forEach((id) => this.drop(id));
    return ids;
  }
}

module.exports = { JobQueue, Semaphore };
