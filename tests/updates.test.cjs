/**
 * The update service, driven from start to finish with a stand-in for
 * electron-updater. No Electron, no network: `npm test`.
 */
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { afterEach, beforeEach, describe, mock, test } = require('node:test');

const { Updates, explain, readFeed, readNotes } = require('../electron/services/updates');
const config = require('../electron/updateConfig');

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

class CancellationToken {
  cancel() {
    this.cancelled = true;
    this.onCancel?.();
  }
}

/** Behaves like the part of electron-updater the service uses. */
class Engine extends EventEmitter {
  constructor() {
    super();
    this.autoDownload = true;
    this.autoInstallOnAppQuit = true;
    this.allowPrerelease = true;
    this.allowDowngrade = true;
    this.checks = 0;
    this.downloads = 0;
    this.installs = [];
    this.on('error', () => {}); // the real one always has a listener of its own
    this.answer = () => ({ isUpdateAvailable: false, updateInfo: { version: '2.3.0' } });
    this.transfer = async () => [this.file];
  }

  async checkForUpdates() {
    this.checks += 1;
    return this.answer();
  }

  downloadUpdate(token) {
    this.downloads += 1;
    return this.transfer(token);
  }

  quitAndInstall(...args) {
    this.installs.push(args);
  }
}

const offers = (version, extra = {}) => () => ({
  isUpdateAvailable: true,
  updateInfo: { version, files: [{ url: 'setup.exe', size: 1000 }], ...extra },
});
const fails = (message, code) => () => {
  throw Object.assign(new Error(message), code ? { code } : {});
};

/** Lets everything that is ready to run, run. */
const settle = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};
const pass = async (ms) => {
  mock.timers.tick(ms);
  await settle();
};

let dir;
let engine;
let seen;
let busy;
let online;
let saved;

function create(version = '2.3.0') {
  const updates = new Updates({
    version,
    config,
    load: () => ({ autoUpdater: engine, CancellationToken }),
    emit: (state) => seen.push(state),
    log: { info() {}, warn() {}, error() {} },
    file: path.join(dir, 'updates.json'),
    busy: () => busy,
    isOnline: () => online,
    beforeInstall: async (what) => { saved.push(what); },
    cacheDir: path.join(dir, 'cache'),
  });
  return updates;
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-updates-'));
  engine = new Engine();
  engine.file = path.join(dir, 'setup.exe');
  fs.writeFileSync(engine.file, 'setup');
  seen = [];
  busy = null;
  online = true;
  saved = [];
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.UTC(2026, 11, 17, 9) });
});

