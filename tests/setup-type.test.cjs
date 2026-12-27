/** Recognising setups from the outside, without starting them. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, describe, test } = require('node:test');

const { programFile } = require('./support/program-file.cjs');
const { describeProgram } = require('../electron/services/programFile');

let dir;
before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-setup-type-')); });
after(() => fs.rmSync(dir, { recursive: true, force: true }));

let count = 0;
/** Writes a made-up program and returns where it is. */
function write(options, name = `file${(count += 1)}.exe`) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, Buffer.isBuffer(options) ? options : programFile(options));
  return file;
}

describe('reading a program file from outside', () => {
  test('sections, manifest, version strings and what follows the program', async () => {
    for (const bits of [32, 64]) {
      const seen = await describeProgram(write({
        bits,
        sections: ['.text', '.wixburn'],
        manifest: { name: 'JR.Inno.Setup', description: 'Inno Setup', level: 'requireAdministrator' },
        version: { FileDescription: 'Example Setup   ', ProductName: 'Example', CompanyName: 'شركة', Comments: 'Odd' },
        overlay: Buffer.from('zlb\x1aPAYLOAD'),
      }));
      assert.deepEqual(seen.sections, ['.text', '.wixburn', '.rsrc']);
      assert.deepEqual(seen.manifest, { name: 'JR.Inno.Setup', description: 'Inno Setup', level: 'requireAdministrator' });
      assert.equal(seen.version.FileDescription, 'Example Setup');
      assert.equal(seen.version.ProductName, 'Example');
      assert.equal(seen.version.CompanyName, 'شركة');
      assert.equal(seen.version.Comments, 'Odd');
      assert.equal(seen.overlay.head.toString('latin1'), 'zlb\x1aPAYLOAD');
      assert.equal(seen.bits, bits);
    }
  });

  test('the end of the payload is found in front of a signature', async () => {
    const seen = await describeProgram(write({ overlay: Buffer.from(`${'x'.repeat(5000)}ADVINSTSFX`), signature: 3000 }));
    assert.ok(seen.overlay.tail.toString('latin1').endsWith('ADVINSTSFX'));
  });

  test('a program without resources or payload is still described', async () => {
    const seen = await describeProgram(write({}));
    assert.deepEqual(seen.sections, ['.text']);
    assert.deepEqual(seen.manifest, { name: '', description: '', level: '' });
    assert.deepEqual(seen.version, {});
    assert.equal(seen.overlay.head.length, 0);
  });

  test('anything else is null, not an exception', async () => {
    assert.equal(await describeProgram(write(Buffer.from('PK\x03\x04 not a program'))), null);
    assert.equal(await describeProgram(write(Buffer.alloc(0))), null);
    assert.equal(await describeProgram(write(programFile().subarray(0, 100))), null);
    assert.equal(await describeProgram(path.join(dir, 'missing.exe')), null);
  });
});

const { recogniseSetup, commandFor } = require('../electron/services/setup/setupType');

const nsisPayload = Buffer.concat([
  Buffer.from([0, 0, 0, 0, 0xef, 0xbe, 0xad, 0xde]), Buffer.from('NullsoftInst'), Buffer.alloc(600),
]);
const admin = { level: 'requireAdministrator' };
const user = { level: 'asInvoker' };

