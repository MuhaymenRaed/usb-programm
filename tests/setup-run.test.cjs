/**
 * Running setups for real: real processes, real exit codes, the real watcher.
 * Windows only; nothing here installs anything — the "setups" are small Node
 * and command scripts that behave the way setups do.
 */
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, describe, test } = require('node:test');

require('./support/own-temp.cjs');

const { ProcessTree } = require('../electron/services/setup/processTree');
const { Watcher } = require('../electron/services/setup/watcher');
const { SetupRunner } = require('../electron/services/setup/runner');
const { commandFor } = require('../electron/services/setup/setupType');

const onWindows = { skip: process.platform !== 'win32' };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const system = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');

/** A folder of our own, by the name programs in it are listed under. */
const ownFolder = (name) => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), name)));
/** Waits for programs in it that are just ending; `rmSync` would not. */
const remove = (dir) => fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });

const isAlive = (pid) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

/** A harmless program that is at it for `-n` seconds, under another name. */
const worker = (dir, name = 'worker.exe') => {
  const file = path.join(dir, name);
  fs.copyFileSync(path.join(system, 'PING.EXE'), file);
  return file;
};

/** The other name Windows has for a path: C:\Users\ADMINI~1 for C:\Users\Administrator. */
const shortName = (file) => execFileSync(
  path.join(system, 'cmd.exe'),
  ['/d', '/s', '/c', `"for %I in ("${file}") do @echo %~sI"`],
  { windowsVerbatimArguments: true, encoding: 'utf8' },
).trim();

