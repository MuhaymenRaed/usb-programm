/**
 * The processes setups are run from, and the line to them. Real processes and a
 * real named pipe; the one thing left out is the question Windows asks before it
 * gives administrator rights. Windows only.
 */
const assert = require('node:assert/strict');
const { fork, spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { after, before, describe, test } = require('node:test');

require('./support/own-temp.cjs');

const { SetupHost } = require('../electron/services/setup/hostClient');
const { askForPipe, joinPipe } = require('../electron/services/setup/pipe');
const { startAs, readStart, isElevated } = require('../electron/services/setup/elevate');
const { Watcher } = require('../electron/services/setup/watcher');

const onWindows = { skip: process.platform !== 'win32' };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const support = (name) => path.join(__dirname, 'support', name);
const system = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const until = async (check, ms = 20000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(50)) if (check()) return true;
  return false;
};

/** A line to a host in a process of its own, as the app has one. */
function connectChild(seen = {}) {
  return async () => {
    const child = fork(support('host-child.cjs'), { stdio: 'ignore' });
    seen.child = child;
    return {
      send: (message) => child.connected && child.send(message),
      onMessage: (receive) => child.on('message', receive),
      onClose: (closed) => child.on('exit', closed),
      close: () => child.connected && child.disconnect(),
    };
  };
}

describe('setups run in a process of their own', { ...onWindows, concurrency: 4 }, () => {
  let root;
  let count = 0;
  before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-host-')); });
  // Setups outlive the process they were started from, so some are still at it.
  after(() => until(() => {
    try {
      fs.rmSync(root, { recursive: true, force: true });
      return true;
    } catch {
      return false;
    }
  }));

  /** Command scripts: the simplest thing Windows can run from any folder. */
  function setup(lines) {
    const dir = path.join(root, `some folder ${(count += 1)}`);
    fs.mkdirSync(dir);
    const file = path.join(dir, 'my setup.cmd');
    fs.writeFileSync(file, `@echo off\r\n${lines.join('\r\n')}\r\n`);
    return { id: `h${count}`, file, found: { type: 'script', quiet: true, rights: 'admin' } };
  }

  test('says who it is before anything is run', async () => {
    const host = new SetupHost({ connect: connectChild() });
    const who = await host.start();
    assert.equal(typeof who.admin, 'boolean');
    assert.match(who.user, /^S-1-5-/);
    host.close();
  });

  test('reports what happens and how it ended', async () => {
    const host = new SetupHost({ connect: connectChild() });
    const states = [];
    const [first, second] = await Promise.all([
      host.run(setup(['exit /b 0']), (state) => states.push(state.state)),
      host.run(setup(['exit /b 5'])),
    ]);
    assert.deepEqual(first, { result: 'done' });
    assert.deepEqual(second, { result: 'done', code: 5 });
    assert.deepEqual(states, ['working']);
    host.close();
  });

  test('a file that cannot be started is an answer, not a crash', async () => {
    const host = new SetupHost({ connect: connectChild() });
    const job = { id: 'gone', file: path.join(root, 'gone', 'gone.exe'), found: { type: 'nsis', quiet: true, rights: 'user' } };
    assert.deepEqual(await host.run(job), { result: 'failed', reason: 'removed' });
    host.close();
  });

  test('stops one on request', async () => {
    const host = new SetupHost({ connect: connectChild() });
    const job = setup([`"${path.join(system, 'PING.EXE')}" -n 60 127.0.0.1 >nul`]);
    const running = host.run(job);
    await host.start();
    await wait(800);
    assert.equal(await host.stop(job.id), true);
    assert.deepEqual(await running, { result: 'stopped' });
    assert.equal(await host.stop('nobody'), false);
    host.close();
  });

  test('ended from outside: what it was running is lost, and the next one gets a new process', async () => {
    const seen = {};
    const host = new SetupHost({ connect: connectChild(seen) });
    const running = host.run(setup([`"${path.join(system, 'PING.EXE')}" -n 4 127.0.0.1 >nul`]));
    await host.start();
    await wait(500);
    const { pid } = seen.child;
    process.kill(pid);
    assert.deepEqual(await running, { result: 'failed', reason: 'lost' });
    assert.deepEqual(await host.run(setup(['exit /b 0'])), { result: 'done' });
    assert.notEqual(seen.child.pid, pid);
    host.close();
  });

  test('closing it leaves nothing of ours running, and does not end a setup half-way', async () => {
    const seen = {};
    const host = new SetupHost({ connect: connectChild(seen) });
    const proof = path.join(root, 'finished.txt');
    host.run(setup([`"${path.join(system, 'PING.EXE')}" -n 3 127.0.0.1 >nul`, `echo ok> "${proof}"`]));
    await host.start();
    await wait(600);
    await host.close();
    assert.equal(isAlive(seen.child.pid), false, 'the process is gone, and closing waited for that');
    assert.ok(await until(() => fs.existsSync(proof)), 'the setup went on to its end');
    await host.close(); // nothing left to close
  });

  test('one that arrives when nobody wants it any more is sent away', async () => {
    const seen = {};
    let come;
    const connect = connectChild(seen);
    const host = new SetupHost({ connect: async () => { await new Promise((resolve) => { come = resolve; }); return connect(); } });
    const started = host.start();
    await wait(20);
    host.close();
    come();
    await started;
    assert.ok(await until(() => !isAlive(seen.child.pid)), 'the process is gone');
    assert.equal(host.who, null);
  });

  test('closing does not wait forever for one that does not go', async () => {
    const port = { send() {}, onMessage(receive) { receive({ ready: { admin: false } }); }, onClose() {}, close() {} };
    const host = new SetupHost({ connect: async () => port, patience: 50 });
    await host.start();
    const from = Date.now();
    await host.close();
    assert.ok(Date.now() - from < 1000);
  });

  test('one that cannot be reached says why, every time', async () => {
    let asked = 0;
    const host = new SetupHost({
      connect: async () => { asked += 1; throw Object.assign(new Error('no'), { code: 'DECLINED' }); },
    });
    await assert.rejects(host.start(), { code: 'DECLINED' });
    assert.deepEqual(await host.run(setup(['exit /b 0'])), { result: 'declined' });
    assert.equal(asked, 2, 'asked again for the second one: whoever calls decides whether to');
  });
});

