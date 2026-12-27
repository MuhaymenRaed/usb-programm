/**
 * The library on disk: which programs install directly from the app, how the
 * list is split into programs and folders, and what a setup is handed.
 * Everything happens in a library of its own in the temp folder.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, beforeEach, describe, test } = require('node:test');

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-library-'));
const LIBRARY = path.join(ROOT, 'software');
process.env.SF_LIBRARY_DIR = LIBRARY; // before anything resolves it

const { scanCatalog, getOfflineApp } = require('../electron/services/offlineCatalog');
const library = require('../electron/services/library');
const { CancellationToken } = require('../electron/services/cancellationToken');
const { programFile } = require('./support/program-file.cjs');

const SHELF = '02 - Browsers';
const at = (...parts) => path.join(LIBRARY, ...parts);

function put(relative, content = 'x') {
  const file = at(relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const plain = typeof content === 'string' || Buffer.isBuffer(content);
  fs.writeFileSync(file, plain ? content : JSON.stringify(content));
  return file;
}
const json = (relative) => JSON.parse(fs.readFileSync(at(relative), 'utf8'));
const scan = () => scanCatalog({ force: true });
const find = (name) => scan().allCategories.flatMap((c) => c.apps).find((a) => a.name === name);

beforeEach(() => {
  fs.rmSync(LIBRARY, { recursive: true, force: true });
  put(`${SHELF}/_category.json`, { id: 'browsers', name: 'Browsers', nameAr: 'المتصفحات' });
});
after(() => fs.rmSync(ROOT, { recursive: true, force: true }));

describe('which programs install directly', () => {
  test('nothing does until the admin says so', () => {
    put(`${SHELF}/Chrome.exe`);
    put(`${SHELF}/Tools/Setup.exe`);
    for (const name of ['Chrome', 'Tools']) {
      const app = find(name);
      assert.equal(app.directInstall, false, name);
      assert.equal(app.canInstall, true, name);
    }
  });

  test('a program in a folder says it in its _app.json', () => {
    put(`${SHELF}/Tools/Setup.exe`);
    put(`${SHELF}/Tools/_app.json`, { directInstall: true });
    assert.equal(find('Tools').directInstall, true);
    put(`${SHELF}/Tools/_app.json`, { directInstall: 'yes' });
    assert.equal(find('Tools').directInstall, false, 'only a real true counts');
  });

  test('a single file is named in its category, however it is spelled', () => {
    put(`${SHELF}/Google Chrome.exe`);
    put(`${SHELF}/Firefox.exe`);
    put(`${SHELF}/_category.json`, { id: 'browsers', name: 'Browsers', directInstall: ['GOOGLE CHROME.EXE'] });
    assert.equal(find('Google Chrome').directInstall, true);
    assert.equal(find('Firefox').directInstall, false);
  });

  test('a file next to the categories is named in _library.json', () => {
    put('Loose.exe');
    put('_library.json', { version: 1, directInstall: ['Loose.exe'] });
    assert.equal(find('Loose').directInstall, true);
  });

  test('what Windows cannot start is never installed, whatever the file says', () => {
    put(`${SHELF}/Pack.rar`);
    put(`${SHELF}/Papers/manual.pdf`);
    put(`${SHELF}/Papers/_app.json`, { directInstall: true });
    put(`${SHELF}/_category.json`, { id: 'browsers', name: 'Browsers', directInstall: ['Pack.rar'] });
    for (const name of ['Pack', 'Papers']) {
      assert.equal(find(name).canInstall, false, name);
      assert.equal(find(name).directInstall, false, name);
    }
  });
});

describe('programs on one side, folders and archives on the other', () => {
  const group = (name) => find(name).group;

  test('a file that installs or runs is a program, an archive is not', () => {
    put(`${SHELF}/Chrome.exe`);
    put(`${SHELF}/Player.msi`);
    put(`${SHELF}/Tweaks.reg`);
    put(`${SHELF}/Pack.rar`);
    put(`${SHELF}/Windows.iso`);
    put(`${SHELF}/Serial.txt`);
    assert.deepEqual(
      ['Chrome', 'Player', 'Tweaks', 'Pack', 'Windows', 'Serial'].map(group),
      ['program', 'program', 'program', 'files', 'files', 'files'],
    );
  });

  test('a single file stays what it is inside the folder the app gave it', () => {
    put(`${SHELF}/Chrome/ChromeStandalone.exe`);
    put(`${SHELF}/Chrome/icon.png`);
    put(`${SHELF}/Chrome/_app.json`, { managed: true, icon: 'icon.png', run: 'ChromeStandalone.exe' });
    put(`${SHELF}/Pack/pack.zip`);
    put(`${SHELF}/Pack/_app.json`, { managed: true, run: 'pack.zip' });
    put(`${SHELF}/By hand/Anything.exe`);
    put(`${SHELF}/By hand/info.txt`, 'about it');
    assert.deepEqual(['Chrome', 'Pack', 'By hand'].map(group), ['program', 'files', 'program']);
  });

  test('a folder is a folder, unless a setup lies right on top of it', () => {
    put(`${SHELF}/Office/setup.exe`);
    put(`${SHELF}/Office/data/office.cab`);
    put(`${SHELF}/Driver Booster/Driver Booster Portable/App/DriverBooster/DriverBooster.exe`);
    put(`${SHELF}/Driver Booster/_app.json`, { managed: true });
    put(`${SHELF}/Wrapped/Wrapped 2024/Install.exe`);
    put(`${SHELF}/Wrapped/Wrapped 2024/files/data.bin`);
    put(`${SHELF}/Wrapped/_app.json`, { managed: true });
    put(`${SHELF}/Portable/tool.exe`);
    put(`${SHELF}/Portable/tool.dll`);
    assert.deepEqual(['Office', 'Driver Booster', 'Wrapped', 'Portable'].map(group), ['program', 'files', 'program', 'files']);
  });

  test('whatever installs directly is a program', () => {
    put(`${SHELF}/Portable/tool.exe`);
    put(`${SHELF}/Portable/tool.dll`);
    put(`${SHELF}/Portable/_app.json`, { directInstall: true });
    assert.equal(group('Portable'), 'program');
  });
});

describe('the admin changing it later', () => {
  const id = (name) => find(name).id;

  test('for a program in a folder, keeping everything else that is written there', () => {
    put(`${SHELF}/Tools/Setup.exe`);
    put(`${SHELF}/Tools/_app.json`, { name: 'Tools', nameAr: 'أدوات', silentArgs: ['/S'], own: 1 });
    assert.deepEqual(library.setDirectInstall([id('Tools')], true), { ok: true, changed: 1, failed: [] });
    assert.equal(find('Tools').directInstall, true);
    assert.deepEqual(json(`${SHELF}/Tools/_app.json`), { name: 'Tools', nameAr: 'أدوات', silentArgs: ['/S'], own: 1, directInstall: true });

    library.setDirectInstall([id('Tools')], false);
    assert.equal(find('Tools').directInstall, false);
    assert.deepEqual(json(`${SHELF}/Tools/_app.json`), { name: 'Tools', nameAr: 'أدوات', silentArgs: ['/S'], own: 1, directInstall: false });
  });

  test('for a folder that was copied in without any details', () => {
    put(`${SHELF}/Tools/Setup.exe`);
    library.setDirectInstall([id('Tools')], true);
    assert.equal(find('Tools').directInstall, true);
    assert.deepEqual(json(`${SHELF}/Tools/_app.json`), { directInstall: true });
  });

  test('for single files, in their category and next to the categories', () => {
    put(`${SHELF}/Chrome.exe`);
    put(`${SHELF}/Firefox.exe`);
    put('Loose.exe');
    put('_library.json', { version: 1 });
    const result = library.setDirectInstall([id('Chrome'), id('Firefox'), id('Loose')], true);
    assert.deepEqual(result, { ok: true, changed: 3, failed: [] });
    assert.deepEqual(json(`${SHELF}/_category.json`), {
      id: 'browsers', name: 'Browsers', nameAr: 'المتصفحات', directInstall: ['Chrome.exe', 'Firefox.exe'],
    });
    assert.deepEqual(json('_library.json'), { version: 1, directInstall: ['Loose.exe'] });

    library.setDirectInstall([id('Chrome')], false);
    assert.deepEqual(json(`${SHELF}/_category.json`).directInstall, ['Firefox.exe']);
    assert.equal(find('Chrome').directInstall, false);
    assert.equal(find('Firefox').directInstall, true);
  });

  test('files that are gone are dropped from the list on the way', () => {
    put(`${SHELF}/Chrome.exe`);
    put(`${SHELF}/_category.json`, { id: 'browsers', name: 'Browsers', directInstall: ['Deleted.exe'] });
    library.setDirectInstall([id('Chrome')], true);
    assert.deepEqual(json(`${SHELF}/_category.json`).directInstall, ['Chrome.exe']);
  });

  test('details that cannot be read are left alone and reported', () => {
    put(`${SHELF}/Tools/Setup.exe`);
    put(`${SHELF}/Tools/_app.json`, '{ "name": "Tools", oops');
    const result = library.setDirectInstall([id('Tools')], true);
    assert.equal(result.ok, false);
    assert.deepEqual(result.failed, [{ name: 'Tools', reason: 'unreadable' }]);
    assert.equal(fs.readFileSync(at(`${SHELF}/Tools/_app.json`), 'utf8'), '{ "name": "Tools", oops');
  });

  test('not for an archive, nor for something that is gone', () => {
    put(`${SHELF}/Pack.rar`);
    const result = library.setDirectInstall([id('Pack'), 'sw:browsers/nothing'], true);
    assert.deepEqual(result, {
      ok: false,
      changed: 0,
      failed: [{ name: 'Pack', reason: 'not-a-program' }, { name: 'sw:browsers/nothing', reason: 'gone' }],
    });
  });
});

describe('who would install a program that is in the library already', () => {
  const quiet = programFile({ manifest: { name: 'JR.Inno.Setup' } });
  const plain = programFile({ version: { ProductName: 'Some Tool' } });
  const by = (name) => library.whoInstallsApp(find(name).id);

  test('its setup, this app or a person', async () => {
    put(`${SHELF}/Chrome.exe`, quiet);
    put(`${SHELF}/Printer/Printer Setup.exe`, programFile());
    put(`${SHELF}/Rufus.exe`, plain);
    assert.deepEqual([await by('Chrome'), await by('Printer'), await by('Rufus')], ['itself', 'app', 'person']);
  });

  test('its setup, when the admin wrote down how', async () => {
    put(`${SHELF}/Tool/Tool.exe`, plain);
    put(`${SHELF}/Tool/_app.json`, { silentArgs: ['/quiet'] });
    assert.equal(await by('Tool'), 'itself');
  });

  test('nobody, for an archive or for something that is gone', async () => {
    put(`${SHELF}/Pack.rar`);
    assert.equal(await by('Pack'), null);
    assert.equal(await library.whoInstallsApp('sw:browsers/nothing'), null);
  });
});

describe('looking at what is about to be added', () => {
  const desk = (name, content = 'x') => {
    const file = path.join(ROOT, 'inspect', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return file;
  };
  const quiet = programFile({ manifest: { name: 'JR.Inno.Setup' } });
  const plain = programFile({ version: { ProductName: 'Some Tool' } });
  const by = async (...paths) => (await library.inspect(paths)).map((item) => item.by);

  test('its name, size and version', async () => {
    const file = desk('Rufus-4.5 Setup.exe', quiet);
    const [item] = await library.inspect([file]);
    assert.deepEqual(item, {
      path: file, name: 'Rufus-4.5 Setup.exe', directory: false, size: quiet.length, suggestedName: 'Rufus', suggestedVersion: '4.5', ext: '.exe', by: 'itself',
    });
  });

  test('who would install it, if it were installed directly', async () => {
    assert.deepEqual(await by(
      desk('quiet.exe', quiet),
      desk('Some Setup.exe', programFile()),
      desk('tool.exe', plain),
      desk('fix.cmd', '@echo off'),
      desk('menu.cmd', 'set /p choice=Which?'),
    ), ['itself', 'app', 'person', 'itself', 'person']);
  });

  test('nobody can install an archive, a document or a folder of them', async () => {
    desk('photos/one.jpg');
    assert.deepEqual(await by(desk('drivers.rar'), desk('keys.txt'), path.join(ROOT, 'inspect', 'photos')), [null, null, null]);
  });

  test('for a folder, the program in it that would be run', async () => {
    desk('Office/Setup.exe', quiet);
    desk('Office/data/helper.exe', plain);
    assert.deepEqual(await by(path.join(ROOT, 'inspect', 'Office')), ['itself']);
  });

  test('what is gone in the meantime is left out, and so is nonsense', async () => {
    assert.deepEqual(await library.inspect([path.join(ROOT, 'gone.exe'), 5, null]), []);
    assert.deepEqual(await library.inspect('C:\\Windows'), []);
    assert.deepEqual(await library.inspect(), []);
  });
});

describe('adding a program', () => {
  const source = (name, content = 'x') => {
    const file = path.join(ROOT, 'desk', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return file;
  };

  test('downloaded unless the option is on', async () => {
    await library.addApp({ sources: [source('one.exe')], name: 'One', categories: ['browsers'] });
    await library.addApp({ sources: [source('two.exe')], name: 'Two', categories: ['browsers'], directInstall: true });
    assert.equal(find('One').directInstall, false);
    assert.equal(find('Two').directInstall, true);
  });

  test('several at once: the option is each one\'s own', async () => {
    await library.addApps({
      items: [
        { sources: [source('a.exe')], name: 'Alpha', directInstall: true },
        { sources: [source('b.exe')], name: 'Beta', directInstall: false },
        { sources: [source('c.rar')], name: 'Gamma', directInstall: true },
      ],
      categories: ['browsers'],
    });
    assert.deepEqual(['Alpha', 'Beta', 'Gamma'].map((name) => find(name).directInstall), [true, false, false]);
  });
});

describe('what a setup is handed', () => {
  const target = (name) => {
    const dir = path.join(ROOT, 'temp', name);
    fs.rmSync(dir, { recursive: true, force: true });
    return dir;
  };
  const list = (dir) => fs.readdirSync(dir, { recursive: true }).map((name) => name.replace(/\\/g, '/')).sort();

  test('a single file, under its own name', async () => {
    put(`${SHELF}/Google Chrome.exe`, 'chrome');
    const steps = [];
    const dir = target('file');
    const copy = await library.copyForSetup(find('Google Chrome').id, dir, (p) => steps.push(p));
    assert.deepEqual(copy, { file: path.join(dir, 'Google Chrome.exe'), dir, bytes: 6 });
    assert.equal(fs.readFileSync(copy.file, 'utf8'), 'chrome');
    assert.deepEqual(steps.at(-1), { copied: 6, total: 6 });
  });

  test('a folder with everything the setup needs, and none of our notes', async () => {
    put(`${SHELF}/Office/Office 2024/setup.exe`);
    put(`${SHELF}/Office/Office 2024/data/a/b/c/d/e/f/g/h/i/j/deep.cab`);
    put(`${SHELF}/Office/icon.png`);
    put(`${SHELF}/Office/_app.json`, { managed: true, icon: 'icon.png' });
    const dir = target('folder');
    const copy = await library.copyForSetup(find('Office').id, dir);
    assert.equal(copy.file, path.join(dir, 'Office 2024', 'setup.exe'));
    assert.deepEqual(list(dir).filter((name) => /\.\w+$/.test(name)), [
      'Office 2024/data/a/b/c/d/e/f/g/h/i/j/deep.cab', 'Office 2024/setup.exe',
    ]);
  });

  test('stopped half-way, nothing is left', async () => {
    put(`${SHELF}/Big/Setup.exe`, 'x'.repeat(1000));
    put(`${SHELF}/Big/data.bin`, 'x'.repeat(1000));
    const token = new CancellationToken();
    const dir = target('stopped');
    await assert.rejects(
      library.copyForSetup(find('Big').id, dir, () => token.cancel(), token),
      { code: 'CANCELLED' },
    );
    assert.equal(fs.existsSync(dir), false);
  });

  test('files that are gone from the library say so', async () => {
    const file = put(`${SHELF}/Chrome.exe`);
    const { id } = find('Chrome');
    fs.rmSync(file);
    await assert.rejects(library.copyForSetup(id, target('gone')), { code: 'MISSING' });
    assert.ok(getOfflineApp(id), 'the list still shows it until the next scan');
  });
});