describe('the watcher', onWindows, () => {
  let watcher;
  before(async () => { watcher = new Watcher(); await watcher.start(); });
  after(() => watcher.stop());

  test('says who it is running as', () => {
    assert.equal(typeof watcher.admin, 'boolean');
    assert.match(watcher.user, /^S-1-5-/);
  });

  test('lists processes the way the process tree wants them', async () => {
    const { list, busy } = await watcher.processes([process.pid]);
    const me = list.find((p) => p.pid === process.pid);
    assert.equal(me.path.toLowerCase(), process.execPath.toLowerCase());
    assert.equal(me.parent, process.ppid);
    assert.ok(Math.abs(me.started - (Date.now() - process.uptime() * 1000)) < 5000);
    assert.ok(busy.get(process.pid) >= 0);
  });

  test('answers questions asked at the same time, each with its own', async () => {
    const [a, b, c] = await Promise.all([watcher.processes([]), watcher.installed(), watcher.windows([process.pid])]);
    assert.ok(a.list.length > 10);
    assert.ok(b instanceof Map && b.size > 0);
    assert.deepEqual(c, []);
  });

  test('a setup that starts another program and leaves never seems to be over', async () => {
    const root = ownFolder('sf-look-');
    const missed = [];
    const moments = Array.from({ length: 14 }, (_, i) => i * 20); // ms after the look began
    for (const moment of moments) {
      const dir = path.join(root, String(moment));
      fs.mkdirSync(dir);
      const second = worker(dir);
      const startedAt = Date.now();
      let endedAt = null;
      // Waits for a line, starts the other one and is gone.
      const first = spawn(path.join(system, 'cmd.exe'), ['/d', '/s', '/c', `"set /p go= & start "" /b "${second}" -n 60 127.0.0.1"`], { windowsVerbatimArguments: true, windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
      const left = new Promise((resolve) => first.once('exit', () => { endedAt = Date.now(); resolve(); }));
      await new Promise((resolve) => first.once('spawn', resolve));
      const look = watcher.processes([]);
      await wait(moment);
      first.stdin.write('\r\n');
      const { list } = await look;
      if (new ProcessTree({ root: first.pid, startedAt, dir }).update(list, endedAt).through) missed.push(moment);
      await left;
    }
    const { list } = await watcher.processes([]);
    assert.equal(await watcher.end(list.filter((p) => p.path?.startsWith(root)).map(({ pid }) => pid)), moments.length);
    await remove(root);
    assert.deepEqual(missed, []);
  });

  test('a question that cannot be answered fails on its own', async () => {
    await assert.rejects(watcher.ask('nonsense'), /unknown question/);
    assert.ok((await watcher.processes([])).list.length > 10, 'and the next one is answered');
  });

  test('ends a process when told to', async () => {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { windowsHide: true, stdio: 'ignore' });
    const gone = new Promise((resolve) => child.on('exit', resolve));
    await wait(200);
    assert.equal(await watcher.end([child.pid]), 1);
    await gone;
  });

  test('comes back by itself when it was ended from outside', async () => {
    process.kill(watcher.pid);
    await assert.rejects(watcher.ask('processes', { pids: [] }), /ended/);
    assert.ok((await watcher.processes([])).list.length > 10);
  });

  test('stops for good', async () => {
    const other = new Watcher();
    await other.start();
    const { pid } = other;
    other.stop();
    for (let look = 0; look < 200 && isAlive(pid); look += 1) await wait(50);
    assert.equal(isAlive(pid), false);
    await assert.rejects(other.processes([]), /stopped/);
  });

  test('without PowerShell it says so instead of waiting', async () => {
    const none = new Watcher({ program: path.join(os.tmpdir(), 'no-such-powershell.exe') });
    await assert.rejects(none.start());
  });
});

describe('running one setup', { ...onWindows, concurrency: 4 }, () => {
  let root;
  let watcher;
  let runner;
  let count = 0;

  before(async () => {
    root = ownFolder('sf-run-');
    watcher = new Watcher();
    await watcher.start();
    runner = new SetupRunner({
      watcher,
      timings: { look: 150, retry: 200, leftover: 2500 },
      command: (job) => job.command,
    });
  });
  after(async () => {
    runner.close();
    await remove(root);
  });

  /** A "setup" written in JavaScript, in a folder of its own like a real one. */
  function setup(code, { type = 'setup', ...more } = {}) {
    const dir = path.join(root, String((count += 1)));
    fs.mkdirSync(dir);
    const file = path.join(dir, 'setup.cjs');
    fs.writeFileSync(file, `const dir = ${JSON.stringify(dir)}; const { spawn } = require('child_process');\n${code}`);
    return { id: `s${count}`, dir, file, found: { type, quiet: true }, command: { file: process.execPath, args: [`"${file}"`], hidden: true }, ...more };
  }
  const timed = async (job, onState) => {
    const from = Date.now();
    const outcome = await runner.run(job, onState);
    return { outcome, took: Date.now() - from };
  };

  test('installed, restart needed, failed', async () => {
    const outcomes = await Promise.all([0, 3010, 1603].map((code) => runner.run(setup(`process.exit(${code})`))));
    assert.deepEqual(outcomes, [
      { result: 'done' },
      { result: 'done', restart: true },
      { result: 'failed', reason: 'setup', code: 1603 },
    ]);
  });

  test('a setup that hands over and leaves is followed to its real end', async () => {
    const job = setup("spawn(dir + '/worker.exe', ['-n', '4', '127.0.0.1'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();");
    worker(job.dir);
    const { outcome, took } = await timed(job);
    assert.deepEqual(outcome, { result: 'done' });
    assert.ok(took > 2500, `ended after ${took} ms, before the worker did`);
  });

  test('the program it starts at the end is not waited for', async () => {
    const pids = path.join(root, 'app.pid');
    const job = setup(`const app = spawn(${JSON.stringify(path.join(system, 'PING.EXE'))}, ['-n', '30', '127.0.0.1'], { detached: true, stdio: 'ignore', windowsHide: true }); require('fs').writeFileSync(${JSON.stringify(pids)}, String(app.pid)); app.unref();`);
    const { outcome, took } = await timed(job);
    process.kill(Number(fs.readFileSync(pids, 'utf8')));
    assert.deepEqual(outcome, { result: 'done' });
    assert.ok(took < 20000, `took ${took} ms`);
  });

  test('something left behind that does nothing does not hold up the rest', async () => {
    const job = setup("spawn(dir + '/worker.exe', ['-n', '40', '127.0.0.1'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();");
    worker(job.dir);
    const { outcome, took } = await timed(job);
    assert.deepEqual(outcome, { result: 'done' });
    assert.ok(took > 2000 && took < 30000, `took ${took} ms`);
    const { list } = await watcher.processes([]);
    await watcher.end(list.filter((p) => p.path?.startsWith(job.dir)).map((p) => p.pid));
  });

  test('Windows Installer busy with something else: wait and repeat', async () => {
    const states = [];
    const job = setup(`const fs = require('fs'); const f = dir + '/tries'; const n = fs.existsSync(f) ? +fs.readFileSync(f) : 0; fs.writeFileSync(f, String(n + 1)); process.exit(n < 2 ? 1618 : 0);`);
    assert.deepEqual(await runner.run(job, (s) => states.push(s.state)), { result: 'done' });
    assert.equal(fs.readFileSync(path.join(job.dir, 'tries'), 'utf8'), '3');
    assert.ok(states.includes('busy'));
  });

  test('stopped by the technician, with everything it started', async () => {
    const job = setup("spawn(dir + '/worker.exe', ['-n', '60', '127.0.0.1'], { stdio: 'ignore', windowsHide: true }); setInterval(() => {}, 1000);");
    worker(job.dir);
    const running = runner.run(job);
    await wait(1200);
    assert.equal(await runner.stop(job.id), true);
    assert.deepEqual(await running, { result: 'stopped' });
    const { list } = await watcher.processes([]);
    assert.deepEqual(list.filter((p) => p.path?.startsWith(job.dir)), []);
  });

  test('and nothing that somebody else is doing in the temp folder', async () => {
    const elsewhere = ownFolder('sf-else-');
    const file = worker(elsewhere);
    const job = setup('setInterval(() => {}, 1000);');
    const running = runner.run(job);
    await wait(500);
    // Another setup, opened by hand: it starts its second half and is gone.
    execFileSync(path.join(system, 'cmd.exe'), ['/d', '/s', '/c', `"start "" /b "${file}" -n 60 127.0.0.1"`], { windowsVerbatimArguments: true, windowsHide: true, stdio: 'ignore' });
    await wait(500);
    assert.equal(await runner.stop(job.id), true);
    assert.deepEqual(await running, { result: 'stopped' });
    const theirs = (await watcher.processes([])).list.filter((p) => p.path === file).map((p) => p.pid);
    await watcher.end(theirs);
    await remove(elsewhere);
    assert.equal(theirs.length, 1, 'it was still at work');
  });

  test('a file that is gone was taken away by the antivirus', async () => {
    const job = setup('');
    job.file = path.join(job.dir, 'gone.exe');
    job.command = { file: job.file, args: [], hidden: false };
    assert.deepEqual(await runner.run(job), { result: 'failed', reason: 'removed' });
  });

  test('a file that is not a program', async () => {
    const job = setup('');
    job.file = path.join(job.dir, 'broken.exe');
    fs.writeFileSync(job.file, 'this is not a program');
    job.command = { file: job.file, args: [], hidden: false };
    assert.equal((await runner.run(job)).result, 'failed');
  });

  /**
   * A setup that is gone at once, on a PC where looking does not always work.
   * `look(n)` says who is there at the n-th look after that, or fails.
   */
  function afterItsEnd(look, timings = {}) {
    const job = setup("process.on('exit', () => require('fs').writeFileSync(dir + '/left', ''));");
    const stranger = { pid: 4, parent: 0, path: 'C:\\Windows\\System32\\smss.exe', started: 0 };
    const second = { pid: 8, parent: 6, path: path.join(job.dir, 'second.exe'), started: Date.now() };
    let looks = 0;
    const seeing = {
      windows: async () => [],
      installed: () => watcher.installed(),
      processes: async () => {
        const over = fs.existsSync(path.join(job.dir, 'left'));
        if (over) looks += 1;
        return { list: over && look(looks) ? [stranger, second] : [stranger], busy: new Map() };
      },
    };
    const run = new SetupRunner({ watcher: seeing, timings: { look: 20, ...timings }, command: ({ command }) => command }).run(job);
    return run.then((outcome) => ({ outcome, looks }));
  }
  const fail = () => { throw new Error('out of memory'); };

  test('a list that left somebody out does not end it', async () => {
    const { outcome, looks } = await afterItsEnd((n) => n > 1 && n < 5);
    assert.deepEqual([outcome, looks], [{ result: 'done' }, 6], 'over when two looks in a row say so');
  });

  test('looks that fail for a while do not end it either', async () => {
    const { outcome, looks } = await afterItsEnd((n) => (n <= 8 ? fail() : n < 12));
    assert.deepEqual([outcome, looks], [{ result: 'done' }, 13]);
  });

  test('when looking never works again, the exit code has to do', async () => {
    const from = Date.now();
    const { outcome } = await afterItsEnd(fail, { blind: 600 });
    assert.deepEqual(outcome, { result: 'done' });
    assert.ok(Date.now() - from >= 600);
  });

  /** The real watcher, but every setup shows one page with a "Next" button. */
  function withPage(onPress = () => {}) {
    const pressed = [];
    const page = { window: 1, title: 'Example Setup', text: 'Welcome', enabled: true, controls: [{ id: 7, type: 'button', name: '&Next >', enabled: true }] };
    const seeing = {
      processes: (pids) => watcher.processes(pids),
      installed: () => watcher.installed(),
      windows: async () => (pressed.length > 0 ? [] : [page]),
      step: async (step) => { pressed.push(step.name); onPress(); },
    };
    return { pressed, runner: new SetupRunner({ watcher: seeing, timings: { look: 100 }, command: (job) => job.command }) };
  }
  const untilPressed = "setInterval(() => { if (require('fs').existsSync(dir + '/pressed')) process.exit(0); }, 50); setTimeout(() => process.exit(9), 20000);";

  test('a window that opens by itself is gone through', async () => {
    const job = setup(untilPressed, { type: 'nsis' });
    const { pressed, runner: driver } = withPage(() => fs.writeFileSync(path.join(job.dir, 'pressed'), ''));
    const states = [];
    assert.deepEqual(await driver.run(job, (s) => states.push(s.state)), { result: 'done' });
    assert.deepEqual(pressed, ['&Next >']);
    assert.deepEqual(states, ['working']);
  });

  test('one that was opened for a person is left to that person', async () => {
    const { pressed, runner: driver } = withPage();
    const states = [];
    await driver.run(setup('setTimeout(() => {}, 1500)', { type: 'nsis', window: true }), (s) => states.push(s.state));
    assert.deepEqual(pressed, []);
    assert.deepEqual(states, ['open']);
  });

  test('a script that asks questions counts as open too', async () => {
    const states = [];
    const job = setup('', { type: 'script' });
    job.found.quiet = false;
    await runner.run(job, (s) => states.push(s.state));
    assert.deepEqual(states, ['open']);
  });

  test('rights are asked for by whoever called, not by surprise', async (t) => {
    if (watcher.admin) return t.skip('running as administrator');
    const job = setup('');
    job.command = { file: path.join(system, 'SystemPropertiesProtection.exe'), args: [], hidden: false };
    assert.deepEqual(await runner.run(job), { result: 'needs-admin' });
  });

  test('without the watcher, exit codes alone', async () => {
    const plain = new SetupRunner({ watcher: null, timings: { look: 100 }, command: (job) => job.command });
    assert.deepEqual(await plain.run(setup('process.exit(3010)')), { result: 'done', restart: true });
    const hanging = setup('setInterval(() => {}, 1000)');
    const running = plain.run(hanging);
    await wait(500);
    assert.equal(await plain.stop(hanging.id), true);
    assert.deepEqual(await running, { result: 'stopped' });
    plain.close();
  });

  const names = ["it's 100% (new) & odd !x! ^2", 'سجاد – تعريفات', 'a;b,c=d'];

  test('scripts run from folders with any name, with everything in one piece', async () => {
    const real = new SetupRunner({ watcher, timings: { look: 100 } });
    const outcomes = await Promise.all(names.map((name, i) => {
      const dir = path.join(root, name);
      fs.mkdirSync(dir);
      const file = path.join(dir, 'my setup.cmd');
      fs.writeFileSync(file, '@echo off\r\necho ok> "%~dp0proof.txt"\r\nexit /b 7\r\n');
      return real.run({ id: `odd${i}`, file, found: { type: 'script', quiet: true } });
    }));
    assert.deepEqual(outcomes, names.map(() => ({ result: 'done', code: 7 })));
    for (const name of names) assert.ok(fs.existsSync(path.join(root, name, 'proof.txt')), name);
  });

  test('and so do those that get a window to ask their questions in', async () => {
    // Without the window: `/b` gives them the hidden one there is already.
    const command = ({ file, found }) => {
      const { args, ...rest } = commandFor(file, found);
      return { ...rest, args: args.map((arg) => arg.replace('start "" /wait', 'start "" /b /wait')) };
    };
    const here = new SetupRunner({ watcher, timings: { look: 100 }, command });
    await Promise.all(names.map(async (name, i) => {
      const dir = path.join(root, `${name} asks`);
      fs.mkdirSync(dir);
      const scripts = [['script', 'my & menu.cmd', '@echo ok> "%~dp0proof"'], ['ps1', 'my & menu.ps1', "Set-Content -LiteralPath (Join-Path $PSScriptRoot 'proof') ok"]];
      for (const [type, file, text] of scripts) {
        fs.writeFileSync(path.join(dir, file), text);
        await here.run({ id: `asks-${i}-${type}`, file: path.join(dir, file), found: { type, quiet: false } });
        assert.ok(fs.existsSync(path.join(dir, 'proof')), `${file} in ${name}`);
        fs.rmSync(path.join(dir, 'proof'));
      }
    }));
  });

  test('a store package is found by any name, and no name is taken for a command', async () => {
    // Stands in for Windows' own, which adds a package for real. Like that one it
    // takes a path for a pattern, and says nothing when no file fits it.
    const added = "function Add-AppxPackage($Path) { Get-Item -Path $Path | ForEach-Object { [IO.File]::WriteAllText($_.FullName + '.added', '') } }";
    const command = ({ file, found }) => {
      const { args, ...rest } = commandFor(file, found);
      return { ...rest, args: [...args.slice(0, -1), `"${added}; ${args.at(-1).slice(1, -1)}"`] };
    };
    const here = new SetupRunner({ watcher, timings: { look: 100 }, command });
    const packages = ['App [x64].msix', 'it\u2019s new.msix', '\u2019; New-Item taken; \u2018.msix', 'a`b [1`].msix', "it's $(1) %OS% & ^x.msix", 'سجاد.msix'];
    const seen = await Promise.all(packages.map(async (name, i) => {
      const dir = path.join(root, `package ${i}`);
      fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir, name), '');
      const { result } = await here.run({ id: `package${i}`, file: path.join(dir, name), found: { type: 'appx', quiet: true } });
      return [result, ...fs.readdirSync(dir).sort()];
    }));
    assert.deepEqual(seen, packages.map((name) => ['done', name, `${name}.added`]));
  });

  test('a script\'s own exit code is told, not judged', async () => {
    assert.deepEqual(await runner.run(setup('process.exit(128)', { type: 'script' })), { result: 'done', code: 128 });
  });
});

