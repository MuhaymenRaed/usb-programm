const fsp = require('fs/promises');
const os = require('os');
const path = require('path');

const { CancellationToken } = require('./cancellationToken');
const { whoInstalls, isScript } = require('./setup/setupType');

/**
 * Direct installs — the programs the admin wants installed by the app itself.
 * ─────────────────────────────────────────────────────────────────────────────
 * Everything else is saved to Downloads and left alone (downloads.js). These are
 * copied to the PC and installed, one after another, with nobody pressing Next.
 *
 * An earlier version of the app could install as well, and was cured of it: a
 * script put a bare command window in front of the technician and held up
 * everything behind it. So two things are certain here. Nothing opens a window
 * that has nothing to say, and nothing holds up the rest:
 *
 *   · what installs by itself comes first, what opens a window for a person last
 *   · a setup that needs a decision, or that has gone quiet, steps aside and the
 *     next one starts
 *   · whatever fails says why, and the next one starts
 *
 * Administrator rights are asked for once per list, while the first program is
 * still being copied. The setups themselves run in processes of their own
 * (setup/host.js); this class only decides whose turn it is.
 *
 *   waiting → copying → ready → installing → done
 *                                  open        a person is using it
 *                                  attention   it needs a decision
 *                               or closed · failed · declined · skipped · stopped
 *
 * State goes out through `emit('state', …)` as plain data, never a sentence and
 * never a path; the many small steps of a copy go out as `emit('progress', …)`.
 */
const TIMINGS = {
  helperStays: 10 * 60000, // after the last install, in case there is more to do
};

const LOOKS_AT_ONCE = 3; // headers of a few files; a USB stick can do that
const AHEAD = 2; //         copies that wait for their turn
const SPARE = 100 * 1024 * 1024; // to leave free next to a copy

const PENDING = new Set(['waiting', 'copying', 'ready']);
const RUNNING = new Set(['installing', 'open', 'attention']);

/** Who does the work — and in this order they get their turn. */
const BY = ['itself', 'app', 'person'];

class Installs {
  /**
   * @param {object}   options
   * @param {function} options.find        (id) => catalog entry or null
   * @param {function} options.copy        (id, dir, onProgress, token) => { file }
   * @param {function} options.recognise   (file) => what kind of setup (setup/setupType.js)
   * @param {object}   options.hosts       { user, admin } — the same one twice when
   *                                       the app has administrator rights itself
   * @param {string}   options.folder      where the copies go
   * @param {function} options.emit        (event, data) => void
   * @param {function} [options.awake]     (on) => void: keep the PC from sleeping
   * @param {function} [options.log]       (text) => void
   * @param {function} [options.freeSpace] (dir) => bytes
   */
  constructor({ find, copy, recognise, hosts, folder, emit, awake = () => {}, log = () => {}, freeSpace = spaceIn, timings = {} }) {
    Object.assign(this, { find, copy, recognise, hosts, emit, awake, log, freeSpace, timings: { ...TIMINGS, ...timings } });
    this.folder = path.join(folder, `${Date.now()}-${process.pid}`);
    this.items = new Map(); // program id → item
    this.count = 0;
    this.looking = 0;
    this.copying = null; //    a promise while something is being copied
    this.turn = null; //       the item everybody waits for
    this.question = null; //   a promise while Windows asks for permission
    this.refused = null; //    what became of it, when it was not a yes
    this.removing = new Set();
    this.working = false;
    this.leaving = null;
    this.scheduled = false;
  }

  /* ── What the interface asks for ──────────────────────────────── */

  get active() {
    return this.all((item) => !isOver(item)).length > 0;
  }

  /** Would closing the app cut something short? A program somebody uses stays open. */
  get unfinished() {
    return this.all((item) => !isOver(item) && item.stage !== 'open').length > 0;
  }

  state() {
    return {
      active: this.active,
      asking: Boolean(this.question) && this.hosts.admin !== this.hosts.user,
      items: this.all(() => true).map((item) => {
        const { id, name, nameAr, by, stage, aside, copied, total, startedAt, detail } = item;
        return { id, name, nameAr, by, stage, over: isOver(item), aside, copied, total, startedAt, ...detail };
      }),
    };
  }

