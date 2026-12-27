const { spawn } = require('child_process');
const path = require('path');
const readline = require('readline');

const { fullName } = require('./fullName');

/**
 * Sees what setups are doing.
 * ─────────────────────────────────────────────────────────────────────────────
 * Node can start a program and learn that it ended. It cannot see what that
 * program started, whether a window is waiting for somebody, or press a button
 * in it. Windows PowerShell can, and is part of every Windows, so one hidden
 * PowerShell process (watcher.ps1) answers such questions for as long as an
 * installation runs — one process for the whole batch, asked a few times a
 * second, because starting one per question would cost half a second each time.
 *
 * It is a convenience, never a requirement: on a PC where PowerShell is blocked
 * the runner goes by exit codes alone. So every method here may fail, and a
 * failure means "could not look just now".
 *
 * The script has to be a real file for PowerShell to run it, hence `asarUnpack`
 * in electron-builder.config.js and the path below.
 */
const SCRIPT = path.join(__dirname, 'watcher.ps1').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
const PROGRAM = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

/** Its first start on an old PC with a busy disk. Without it, setups run unwatched. */
const START_TIMEOUT = 60000;
/** A window that hangs can keep automation waiting; nobody waits longer than this. */
const ANSWER_TIMEOUT = 20000;

class Watcher {
  constructor({ program = PROGRAM, script = SCRIPT } = {}) {
    this.program = program;
    this.script = script;
    this.child = null;
    this.starting = null;
    this.stopped = false;
    this.pending = new Map(); // question id → { resolve, reject, timer }
    this.count = 0;
    this.admin = false;
    this.user = '';
  }

  get pid() {
    return this.child?.pid ?? null;
  }

  /** Resolves once it is ready to answer. Safe to call again. */
  start() {
    if (this.stopped) return Promise.reject(new Error('The watcher was stopped.'));
    if (!this.starting) {
      this.starting = this.open();
      this.starting.catch(() => { this.starting = null; });
    }
    return this.starting;
  }

  open() {
    return new Promise((resolve, reject) => {
      const child = spawn(
        this.program,
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.script],
        { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
      );
      this.child = child;

      let complaint = '';
      const timer = setTimeout(() => child.kill(), START_TIMEOUT);
      const over = (reason) => {
        clearTimeout(timer);
        if (this.child === child) {
          this.child = null;
          this.starting = null;
          for (const { reject: fail, timer: running } of this.pending.values()) {
            clearTimeout(running);
            fail(new Error(reason));
          }
          this.pending.clear();
        }
        reject(new Error(reason));
      };

      child.on('error', (err) => over(err.message));
      child.on('exit', (code) => over(`The watcher ended (${code}). ${complaint}`.trim()));
      child.stdin.on('error', () => {}); // reported by exit
      child.stderr.on('data', (data) => { complaint = `${complaint}${data}`.slice(-2000); });

      readline.createInterface({ input: child.stdout }).on('line', (line) => {
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          return; // not ours: a profile or a policy printing something
        }
        if (message.ready) {
          clearTimeout(timer);
          this.admin = message.admin;
          this.user = message.user;
          resolve(this);
          return;
        }
        const asked = this.pending.get(message.id);
        if (!asked) return;
        this.pending.delete(message.id);
        clearTimeout(asked.timer);
        if (message.ok) asked.resolve(message.answer);
        else asked.reject(new Error(message.error));
      });
    });
  }

  async ask(op, more = {}) {
    await this.start();
    return new Promise((resolve, reject) => {
      const id = (this.count += 1);
      const { child } = this;
      const timer = setTimeout(() => child?.kill(), ANSWER_TIMEOUT); // `exit` settles it, the next question starts afresh
      this.pending.set(id, { resolve, reject, timer });
      child.stdin.write(`${JSON.stringify({ id, op, ...more })}\n`);
    });
  }

  /**
   * Every process there was at one moment, and the work done so far (ms of
   * processor time) by `pids`. The path of a program that has more rights than
   * we do, or that is about to end, is not told.
   */
  async processes(pids) {
    const { list, busy } = await this.ask('processes', { pids });
    return {
      list: list.map(([pid, parent, file, started]) => ({ pid, parent, path: fullName(file) || null, started })),
      busy: new Map(Object.entries(busy).map(([pid, ms]) => [Number(pid), ms])),
    };
  }

  /** The open windows of these processes, as pages for wizard.js. */
  async windows(pids) {
    return (await this.ask('windows', { pids })).windows;
  }

  /** Does one step in a window described by the last `windows()`. */
  async step({ do: what, id }) {
    return (await this.ask('step', { do: what, control: id })).done;
  }

  /** Brings a window to the front. */
  async show(window) {
    return (await this.ask('show', { window })).done;
  }

  /** What Windows lists as installed: key → "name|version|date". */
  async installed() {
    const { list } = await this.ask('installed');
    return new Map(list.map((line) => {
      const [place, key, ...rest] = line.split('|');
      return [`${place}\\${key}`, rest.join('|')];
    }));
  }

  /** Ends processes. Resolves with how many there were. */
  async end(pids) {
    return (await this.ask('stop', { pids })).ended;
  }

  stop() {
    this.stopped = true;
    this.child?.stdin.end(); // it leaves when its input closes
  }
}

module.exports = { Watcher };
