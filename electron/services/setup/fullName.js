const fs = require('fs');

/**
 * Windows knows long names by a short one as well: C:\Users\Administrator is
 * also C:\Users\ADMINI~1. Anybody whose name is longer than eight letters gets
 * their temp folder that way, and a program is listed under whichever name it
 * was started by. Written out, the two can be compared.
 */
function fullName(file) {
  if (!file?.includes('~')) return file;
  try {
    return fs.realpathSync.native(file);
  } catch {
    return file; // gone, or not ours to look at
  }
}

module.exports = { fullName };