  /**
   * Queues programs. While a list is being worked on they join it; otherwise a
   * new list begins. Only programs the admin marked are ever accepted.
   */
  start(ids) {
    const asked = Array.isArray(ids) ? ids : [];
    const fresh = [...new Set(asked)]
      .map((id) => this.allowed(id))
      .filter((entry) => entry && isOver(this.items.get(entry.id)));

    if (fresh.length > 0 && !this.active) this.items.clear();
    fresh.forEach((entry) => this.add(entry));
    this.begin(fresh.length);
    return { ok: fresh.length > 0, queued: fresh.length, total: asked.length };
  }

  /** Once more, for what did not install. `byHand` opens its window instead. */
  retry(ids, { byHand = false } = {}) {
    let queued = 0;
    for (const id of new Set(Array.isArray(ids) ? ids : [])) {
      const before = this.items.get(id);
      const entry = this.allowed(id);
      if (!before || !entry || !isOver(before) || before.stage === 'done') continue;
      this.add(entry, { byHand, order: before.order });
      queued += 1;
    }
    this.begin(queued);
    return { ok: queued > 0, queued };
  }

  /** Leaves one out. If it is running already, it is ended. */
  async skip(id) {
    const item = this.items.get(id);
    if (isOver(item)) return false;
    if (PENDING.has(item.stage)) {
      this.finish(item, { stage: 'skipped' });
      return true;
    }
    this.move(item, item.stage, { ...item.detail, stopping: true });
    const stopped = await item.host.stop(item.number);
    if (!stopped && !isOver(item)) this.move(item, item.stage, { ...item.detail, stopping: undefined });
    return stopped;
  }

  /** Starts nothing more. A setup that is running is left to finish. */
  stopAll() {
    this.all((item) => PENDING.has(item.stage)).forEach((item) => this.finish(item, { stage: 'skipped' }));
  }

  /** Lets the others go on while this program stays open. */
  release(id) {
    const item = this.items.get(id);
    if (!item || item !== this.turn || item.stage !== 'open') return false;
    this.stepAside(item);
    return true;
  }

  /** Brings the window of a running one to the front. */
  async show(id) {
    const item = this.items.get(id);
    return Boolean(item && RUNNING.has(item.stage)) && item.host.show(item.number);
  }

  /** Forgets a list that is over. */
  clear() {
    if (this.active) return false;
    this.items.clear();
    this.letGo();
    this.changed();
    return true;
  }

  /** Resolves once nothing is being copied or removed any more. */
  async quiet() {
    while (this.copying || this.removing.size > 0) {
      await Promise.allSettled([this.copying, ...this.removing]);
    }
  }

  /** The same for whoever cannot wait forever. */
  async idle(timeoutMs = 5000) {
    await Promise.race([this.quiet(), new Promise((resolve) => { setTimeout(resolve, timeoutMs).unref(); })]);
  }

  /** Lets the processes go that setups run from; a running setup carries on. */
  async letGo() {
    clearTimeout(this.leaving);
    await Promise.all([...new Set([this.hosts.user, this.hosts.admin])].map((host) => host.close()));
  }

  /** Removes the folder the copies were in, unless it is needed again by then. */
  async tidy() {
    await this.quiet();
    if (!this.active) await fsp.rmdir(this.folder).catch(() => {}); // never there, or not empty
  }

  /* ── The list ─────────────────────────────────────────────────── */

  allowed(id) {
    const entry = this.find(id);
    return entry?.canInstall && entry.directInstall ? entry : null;
  }

  add(entry, { byHand = false, order } = {}) {
    this.count += 1;
    this.items.set(entry.id, {
      id: entry.id,
      name: entry.name,
      nameAr: entry.nameAr,
      payload: entry.payload,
      switches: entry.silentArgs?.length > 0 ? entry.silentArgs : null,
      total: entry.size || 0,
      copied: 0,
      number: this.count,
      order: order ?? this.count,
      byHand,
      found: null,
      stage: 'waiting',
      aside: false,
      detail: {},
    });
  }

  begin(queued) {
    if (queued === 0) return;
    this.refused = null;
    clearTimeout(this.leaving);
    if (!this.working) {
      this.working = true;
      this.awake(true);
    }
    this.log(`${queued} to install`);
    this.changed();
  }

  /** Items for which `is` holds, in the order they get their turn. */
  all(is) {
    const rank = ({ by }) => Math.max(0, BY.indexOf(by));
    return [...this.items.values()].filter(is).sort((a, b) => rank(a) - rank(b) || a.order - b.order);
  }

  move(item, stage, detail = {}) {
    Object.assign(item, { stage, detail });
    this.changed();
  }

