const { execFile, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { readExitCode } = require('./exitCodes');
const { fullName } = require('./fullName');
const { ProcessTree } = require('./processTree');
const { commandFor, forCmd, isScript } = require('./setupType');
const { Wizard } = require('./wizard');

/**
 * Runs a setup from its first process to its last.
 * ─────────────────────────────────────────────────────────────────────────────
 * Starting a program is one line. Knowing when it has really finished, and
 * making sure it does finish, is the rest of this file:
 *
 *   · what it starts is followed (processTree.js), because many setups hand over
 *     to another program and leave at once
 *   · if a window opens after all, the wizard goes through it (wizard.js)
 *   · if that takes a decision, the caller hears `person` and can carry on with
 *     something else meanwhile — nothing here ever gives up on its own
 *   · Windows Installer does one thing at a time; when it is busy, the setup is
 *     started again a little later
 *
 *   run(job, onState) → outcome
 *     job      { id, file, found, switches?, window? } (see setupType.js)
 *     onState  { state: 'working' | 'open' | 'person' | 'slow' | 'busy', why?, text? }
 *     outcome  { result: 'done' | 'closed' | 'failed' | 'declined' | 'stopped' | 'needs-admin', … }
 *
 * The same class runs beside the app and, with administrator rights, in the
 * helper (host.js says why). It never asks for rights itself.
 */
const TIMINGS = {
  look: 700, //               between two looks at processes and windows
  retry: 8000, //             before trying again while Windows Installer is busy
  busyFor: 15 * 60000, //     and for how long it is tried
  leftover: 60000, //         something left behind that neither works nor shows anything
  blind: 30000, //            looking failed all this time: the exit code has to do
  slow: 10 * 60000, //        no sign of life: worth telling
};

/** Less processor time than this between two looks is not work. */
const WORKING_MS = 30;

/** By their full names: told a bare one, Windows looks in the current folder first. */
const SYSTEM32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const CMD = path.join(SYSTEM32, 'cmd.exe');
const TASKKILL = path.join(SYSTEM32, 'taskkill.exe');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Where setups unpack themselves; administrators have a temp folder of their own. */
function tempFolders() {
  const windows = process.env.SystemRoot || 'C:\\Windows';
  const folders = [os.tmpdir(), process.env.TEMP, path.join(windows, 'Temp'), path.join(windows, 'SystemTemp')];
  return [...new Set(folders.filter(Boolean).map(fullName))];
}

class SetupRunner {
  /**
   * @param {object}   options
   * @param {?Watcher} options.watcher   null where PowerShell is not available
   * @param {object}   [options.timings]
   * @param {function} [options.command] what to start for a job
   */
  constructor({ watcher, timings = {}, command } = {}) {
    this.watcher = watcher;
    this.timings = { ...TIMINGS, ...timings };
    this.command = command || ((job) => commandFor(job.file, job.found, { window: job.window, switches: job.switches }));
    this.runs = new Map(); // job id → run
  }

  async run(job, onState = () => {}) {
    const run = { job, onState, said: '', child: null, endedAt: null, tree: null, ours: [], stopping: false, stopped: false };
    run.over = new Promise((resolve) => { run.end = () => { run.stopped = true; resolve(); }; });
    this.runs.set(job.id, run);
    try {
      const until = Date.now() + this.timings.busyFor;
      for (;;) {
        const outcome = await this.once(run);
        if (run.stopping) {
          await run.over; // whatever it said while it was being ended
          return { result: 'stopped' };
        }
        if (outcome.result !== 'busy') return outcome;
        if (Date.now() > until) return { result: 'failed', reason: 'busy' };
        this.tell(run, { state: 'busy' });
        await Promise.race([pause(this.timings.retry), run.over]);
        if (run.stopping) return { result: 'stopped' };
      }
    } finally {
      this.runs.delete(job.id);
    }
  }

  /** Reports a state, once. */
  tell(run, state) {
    const said = JSON.stringify(state);
    if (said === run.said) return;
    run.said = said;
    run.onState(state);
  }

  /**
   * Whatever is started has to outlive this process: ended together with it, a
   * program would be left half installed. Node ends everything it started when it
   * leaves, except what was set free (`detached`) — and what that in turn started.
   *
   * So a setup is set free. A script cannot be: without a console, every program
   * it calls would open a black window of its own. It gets an invisible one, from
   * a `cmd` that does nothing but wait for it and pass on its exit code.
   */
  launch(job) {
    let { file, args, env, hidden } = this.command(job);
    if (hidden) {
      args = ['/d', '/s', '/c', `""${file}" ${forCmd(args.join(' '))}"`];
      file = CMD;
    }
    return spawn(file, args, {
      cwd: path.dirname(job.file),
      env: env && { ...process.env, ...env },
      windowsVerbatimArguments: true, // every installer reads its quotes its own way
      argv0: `"${file}"`, //             …which leaves the quotes around its own path to us
      windowsHide: hidden,
      detached: !hidden,
      stdio: 'ignore',
    });
  }

  async once(run) {
    const { job } = run;
    const startedAt = Date.now();
    let end = null;
    let ended;
    run.endedAt = null;
    // Copied a moment ago and gone now: an antivirus did not like it.
    if (!fs.existsSync(job.file)) return { result: 'failed', reason: 'removed' };
    try {
      run.child = this.launch(job);
      ended = new Promise((resolve) => {
        run.child.once('error', (error) => resolve({ error }));
        run.child.once('exit', (code) => resolve({ code }));
      });
    } catch (error) {
      return problem(error);
    }
    ended.then((value) => {
      end = value;
      run.endedAt = Date.now();
    });

    const isProgram = job.found.type === 'program';
    const scripted = isScript(job.found);
    // Somebody is at it: a program that was opened, a script that asks, a setup
    // whose window a person wanted to see. Nothing is pressed for them.
    const isOpen = isProgram || Boolean(job.window) || (scripted && !job.found.quiet);
    this.tell(run, { state: isOpen ? 'open' : 'working' });

    run.tree = new ProcessTree({ root: run.child.pid, startedAt, dir: fullName(path.dirname(job.file)), temp: tempFolders() });
    const wizard = new Wizard();
    const work = new Map(); // pid → processor time at the last look
    let before = null; //      what was installed when its window opened
    let sawWindow = false;
    let idleSince = null;
    let blindSince = null;
    let failed = 0; //         looks, in a row
    let over = false; //       its end was known before the last look
    let through = false;

    while (!through) {
      // The news of its end is worth a look at once.
      if (over === Boolean(end)) await Promise.race([pause(this.timings.look * (1 + failed)), run.over, ...(end ? [] : [ended])]);
      if (run.stopped) return { result: 'stopped' };
      if (end?.error) return problem(end.error);
      over = Boolean(end);
      if (!this.watcher) {
        through = over;
        continue;
      }

      let now;
      let working;
      try {
        now = await this.look(run);
        // Windows leaves somebody out when it is short of memory. Asking again
        // takes no time when nothing has changed.
        if (over && now.through) now = await this.look(run);
        working = hasWorked(now.ours, now.busy, work);
        run.ours = now.ours.map((p) => p.pid);
        blindSince = null;
        failed = 0;
      } catch {
        blindSince ??= Date.now();
        failed += 1;
        through = over && Date.now() - blindSince >= this.timings.blind;
        continue;
      }

      let pages = [];
      if (!isProgram && !scripted && !run.stopping) {
        pages = await this.windowsOf(now.root ? now.ours : now.working);
        if (pages.length > 0 && !sawWindow) {
          sawWindow = true;
          before = await this.watcher.installed().catch(() => null);
        }
        if (!isOpen) await this.answer(run, wizard, pages, working);
      }

      if (working || pages.length > 0) idleSince = null;
      else idleSince ??= Date.now();
      const idle = idleSince === null ? 0 : Date.now() - idleSince;

      through = over && (now.through || idle >= this.timings.leftover);
      if (!isOpen && !end && idle >= this.timings.slow) this.tell(run, { state: 'slow' });
      else if (idle === 0 && run.said.includes('"slow"')) this.tell(run, { state: 'working' });
    }

    return this.judge(job, end.code, { wizard, sawWindow, before });
  }

  /** Which processes belong to a run, and how much they have done so far. */
  async look(run) {
    const { list, busy } = await this.watcher.processes(run.ours);
    return { ...run.tree.update(list, run.endedAt), busy };
  }

  /** What came of it, from the exit code and from what was seen. */
  async judge(job, code, { wizard, sawWindow, before }) {
    const outcome = readExitCode(code, { type: job.found.type, window: sawWindow });
    if (outcome.result === 'closed' && wizard.finished) outcome.result = 'done';
    if (outcome.result === 'done' && wizard.restart) outcome.restart = true;

    // An unknown setup says 0 whether it installed something or was closed on
    // its first page. If "Finish" was not pressed here, Windows' own list of
    // programs decides.
    if (outcome.result === 'done' && job.found.type === 'setup' && sawWindow && !wizard.finished && before) {
      const after = await this.watcher.installed().catch(() => null);
      const changed = after && [...after].some(([key, value]) => before.get(key) !== value);
      if (after && !changed) return { result: 'closed' };
    }
    return outcome;
  }

  async windowsOf(processes) {
    if (processes.length === 0) return [];
    try {
      return await this.watcher.windows(processes.map((p) => p.pid));
    } catch {
      return [];
    }
  }

  async answer(run, wizard, pages, working) {
    const answer = wizard.see(pages, { working });
    if (answer.person) {
      run.window = answer.window;
      this.tell(run, { state: 'person', why: answer.person, text: answer.text });
      return;
    }
    if (answer.steps || pages.length === 0 || !run.said.includes('"person"')) this.tell(run, { state: 'working' });
    for (const step of answer.steps || []) {
      await this.watcher.step(step).catch(() => {}); // closed meanwhile; the next look tells
    }
  }

  /** Brings the setup's window to the front. */
  async show(id) {
    const run = this.runs.get(id);
    if (!run || !this.watcher) return false;
    const pages = await this.windowsOf(run.ours.map((pid) => ({ pid })));
    const front = pages.filter((page) => page.enabled).pop() || pages.pop();
    return front ? this.watcher.show(front.window).catch(() => false) : false;
  }

  /** Ends a setup and everything it started. Only ever on somebody's word. */
  async stop(id) {
    const run = this.runs.get(id);
    if (!run) return false;
    if (run.stopping) return run.over.then(() => true);
    run.stopping = true;
    const { child } = run;
    if (child?.pid && child.exitCode === null) {
      await new Promise((resolve) => {
        execFile(TASKKILL, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => resolve());
      });
    }
    if (this.watcher && run.tree) {
      // Whoever was started in the meantime, or had lost its parent. Never one that
      // only may be part of it: that could be somebody else's, half installed.
      for (let round = 0; round < 3; round += 1) {
        const left = await this.look(run).then(({ certain }) => certain, () => []);
        if (left.length === 0) break;
        await this.watcher.end(left.map((p) => p.pid)).catch(() => {});
      }
    }
    run.end();
    return true;
  }

  close() {
    this.watcher?.stop();
  }
}

/** Did any of these use the processor since the last look? */
function hasWorked(processes, busy, work) {
  let working = false;
  for (const { pid } of processes) {
    const now = busy.get(pid);
    const last = work.get(pid);
    // New, or just leaving: give it the benefit.
    if (now === undefined || last === undefined || now - last >= WORKING_MS) working = true;
    if (now !== undefined) work.set(pid, now);
  }
  return working;
}

/** Why a file could not even be started. */
function problem(error) {
  switch (error.code) {
    case 'EACCES': return { result: 'needs-admin' }; // Windows: "requires elevation"
    case 'ENOENT': return { result: 'failed', reason: 'removed' };
    case 'EPERM': return { result: 'failed', reason: 'blocked' };
    default: return { result: 'failed', reason: 'cannot-start' };
  }
}

module.exports = { SetupRunner };
