/**
 * The process beside the app that setups run from when they need no more rights
 * than the app has. Started by setupHosts.js; everything it does is in host.js.
 */
const { serveSetups } = require('./host');

serveSetups({
  send: (message) => process.parentPort.postMessage(message),
  onMessage: (receive) => process.parentPort.on('message', ({ data }) => receive(data)),
  onClose: () => {}, // Electron ends this process together with the app
});