/** Told a bare name, Windows looks in the current folder first. */
describe("a file with the name of one of Windows' own programs", onWindows, () => {
  const home = process.cwd();
  // Turns that off. Some have it set; the app cannot count on it.
  const SAFER = 'NoDefaultCurrentDirectoryInExePath';
  const safer = process.env[SAFER];
  let root;

  before(() => {
    root = ownFolder('sf-names-');
    delete process.env[SAFER];
    process.chdir(root);
  });
  after(async () => {
    process.chdir(home);
    if (safer !== undefined) process.env[SAFER] = safer;
    await remove(root);
  });

  test('is not what ends a setup', async () => {
    fs.copyFileSync(path.join(system, 'whoami.exe'), path.join(root, 'taskkill.exe'));
    const file = path.join(root, 'setup.cjs');
    fs.writeFileSync(file, "require('fs').writeFileSync(__dirname + '/pid', String(process.pid)); setInterval(() => {}, 1000);");
    const runner = new SetupRunner({ watcher: null, timings: { look: 100 }, command: () => ({ file: process.execPath, args: [`"${file}"`], hidden: true }) });

    const running = runner.run({ id: 1, file, found: { type: 'setup', quiet: true } });
    const pid = () => Number(fs.readFileSync(path.join(root, 'pid'), 'utf8'));
    for (let i = 0; i < 100 && !(fs.existsSync(path.join(root, 'pid')) && pid()); i += 1) await wait(50);
    await runner.stop(1);
    assert.deepEqual(await running, { result: 'stopped' });
    const left = isAlive(pid());
    if (left) process.kill(pid());
    assert.equal(left, false, 'still running');
  });
});

