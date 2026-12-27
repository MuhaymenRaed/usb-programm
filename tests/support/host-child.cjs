/** The process that runs setups, on the other end of `child_process.fork`. */
const { serveSetups } = require('../../electron/services/setup/host');

serveSetups({
  send: (message) => process.send(message),
  onMessage: (receive) => process.on('message', receive),
  onClose: (closed) => process.on('disconnect', closed),
}, { timings: { look: 150 }, exit: () => process.exit(0) });
