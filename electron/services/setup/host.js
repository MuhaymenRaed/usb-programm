const { isElevated } = require('./elevate');
const { SetupRunner } = require('./runner');
const { Watcher } = require('./watcher');

/**
 * The process setups are run from.
 * ─────────────────────────────────────────────────────────────────────────────
 * Never the app itself. Windows starts a program only after the antivirus has
 * read it, which takes seconds for a big setup, and whoever starts it stands
 * still meanwhile — that must not be the process that moves the app's window.
 * And most setups need administrator rights, which the app does not have.
 *
 * So the same small host runs twice: beside the app with the rights the app has
 * (hostProcess.js), and, once Windows has allowed it, as the helper with
 * administrator rights (../../setupHelper.js). hostClient.js is the other end.
 *
 *   in    { op: 'run', job } · { op: 'show'|'stop', id, ask } · { op: 'close' }
 *   out   { ready: { admin, user, watching } } · { id, state } · { id, outcome }
 *         { ask, value }
 *
 * When the line closes, whether the app was closed or crashed, the host leaves.
 * A setup it had running is not ended with it: that would leave a program half
 * installed.
 */
async function serveSetups(port, { timings, exit = () => process.exit(0) } = {}) {
  const watcher = new Watcher();
  const early = [];
  let runner = null;

  const leave = () => {
    watcher.stop();
    exit();
  };
  const receive = async (message) => {
    if (message.op === 'run') {
      const { job } = message;
      const outcome = await runner.run(job, (state) => port.send({ id: job.id, state }))
        .catch((error) => ({ result: 'failed', reason: 'cannot-start', detail: error.message }));
      port.send({ id: job.id, outcome });
    } else if (message.op === 'show' || message.op === 'stop') {
      const value = await runner[message.op](message.id).catch(() => false);
      port.send({ ask: message.ask, value });
    } else if (message.op === 'close') {
      leave();
    }
  };

  port.onMessage((message) => (runner ? receive(message) : early.push(message)));
  port.onClose(leave);

  const watching = await watcher.start().then(() => true, () => false);
  runner = new SetupRunner({ watcher: watching ? watcher : null, timings });
  port.send({ ready: { admin: watching ? watcher.admin : await isElevated(), user: watcher.user, watching } });
  early.splice(0).forEach(receive);
}

module.exports = { serveSetups };
