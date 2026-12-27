/** What the elevated helper does once Windows has let it start: join the pipe. */
const { joinPipe } = require('../../electron/services/setup/pipe');
const { serveSetups } = require('../../electron/services/setup/host');

joinPipe(process.argv[2]).then(
  (port) => serveSetups(port, { timings: { look: 150 }, exit: () => process.exit(0) }),
  () => process.exit(3),
);