/**
 * Anybody whose name is longer than eight letters has a temp folder with a short
 * name in it, while a setup may well start its second half under the long one.
 */
describe('a temp folder Windows calls by its short name', onWindows, () => {
  const { TEMP, TMP } = process.env;
  let root;
  let temp; // C:\…\LONGUS~1\Temp
  let watcher;

  before(async () => {
    root = ownFolder('sf-short-');
    fs.mkdirSync(path.join(root, 'long user name', 'Temp'), { recursive: true });
    temp = shortName(path.join(root, 'long user name', 'Temp'));
    process.env.TEMP = temp;
    process.env.TMP = temp;
    watcher = new Watcher();
    await watcher.start();
  });
  after(async () => {
    Object.assign(process.env, { TEMP, TMP });
    watcher.stop();
    await remove(root);
  });

  test('programs are listed by their full names, however they were started', async (t) => {
    if (!temp.includes('~')) return t.skip('this drive has no short names');
    const long = worker(path.join(root, 'long user name'), 'a long program name.exe');
    const child = spawn(shortName(long), ['-n', '20', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
    await new Promise((resolve) => child.once('spawn', resolve));
    const { list } = await watcher.processes([]);
    const listed = list.find(({ pid }) => pid === child.pid)?.path;
    child.kill();
    assert.equal(listed?.toLowerCase(), long.toLowerCase());
  });

  for (const place of ['its own folder', 'the temp folder']) {
    test(`a setup that hands over to a program in ${place} is followed to its end`, async (t) => {
      if (!temp.includes('~')) return t.skip('this drive has no short names');
      const dir = path.join(temp, place === 'its own folder' ? 'own' : 'other');
      fs.mkdirSync(dir);
      const second = path.join(root, 'long user name', 'Temp', ...(place === 'its own folder' ? ['own'] : []));
      worker(second);
      const file = path.join(dir, 'setup.cjs');
      fs.writeFileSync(file, `require('child_process').spawn(${JSON.stringify(path.join(second, 'worker.exe'))}, ['-n', '4', '127.0.0.1'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();`);
      const runner = new SetupRunner({
        watcher,
        timings: { look: 150, leftover: 5000 },
        command: () => ({ file: process.execPath, args: [`"${file}"`], hidden: true }),
      });
      const from = Date.now();
      assert.deepEqual(await runner.run({ id: place, file, found: { type: 'setup', quiet: true } }), { result: 'done' });
      const took = Date.now() - from;
      assert.ok(took > 2500, `ended after ${took} ms, before the second half did`);
    });
  }
});
