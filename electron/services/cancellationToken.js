/**
 * Lightweight cancellation token.
 * Every long copy gets one token; calling cancel() stops the copy
 * in flight and causes throwIfCancelled() to throw at every
 * subsequent stage check.
 */
class CancellationToken {
  constructor() {
    this._cancelled = false;
    this._listeners = [];
  }

  get cancelled() { return this._cancelled; }

  cancel() {
    if (this._cancelled) return;
    this._cancelled = true;
    this._listeners.forEach(fn => fn());
    this._listeners = [];
  }

  /**
   * Register a callback that fires immediately if already cancelled.
   * Returns an unsubscribe function so long-lived callers (a copy
   * that finishes normally) can drop their listener instead of leaking it.
   */
  onCancel(fn) {
    if (this._cancelled) { fn(); return () => {}; }
    this._listeners.push(fn);
    return () => {
      const i = this._listeners.indexOf(fn);
      if (i !== -1) this._listeners.splice(i, 1);
    };
  }

  /** Throws a CANCELLED error when the token has been cancelled. */
  throwIfCancelled() {
    if (!this._cancelled) return;
    const err = new Error('Cancelled.');
    err.code = 'CANCELLED';
    throw err;
  }
}

module.exports = { CancellationToken };