  finish(item, { stage, ...detail }) {
    const took = item.startedAt ? ` after ${Math.round((Date.now() - item.startedAt) / 1000)} s` : '';
    const more = Object.entries(detail).filter(([, value]) => value !== undefined).map(([key, value]) => ` ${key}=${value}`).join('');
    this.log(`"${item.name}" (${item.found?.type || 'unknown'}, ${item.by || '-'}): ${stage}${more}${took}`);

    this.move(item, stage, detail);
    if (this.turn === item) this.turn = null;
    item.token?.cancel();
    if (item.dir) this.remove(item.dir);
  }

  remove(dir) {
    const gone = removeFolder(dir)
      .catch((error) => this.log(`a copy could not be removed: ${error.code}`))
      .finally(() => this.removing.delete(gone));
    this.removing.add(gone);
  }

  /** Several changes at once are one step and one message. */
  changed() {
    if (this.scheduled) return;
    this.scheduled = true;
    setImmediate(() => {
      this.scheduled = false;
      this.step();
      this.emit('state', this.state());
    });
  }

  /* ── Whose turn it is ─────────────────────────────────────────── */

  step() {
    this.lookAtNext();
    this.settleRights();
    this.copyNext();
    this.installNext();

    if (this.working && !this.active) {
      this.working = false;
      this.awake(false);
      this.tidy();
      this.leaving = setTimeout(() => this.letGo(), this.timings.helperStays);
      this.leaving.unref();
    }
  }

  lookAtNext() {
    for (const item of this.all(({ stage, looked }) => stage === 'waiting' && !looked)) {
      if (this.looking >= LOOKS_AT_ONCE) return;
      item.looked = true;
      this.looking += 1;
      this.lookAt(item).finally(() => {
        this.looking -= 1;
        this.changed();
      });
    }
  }

  async lookAt(item) {
    const found = await this.recognise(item.payload).catch(() => null);
    if (item.stage !== 'waiting') return;
    if (!found) {
      this.finish(item, { stage: 'failed', reason: 'not-a-program' });
      return;
    }
    if (isScript(found)) item.switches = null;
    // With switches of its own, a program that looks like nothing in particular
    // is a setup: somebody found out how it installs by itself.
    item.found = item.switches && found.type === 'program' ? { ...found, type: 'setup' } : found;
    item.by = whoInstalls(item.found, item);
    if (found.rights !== 'admin') this.hosts.user.start().catch(() => {}); // ready when it is needed
  }

  /** Asks Windows for administrator rights, or acts on its answer. */
  settleRights() {
    const { admin } = this.hosts;
    const waiting = this.all((item) => PENDING.has(item.stage) && needsAdmin(item));
    if (waiting.length === 0 || admin.who || this.question) return;
    if (this.refused) {
      waiting.forEach((item) => this.finish(item, this.refused));
      return;
    }
    this.question = admin.start().then(
      () => null,
      (error) => (error.code === 'DECLINED' ? { stage: 'declined' } : { stage: 'failed', reason: 'no-helper' }),
    ).then((refused) => {
      this.question = null;
      this.refused = refused;
      this.changed();
    });
  }

  copyNext() {
    if (this.copying) return;
    const ready = this.all(({ stage }) => stage === 'ready');
    const enough = (item) => ready.filter((other) => needsAdmin(other) === needsAdmin(item)).length >= AHEAD;
    const next = this.all((item) => item.stage === 'waiting' && item.found && !enough(item))[0];
    // One that is not recognised yet may belong in front of it.
    const unknown = this.all((item) => item.stage === 'waiting' && !item.found);
    if (!next || unknown.some((item) => next.by !== 'itself' || item.order < next.order)) return;

    this.copying = this.copyOne(next).finally(() => {
      this.copying = null;
      this.changed();
    });
  }

  async copyOne(item) {
    const dir = path.join(this.folder, String(item.number));
    item.token = new CancellationToken();
    this.move(item, 'copying');
    try {
      if ((await this.freeSpace(this.folder)) < item.total + SPARE) throw Object.assign(new Error('Disk full.'), { code: 'ENOSPC' });
      item.token.throwIfCancelled();
      const { file } = await this.copy(item.id, dir, ({ copied, total }) => {
        Object.assign(item, { copied, total });
        this.emit('progress', { id: item.id, copied, total });
      }, item.token);
      if (item.stage === 'copying') {
        Object.assign(item, { dir, file });
        this.move(item, 'ready');
      } else {
        this.remove(dir); // left out in its very last moment
      }
    } catch (error) {
      if (item.stage === 'copying') this.finish(item, copyProblem(error));
    }
  }