describe('the line to the helper with administrator rights', { ...onWindows, concurrency: 4 }, () => {
  const startHelper = (name) => { spawn(process.execPath, [support('helper-child.cjs'), name], { stdio: 'ignore', windowsHide: true }); };

  test('the helper joins, runs a setup and leaves when it is closed', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-pipe-'));
    const file = path.join(dir, 'setup.cmd');
    fs.writeFileSync(file, '@exit /b 0');
    const host = new SetupHost({ connect: () => askForPipe({ start: async (name) => startHelper(name) }) });
    assert.match((await host.start()).user, /^S-1-5-/);
    assert.deepEqual(await host.run({ id: 'x', file, found: { type: 'script', quiet: true } }), { result: 'done' });
    host.close();
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });

  test('somebody who says no is believed', async () => {
    const start = async () => { throw Object.assign(new Error('declined'), { code: 'DECLINED' }); };
    await assert.rejects(askForPipe({ start }), { code: 'DECLINED' });
  });

  test('a helper that never comes is not waited for forever', async () => {
    const from = Date.now();
    await assert.rejects(askForPipe({ start: async () => {}, patience: 400 }), { code: 'NO_HELPER' });
    assert.ok(Date.now() - from < 3000);
  });

  test('a stranger on the line is sent away, and the helper still gets through', async () => {
    let strangerLeft = false;
    const start = async (name) => {
      const [pipe] = name.split('.');
      const stranger = net.connect(`\\\\.\\pipe\\${pipe}`);
      stranger.on('error', () => {});
      stranger.on('close', () => { strangerLeft = true; });
      stranger.write('{"key":"guess"}\n');
      await wait(300);
      startHelper(name);
    };
    const port = await askForPipe({ start });
    assert.ok(strangerLeft);
    port.close();
  });

  test('long and unusual text arrives whole, in both directions', async () => {
    let far;
    const near = await askForPipe({ start: async (name) => { joinPipe(name).then((port) => { far = port; }); } });
    const text = `${'سجاد تيك — "quotes" \\ and\nlines '.repeat(20000)}`;
    const arrived = (port) => new Promise((resolve) => port.onMessage(resolve));
    const atFar = arrived(far);
    const atNear = arrived(near);
    near.send({ text });
    far.send({ text });
    assert.deepEqual([await atFar, await atNear], [{ text }, { text }]);
    near.close();
  });
});

describe('asking Windows to start the helper', onWindows, () => {
  test('starts a program with its arguments', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf start-'));
    const proof = path.join(dir, 'proof.txt');
    const script = path.join(dir, 'write.cjs');
    fs.writeFileSync(script, "require('fs').writeFileSync(process.argv[2], process.argv[3])");
    // The same way, only without asking for more rights.
    await startAs({ verb: 'open', program: process.execPath, args: [script, proof, '--setup-helper=abc.def'] });
    assert.ok(await until(() => fs.existsSync(proof) && fs.readFileSync(proof, 'utf8') !== ''));
    assert.equal(fs.readFileSync(proof, 'utf8'), '--setup-helper=abc.def');
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });

  test('a program that is not there', async () => {
    await assert.rejects(startAs({ verb: 'open', program: 'C:\\no such\\program.exe', args: [] }), { code: 'NO_HELPER' });
  });

  test('it is known whether the app has the rights already', async () => {
    const watcher = new Watcher();
    const [mine] = await Promise.all([isElevated(), watcher.start()]);
    assert.equal(mine, watcher.admin);
    watcher.stop();
  });

  test('"No" is Windows error 1223', () => {
    assert.equal(readStart(0), null);
    assert.equal(readStart(1223), 'DECLINED');
    assert.equal(readStart(2), 'NO_HELPER');
    assert.equal(readStart(null), 'NO_HELPER');
  });
});
