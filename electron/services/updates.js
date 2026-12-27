const fs = require('fs');
const path = require('path');

/**
 * Updates — new versions of this app, from its own GitHub releases.
 * ─────────────────────────────────────────────────────────────────────────────
 * electron-updater does the heavy lifting: it finds the latest release,
 * downloads the setup (only the parts that changed, when it can), checks it
 * against the published SHA-512 and runs it. This file decides when, and keeps
 * to a few promises:
 *
 *   · It looks a little after the start and then every few hours, quietly. With
 *     no internet it simply tries again later: this is an offline app first.
 *   · It never downloads and never installs anything without being told to.
 *   · It never closes the app while programs are being copied.
 *   · After the restart it says whether the new version is really there.
 *
 * Whatever happens goes out through `emit` as one complete picture — codes and
 * numbers, never a sentence — so the interface can word it in its own language
 * and can never fall out of step:
 *
 *   status    off | idle | current | available | downloading | ready |
 *             installing | error
 *   off       why there are no updates here: dev | unconfigured | portable
 *   checking  a look is under way (on top of whatever the status is)
 *   current   the version running now        version   the new one
 *   error     { code, step }, step: check | download | install
 *   later     "Later" was pressed: do not bring it up by itself for now
 *   busy      what installing it has to wait for, for as long as it does:
 *             installs | downloads | library
 *
 * Nothing here needs Electron, so tests/updates.test.cjs drives all of it with a
 * stand-in for the engine.
 */

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/** Give up on a look that gets no answer. The engine's own limit never fires. */
const CHECK_DEADLINE = 45 * SECOND;
/** After a failed look: 5 minutes, 15, 45 … but never longer than a normal round. */
const FIRST_RETRY = 5 * MINUTE;
const OFFLINE_RETRY = 10 * MINUTE;
/** A download that breaks off gets two more tries before anyone is bothered. */
const DOWNLOAD_PAUSES = [5 * SECOND, 20 * SECOND];
const PASSING = new Set(['offline', 'interrupted', 'server']);

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/* ── Reading what the engine says ─────────────────────────────────────── */

/**
 * What went wrong, as one word the interface has a sentence for.
 *
 * The order matters: the engine wraps errors in each other, so "no release
 * found" can really mean "no internet".
 */
function explain(err) {
  const code = String(err?.code || '');
  const text = `${code} ${err?.message || err || ''}`;

  if (/CHECKSUM_MISMATCH/.test(code)) return 'corrupt';
  if (/INVALID_SIGNATURE/.test(code)) return 'untrusted';
  if (/ENOSPC/.test(text)) return 'disk-full';
  if (/^(EACCES|EPERM|EBUSY|EROFS)$/.test(code)) return 'disk';

  // A workshop classic: a flat CMOS battery sets the clock back by years, and
  // every secure connection is refused.
  if (/ERR_CERT_DATE_INVALID|CERT_HAS_EXPIRED|CERT_NOT_YET_VALID/.test(text)) return 'clock';
  if (/net::ERR_|ENOTFOUND|EAI_AGAIN|ECONN|ETIMEDOUT|ENETUNREACH|timed out|aborted/i.test(text)) return 'offline';

  // The release is there, but the setup it talks about is not.
  if (/Cannot download .*status 404/.test(text)) return 'bad-release';

  const http = Number(text.match(/HTTP_ERROR_(\d{3})/)?.[1] || text.match(/HttpError: (\d{3})/)?.[1] || text.match(/status (\d{3})/)?.[1]);
  if (http === 403 || http === 429 || http >= 500) return 'server';

  if (/CHANNEL_FILE_NOT_FOUND|INVALID_UPDATE_INFO|INVALID_RELEASE_FEED|NO_FILES_PROVIDED|NO_CHECKSUM|UPDATER_INVALID_VERSION/.test(code)) {
    return 'bad-release';
  }
  if (/LATEST_VERSION_NOT_FOUND|NO_PUBLISHED_VERSIONS|MISSED_ELEMENT/.test(code) || http === 404) return 'no-release';
  return 'unknown';
}

