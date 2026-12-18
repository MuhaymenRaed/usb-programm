/**
 * What every setup depends on to update the copy already installed, and to know
 * where its own updates come from.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { describe, test } = require('node:test');

const { parseRepo, updateFeed } = require('../scripts/update-feed.cjs');
const { notesFor } = require('../scripts/changelog.cjs');
const { INSTALL_GUID, APP_ID } = require('../electron/services/shellIdentity');

describe('the installed identity never moves', () => {
  const config = require('../electron-builder.config.js');

  test('appId, executable name, GUID and the settings folder', () => {
    assert.equal(config.appId, 'iq.sajjadtech.serviceflash');
    assert.equal(config.appId, APP_ID);
    assert.equal(config.executableName, 'Service Flash USB');
    assert.equal(config.nsis.guid, '5f24fa25-f919-5c35-a422-40fe9a3dd285');
    assert.equal(INSTALL_GUID, config.nsis.guid, 'the app recognises its install by this GUID');
    assert.equal(require('../package.json').name, 'service-flash-usb');
    assert.match(fs.readFileSync(path.join(__dirname, '../electron/main.js'), 'utf8'), /USER_DATA_DIR_NAME = "service-flash-usb"/);
  });

  test('per-user setup, with a choice of folder; settings are kept on uninstall', () => {
    assert.equal(config.nsis.perMachine, false);
    assert.equal(config.nsis.oneClick, false);
    assert.equal(config.nsis.allowToChangeInstallationDirectory, true);
    assert.equal(config.nsis.deleteAppDataOnUninstall, false);
  });

  test('update setups carry no spaces in their names (GitHub would change them)', () => {
    assert.doesNotMatch(config.nsis.artifactName, /\s/);
  });

  test('no token in the update address that ships inside the app', () => {
    assert.ok(config.publish === null || !('token' in config.publish));
    if (config.publish) assert.equal(config.publish.provider, 'github');
  });
});

describe('where updates come from', () => {
  test('GitHub addresses in every usual form', () => {
    for (const form of [
      'https://github.com/someone/some-app',
      'https://github.com/someone/some-app.git',
      'git+https://github.com/someone/some-app.git',
      'git@github.com:someone/some-app.git',
      'ssh://git@github.com/someone/some-app.git',
      'github:someone/some-app',
      'someone/some-app',
      { type: 'git', url: 'https://github.com/someone/some-app.git' },
    ]) {
      assert.equal(parseRepo(form), 'someone/some-app', JSON.stringify(form));
    }
    for (const wrong of ['', null, 'https://gitlab.com/someone/app', 'some app/x', '../x', 'a/b/c']) {
      assert.equal(parseRepo(wrong), null, JSON.stringify(wrong));
    }
  });

  test('the workflow\'s choice first, then package.json, never anything invented', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-feed-'));
    try {
      fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"x"}');
      assert.equal(updateFeed({ projectDir: dir, env: {} }), null);

      fs.writeFileSync(path.join(dir, 'package.json'), '{"repository":"github:pkg/from-package"}');
      assert.deepEqual(updateFeed({ projectDir: dir, env: {} }), { owner: 'pkg', repo: 'from-package', source: 'package.json' });

      assert.deepEqual(
        updateFeed({ projectDir: dir, env: { SF_RELEASES_REPO: 'ci/releases' } }),
        { owner: 'ci', repo: 'releases', source: 'SF_RELEASES_REPO' },
      );
      assert.throws(() => updateFeed({ projectDir: dir, env: { SF_RELEASES_REPO: 'not a repo' } }));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('release notes', () => {
  test('one version\'s section of the changelog, and only that', () => {
    const file = path.join(os.tmpdir(), `changelog-${process.pid}.md`);
    fs.writeFileSync(file, '# Changes\n\n## 2.4.0\n\n### English\n- New\n\n## 2.3.0\n\n- Old\n');
    try {
      assert.equal(notesFor('2.4.0', file), '### English\n- New');
      assert.equal(notesFor('2.3.0', file), '- Old');
      assert.equal(notesFor('2.3', file), null);
      assert.equal(notesFor('9.9.9', file), null);
    } finally {
      fs.rmSync(file);
    }
  });

  test('this version has notes in both languages', () => {
    const notes = notesFor(require('../package.json').version);
    assert.ok(notes, 'CHANGELOG.md has a section for the version in package.json');
    assert.match(notes, /### English/);
    assert.match(notes, /### العربية/);
  });
});
