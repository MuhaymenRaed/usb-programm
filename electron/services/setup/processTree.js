const path = require('path');

/**
 * Which processes are part of a setup.
 * ─────────────────────────────────────────────────────────────────────────────
 * "The process has ended" does not mean "the program is installed": plenty of
 * setups unpack a second one, start it and leave. So everything a setup starts
 * is followed, and the next program begins only when none of it is at work.
 *
 * Windows keeps no family tree — a process only knows its parent's number, and
 * numbers are handed out again. Hence the start times, and hence the second
 * rule: a process whose parent came and went between two looks is recognised by
 * running from the setup's own folder, or from the temp folder with no living
 * parent. The setup itself is known without having been seen: many are gone
 * before the first look.
 *
 * The temp folder is everybody's, though: a browser may be updating itself there,
 * or somebody installing something by hand. What a stranger was seen to start is
 * not ours. What nobody was seen to start is waited for, because that does no
 * harm, but it is not `certain`, and only what is certain may be ended.
 *
 * What does NOT hold up the queue is the program that was just installed. Many
 * setups start it at the end, and it would run until the evening; it lives in
 * Program Files, not where setups work, which is how it is told apart.
 */

/** How far Windows' clock and ours may be apart (ms). */
const CLOCKS = 2000;

class ProcessTree {
  /**
   * @param {object}   options
   * @param {number}   options.root       the setup's process id
   * @param {number}   options.startedAt  when it was started (ms)
   * @param {string}   options.dir        the folder it was started from
   * @param {string[]} options.temp       folders where setups unpack themselves
   */
  constructor({ root, startedAt, dir, temp = [] }) {
    this.root = root;
    this.startedAt = startedAt;
    this.dir = dir;
    this.temp = temp;
    // Everybody seen so far, by number: { started, left, how }. Numbers are handed
    // out again, so `left` is when that one was first missing. `how` is whether it
    // is part of the setup: 'certain', 'likely', or null for somebody else.
    this.seen = new Map([[root, { started: startedAt, left: Infinity, how: 'certain' }]]);
  }

  /**
   * @param {{pid:number, parent:number, path:?string, started:number}[]} list every process
   * @param {?number} [endedAt]  when the setup itself is known to have ended (ms)
   * @param {number}  [at]       when the list was made (ms)
   */
  update(list, endedAt = null, at = Date.now()) {
    // There is always something running; an empty answer is a look that failed.
    if (list.length === 0) return { root: true, ours: [], working: [], certain: [], through: false };

    const byPid = new Map(list.map((p) => [p.pid, p]));
    // Whoever has its number and started after its end is somebody else. Otherwise
    // the list is older than the news of its end, and says nothing about what it
    // started just before it left: the next one will.
    const root = byPid.get(this.root);
    const isThere = Boolean(root) && (endedAt === null || root.started <= endedAt);
    const setup = this.seen.get(this.root);
    if (isThere) setup.started = root.started;
    else setup.left = Math.min(setup.left, endedAt === null ? at : endedAt + CLOCKS);

    for (const [pid, one] of this.seen) {
      const now = byPid.get(pid);
      one.left = now?.started === one.started ? Infinity : Math.min(one.left, now?.started ?? at);
    }

    // Parents before children, however deep, whatever order the list is in.
    for (let grew = true; grew;) {
      grew = false;
      for (const p of list) {
        const before = this.howOurs(p);
        const how = before === 'certain' ? before : this.belongs(p, byPid);
        if (!how || how === before) continue;
        this.seen.set(p.pid, { started: p.started, left: Infinity, how });
        grew = true;
      }
    }
    for (const p of list) {
      const isNew = p.pid !== this.root && this.seen.get(p.pid)?.started !== p.started;
      if (isNew) this.seen.set(p.pid, { started: p.started, left: Infinity, how: null });
    }

    const ours = list.filter((p) => this.howOurs(p));
    const working = ours.filter((p) => p.pid === this.root || this.isAtWork(p));
    const certain = working.filter((p) => this.howOurs(p) === 'certain');
    return { root: isThere, ours, working, certain, through: working.length === 0 };
  }

  howOurs({ pid, started }) {
    const one = this.seen.get(pid);
    return one?.started === started ? one.how : null;
  }

  belongs(p, byPid) {
    if (p.pid === this.root) return null; // decided above, by its start time
    if (p.started < this.startedAt - CLOCKS) return null;
    if (isInside(this.dir, p.path)) return 'certain';
    // Whoever had its parent's number when it was started.
    const parent = this.seen.get(p.parent);
    if (parent && parent.started <= p.started && p.started <= parent.left) return parent.how;
    return !byPid.has(p.parent) && this.temp.some((dir) => isInside(dir, p.path)) ? 'likely' : null;
  }

  /** Still installing, as opposed to being what was installed. */
  isAtWork(p) {
    // Not told where it runs from. Either it has more rights than we do, as when
    // a setup starts itself again as administrator, or it was just leaving: the
    // next look will show whether it started somebody else first.
    if (!p.path) return true;
    if (path.win32.basename(p.path).toLowerCase() === 'msiexec.exe') return true;
    return [this.dir, ...this.temp].some((dir) => isInside(dir, p.path));
  }
}

function isInside(dir, file) {
  if (!dir || !file) return false;
  const base = `${path.win32.normalize(dir).toLowerCase().replace(/\\+$/, '')}\\`;
  return path.win32.normalize(file).toLowerCase().startsWith(base);
}

module.exports = { ProcessTree };
