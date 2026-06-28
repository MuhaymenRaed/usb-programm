/**
 * Lightweight cancellation token.
 * The pipeline passes one token per install; calling cancel() stops the
 * download in-flight and causes throwIfCancelled() to throw at every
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

  /** Register a callback that fires immediately if already cancelled. */
  onCancel(fn) {
    if (this._cancelled) { fn(); return; }
    this._listeners.push(fn);
  }

  /** Throws a CANCELLED error when the token has been cancelled. */
  throwIfCancelled() {
    if (!this._cancelled) return;
    const err = new Error('Installation was cancelled.');
    err.code = 'CANCELLED';
    throw err;
  }
}

module.exports = { CancellationToken };
