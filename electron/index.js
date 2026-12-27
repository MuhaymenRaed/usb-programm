/**
 * Where the program starts. The same .exe is two things: the app, and — when the
 * app has Windows start it a second time with administrator rights — the helper
 * without a window that setups run from (setupHelper.js).
 */
const FLAG = '--setup-helper=';
const address = process.argv.find((arg) => arg.startsWith(FLAG))?.slice(FLAG.length);

if (address) require('./setupHelper').startHelper(address);
else require('./main');
