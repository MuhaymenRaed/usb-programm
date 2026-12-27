const os = require('os');
const path = require('path');

/**
 * The logs in %APPDATA%\service-flash-usb\logs, for when something did not work
 * on a PC nobody can look at:
 *
 *   updates.log   every look for a new version, what was found, and errors
 *   installs.log  every program installed directly, and how it ended
 *
 * Kept small — at half a megabyte `updates.log` becomes `updates.old.log`,
 * replacing the one before it — and free of anything personal: the Windows account
 * name, which is part of every path on the PC, is written as %USERPROFILE%.
 */
const MAX_SIZE = 512 * 1024;

function createLog(dir, name) {
  // The /node entry: files only. The default one also opens a channel to the
  // page, which has no business in this log.
  const log = require('electron-log/node').create({ logId: name });

  const { file, console: terminal } = log.transports;
  file.resolvePathFn = () => path.join(dir, `${name}.log`);
  file.maxSize = MAX_SIZE;
  file.level = 'info';
  file.format = '[{y}-{m}-{d} {h}:{i}:{s}] [{level}] {text}';
  terminal.level = 'warn';
  terminal.format = `[${name}] {text}`;

  const home = os.homedir();
  const forms = [home, home.replace(/\\/g, '/'), encodeURI(home.replace(/\\/g, '/'))];
  const hide = (value) => {
    const text = value instanceof Error ? value.stack || value.message : value;
    if (typeof text !== 'string') return text;
    return forms.reduce((out, form) => out.split(form).join('%USERPROFILE%'), text);
  };
  log.hooks.push((message) => ({ ...message, data: message.data.map(hide) }));

  return log;
}

module.exports = { createLog };
