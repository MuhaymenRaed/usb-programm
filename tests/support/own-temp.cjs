/**
 * A temp folder for the test file that loads this, and for what it starts.
 *
 * What works in the temp folder may be part of a setup, so setups are followed
 * there. In the real one that would be the programs of the test files running at
 * the same time, and whatever else this PC is doing. Load it before anything
 * that asks for the temp folder.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after } = require('node:test');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-tests-'));
process.env.TEMP = dir;
process.env.TMP = dir;

after(() => fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
