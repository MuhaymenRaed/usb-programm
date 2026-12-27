/**
 * The app's end of the line to a process that runs setups (host.js).
 *
 * Has the same `run`, `show` and `stop` as the runner itself, so whoever uses it
 * does not notice that the work is done elsewhere. The process is started the
 * first time it is needed. Should it disappear, what it was running is reported
 * as lost and the next setup gets a new one.
 */
class SetupHost {
  /**
   * @param {object}   options
   * @param {function} options.connect  () → Promise<port> (see pipe.js). Fails with
   *                   code DECLINED when the person said no to Windows.
   * @param {number}   [options.patience]  how long `close` waits for it to go (ms)
   */
  constructor({ connect, patience = 3000 }) {
    this.connect = connect;
    this.patience = patience;
    this.port = null;
    this.who = null; //      { admin, user, watching } once it is there
    this.starting = null;
    this.wanted = false;
    this.gone = null; //     a promise: the process on the other end has left
    this.jobs = new Map(); // id → { onState, resolve }
    this.asks = new Map(); // number → resolve
    this.count = 0;
  }

  /** Resolves with who the process runs as. Safe to call again. */
  start() {
    this.wanted = true;
    if (this.who) return Promise.resolve(this.who);
    this.starting ??= this.open().finally(() => { this.starting = null; });
    return this.starting;
  }

  async open() {
    const port = await this.connect();
    this.port = port;
    let left;
    this.gone = new Promise((resolve) => { left = resolve; });
    return new Promise((resolve, reject) => {
      port.onMessage((message) => {
        if (message.ready) {
          this.who = message.ready;
          resolve(this.who);
          // Closed while it was still on its way, as when somebody thinks better
          // of it with Windows' question still open.
          if (!this.wanted) this.close();
        } else {
          this.receive(message);
        }
      });
      port.onClose(() => {
        left();
        reject(Object.assign(new Error('The process that runs setups ended.'), { code: 'NO_HELPER' }));
        if (this.port === port) this.lose();
      });
    });
  }

  receive({ id, state, outcome, ask, value }) {
    if (ask) {
      this.asks.get(ask)?.(value);
      this.asks.delete(ask);
      return;
    }
    const job = this.jobs.get(id);
    if (state) job?.onState(state);
    if (outcome) {
      this.jobs.delete(id);
      job?.resolve(outcome);
    }
  }

  lose() {
    this.port = null;
    this.who = null;
    const jobs = [...this.jobs.values()];
    const asks = [...this.asks.values()];
    this.jobs.clear();
    this.asks.clear();
    jobs.forEach(({ resolve }) => resolve({ result: 'failed', reason: 'lost' }));
    asks.forEach((resolve) => resolve(false));
  }

  async run(job, onState = () => {}) {
    try {
      await this.start();
    } catch (error) {
      return error.code === 'DECLINED' ? { result: 'declined' } : { result: 'failed', reason: 'no-helper' };
    }
    return new Promise((resolve) => {
      this.jobs.set(job.id, { onState, resolve });
      this.port.send({ op: 'run', job });
    });
  }

  ask(op, id) {
    if (!this.port) return Promise.resolve(false);
    return new Promise((resolve) => {
      this.count += 1;
      this.asks.set(this.count, resolve);
      this.port.send({ op, id, ask: this.count });
    });
  }

  show(id) {
    return this.ask('show', id);
  }

  stop(id) {
    return this.ask('stop', id);
  }

  /**
   * Lets the process go; a setup it is running carries on by itself. Resolves
   * once it has left: an update of the app must not find it still there.
   */
  close() {
    this.wanted = false;
    const { port, gone } = this;
    if (!port) return Promise.resolve();
    port.send({ op: 'close' });
    port.close();
    this.lose();
    return Promise.race([gone, new Promise((resolve) => { setTimeout(resolve, this.patience).unref(); })]);
  }
}

module.exports = { SetupHost };