describe('recognising setups', () => {
  const cases = [
    ['Inno Setup', { manifest: { name: 'JR.Inno.Setup', ...user } }, { type: 'inno', quiet: true, rights: 'admin' }],
    ['Inno Setup, older', { version: { Comments: 'This installation was built with Inno Setup.' } }, { type: 'inno', quiet: true, rights: 'admin' }],
    ['NSIS for everyone', { overlay: nsisPayload, manifest: admin }, { type: 'nsis', quiet: true, rights: 'admin' }],
    // It may be content as it is, or ask for itself half-way through: nobody can tell.
    ['NSIS that may ask for itself', { overlay: nsisPayload, manifest: user }, { type: 'nsis', quiet: true, rights: 'either' }],
    ['NSIS from before manifests', { overlay: nsisPayload }, { type: 'nsis', quiet: true, rights: 'admin' }],
    ['WiX bundle', { sections: ['.text', '.wixburn'], manifest: user }, { type: 'burn', quiet: true, rights: 'admin' }],
    ['Advanced Installer', { overlay: Buffer.from('....ADVINSTSFX\0\0'), signature: 2000, manifest: user }, { type: 'advanced', quiet: true, rights: 'admin' }],
    ['WinRAR self-extractor', { manifest: { name: 'WinRAR SFX', ...admin }, overlay: Buffer.from('Rar!\x1a\x07\x01\x00') }, { type: 'winrar', quiet: true, rights: 'admin' }],
    ['Squirrel', { code: Buffer.from('SquirrelTemp', 'utf16le') }, { type: 'squirrel', quiet: true, rights: 'user' }],
    ['Google Update', { version: { InternalName: 'Google Update Setup', ProductName: 'Google Update' }, manifest: user }, { type: 'omaha', quiet: true, rights: 'admin' }],
    ['Chrome\'s own installer', { version: { InternalName: 'mini_installer', ProductName: 'Google Chrome Installer' } }, { type: 'chromium', quiet: true, rights: 'admin' }],
    ['IExpress', { version: { InternalName: 'Wextract', OriginalFilename: 'WEXTRACT.EXE            .MUI' } }, { type: 'iexpress', quiet: true, rights: 'admin' }],
    ['Microsoft runtime box', { sections: ['.text', '.boxld01'], version: { ProductName: 'Microsoft .NET Framework 4.8' } }, { type: 'msbox', quiet: true, rights: 'admin' }],
    ['7-Zip', { version: { ProductName: '7-Zip', InternalName: '7z.exe Installer', FileDescription: '7-Zip Installer' }, overlay: Buffer.from('7z\xbc\xaf\x27\x1c', 'latin1') }, { type: '7zip', quiet: true, rights: 'admin' }],
  ];
  for (const [name, options, expected] of cases) {
    test(name, async () => {
      assert.deepEqual(await recogniseSetup(write(options)), expected);
    });
  }

  test('makers whose setup has switches of its own', async () => {
    const line = async (version, extra = {}) => {
      const file = write({ version, manifest: admin, ...extra });
      const found = await recogniseSetup(file);
      assert.equal(found.quiet, true, version.ProductName);
      return commandFor(file, found).args.join(' ');
    };
    assert.equal(await line({ ProductName: 'Internet Download Manager installer', CompanyName: 'Tonec Inc.' }), '/skipdlgs');
    assert.match(await line({ ProductName: 'AnyDesk', CompanyName: 'AnyDesk Software GmbH' }), /^--install ".+\\AnyDesk" .*--silent$/);
    assert.equal(await line({ ProductName: 'Zoom Meetings Installer' }, { overlay: Buffer.from(';!@Install@!UTF-8!') }), '/silent');
    assert.match(await line({ ProductName: 'Java Platform SE 8 U431', CompanyName: 'Oracle Corporation' }), /^\/s /);
    assert.match(await line({ FileDescription: 'NVIDIA Package Launcher', CompanyName: 'NVIDIA Corporation' }), /-s -n$/);
    assert.match(await line({ ProductName: 'Adobe Acrobat Reader', FileDescription: 'Adobe Self Extractor', CompanyName: 'Adobe Inc.' }), /\/sAll .*EULA_ACCEPT=YES/);
    assert.match(
      await line({ ProductName: 'Firefox', InternalName: '7zS.sfx', CompanyName: 'Mozilla' }, { overlay: Buffer.from(';!@Install@!UTF-8!\r\nRunProgram="setup.exe"') }),
      /^\/S/,
    );
  });

  test('the installed program itself is not its setup', async () => {
    const idman = write({ version: { ProductName: 'Internet Download Manager (IDM)', FileDescription: 'Internet Download Manager (IDM)', CompanyName: 'Tonec Inc.' }, manifest: user });
    assert.deepEqual(await recogniseSetup(idman), { type: 'program', quiet: false, rights: 'user' });
  });

  test('a portable program is opened, though it is built with a setup tool', async () => {
    const kind = async (version, name) => (await recogniseSetup(write({ version, overlay: nsisPayload, manifest: user }, name))).type;
    assert.equal(await kind({ ProductName: 'Driver Booster', OriginalFilename: 'DriverBoosterPortable.exe' }), 'program');
    assert.equal(await kind({ ProductName: 'Example' }, 'Example Portable.exe'), 'program');
    // The package that puts a portable program somewhere is a setup after all.
    assert.equal(await kind({ ProductName: 'Example Portable', OriginalFilename: 'ExamplePortable_1.2.paf.exe' }), 'nsis');
    assert.equal(await kind({ ProductName: 'Example Portable Setup' }), 'nsis');
  });

  test('InstallShield: silent only when a Windows Installer package is inside', async () => {
    const version = { FileDescription: 'Setup Launcher Unicode', ISInternalDescription: 'Setup Launcher Unicode' };
    const wideName = (name) => Buffer.concat([Buffer.from('ISSetupStream'), Buffer.alloc(40), Buffer.from(name, 'utf16le')]);
    const msi = await recogniseSetup(write({ version, manifest: { name: 'InstallShield.Setup', ...admin }, overlay: wideName('Example.msi') }));
    assert.deepEqual([msi.type, msi.quiet], ['installshield', true]);
    // A script-driven one needs a recorded answer file; without it, it silently does nothing.
    const script = await recogniseSetup(write({ version, manifest: { name: 'InstallShield.Setup', ...admin }, overlay: wideName('setup.inx') }));
    assert.deepEqual([script.type, script.quiet], ['installshield', false]);
  });

  test('InstallShield in a folder is judged by the files beside it', async () => {
    const folder = path.join(dir, 'shield');
    fs.mkdirSync(folder);
    const file = write({ manifest: { name: 'InstallShield.Setup', ...admin } }, path.join('shield', 'setup.exe'));
    fs.writeFileSync(path.join(folder, 'Example.msi'), '');
    assert.equal((await recogniseSetup(file)).quiet, true);
    fs.writeFileSync(path.join(folder, 'data1.hdr'), '');
    assert.equal((await recogniseSetup(file)).quiet, false);
  });

  test('an unknown setup opens its window; an ordinary program is only opened', async () => {
    const kind = async (options, name) => {
      const { type, quiet } = await recogniseSetup(write(options, name));
      return { type, quiet };
    };
    assert.deepEqual(await kind({ version: { FileDescription: 'Example Installer' } }), { type: 'setup', quiet: false });
    assert.deepEqual(await kind({}, 'Example-Setup-1.2.exe'), { type: 'setup', quiet: false });
    assert.deepEqual(await kind({}, 'vendor_install.exe'), { type: 'setup', quiet: false });
    assert.deepEqual(await kind({ version: { FileDescription: 'Rufus' }, manifest: admin }, 'rufus-4.5.exe'), { type: 'program', quiet: false });
    assert.deepEqual(await kind({}, 'Reinstaller-free Player.exe'), { type: 'program', quiet: false });
  });

  test('the rights a program asks for', async () => {
    const rights = async (options, name) => (await recogniseSetup(write(options, name))).rights;
    assert.equal(await rights({ version: { FileDescription: 'Rufus' }, manifest: admin }), 'admin');
    assert.equal(await rights({ version: { FileDescription: 'Player' }, manifest: { level: 'highestAvailable' } }), 'admin');
    assert.equal(await rights({ version: { FileDescription: 'Player' }, manifest: user }), 'user');
    assert.equal(await rights({ version: { FileDescription: 'Player' } }), 'user');
    // Windows asks for administrator rights for anything it takes for a setup.
    assert.equal(await rights({ version: { FileDescription: 'Example Setup' } }), 'admin');
    assert.equal(await rights({ version: { FileDescription: 'Example Setup' }, manifest: user }), 'either');
  });

  test('packages and scripts by their extension', async () => {
    const of = async (name, content = '') => {
      const { type, quiet, rights } = await recogniseSetup(write(Buffer.from(content), name));
      return [type, quiet, rights];
    };
    assert.deepEqual(await of('a.msi'), ['msi', true, 'admin']);
    assert.deepEqual(await of('a.msu'), ['msu', true, 'admin']);
    assert.deepEqual(await of('a.msixbundle'), ['appx', true, 'user']);
    assert.deepEqual(await of('a.appx'), ['appx', true, 'user']);
    assert.deepEqual(await of('a.reg'), ['reg', true, 'admin']);
    assert.deepEqual(await of('a.cmd', '@echo off\r\ndel x\r\npause'), ['script', true, 'admin']);
    assert.deepEqual(await of('a.ps1', 'Remove-Item x'), ['ps1', true, 'admin']);
  });

  test('a script that asks questions gets its window', async () => {
    const asks = async (name, content) => (await recogniseSetup(write(Buffer.from(content), name))).quiet === false;
    assert.ok(await asks('menu.cmd', 'echo [1] Go\r\nset /p choice=Your choice: '));
    assert.ok(await asks('menu2.bat', '@CHOICE /C:12 /N'));
    assert.ok(await asks('menu.ps1', '$x = Read-Host "Name"'));
    assert.ok(await asks('box.vbs', 'x = InputBox("Name")'));
    assert.ok(!(await asks('quiet.cmd', 'rem the choice is yours\r\nsetx /p1 no')));
  });

  test('a file that cannot be read is not called a setup', async () => {
    assert.equal(await recogniseSetup(path.join(dir, 'gone.exe')), null);
    assert.equal(await recogniseSetup(write(Buffer.from('hello'), 'notes.txt')), null);
  });
});

