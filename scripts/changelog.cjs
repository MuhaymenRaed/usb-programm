/**
 * The notes of one version, out of CHANGELOG.md.
 *
 * A version is a "## 2.3.1" heading; everything up to the next one belongs to
 * it. Inside, "### English" and "### العربية" sections are shown to each
 * language in the app ("What's new"); the GitHub release shows both.
 */
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'CHANGELOG.md');

function notesFor(version, file = FILE) {
  let log;
  try {
    log = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  } catch {
    return null;
  }
  const escaped = version.replace(/\./g, '\\.');
  const start = log.search(new RegExp(`^## \\[?v?${escaped}\\]?(?=\\s|$)`, 'm'));
  if (start < 0) return null;
  const body = log.slice(start).split('\n').slice(1).join('\n');
  const end = body.search(/^## /m);
  return (end < 0 ? body : body.slice(0, end)).trim() || null;
}

module.exports = { notesFor };
