/**
 * Tiny pause/resume signal for in-flight downloads.
 *
 * The downloader subscribes via onChange and pauses/resumes the HTTP response
 * stream (socket backpressure) so the user can hold a download and continue it
 * later. winget-driven installs are not pausable — the OS package manager owns
 * that transfer — so a PauseController is only attached to the direct-download
 * pipeline.
 */
class PauseController {
  constructor() {
    this._paused = false;
    this._listeners = new Set();
  }

  get paused() { return this._paused; }

  pause()  { if (!this._paused) { this._paused = true;  this._emit(); } }
  resume() { if (this._paused)  { this._paused = false; this._emit(); } }

  /** Subscribe to state changes. Returns an unsubscribe function. */
  onChange(cb) {
    this._listeners.add(cb);
    return () => this._listeners.delete(cb);
  }

  _emit() {
    for (const cb of this._listeners) {
      try { cb(this._paused); } catch { /* listener errors are non-fatal */ }
    }
  }
}

module.exports = { PauseController };
