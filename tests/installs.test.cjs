const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, describe, test } = require('node:test');

require('./support/own-temp.cjs');

const { Installs, clearLeftovers } = require('../electron/services/installs');

/**
 * The queue behind "install these twelve programs": what is copied when, what
 * runs when, and what happens to the rest when one of them does not do what it
 * should. Copying and running are played here, step by step; the folder the
 * copies go to is a real one.
 */

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-installs-'));
after(() => fs.promises.rm(ROOT, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

const MB = 1024 * 1024;
const QUIET = { type: 'nsis', quiet: true, rights: 'user' };
const ADMIN = { type: 'inno', quiet: true, rights: 'admin' };
const EITHER = { type: 'nsis', quiet: true, rights: 'either' };
const WIZARD = { type: 'setup', quiet: false, rights: 'user' };
const PROGRAM = { type: 'program', quiet: false, rights: 'user' };
const ASKING = { type: 'script', quiet: false, rights: 'user' };

const withCode = (code) => Object.assign(new Error(code), { code });

async function until(what, check) {
  const limit = Date.now() + 15000;
  while (!check()) {
    if (Date.now() > limit) assert.fail(`never happened: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}
const aMoment = () => new Promise((resolve) => setTimeout(resolve, 40));

/** A host that runs what it is told to for as long as the test wants. */
class PlayedHost {
  constructor(name, bench, { answer = 'yes', user = 'S-1' } = {}) {
    Object.assign(this, { name, bench, answer, user, who: null, starts: 0, closed: 0, given: null });
  }

  async start() {
    if (this.who) return this.who;
    this.starting ??= this.come().finally(() => { this.starting = null; });
    return this.starting;
  }

  async come() {
    this.starts += 1;
    if (this.answer === 'later') await new Promise((resolve) => { this.given = resolve; });
    if (this.answer === 'no') throw withCode('DECLINED');
    if (this.answer === 'broken') throw withCode('NO_HELPER');
    this.who = { admin: this.name === 'admin', user: this.user, watching: true };
    return this.who;
  }

  /** The person answers the question that was left open. */
  reply(answer) {
    this.answer = answer;
    this.given();
  }

  async run(job, onState) {
    await this.start();
    const { bench } = this;
    const id = path.basename(path.dirname(job.file)) && bench.programOf(job.file);
    bench.story.push(`run ${id}`);
    bench.running.set(id, { host: this.name, job, say: onState });
    bench.most = Math.max(bench.most, bench.running.size);
    const outcome = await new Promise((resolve) => {
      bench.running.get(id).end = (value) => resolve({ result: 'done', ...value });
      if (!bench.programs.get(id).holds) setImmediate(() => resolve({ result: 'done' }));
    });
    bench.running.delete(id);
    bench.story.push(`end ${id}`);
    return outcome;
  }

  async show(run) {
    return [...this.bench.running.values()].some(({ job }) => job.id === run);
  }

  async stop(run) {
    const entry = [...this.bench.running.values()].find(({ job }) => job.id === run);
    entry?.end({ result: 'stopped' });
    return Boolean(entry);
  }

  close() {
    this.closed += 1;
    this.who = null;
  }
}

/**
 * @param {object[]} programs  { id, found, holds?, copyHolds?, copyFails?, size?, … }
 *   `holds`      its setup runs until the test ends it
 *   `copyHolds`  the same for copying
 */
function bench(programs, { admin, user, sameHost = false, space = Infinity, timings } = {}) {
  const it = {
    programs: new Map(programs.map((program) => [program.id, { directInstall: true, canInstall: true, size: MB, ...program }])),
    story: [],
    running: new Map(),
    copying: new Map(),
    most: 0,
    states: [],
    progress: [],
    awake: [],
    folder: fs.mkdtempSync(path.join(ROOT, 'b-')),
  };
  it.programOf = (file) => path.basename(file, path.extname(file));
  it.user = new PlayedHost('user', it, user);
  it.admin = sameHost ? it.user : new PlayedHost('admin', it, admin);

  it.installs = new Installs({
    find: (id) => {
      const program = it.programs.get(id);
      return program ? { name: id.toUpperCase(), nameAr: null, silentArgs: null, payload: `X:\\software\\${id}.exe`, ...program } : null;
    },
    recognise: async (file) => {
      const { found, lookTakes } = it.programs.get(it.programOf(file));
      if (lookTakes) await new Promise((resolve) => setTimeout(resolve, lookTakes));
      return found ?? null;
    },
    copy: async (id, dir, onProgress, token) => {
      const program = it.programs.get(id);
      it.story.push(`copy ${id}`);
      fs.mkdirSync(dir, { recursive: true });
      onProgress({ copied: 0, total: program.size });
      if (program.copyHolds) {
        await new Promise((resolve, reject) => {
          it.copying.set(id, { dir, progress: onProgress, finish: resolve });
          token.onCancel(() => reject(withCode('CANCELLED')));
        });
      }
      if (program.copyFails) throw withCode(program.copyFails);
      const file = path.join(dir, `${id}.exe`);
      fs.writeFileSync(file, 'setup', { mode: program.readOnly ? 0o444 : 0o666 });
      return { file, dir, bytes: program.size };
    },
    hosts: { user: it.user, admin: it.admin },
    folder: it.folder,
    freeSpace: async () => space,
    emit: (event, value) => (event === 'state' ? it.states : it.progress).push(value),
    awake: (on) => it.awake.push(on),
    timings,
  });

  it.item = (id) => it.installs.state().items.find((item) => item.id === id);
  it.stage = (id) => it.item(id)?.stage;
  it.reach = (id, stage) => until(`${id} is ${stage}, it is ${it.stage(id)}`, () => it.stage(id) === stage);
  it.over = () => until('all are through', () => !it.installs.state().active);
  it.order = (what) => it.story.filter((line) => line.startsWith(`${what} `)).map((line) => line.slice(what.length + 1));
  it.copies = () => fs.readdirSync(it.folder, { recursive: true }).filter((name) => name.endsWith('.exe'));
  return it;
}

describe('one after another', () => {
  test('each is copied, installed and its copy removed, and never two at once', async () => {
    const it = bench([{ id: 'a', found: QUIET }, { id: 'b', found: QUIET, readOnly: true }, { id: 'c', found: QUIET }]);
    assert.deepEqual(it.installs.start(['a', 'b', 'c']), { ok: true, queued: 3, total: 3 });
    await it.over();
    assert.deepEqual(it.order('run'), ['a', 'b', 'c']);
    assert.equal(it.most, 1);
    assert.deepEqual(['a', 'b', 'c'].map(it.stage), ['done', 'done', 'done']);
    await until('the copies are gone', () => it.copies().length === 0);
  });

  test('the folder for the copies goes with the last of them, however long that takes', async () => {
    const it = bench([{ id: 'a', found: QUIET, holds: true }]);
    it.installs.start(['a']);
    await until('it runs', () => it.running.has('a'));
    // Something it unpacked and started, which is not quite done yet.
    const second = path.join(path.dirname(it.running.get('a').job.file), 'second.exe');
    fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', 'PING.EXE'), second);
    const child = spawn(second, ['-n', '60', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
    await new Promise((resolve, reject) => { child.once('spawn', resolve).once('error', reject); });
    it.running.get('a').end();
    await it.over();
    await aMoment();
    assert.equal(fs.readdirSync(it.folder).length, 1, 'something is still in it');
    child.kill();
    await until('it is gone', () => fs.readdirSync(it.folder).length === 0);
  });

  test('and the next list has one again', async () => {
    const it = bench([{ id: 'a', found: QUIET }, { id: 'b', found: QUIET }]);
    it.installs.start(['a']);
    await it.over();
    await until('it is gone', () => fs.readdirSync(it.folder).length === 0);
    it.installs.start(['b']);
    await it.over();
    assert.equal(it.stage('b'), 'done');
  });

  test('while one installs, the next two are copied, not more', async () => {
    const it = bench([{ id: 'a', found: QUIET, holds: true }, ...['b', 'c', 'd'].map((id) => ({ id, found: QUIET }))]);
    it.installs.start(['a', 'b', 'c', 'd']);
    await it.reach('c', 'ready');
    await aMoment();
    assert.deepEqual(['a', 'b', 'c', 'd'].map(it.stage), ['installing', 'ready', 'ready', 'waiting']);
    it.running.get('a').end();
    await it.over();
    assert.deepEqual(it.order('run'), ['a', 'b', 'c', 'd']);
  });

  test('only what the admin marked is installed, whatever is asked for', async () => {
    const it = bench([
      { id: 'a', found: QUIET },
      { id: 'saved', found: QUIET, directInstall: false },
      { id: 'archive', found: null, canInstall: false },
    ]);
    assert.deepEqual(it.installs.start(['saved', 'archive', 'unknown', null, 'a', 'a']), { ok: true, queued: 1, total: 6 });
    await it.over();
    assert.deepEqual(it.order('run'), ['a']);
    assert.deepEqual(it.installs.state().items.map((item) => item.id), ['a']);
    assert.deepEqual(it.installs.start('a'), { ok: false, queued: 0, total: 0 });
  });

  test('the admin\'s own switches are passed on, and make a setup of anything', async () => {
    const it = bench([{ id: 'a', found: PROGRAM, silentArgs: ['/S'], holds: true }]);
    it.installs.start(['a']);
    await until('it runs', () => it.running.has('a'));
    const { job } = it.running.get('a');
    assert.deepEqual([job.switches, job.found.type, job.window], [['/S'], 'setup', false]);
    it.running.get('a').end();
    await it.over();
  });

  test('the PC stays awake while there is something to do', async () => {
    const it = bench([{ id: 'a', found: QUIET }, { id: 'b', found: QUIET }]);
    it.installs.start(['a', 'b']);
    assert.deepEqual(it.awake, [true]);
    await it.over();
    assert.deepEqual(it.awake, [true, false]);
  });
});

describe('the order', () => {
  test('what needs nobody comes first, what opens a window for somebody last', async () => {
    const it = bench([
      { id: 'opens', found: PROGRAM },
      { id: 'wizard', found: WIZARD },
      { id: 'asks', found: ASKING },
      { id: 'quiet', found: QUIET },
      { id: 'switches', found: WIZARD, silentArgs: ['/S'] },
    ]);
    it.installs.start(['opens', 'wizard', 'asks', 'quiet', 'switches']);
    await it.over();
    assert.deepEqual(it.order('run'), ['quiet', 'switches', 'wizard', 'opens', 'asks']);
    assert.deepEqual(it.installs.state().items.map((item) => item.id), ['quiet', 'switches', 'wizard', 'opens', 'asks'], 'the list shows it that way too');
  });

  test('the first one chosen is the first one done, however long it takes to recognise it', async () => {
    const it = bench([{ id: 'big', found: QUIET, lookTakes: 40 }, { id: 'small', found: QUIET }, { id: 'last', found: QUIET, lookTakes: 60 }]);
    it.installs.start(['big', 'small', 'last']);
    await it.over();
    assert.deepEqual(it.order('copy'), ['big', 'small', 'last']);
  });

  test('a program that opens waits for the setups that are still being copied', async () => {
    const it = bench([{ id: 'opens', found: PROGRAM }]);
    it.programs.set('late', { id: 'late', found: QUIET, copyHolds: true, directInstall: true, canInstall: true, size: MB });
    it.programs.set('first', { id: 'first', found: QUIET, holds: true, directInstall: true, canInstall: true, size: MB });
    it.installs.start(['first', 'opens']);
    await it.reach('opens', 'ready');
    it.installs.start(['late']);
    await it.reach('late', 'copying');
    it.running.get('first').end();
    await it.reach('first', 'done');
    await aMoment();
    assert.equal(it.stage('opens'), 'ready');
    it.copying.get('late').finish();
    await it.over();
    assert.deepEqual(it.order('run'), ['first', 'late', 'opens']);
  });

  test('the next one starts when an opened program was closed', async () => {
    const it = bench([{ id: 'one', found: PROGRAM, holds: true }, { id: 'two', found: PROGRAM, holds: true }]);
    it.installs.start(['one', 'two']);
    await until('it runs', () => it.running.has('one'));
    it.running.get('one').say({ state: 'open' });
    assert.equal(it.stage('one'), 'open');
    await it.reach('two', 'ready');
    await aMoment();
    assert.equal(it.running.has('two'), false);
    it.running.get('one').end();
    await until('the next runs', () => it.running.has('two'));
    it.running.get('two').end();
    await it.over();
  });
});

describe('nothing holds up the rest', () => {
  test('a setup that waits for a decision steps aside, and may still finish', async () => {
    const it = bench([{ id: 'a', found: WIZARD, holds: true }, { id: 'b', found: WIZARD }]);
    it.installs.start(['a', 'b']);
    await until('it runs', () => it.running.has('a'));
    it.running.get('a').say({ state: 'person', why: 'choice', text: 'Which edition?' });
    assert.deepEqual(['attention', 'choice', 'Which edition?'], [it.stage('a'), it.item('a').why, it.item('a').text]);
    await it.reach('b', 'done');
    assert.equal(it.installs.state().active, true);
    it.running.get('a').say({ state: 'working' });
    assert.deepEqual([it.stage('a'), it.item('a').why], ['installing', undefined]);
    it.running.get('a').end();
    await it.over();
    assert.equal(it.stage('a'), 'done');
  });

  test('so does one that has shown no sign of life for long', async () => {
    const it = bench([{ id: 'a', found: QUIET, holds: true }, { id: 'b', found: QUIET }]);
    it.installs.start(['a', 'b']);
    await until('it runs', () => it.running.has('a'));
    it.running.get('a').say({ state: 'slow' });
    assert.deepEqual([it.stage('a'), it.item('a').slow], ['installing', true]);
    await it.reach('b', 'done');
    it.running.get('a').end();
    await it.over();
  });

  test('waiting for Windows Installer is told, and keeps its turn', async () => {
    const it = bench([{ id: 'a', found: QUIET, holds: true }, { id: 'b', found: QUIET }]);
    it.installs.start(['a', 'b']);
    await until('it runs', () => it.running.has('a'));
    it.running.get('a').say({ state: 'busy' });
    assert.deepEqual([it.stage('a'), it.item('a').busy], ['installing', true]);
    await it.reach('b', 'ready');
    await aMoment();
    assert.equal(it.running.has('b'), false);
    it.running.get('a').end();
    await it.over();
  });

  test('an opened program can stay open while the others go on', async () => {
    const it = bench([{ id: 'a', found: PROGRAM, holds: true }, { id: 'b', found: PROGRAM }]);
    it.installs.start(['a', 'b']);
    await until('it runs', () => it.running.has('a'));
    it.running.get('a').say({ state: 'open' });
    assert.equal(it.item('a').aside, false);
    assert.equal(it.installs.release('a'), true);
    assert.equal(it.item('a').aside, true);
    await it.reach('b', 'done');
    assert.equal(it.stage('a'), 'open');
    it.running.get('a').end();
    await it.over();
    assert.equal(it.installs.release('a'), false);
  });

  test('each problem is told by its name, and the next one starts', async () => {
    const it = bench([
      { id: 'missing', found: QUIET, copyFails: 'MISSING' },
      { id: 'removed', found: QUIET, copyFails: 'REMOVED' },
      { id: 'full', found: QUIET, copyFails: 'ENOSPC' },
      { id: 'stick', found: QUIET, copyFails: 'EIO' },
      { id: 'odd', found: null },
      { id: 'setup', found: QUIET, holds: true },
      { id: 'last', found: QUIET },
    ]);
    it.installs.start([...it.programs.keys()]);
    await until('it runs', () => it.running.has('setup'));
    it.running.get('setup').end({ result: 'failed', reason: 'setup', code: 1603 });
    await it.over();
    const told = Object.fromEntries(it.installs.state().items.map(({ id, stage, reason }) => [id, `${stage} ${reason}`]));
    assert.deepEqual(told, {
      missing: 'failed missing',
      removed: 'failed removed',
      full: 'failed space',
      stick: 'failed copy',
      odd: 'failed not-a-program',
      setup: 'failed setup',
      last: 'done undefined',
    });
    assert.equal(it.item('setup').code, 1603);
    assert.equal(it.item('stick').code, 'EIO');
  });

  test('what is known about the result comes along', async () => {
    const it = bench([{ id: 'a', found: QUIET, holds: true }, { id: 'b', found: QUIET, holds: true }]);
    it.installs.start(['a', 'b']);
    await until('it runs', () => it.running.has('a'));
    it.running.get('a').end({ restart: true });
    await until('it runs', () => it.running.has('b'));
    it.running.get('b').end({ result: 'closed' });
    await it.over();
    assert.deepEqual([it.item('a').stage, it.item('a').restart, it.item('b').stage], ['done', true, 'closed']);
  });

  test('a program that would not fit is not copied', async () => {
    const it = bench([{ id: 'big', found: QUIET, size: 900 * MB }, { id: 'small', found: QUIET, size: 5 * MB }], { space: 500 * MB });
    it.installs.start(['big', 'small']);
    await it.over();
    assert.deepEqual(it.order('copy'), ['small']);
    assert.deepEqual([it.stage('big'), it.item('big').reason, it.stage('small')], ['failed', 'space', 'done']);
  });
});

describe('administrator rights', () => {
  test('are asked for once, before the first copy is even finished', async () => {
    const it = bench([{ id: 'a', found: ADMIN, copyHolds: true }, { id: 'b', found: ADMIN }, { id: 'c', found: ADMIN }], { admin: { answer: 'later' } });
    it.installs.start(['a', 'b', 'c']);
    await until('Windows is asked', () => it.admin.starts === 1);
    assert.equal(it.installs.state().asking, true);
    it.admin.reply('yes');
    await until('there is an answer', () => !it.installs.state().asking);
    it.copying.get('a').finish();
    await it.over();
    assert.deepEqual([it.admin.starts, it.user.starts], [1, 0]);
    assert.deepEqual(it.order('run'), ['a', 'b', 'c']);
  });

  test('what needs none does not wait for the answer', async () => {
    const it = bench(
      [...['a', 'b', 'c'].map((id) => ({ id, found: ADMIN })), { id: 'mine', found: QUIET }],
      { admin: { answer: 'later' } },
    );
    it.installs.start(['a', 'b', 'c', 'mine']);
    await it.reach('mine', 'done');
    assert.deepEqual(['a', 'b', 'c'].map(it.stage), ['ready', 'ready', 'waiting']);
    it.admin.reply('yes');
    await it.over();
    assert.deepEqual(it.order('run'), ['mine', 'a', 'b', 'c']);
  });

  test('after a No nothing that needs them is started, and nobody is asked again', async () => {
    const it = bench([{ id: 'a', found: ADMIN }, { id: 'b', found: ADMIN }, { id: 'mine', found: QUIET }], { admin: { answer: 'no' } });
    it.installs.start(['a', 'b', 'mine']);
    await it.over();
    assert.deepEqual(['a', 'b', 'mine'].map(it.stage), ['declined', 'declined', 'done']);
    assert.deepEqual([it.admin.starts, it.order('run')], [1, ['mine']]);
    await until('the copies are gone', () => it.copies().length === 0);

    it.admin.answer = 'yes';
    it.installs.retry(['a', 'b']);
    await it.over();
    assert.deepEqual([it.admin.starts, ['a', 'b', 'mine'].map(it.stage)], [2, ['done', 'done', 'done']]);
  });

  test('when they cannot be had at all, that is what is said', async () => {
    const it = bench([{ id: 'a', found: ADMIN }], { admin: { answer: 'broken' } });
    it.installs.start(['a']);
    await it.over();
    assert.deepEqual([it.stage('a'), it.item('a').reason], ['failed', 'no-helper']);
  });

  test('a setup that turns out to need them is started again with them', async () => {
    const it = bench([{ id: 'a', found: QUIET, holds: true }]);
    it.installs.start(['a']);
    await until('it runs', () => it.running.has('a'));
    assert.equal(it.running.get('a').host, 'user');
    it.running.get('a').end({ result: 'needs-admin' });
    await until('it runs with them', () => it.running.get('a')?.host === 'admin');
    it.running.get('a').end();
    await it.over();
    assert.deepEqual([it.stage('a'), it.order('copy')], ['done', ['a']]);
  });

  test('a setup that may ask by itself uses them if they are there', async () => {
    const it = bench([{ id: 'alone', found: EITHER, holds: true }, { id: 'needs', found: ADMIN }, { id: 'after', found: EITHER, holds: true }], { admin: { answer: 'later' } });
    it.installs.start(['alone', 'needs', 'after']);
    await until('it runs', () => it.running.has('alone'));
    assert.equal(it.running.get('alone').host, 'user', 'nobody has answered yet');
    it.admin.reply('yes');
    it.running.get('alone').end();
    await until('it runs', () => it.running.has('after'));
    assert.equal(it.running.get('after').host, 'admin');
    it.running.get('after').end();
    await it.over();
  });

  test('but not in the name of somebody else', async () => {
    const it = bench([{ id: 'needs', found: ADMIN }, { id: 'after', found: EITHER, holds: true }], { admin: { user: 'S-2' } });
    it.installs.start(['needs', 'after']);
    await until('it runs', () => it.running.has('after'));
    assert.equal(it.running.get('after').host, 'user');
    it.running.get('after').end();
    await it.over();
  });

  test('an app that has them already asks nobody', async () => {
    const it = bench([{ id: 'a', found: ADMIN, holds: true }], { sameHost: true });
    it.installs.start(['a']);
    await until('it runs', () => it.running.has('a'));
    assert.equal(it.states.some((state) => state.asking), false);
    it.running.get('a').end();
    await it.over();
    it.installs.clear();
    assert.equal(it.user.closed, 1, 'one process, let go once');
    await until('the folder for the copies is gone', () => fs.readdirSync(it.folder).length === 0);
  });

  test('are given back when the list is closed, or after a while', async () => {
    const it = bench([{ id: 'a', found: ADMIN }, { id: 'b', found: QUIET }], { timings: { helperStays: 60 } });
    it.installs.start(['a', 'b']);
    await it.over();
    assert.deepEqual([it.admin.closed, it.user.closed], [0, 0]);
    await until('the helper is let go', () => it.admin.closed === 1);
    assert.equal(it.user.closed, 1, 'nothing stays in memory for nothing');

    const other = bench([{ id: 'a', found: ADMIN }]);
    other.installs.start(['a']);
    await other.over();
    other.installs.clear();
    assert.equal(other.admin.closed, 1);
  });

  test('and whoever has to be sure that they are gone can wait for it', async () => {
    const it = bench([{ id: 'a', found: ADMIN }]);
    it.installs.start(['a']);
    await it.over();
    let gone = false;
    it.admin.close = async () => { await aMoment(); gone = true; };
    await it.installs.letGo();
    assert.equal(gone, true);
  });

  test('stay as long as something is still being installed', async () => {
    const it = bench([{ id: 'a', found: ADMIN }, { id: 'b', found: ADMIN, holds: true }], { timings: { helperStays: 30 } });
    it.installs.start(['a']);
    await it.over();
    it.installs.start(['b']);
    await until('it runs', () => it.running.has('b'));
    await new Promise((resolve) => setTimeout(resolve, 90));
    assert.equal(it.admin.closed, 0);
    it.running.get('b').end();
    await it.over();
    await until('the helper is let go', () => it.admin.closed === 1);
  });
});

describe('changing one\'s mind', () => {
  const four = () => bench([
    { id: 'runs', found: QUIET, holds: true },
    { id: 'ready', found: QUIET },
    { id: 'copies', found: QUIET, copyHolds: true },
    { id: 'waits', found: QUIET },
  ]);

  test('any of them can be skipped, wherever it is', async () => {
    const it = four();
    it.installs.start(['runs', 'ready', 'copies', 'waits']);
    await it.reach('copies', 'copying');
    await until('it runs', () => it.running.has('runs'));
    for (const id of ['waits', 'ready', 'copies', 'runs']) assert.equal(await it.installs.skip(id), true, id);
    await it.over();
    assert.deepEqual(['runs', 'ready', 'copies', 'waits'].map(it.stage), ['stopped', 'skipped', 'skipped', 'skipped']);
    assert.deepEqual(it.order('run'), ['runs']);
    assert.equal(await it.installs.skip('runs'), false);
    await until('the copies are gone', () => it.copies().length === 0);
  });

  test('while a running one is being ended, that shows', async () => {
    const it = four();
    it.installs.start(['runs']);
    await until('it runs', () => it.running.has('runs'));
    const stopped = it.installs.skip('runs');
    assert.equal(it.item('runs').stopping, true);
    await stopped;
    await it.over();
    assert.equal(it.item('runs').stopping, undefined);
  });

  test('stopping the list lets a running setup finish', async () => {
    const it = four();
    it.installs.start(['runs', 'ready', 'copies', 'waits']);
    await it.reach('copies', 'copying');
    await until('it runs', () => it.running.has('runs'));
    it.installs.stopAll();
    await it.reach('copies', 'skipped');
    assert.deepEqual(['runs', 'ready', 'copies', 'waits'].map(it.stage), ['installing', 'skipped', 'skipped', 'skipped']);
    it.running.get('runs').end();
    await it.over();
    assert.equal(it.stage('runs'), 'done');
  });

  test('one that failed can be tried again, or opened to be done by hand', async () => {
    const it = bench([{ id: 'ok', found: QUIET }, { id: 'bad', found: QUIET, holds: true }]);
    it.installs.start(['ok', 'bad']);
    await until('it runs', () => it.running.has('bad'));
    it.running.get('bad').end({ result: 'failed', reason: 'setup', code: 2 });
    await it.over();

    assert.deepEqual(it.installs.retry(['bad', 'ok', 'unknown']), { ok: true, queued: 1 }, 'what was installed is left alone');
    await until('it runs again', () => it.running.has('bad'));
    assert.equal(it.item('bad').code, undefined);
    assert.equal(it.running.get('bad').job.window, false);
    it.running.get('bad').end({ result: 'failed', reason: 'setup', code: 2 });
    await it.over();

    it.installs.retry(['bad'], { byHand: true });
    await until('its window opens', () => it.running.has('bad'));
    assert.equal(it.running.get('bad').job.window, true);
    it.running.get('bad').end();
    await it.over();
    assert.deepEqual(it.installs.state().items.map(({ id, stage }) => `${id} ${stage}`), ['ok done', 'bad done']);
  });

  test('more can be added while it works; after that a new list begins', async () => {
    const it = bench([{ id: 'a', found: QUIET, holds: true }, { id: 'b', found: QUIET }, { id: 'c', found: QUIET }]);
    it.installs.start(['a']);
    await until('it runs', () => it.running.has('a'));
    assert.deepEqual(it.installs.start(['a', 'b']), { ok: true, queued: 1, total: 2 });
    it.running.get('a').end();
    await it.over();
    assert.deepEqual(it.installs.state().items.map((item) => item.id), ['a', 'b']);
    it.installs.start(['c']);
    assert.deepEqual(it.installs.state().items.map((item) => item.id), ['c']);
    await it.over();
  });

  test('the list is only cleared when it is over', async () => {
    const it = bench([{ id: 'a', found: QUIET, holds: true }]);
    it.installs.start(['a']);
    await until('it runs', () => it.running.has('a'));
    assert.equal(it.installs.clear(), false);
    it.running.get('a').end();
    await it.over();
    assert.equal(it.installs.clear(), true);
    assert.deepEqual(it.installs.state(), { active: false, asking: false, items: [] });
  });

  test('its window can be brought forward while it runs', async () => {
    const it = bench([{ id: 'a', found: PROGRAM, holds: true }]);
    it.installs.start(['a']);
    await until('it runs', () => it.running.has('a'));
    assert.equal(await it.installs.show('a'), true);
    it.running.get('a').end();
    await it.over();
    assert.equal(await it.installs.show('a'), false);
  });
});

describe('what the page is told', () => {
  test('names, stages and numbers, never a path', async () => {
    const it = bench([{ id: 'a', found: ADMIN, nameAr: 'ألف', copyHolds: true, size: 10 * MB }]);
    it.installs.start(['a']);
    await it.reach('a', 'copying');
    it.copying.get('a').progress({ copied: 4 * MB, total: 10 * MB });
    assert.deepEqual(it.progress.at(-1), { id: 'a', copied: 4 * MB, total: 10 * MB });
    const { copied, total, name, nameAr, by } = it.item('a');
    assert.deepEqual({ copied, total, name, nameAr, by }, { copied: 4 * MB, total: 10 * MB, name: 'A', nameAr: 'ألف', by: 'itself' });
    it.copying.get('a').finish();
    await it.over();
    await aMoment();
    const said = JSON.stringify([it.states, it.progress]);
    assert.equal(/software|sf-installs|\\\\/.test(said), false, said);
    assert.equal(it.states.at(-1).active, false);
  });

  test('how each one is going to install', async () => {
    const it = bench([{ id: 'quiet', found: QUIET, holds: true }, { id: 'wizard', found: WIZARD }, { id: 'opens', found: PROGRAM }]);
    it.installs.start(['quiet', 'wizard', 'opens']);
    await until('it runs', () => it.running.has('quiet'));
    assert.deepEqual(it.installs.state().items.map(({ id, by }) => `${id} ${by}`), ['quiet itself', 'wizard app', 'opens person']);
    assert.equal(typeof it.item('quiet').startedAt, 'number');
    it.running.get('quiet').end();
    await it.over();
  });

  test('several changes at once are one message', async () => {
    const it = bench(Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, found: QUIET, copyHolds: true })));
    it.installs.start([...it.programs.keys()]);
    await it.reach('p0', 'copying');
    await aMoment();
    assert.ok(it.states.length < 20, `${it.states.length} messages`);
    it.installs.stopAll();
    await it.over();
  });
});

describe('may the app be closed?', () => {
  test('not while something waits or is being installed; an open program does not mind', async () => {
    const it = bench([{ id: 'a', found: QUIET, holds: true }, { id: 'opens', found: PROGRAM, holds: true }]);
    assert.equal(it.installs.unfinished, false);
    it.installs.start(['a', 'opens']);
    assert.equal(it.installs.unfinished, true);
    await until('it runs', () => it.running.has('a'));
    it.running.get('a').say({ state: 'person', why: 'choice' });
    await until('the next runs', () => it.running.has('opens'));
    it.running.get('opens').say({ state: 'open' });
    assert.equal(it.installs.unfinished, true, 'one still needs a decision');
    it.running.get('a').end();
    await it.reach('a', 'done');
    assert.deepEqual([it.installs.unfinished, it.installs.state().active], [false, true]);
    assert.deepEqual([it.item('a').over, it.item('opens').over], [true, false]);
    it.running.get('opens').end();
    await it.over();
  });
});

describe('leftovers of an earlier session', () => {
  const HOUR = 3600 * 1000;
  const make = (folder, name, age) => {
    const dir = path.join(folder, name, '1');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'setup.exe'), 'x', { mode: 0o444 });
    const at = new Date(Date.now() - age);
    fs.utimesSync(path.join(folder, name), at, at);
  };

  test('are removed once they are old enough not to belong to a running setup', async () => {
    const folder = fs.mkdtempSync(path.join(ROOT, 'left-'));
    make(folder, 'old', 3 * HOUR);
    make(folder, 'recent', 0.2 * HOUR);
    await clearLeftovers(folder, { bootedAt: Date.now() - 100 * HOUR });
    assert.deepEqual(fs.readdirSync(folder), ['recent']);
  });

  test('and at once after Windows was restarted', async () => {
    const folder = fs.mkdtempSync(path.join(ROOT, 'left-'));
    make(folder, 'recent', 0.2 * HOUR);
    await clearLeftovers(folder, { bootedAt: Date.now() - 0.1 * HOUR });
    assert.deepEqual(fs.readdirSync(folder), []);
  });

  test('but not what a program still has open', async () => {
    const folder = fs.mkdtempSync(path.join(ROOT, 'left-'));
    make(folder, 'in-use', 3 * HOUR);
    const handle = fs.openSync(path.join(folder, 'in-use', '1', 'setup.exe'), 'r');
    await clearLeftovers(folder, { bootedAt: Date.now() - 100 * HOUR });
    fs.closeSync(handle);
    assert.deepEqual(fs.readdirSync(folder), ['in-use']);
    assert.deepEqual(fs.readdirSync(path.join(folder, 'in-use', '1')), ['setup.exe']);
  });

  test('nor what is running from it, however old it is', async () => {
    const folder = fs.mkdtempSync(path.join(ROOT, 'left-'));
    make(folder, 'running', 0);
    const dir = path.join(folder, 'running', '1');
    const program = path.join(dir, 'program.exe');
    fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', 'PING.EXE'), program);
    const old = new Date(Date.now() - 3 * HOUR);
    fs.utimesSync(path.join(folder, 'running'), old, old);
    const child = spawn(program, ['-n', '30', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
    const ended = new Promise((resolve) => { child.once('exit', resolve); });
    await new Promise((resolve, reject) => { child.once('spawn', resolve).once('error', reject); });

    await clearLeftovers(folder, { bootedAt: Date.now() - 100 * HOUR });
    const kept = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : null;
    child.kill();
    await ended;
    assert.deepEqual(kept, ['program.exe', 'setup.exe']);

    await clearLeftovers(folder, { bootedAt: Date.now() - 100 * HOUR });
    assert.deepEqual(fs.readdirSync(folder), [], 'once it has ended it goes');
  });

  test('a folder that was never there is no problem', async () => {
    await clearLeftovers(path.join(ROOT, 'nowhere'), { bootedAt: 0 });
  });
});