const ENTITIES = { lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', amp: '&' };

/** GitHub hands release notes over as HTML; only the words are of use here. */
const withoutHtml = (html) => html
  .replace(/<h[1-6][^>]*>/gi, '\n### ')
  .replace(/<li[^>]*>/gi, '\n- ')
  .replace(/<\/(h[1-6]|p|li|ul|ol|div)>|<br\s*\/?>/gi, '\n')
  .replace(/<[^>]*>/g, '')
  .replace(/&#(\d+);/g, (_all, n) => String.fromCodePoint(Number(n)))
  .replace(/&(lt|gt|quot|apos|nbsp|amp);/g, (_all, name) => ENTITIES[name]);

/**
 * Release notes as plain lines, one list per language.
 *
 * Sections headed "English" and "العربية" go to their own language; notes
 * without such headings are the same for both. They are shown as text, never as
 * markup, so nothing in them can reach into the page.
 *
 * @returns {{ en: string[], ar: string[] } | null}
 */
function readNotes(value) {
  const source = Array.isArray(value) ? value.map((entry) => entry?.note || '').join('\n') : String(value || '');
  const text = /<[a-z][^>]*>/i.test(source) ? withoutHtml(source) : source;

  const notes = { en: [], ar: [] };
  let into = ['en', 'ar'];
  for (const raw of text.split(/\r?\n/)) {
    const heading = raw.trim().match(/^#{1,6}\s*(.+)$/);
    if (heading) {
      const name = heading[1].trim();
      if (/^english$/i.test(name)) into = ['en'];
      else if (/^(العربية|arabic)$/i.test(name)) into = ['ar'];
      continue;
    }
    const line = raw
      .trim()
      .replace(/^[-*•]\s+/, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/\*\*|__|`/g, '')
      .trim();
    if (!line) continue;
    for (const lang of into) {
      if (notes[lang].length < 30) notes[lang].push(line.slice(0, 300));
    }
  }
  if (notes.en.length + notes.ar.length === 0) return null;
  return { en: notes.en.length ? notes.en : notes.ar, ar: notes.ar.length ? notes.ar : notes.en };
}

/**
 * The address written into this setup when it was built, or null when it was
 * built without one. The file is generated, one plain `key: value` a line.
 */
function readFeed(resourcesDir) {
  try {
    const text = fs.readFileSync(path.join(resourcesDir, 'app-update.yml'), 'utf8');
    const feed = {};
    for (const [, key, value] of text.matchAll(/^(\w+):\s*['"]?(.*?)['"]?\s*$/gm)) feed[key] = value;
    return feed.owner && feed.repo ? feed : null;
  } catch {
    return null;
  }
}

/* ── The service ──────────────────────────────────────────────────────── */

class Updates {
  /**
   * @param {object}   options
   * @param {string}   options.version        the version running now
   * @param {object}   options.config         see electron/updateConfig.js
   * @param {function} options.load           () => the electron-updater module.
   *        Loaded on first use: it would only slow the start down.
   * @param {function} options.emit           (state) => void
   * @param {object}   options.log            { info, warn, error }
   * @param {string}   options.file           where a few facts are remembered
   * @param {function} options.busy           () => what must not be interrupted,
   *        or null: 'installs' | 'downloads' | 'library'
   * @param {function} options.isOnline       () => false when there is certainly
   *        no connection
   * @param {function} options.beforeInstall  ({ version }) => Promise, the last
   *        chance to save things before the app closes
   * @param {string}   [options.cacheDir]     the engine's own download folder
   */
  constructor({ version, config, load, emit, log, file, busy, isOnline, beforeInstall, cacheDir }) {
    this.config = config;
    this.load = load;
    this.emit = emit;
    this.log = log;
    this.file = file;
    this.busy = busy;
    this.isOnline = isOnline;
    this.beforeInstall = beforeInstall;
    this.cacheDir = cacheDir;

    this.state = {
      status: 'idle',
      off: null,
      checking: false,
      checkedAt: null,
      current: version,
      version: null,
      notes: null,
      size: 0,
      percent: 0,
      transferred: 0,
      total: 0,
      speed: 0,
      error: null,
      later: false,
      busy: null,
      updatedFrom: null,
    };

    this.memory = this.recall();
    this.state.checkedAt = this.memory.checkedAt || null;

    this.engine = null;
    this.known = false; // the engine has the details of the version on offer
    this.looking = null;
    this.failures = 0;
    this.nextCheck = Infinity;
    this.timer = null;

    this.token = null; // cancels the download under way
    this.moved = 0; //    when it last made progress
    this.setup = null; // the downloaded file
    this.waiting = null; // looks whether what is in the way is over
    this.stayOpen = false;
  }

  /* ── Small things ── */

  set(patch) {
    this.state = { ...this.state, ...patch };
    this.emit(this.state);
    return this.state;
  }

  recall() {
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return saved && typeof saved === 'object' ? saved : {};
    } catch {
      return {}; // never written yet, or unreadable: nothing in it is vital
    }
  }

  remember(patch) {
    this.memory = { ...this.memory, ...patch };
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.memory));
    } catch (err) {
      this.log.warn(`Could not save ${path.basename(this.file)}: ${err.message}`);
    }
  }

  /** Something is going on that a look for a newer version must not disturb. */
  get working() {
    return ['downloading', 'ready', 'installing'].includes(this.state.status);
  }

  isSnoozed(version) {
    const { later } = this.memory;
    return Boolean(later) && later.version === version && Date.now() < later.until;
  }

  getEngine() {
    if (this.engine) return this.engine;
    const engine = this.load().autoUpdater;
    engine.logger = this.log;
    engine.autoDownload = false; //         only when told to
    engine.autoInstallOnAppQuit = false; // never behind anyone's back
    engine.allowPrerelease = false;
    engine.allowDowngrade = false;
    engine.disableWebInstaller = true;
    engine.on('download-progress', (progress) => this.onProgress(progress));
    engine.on('error', () => this.onEngineError());
    this.engine = engine;
    return engine;
  }

  /* ── Starting up ── */

  /** @param {{ off?: string|null }} [options]  why updates do not apply here */
  start({ off = null } = {}) {
    if (off) {
      this.log.info(`Version ${this.state.current}. No updates here: ${off}`);
      this.set({ status: 'off', off });
      return;
    }
    this.log.info(`Version ${this.state.current}`);
    this.reviewLastInstall();

    const [from, to] = this.config.firstCheckSeconds;
    this.nextCheck = Date.now() + (from + Math.random() * (to - from)) * SECOND;
    this.schedule();
  }

  stop() {
    clearTimeout(this.timer);
    clearInterval(this.waiting);
    this.token?.cancel();
  }

  /**
   * The app was closed to be updated. Was it? Nobody else can tell: setup runs
   * on its own, and if it was refused (an administrator prompt answered with
   * "no", an antivirus) the old version is simply still here.
   */
  reviewLastInstall() {
    const { install } = this.memory;
    if (!install) return;
    this.remember({ install: null });

    if (install.from === this.state.current) {
      this.log.error(`Version ${install.to} was not installed: still running ${install.from}`);
      this.set({
        status: 'error',
        version: install.to,
        notes: install.notes || null,
        error: { code: 'not-installed', step: 'install' },
      });
      return;
    }
    this.log.info(`Updated from ${install.from} to ${this.state.current}`);
    this.set({ updatedFrom: install.from, notes: install.notes || null });
    // The setup that did it is about a hundred megabytes nobody needs any more.
    // Not right away: it may still be finishing.
    if (this.cacheDir) {
      setTimeout(() => {
        if (!this.working) fs.rm(path.join(this.cacheDir, 'pending'), { recursive: true, force: true }, () => {});
      }, 30 * SECOND).unref?.();
    }
  }

  /* ── Looking for a new version ── */

  /**
   * One short timer that asks "is it time yet?" instead of one long one: a
   * laptop that slept through the appointed hour looks soon after it wakes.
   */
  schedule() {
    clearTimeout(this.timer);
    const wait = Math.min(Math.max(this.nextCheck - Date.now(), SECOND), MINUTE);
    this.timer = setTimeout(() => {
      this.tick();
      this.schedule();
    }, wait);
    this.timer.unref?.();
  }

  tick() {
    if (this.state.later && !this.isSnoozed(this.state.version)) this.set({ later: false });
    if (Date.now() < this.nextCheck) return;

    if (this.working || this.looking || !this.isOnline()) {
      this.nextCheck = Date.now() + OFFLINE_RETRY;
      return;
    }
    this.check();
  }

  /** Looks now. Several requests at once share one look. */
  check() {
    if (this.state.status === 'off' || this.working) return Promise.resolve(this.state);
    if (!this.looking) {
      this.looking = this.look().finally(() => {
        this.looking = null;
        this.set({ checking: false });
      });
    }
    return this.looking;
  }

  async look() {
    this.set({ checking: true });
    try {
      const result = await this.askEngine();
      this.failures = 0;
      this.nextCheck = Date.now() + this.config.checkEveryHours * HOUR * (0.9 + Math.random() * 0.2);
      const checkedAt = Date.now();
      this.remember({ checkedAt });

      if (!result) return this.set({ status: 'off', off: 'dev' });
      this.known = Boolean(result.isUpdateAvailable);
      if (!this.known) {
        return this.set({ status: 'current', checkedAt, version: null, error: null, later: false });
      }
      const { version, releaseNotes, files } = result.updateInfo;
      return this.set({
        status: 'available',
        checkedAt,
        version,
        notes: readNotes(releaseNotes),
        size: files?.[0]?.size || 0,
        error: null,
        later: this.isSnoozed(version),
        updatedFrom: null,
      });
    } catch (err) {
      const code = explain(err);
      this.failures += 1;
      const wait = Math.min(FIRST_RETRY * 3 ** (this.failures - 1), this.config.checkEveryHours * HOUR);
      this.nextCheck = Date.now() + wait;
      this.log.warn(`Could not look for updates (${code}). Next try in ${Math.round(wait / MINUTE)} min`);
      // A version found earlier is still on offer; not reaching GitHub now does
      // not change that.
      const keep = this.state.status === 'available';
      return this.set({ status: keep ? 'available' : 'error', error: { code, step: 'check' } });
    }
  }

  /** checkForUpdates with a limit: a connection that hangs never reports back. */
  async askEngine() {
    const engine = this.getEngine();
    let timer;
    const limit = new Promise((_resolve, reject) => {
      timer = setTimeout(() => {
        // Ends the request as well, or the engine would go on waiting for it
        // and answer every later look with the same unfinished one.
        engine.netSession?.closeAllConnections?.().catch?.(() => {});
        reject(new Error('GitHub did not answer: timed out'));
      }, CHECK_DEADLINE);
    });
    try {
      return await Promise.race([engine.checkForUpdates(), limit]);
    } finally {
      clearTimeout(timer);
    }
  }

  /* ── Downloading ── */

  async download() {
    const { status, error } = this.state;
    const again = status === 'error' && error.step !== 'check';
    if (status !== 'available' && !again) return this.state;

    // After a failure, or a restart, hear about the version afresh: the release
    // may have been put right in the meantime.
    if (again || !this.known) {
      await this.check();
      if (this.state.status !== 'available') return this.state;
    }

    const { version, size } = this.state;
    this.cancelled = false;
    this.set({ status: 'downloading', percent: 0, transferred: 0, total: size, speed: 0, error: null, later: false });

    for (let attempt = 0; ; attempt += 1) {
      this.stalled = false;
      try {
        [this.setup] = await this.fetchSetup();
        this.log.info(`Version ${version} is downloaded and verified`);
        return this.set({ status: 'ready', percent: 100 });
      } catch (err) {
        const code = this.stalled ? 'interrupted' : explain(err);
        if (!this.cancelled && attempt < DOWNLOAD_PAUSES.length && PASSING.has(code)) {
          this.log.warn(`The download broke off (${code}), trying again`);
          await pause(DOWNLOAD_PAUSES[attempt]);
          if (!this.cancelled) {
            this.set({ percent: 0, transferred: 0, speed: 0 });
            continue;
          }
        }
        if (this.cancelled) {
          this.log.info('The download was cancelled');
          return this.set({ status: 'available' });
        }
        this.log.error(`Version ${version} could not be downloaded (${code})`);
        return this.set({ status: 'error', error: { code, step: 'download' } });
      }
    }
  }

  async fetchSetup() {
    const { CancellationToken } = this.load();
    this.token = new CancellationToken();
    this.moved = Date.now();
    const watchdog = setInterval(() => {
      if (Date.now() - this.moved < this.config.stalledAfterSeconds * SECOND) return;
      this.stalled = true;
      this.token.cancel();
    }, 5 * SECOND);
    try {
      return await this.getEngine().downloadUpdate(this.token);
    } finally {
      clearInterval(watchdog);
      this.token = null;
    }
  }

  onProgress({ percent = 0, transferred = 0, total = 0, bytesPerSecond = 0 }) {
    this.moved = Date.now();
    if (this.state.status !== 'downloading') return;
    this.set({ percent: Math.min(100, Math.floor(percent)), transferred, total, speed: bytesPerSecond });
  }

  cancel() {
    if (this.state.status !== 'downloading') return this.state;
    this.cancelled = true;
    this.token?.cancel();
    return this.state;
  }

  /** "Later": the version stays on offer, but the app stops bringing it up. */
  later() {
    const { status, version } = this.state;
    if (version) {
      this.remember({ later: { version, until: Date.now() + this.config.remindAfterHours * HOUR } });
    }
    if (status === 'error') return this.set({ status: version ? 'available' : 'idle', error: null, later: true });
    return this.set({ later: status === 'available' || status === 'ready', updatedFrom: null });
  }

  /* ── Installing ── */

  /**
   * Closes the app, installs the new version and opens it again.
   * @returns {Promise<{ ok: boolean, busy?: string }>}
   */
  async install() {
    if (this.state.status !== 'ready') return { ok: false };
    const busy = this.busy();
    if (busy) return this.waitFor(busy);
    clearInterval(this.waiting);

    const { current, version, notes } = this.state;
    if (!this.setup || !fs.existsSync(this.setup)) {
      this.log.error('The downloaded setup is no longer there');
      this.set({ status: 'error', error: { code: 'removed', step: 'download' }, busy: null });
      return { ok: false };
    }

    this.set({ status: 'installing', busy: null });
    try {
      await this.beforeInstall({ version });
    } catch (err) {
      this.log.warn(`Before installing: ${err.message}`);
    }
    // A copy may have been started while that was going on.
    const late = this.busy();
    if (late) return this.waitFor(late);

    this.remember({ install: { from: current, to: version, notes, at: new Date().toISOString() } });
    this.log.info(`Installing ${version} over ${current}`);
    // (isSilent, isForceRunAfter) — no wizard, and open the app again at the end.
    // Windows still asks for administrator rights by itself when the app was
    // installed for everyone on the PC.
    this.getEngine().quitAndInstall(true, true);
    return { ok: true };
  }

  /**
   * Says what has to be over first — and stops saying so when it is. Whatever that
   * is does not report here, so this looks every second, only for as long as the
   * reason is on the screen.
   */
  waitFor(busy) {
    clearInterval(this.waiting);
    this.set({ status: 'ready', busy });
    this.waiting = setInterval(() => {
      const still = this.busy();
      if (!still) clearInterval(this.waiting);
      if (still !== this.state.busy) this.set({ busy: still });
    }, SECOND);
    return { ok: false, busy };
  }

  /** The engine reports every failure here too; only this one has no other way. */
  onEngineError() {
    if (this.state.status !== 'installing') return;
    this.stayOpen = true;
    this.remember({ install: null });
    this.set({ status: 'error', error: { code: 'blocked', step: 'install' } });
  }

  /**
   * Asked once when the app is about to quit. True when it only meant to make way
   * for a setup that could not be started: better to stay and say so.
   */
  refusesToQuit() {
    const { stayOpen } = this;
    this.stayOpen = false;
    return stayOpen;
  }
}

module.exports = { Updates, explain, readNotes, readFeed };
