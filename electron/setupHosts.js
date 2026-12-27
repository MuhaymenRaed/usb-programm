const { app, utilityProcess } = require('electron');
const path = require('path');

const { isElevated, startAs } = require('./services/setup/elevate');
const { SetupHost } = require('./services/setup/hostClient');
const { askForPipe } = require('./services/setup/pipe');

/**
 * The two processes setups run from (services/setup/host.js says why there are
 * any): one beside the app, and one with administrator rights that Windows starts
 * when somebody allows it. Neither is there until it is needed.
 */

/** Beside the app, with the rights the app has. */
function besideTheApp() {
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(path.join(__dirname, 'services', 'setup', 'hostProcess.js'), [], {
      serviceName: 'Sajad Tech setups',
      stdio: 'ignore',
    });
    child.once('spawn', () => resolve({
      send: (message) => child.postMessage(message),
      onMessage: (receive) => child.on('message', receive),
      onClose: (closed) => child.on('exit', closed),
      close: () => {}, // it leaves when it is told to
    }));
    child.once('exit', () => reject(Object.assign(new Error('It did not start.'), { code: 'NO_HELPER' })));
  });
}

/**
 * With administrator rights: this very program once more, as the helper. Running
 * from source, SF_HELPER_VERB=open starts it without the question, to try out
 * everything but the question.
 */
function withAdminRights() {
  const verb = (!app.isPackaged && process.env.SF_HELPER_VERB) || 'runas';
  const itself = app.isPackaged ? [] : [app.getAppPath()];
  return askForPipe({
    start: (address) => startAs({ verb, program: process.execPath, args: [...itself, `--setup-helper=${address}`] }),
  });
}

function createSetupHosts() {
  const hosts = {
    user: new SetupHost({ connect: besideTheApp }),
    admin: new SetupHost({ connect: withAdminRights }),
  };
  // Started as administrator, the app has nothing left to ask for.
  isElevated().then((elevated) => { if (elevated) hosts.admin = hosts.user; });
  return hosts;
}

module.exports = { createSetupHosts };