  installNext() {
    if (this.turn) return;
    const next = this.all((item) => item.stage === 'ready' && (!needsAdmin(item) || this.hosts.admin.who))[0];
    if (!next) return;
    // A window for a person opens when nothing is left that installs without one.
    if (next.by === 'person' && this.all((item) => PENDING.has(item.stage) && item.by !== 'person').length > 0) return;
    this.install(next);
  }

  /* ── One setup ────────────────────────────────────────────────── */

  async install(item) {
    this.turn = item;
    item.host = this.hostFor(item);
    item.startedAt = Date.now();
    this.move(item, 'installing');

    const job = { id: item.number, file: item.file, found: item.found, switches: item.switches, window: item.byHand };
    const { result, ...detail } = await item.host.run(job, (state) => this.hear(item, state));
    if (result !== 'needs-admin') {
      this.finish(item, { stage: result, ...detail });
    } else if (needsAdmin(item)) {
      this.finish(item, { stage: 'failed', reason: 'blocked' });
    } else {
      item.found = { ...item.found, rights: 'admin' };
      if (this.turn === item) this.turn = null;
      this.move(item, 'ready');
    }
  }

  hostFor({ found }) {
    const { user, admin } = this.hosts;
    if (found.rights === 'admin') return admin;
    // It may ask for rights half-way; if they are there, it need not. Unless they
    // are somebody else's: "install for me" has to mean the person at this PC.
    if (found.rights === 'either' && admin.who && admin.who.user === user.who?.user) return admin;
    return user;
  }

  hear(item, { state, why, text }) {
    if (isOver(item) || item.detail.stopping) return;
    switch (state) {
      case 'open': this.move(item, 'open'); break;
      case 'person': this.move(item, 'attention', { why, text }); break;
      case 'slow': this.move(item, 'installing', { slow: true }); break;
      case 'busy': this.move(item, 'installing', { busy: true }); break;
      default: this.move(item, 'installing');
    }
    if (state === 'person' || state === 'slow') this.stepAside(item);
  }

  stepAside(item) {
    item.aside = true;
    if (this.turn === item) this.turn = null;
    this.changed();
  }
}

const isOver = (item) => !item || !(PENDING.has(item.stage) || RUNNING.has(item.stage));
const needsAdmin = (item) => item.found?.rights === 'admin';

function copyProblem({ code }) {
  switch (code) {
    case 'MISSING': return { stage: 'failed', reason: 'missing' };
    case 'REMOVED': return { stage: 'failed', reason: 'removed' };
    case 'ENOSPC': return { stage: 'failed', reason: 'space' };
    default: return { stage: 'failed', reason: 'copy', code };
  }
}

/* ── The folder with the copies ───────────────────────────────────── */

async function spaceIn(dir) {
  try {
    await fsp.mkdir(dir, { recursive: true });
    const { bavail, bsize } = await fsp.statfs(dir);
    return bavail * bsize;
  } catch {
    return Infinity; // the copy will find out
  }
}

/** Patient: an antivirus likes to have a last look at what was just used. */
function removeFolder(dir) {
  return fsp.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}

const HOUR = 3600 * 1000;

/** Windows does not let anybody write to a program that is running. */
async function isRunning(dir) {
  for (const entry of await fsp.readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    try {
      await fsp.chmod(file, 0o666); // a copy is as read-only as its original
      await (await fsp.open(file, 'r+')).close();
    } catch {
      return true;
    }
  }
  return false;
}

/**
 * Removes what earlier sessions left behind — copies of setups that were still
 * running when the app was closed. Anything young enough to be in use stays, and
 * so does whatever is. That takes two looks: a folder with an open file in it
 * cannot be renamed, but one with a running program in it can.
 */
async function clearLeftovers(folder, { bootedAt = Date.now() - os.uptime() * 1000 } = {}) {
  const names = await fsp.readdir(folder).catch(() => []);
  for (const name of names) {
    const dir = path.join(folder, name);
    try {
      const { mtimeMs } = await fsp.stat(dir);
      if (mtimeMs > bootedAt && Date.now() - mtimeMs < HOUR) continue;
      if (await isRunning(dir)) continue;
      const gone = name.endsWith('.old') ? dir : `${dir}.old`;
      if (gone !== dir) await fsp.rename(dir, gone);
      await removeFolder(gone);
    } catch {
      /* in use; the next start tries again */
    }
  }
}

module.exports = { Installs, clearLeftovers };