afterEach(() => {
  mock.timers.reset();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('looking for a new version', () => {
  test('waits a little after the start, then every six hours or so', async () => {
    const updates = create();
    updates.start();
    await pass(config.firstCheckSeconds[0] * 1000 - 2000);
    assert.equal(engine.checks, 0, 'not while the app is starting');
    await pass(config.firstCheckSeconds[1] * 1000);
    assert.equal(engine.checks, 1);
    assert.equal(updates.state.status, 'current');

    for (let i = 0; i < 5 * 60; i += 1) await pass(MINUTE);
    assert.equal(engine.checks, 1, 'quiet for five hours');
    for (let i = 0; i < 2 * 60; i += 1) await pass(MINUTE);
    assert.equal(engine.checks, 2, 'and again by the seventh');
    updates.stop();
  });

  test('never downloads, installs, downgrades or takes a prerelease by itself', async () => {
    const updates = create();
    engine.answer = offers('2.4.0');
    await updates.check();
    assert.equal(engine.autoDownload, false);
    assert.equal(engine.autoInstallOnAppQuit, false);
    assert.equal(engine.allowPrerelease, false);
    assert.equal(engine.allowDowngrade, false);
    assert.equal(engine.downloads, 0);
    assert.equal(updates.state.status, 'available');
    assert.equal(updates.state.version, '2.4.0');
    assert.equal(updates.state.size, 1000);
  });

  test('several requests at once are one look', async () => {
    const updates = create();
    let answer;
    engine.answer = () => new Promise((resolve) => { answer = resolve; });
    const looks = [updates.check(), updates.check(), updates.check()];
    assert.equal(updates.state.checking, true);
    await settle();
    answer(offers('2.4.0')());
    await Promise.all(looks);
    assert.equal(engine.checks, 1);
    assert.equal(updates.state.checking, false);
  });

  test('offline: does not even try, and asks again later', async () => {
    const updates = create();
    online = false;
    updates.start();
    for (let i = 0; i < 30; i += 1) await pass(MINUTE);
    assert.equal(engine.checks, 0);
    assert.equal(updates.state.status, 'idle', 'nothing is reported as broken');
    online = true;
    for (let i = 0; i < 12; i += 1) await pass(MINUTE);
    assert.equal(engine.checks, 1);
    updates.stop();
  });

  test('after failures the pauses grow', async () => {
    const updates = create();
    engine.answer = fails('net::ERR_CONNECTION_RESET');
    updates.start();
    const at = [];
    for (let i = 0; i < 70; i += 1) {
      const before = engine.checks;
      await pass(MINUTE);
      if (engine.checks > before) at.push(i);
    }
    assert.ok(at.length >= 3 && at.length <= 4, `looked ${at.length} times in 70 minutes`);
    assert.ok(at[1] - at[0] >= 5 && at[1] - at[0] <= 6);
    assert.ok(at[2] - at[1] >= 15 && at[2] - at[1] <= 16);
    assert.deepEqual(updates.state.error, { code: 'offline', step: 'check' });
    updates.stop();
  });

  test('a connection that hangs is given up', async () => {
    const updates = create();
    let closed = 0;
    engine.netSession = { closeAllConnections: async () => { closed += 1; } };
    engine.answer = () => new Promise(() => {});
    const look = updates.check();
    await settle();
    await pass(46 * 1000);
    await look;
    assert.equal(closed, 1);
    assert.deepEqual(updates.state.error, { code: 'offline', step: 'check' });
    assert.equal(updates.state.checking, false);
  });

  test('a version already found stays on offer when GitHub cannot be reached', async () => {
    const updates = create();
    engine.answer = offers('2.4.0');
    await updates.check();
    engine.answer = fails('net::ERR_INTERNET_DISCONNECTED');
    await updates.check();
    assert.equal(updates.state.status, 'available');
    assert.equal(updates.state.version, '2.4.0');
    assert.equal(updates.state.error.code, 'offline');
  });

  test('where updates do not apply, nothing ever happens', async () => {
    for (const off of ['dev', 'unconfigured', 'portable']) {
      const updates = create();
      updates.start({ off });
      await updates.check();
      await updates.download();
      assert.deepEqual(await updates.install(), { ok: false });
      await pass(24 * HOUR);
      assert.equal(updates.state.status, 'off');
      assert.equal(updates.state.off, off);
    }
    assert.equal(engine.checks + engine.downloads + engine.installs.length, 0);
  });
});

describe('downloading', () => {
  test('reports progress, then is ready', async () => {
    const updates = create();
    engine.answer = offers('2.4.0');
    await updates.check();
    engine.transfer = async () => {
      engine.emit('download-progress', { percent: 43.7, transferred: 437, total: 1000, bytesPerSecond: 50 });
      return [engine.file];
    };
    await updates.download();
    const half = seen.find((state) => state.percent === 43);
    assert.equal(half.status, 'downloading');
    assert.equal(half.speed, 50);
    assert.equal(updates.state.status, 'ready');
    assert.equal(engine.installs.length, 0, 'ready is not installed');
  });

  test('a second press does not start a second download', async () => {
    const updates = create();
    engine.answer = offers('2.4.0');
    await updates.check();
    let finish;
    engine.transfer = () => new Promise((resolve) => { finish = () => resolve([engine.file]); });
    const first = updates.download();
    await settle();
    await updates.download();
    assert.equal(engine.downloads, 1);
    finish();
    await first;
    await updates.download();
    assert.equal(engine.downloads, 1);
  });

  test('breaks off twice, works the third time', async () => {
    const updates = create();
    engine.answer = offers('2.4.0');
    await updates.check();
    engine.transfer = async () => {
      if (engine.downloads < 3) throw new Error('net::ERR_NETWORK_CHANGED');
      return [engine.file];
    };
    const done = updates.download();
    await settle();
    await pass(5000);
    await pass(20000);
    await done;
    assert.equal(engine.downloads, 3);
    assert.equal(updates.state.status, 'ready');
    assert.equal(seen.filter((state) => state.status === 'error').length, 0, 'nobody was bothered');
  });

  test('a damaged file is reported at once, and can be tried again', async () => {
    const updates = create();
    engine.answer = offers('2.4.0');
    await updates.check();
    engine.transfer = async () => { throw Object.assign(new Error('sha512'), { code: 'ERR_CHECKSUM_MISMATCH' }); };
    await updates.download();
    assert.equal(engine.downloads, 1);
    assert.deepEqual(updates.state.error, { code: 'corrupt', step: 'download' });

    engine.transfer = async () => [engine.file];
    await updates.download();
    assert.equal(engine.checks, 2, 'hears about the release afresh first');
    assert.equal(updates.state.status, 'ready');
  });

  test('a download that stands still is stopped', async () => {
    const updates = create();
    engine.answer = offers('2.4.0');
    await updates.check();
    engine.transfer = (token) => new Promise((_resolve, reject) => {
      token.onCancel = () => reject(new Error('cancelled'));
    });
    const done = updates.download();
    for (let i = 0; i < 60; i += 1) await pass(5000);
    await done;
    assert.equal(engine.downloads, 3);
    assert.deepEqual(updates.state.error, { code: 'interrupted', step: 'download' });
  });

  test('can be cancelled, and is then simply on offer again', async () => {
    const updates = create();
    engine.answer = offers('2.4.0');
    await updates.check();
    engine.transfer = (token) => new Promise((_resolve, reject) => {
      token.onCancel = () => reject(new Error('cancelled'));
    });
    const done = updates.download();
    await settle();
    updates.cancel();
    await done;
    assert.equal(updates.state.status, 'available');
    assert.equal(updates.state.error, null);
  });
});

describe('installing', () => {
  const ready = async (version = '2.3.0') => {
    const updates = create(version);
    engine.answer = offers('2.4.0', { releaseNotes: '- Faster' });
    await updates.check();
    await updates.download();
    return updates;
  };

  test('silent, and opens the app again — once', async () => {
    const updates = await ready();
    assert.deepEqual(await updates.install(), { ok: true });
    assert.deepEqual(engine.installs, [[true, true]]);
    assert.deepEqual(saved, [{ version: '2.4.0' }], 'things are saved first');
    assert.deepEqual(await updates.install(), { ok: false });
    assert.equal(engine.installs.length, 1);
  });

  test('never while programs are being copied', async () => {
    const updates = await ready();
    for (const what of ['downloads', 'library']) {
      busy = what;
      assert.deepEqual(await updates.install(), { ok: false, busy: what });
      assert.equal(updates.state.status, 'ready');
    }
    assert.equal(engine.installs.length, 0);
    assert.deepEqual(saved, [], 'and nobody is told that it is about to happen');
  });

  test('says what it has to wait for, for as long as that is so', async () => {
    const updates = await ready();
    busy = 'installs';
    await updates.install();
    assert.equal(updates.state.busy, 'installs');
    await pass(MINUTE);
    assert.equal(updates.state.busy, 'installs', 'still going on');

    busy = 'downloads';
    await pass(1000);
    assert.equal(updates.state.busy, 'downloads', 'one is over, another is not');

    busy = null;
    await pass(1000);
    assert.equal(updates.state.busy, null);
    assert.equal(updates.state.status, 'ready', 'and it is still there to be installed');
    assert.equal(engine.installs.length, 0, 'though never by itself');

    updates.busy = () => assert.fail('nobody has to ask any more');
    await pass(MINUTE);
  });

  test('pressed again as soon as nothing is in the way', async () => {
    const updates = await ready();
    busy = 'installs';
    await updates.install();
    busy = null;
    assert.deepEqual(await updates.install(), { ok: true });
    assert.equal(updates.state.busy, null, 'the old reason does not go along');
    assert.equal(updates.state.status, 'installing');
    await pass(MINUTE);
    assert.equal(updates.state.status, 'installing', 'and nothing changes that');
  });

  test('a copy started at the last moment still comes first', async () => {
    const updates = await ready();
    updates.beforeInstall = async () => { busy = 'downloads'; };
    assert.deepEqual(await updates.install(), { ok: false, busy: 'downloads' });
    assert.equal(engine.installs.length, 0);
    assert.equal(updates.memory.install ?? null, null);
  });

  test('the file was removed in the meantime', async () => {
    const updates = await ready();
    fs.rmSync(engine.file);
    assert.deepEqual(await updates.install(), { ok: false });
    assert.equal(updates.state.error.code, 'removed');
    assert.equal(engine.installs.length, 0);
  });

  test('setup cannot be started: the app stays open and says so', async () => {
    const updates = await ready();
    engine.quitAndInstall = () => engine.emit('error', new Error('spawn EPERM'));
    await updates.install();
    assert.deepEqual(updates.state.error, { code: 'blocked', step: 'install' });
    assert.equal(updates.refusesToQuit(), true, 'does not close for nothing');
    assert.equal(updates.refusesToQuit(), false, 'but can be closed afterwards');
  });

  test('next start, new version: says what it was updated from', async () => {
    await (await ready()).install();
    const next = create('2.4.0');
    next.start();
    assert.equal(next.state.updatedFrom, '2.3.0');
    assert.deepEqual(next.state.notes.en, ['Faster']);
    assert.notEqual(next.state.status, 'error');
    next.stop();

    const after = create('2.4.0');
    after.start();
    assert.equal(after.state.updatedFrom, null, 'said once');
    after.stop();
  });

  test('next start, old version: says it was not installed, and can try again', async () => {
    await (await ready()).install();
    const next = create('2.3.0');
    next.start();
    assert.deepEqual(next.state.error, { code: 'not-installed', step: 'install' });
    assert.equal(next.state.version, '2.4.0');
    await next.download();
    assert.equal(next.state.status, 'ready');
    next.stop();
  });

  test('clears away the used setup, but not right at the start', async () => {
    const pending = path.join(dir, 'cache', 'pending');
    fs.mkdirSync(pending, { recursive: true });
    await (await ready()).install();
    const next = create('2.4.0');
    engine.answer = () => ({ isUpdateAvailable: false, updateInfo: { version: '2.4.0' } });
    next.start();
    await pass(5000);
    assert.ok(fs.existsSync(pending));
    const removed = mock.method(fs, 'rm', () => {});
    await pass(30000);
    assert.equal(removed.mock.calls[0].arguments[0], pending);
    removed.mock.restore();
    next.stop();
  });
});

describe('"Later"', () => {
  test('keeps quiet for a day, for that version only, even after a restart', async () => {
    const updates = create();
    engine.answer = offers('2.4.0');
    await updates.check();
    assert.equal(updates.state.later, false);
    updates.later();
    assert.equal(updates.state.later, true);
    assert.equal(updates.state.status, 'available', 'still on offer for whoever looks');

    const next = create();
    await next.check();
    assert.equal(next.state.later, true);

    engine.answer = offers('2.5.0');
    await next.check();
    assert.equal(next.state.later, false, 'a newer version is news');
  });

  test('comes back after a day', async () => {
    const updates = create();
    engine.answer = offers('2.4.0');
    updates.start();
    for (let i = 0; i < 3; i += 1) await pass(MINUTE);
    updates.later();
    for (let i = 0; i < 23 * 60; i += 1) await pass(MINUTE);
    assert.equal(updates.state.later, true);
    for (let i = 0; i < 2 * 60; i += 1) await pass(MINUTE);
    assert.equal(updates.state.later, false);
    updates.stop();
  });
});

describe('understanding errors', () => {
  const cases = [
    ['net::ERR_INTERNET_DISCONNECTED', '', 'offline'],
    ['net::ERR_NAME_NOT_RESOLVED', '', 'offline'],
    ['net::ERR_CERT_DATE_INVALID', '', 'clock'],
    ['Unable to find latest version on GitHub, please ensure a production release exists: Error: net::ERR_CONNECTION_TIMED_OUT', 'ERR_UPDATER_LATEST_VERSION_NOT_FOUND', 'offline'],
    ['Unable to find latest version on GitHub: HttpError: 503 ', 'ERR_UPDATER_LATEST_VERSION_NOT_FOUND', 'server'],
    ['Unable to find latest version on GitHub: HttpError: 404 ', 'ERR_UPDATER_LATEST_VERSION_NOT_FOUND', 'no-release'],
    ['No published versions on GitHub', 'ERR_XML_MISSED_ELEMENT', 'no-release'],
    ['404 "method: GET url: https://github.com/a/b/releases.atom"', 'HTTP_ERROR_404', 'no-release'],
    ['429', 'HTTP_ERROR_429', 'server'],
    ['Cannot find latest.yml in the latest release artifacts: HttpError: 404 ', 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND', 'bad-release'],
    ['Cannot parse update info', 'ERR_UPDATER_INVALID_UPDATE_INFO', 'bad-release'],
    ['Update info doesn\'t contain nor sha256 neither sha512 checksum', 'ERR_UPDATER_NO_CHECKSUM', 'bad-release'],
    ['Cannot download "https://x/setup.exe", status 404: Not Found', '', 'bad-release'],
    ['Cannot download "https://x/setup.exe", status 502: Bad Gateway', '', 'server'],
    ['sha512 checksum mismatch', 'ERR_CHECKSUM_MISMATCH', 'corrupt'],
    ['New version 2.4.0 is not signed by the application owner', 'ERR_UPDATER_INVALID_SIGNATURE', 'untrusted'],
    ['ENOSPC: no space left on device, write', 'ENOSPC', 'disk-full'],
    ['EPERM: operation not permitted', 'EPERM', 'disk'],
    ['something new', '', 'unknown'],
  ];
  for (const [message, code, word] of cases) {
    test(`${code || message.slice(0, 40)} → ${word}`, () => {
      assert.equal(explain(Object.assign(new Error(message), code ? { code } : {})), word);
    });
  }
});

describe('release notes', () => {
  test('one list per language', () => {
    const notes = readNotes('### English\n- **Faster** start\n- New [icons](https://x)\n\n### العربية\n- بدء أسرع\n');
    assert.deepEqual(notes, { en: ['Faster start', 'New icons'], ar: ['بدء أسرع'] });
  });

  test('HTML from GitHub becomes plain text, whatever is in it', () => {
    const notes = readNotes('<h3>English</h3>\n<ul>\n<li>A &amp; B</li><li><script>alert(1)</script>ok &lt;b&gt;</li></ul><h3>العربية</h3><p>أ</p>');
    assert.deepEqual(notes, { en: ['A & B', 'alert(1)ok <b>'], ar: ['أ'] });
  });

  test('without language headings both get the same; nothing is null', () => {
    assert.deepEqual(readNotes('Fixes'), { en: ['Fixes'], ar: ['Fixes'] });
    assert.equal(readNotes(''), null);
    assert.equal(readNotes(null), null);
  });
});

describe('the address a setup was built with', () => {
  test('read from app-update.yml, null without one', () => {
    assert.equal(readFeed(dir), null);
    fs.writeFileSync(
      path.join(dir, 'app-update.yml'),
      'owner: someone\nrepo: some-app\nprovider: github\nreleaseType: release\nupdaterCacheDirName: some-app-updater\n',
    );
    const feed = readFeed(dir);
    assert.equal(feed.owner, 'someone');
    assert.equal(feed.repo, 'some-app');
    assert.equal(feed.updaterCacheDirName, 'some-app-updater');
  });
});
