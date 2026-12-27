const { app } = require('electron');
const path = require('path');

const { serveSetups } = require('./services/setup/host');
const { joinPipe } = require('./services/setup/pipe');

/**
 * The helper with administrator rights.
 *
 * Started once per list of programs, so that Windows asks once and not for every
 * setup. It has no window, reads no settings and decides nothing: it joins the
 * app's pipe, runs the setups it is given, and leaves when the pipe closes.
 */
function startHelper(address) {
  const leave = () => app.exit(0);
  // Electron would put a window with the error on the screen, from a program
  // nobody knows is there. The app notices that the line went dead, and says so.
  process.on('uncaughtException', leave);
  process.on('unhandledRejection', leave);

  // Chromium insists on a profile folder. Not the app's own: that one is in use,
  // and by somebody with fewer rights.
  app.setPath('userData', path.join(app.getPath('temp'), 'sajad-tech-helper'));
  app.disableHardwareAcceleration();

  joinPipe(address).then((port) => serveSetups(port, { exit: leave })).catch(leave);
}

module.exports = { startHelper };