describe('the command that starts a setup', () => {
  const command = (type, options) => {
    const { file, args, hidden } = commandFor('C:\\t\\1\\A b.exe', { type, quiet: true, rights: 'admin' }, options);
    return { line: [file, ...args].join(' '), hidden };
  };

  test('quiet switches of each technology', () => {
    assert.equal(command('inno').line, 'C:\\t\\1\\A b.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP- /RESTARTEXITCODE=3010');
    assert.equal(command('nsis').line, 'C:\\t\\1\\A b.exe /S');
    assert.equal(command('burn').line, 'C:\\t\\1\\A b.exe /quiet /norestart');
    assert.equal(command('winrar').line, 'C:\\t\\1\\A b.exe -s1');
    assert.equal(command('squirrel').line, 'C:\\t\\1\\A b.exe --silent');
    assert.equal(command('omaha').line, 'C:\\t\\1\\A b.exe /silent /install');
    assert.equal(command('installshield').line, 'C:\\t\\1\\A b.exe /s /v"/qn /norestart"');
    assert.equal(command('advanced').line, 'C:\\t\\1\\A b.exe /exenoui /qn /norestart');
    assert.equal(command('iexpress').line, 'C:\\t\\1\\A b.exe /Q /R:N');
    assert.equal(command('msbox').line, 'C:\\t\\1\\A b.exe /q /norestart');
  });

  test('Windows Installer packages never restart the PC by themselves', () => {
    const { file, args } = commandFor('C:\\t\\1\\A b.msi', { type: 'msi', quiet: true });
    assert.match(file, /\\System32\\msiexec\.exe$/i);
    assert.equal(args.join(' '), '/i "C:\\t\\1\\A b.msi" /qn /norestart REBOOT=ReallySuppress');
    const update = commandFor('C:\\t\\1\\kb.msu', { type: 'msu', quiet: true });
    assert.match(update.file, /\\wusa\.exe$/i);
    assert.equal(update.args.join(' '), '"C:\\t\\1\\kb.msu" /quiet /norestart');
  });

  test('scripts leave no window behind and cannot wait for a key', () => {
    const script = (name) => {
      const type = { '.reg': 'reg', '.ps1': 'ps1' }[path.extname(name)] || 'script';
      const { file, args, hidden } = commandFor(`C:\\t\\1\\${name}`, { type, quiet: true });
      assert.equal(hidden, true, name);
      return `${path.win32.basename(file)} ${args.join(' ')}`;
    };
    assert.equal(script('a b.cmd'), 'cmd.exe /d /s /c ""C:\\t\\1\\a b.cmd""');
    assert.equal(script('x.reg'), 'reg.exe import "C:\\t\\1\\x.reg"');
    assert.equal(script('x.ps1'), 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "C:\\t\\1\\x.ps1"');
    assert.equal(script('x.vbs'), 'cscript.exe //B //Nologo "C:\\t\\1\\x.vbs"');
  });

  test('a script that asks questions is started in a window of its own', () => {
    const { file, args, hidden } = commandFor('C:\\t\\1\\menu.cmd', { type: 'script', quiet: false });
    assert.equal(path.win32.basename(file), 'cmd.exe');
    assert.equal(args.join(' '), `/d /s /c "start "" /wait "${file}" /d /s /c ""C:\\t\\1\\menu.cmd"""`);
    assert.equal(hidden, true, 'only the starter is hidden; the script gets a new window');

    const [, , , line] = commandFor('C:\\t\\1\\menu.ps1', { type: 'ps1', quiet: false }).args;
    assert.match(line, /^"start "" \/wait "[a-z]:\\[^"]+\\powershell\.exe" -NoProfile -ExecutionPolicy Bypass -File "C:\\t\\1\\menu\.ps1""$/i);
  });

  test('store packages are added for the person using the PC', () => {
    const { file, args, env, hidden } = commandFor('C:\\t\\1\\Example.msix', { type: 'appx', quiet: true });
    assert.match(file, /powershell\.exe$/i);
    assert.equal(hidden, true);
    assert.match(args.join(' '), /Add-AppxPackage/);
    assert.doesNotMatch(args.join(' '), /Example/, 'its name is no part of the command');
    assert.deepEqual(env, { SF_PACKAGE: 'C:\\t\\1\\Example.msix' });
  });

  test('with its window: no switches at all', () => {
    assert.deepEqual(command('inno', { window: true }), { line: 'C:\\t\\1\\A b.exe', hidden: false });
    const msi = commandFor('C:\\t\\1\\A b.msi', { type: 'msi', quiet: true }, { window: true });
    assert.equal(msi.args.join(' '), '/i "C:\\t\\1\\A b.msi"');
    assert.equal(commandFor('C:\\t\\p.exe', { type: 'program', quiet: false }).args.length, 0);
  });

  test('switches the admin wrote down win over everything', () => {
    assert.equal(command('setup', { switches: ['/S', '/D=C:\\Program Files\\X'] }).line, 'C:\\t\\1\\A b.exe /S "/D=C:\\Program Files\\X"');
    assert.equal(command('inno', { switches: ['/VERYSILENT', '/DIR="C:\\Program Files\\X"'] }).line, 'C:\\t\\1\\A b.exe /VERYSILENT /DIR="C:\\Program Files\\X"');
    const msi = commandFor('C:\\t\\a.msi', { type: 'msi', quiet: true }, { switches: ['/qb', 'ALLUSERS=1'] });
    assert.equal(msi.args.join(' '), '/i "C:\\t\\a.msi" /qb ALLUSERS=1');
  });
});
