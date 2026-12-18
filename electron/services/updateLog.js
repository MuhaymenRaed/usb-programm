const os = require('os');
const path = require('path');

/**
 * The log of everything the updater does: every look, the versions it found,
 * downloads, installs and errors. It is what to ask for when a PC does not
 * update: %APPDATA%\service-flash-usb\logs\updates.log
 *
 * Kept small — at half a megabyte the file becomes updates.old.log, replacing the
 * one before it — and free of anything personal: the Windows account name, which
 * is part of every path on the PC, is written as %USERPROFILE%.
 */
const MAX_SIZE = 512 * 1024;

function createUpdateLog(dir) {
  // The /node entry: files only. The default one also opens a channel to the
  // page, which has no business in this log.
  const log = require('electron-log/node').create({ logId: 'updates' });

  const { file, console: terminal } = log.transports;
  file.resolvePathFn = () => path.join(dir, 'updates.log');
  file.maxSize = MAX_SIZE;
  file.level = 'info';
  file.format = '[{y}-{m}-{d} {h}:{i}:{s}] [{level}] {text}';
  terminal.level = 'warn';
  terminal.format = '[updates] {text}';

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

module.exports = { createUpdateLog };
