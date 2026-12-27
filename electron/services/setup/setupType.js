const fs = require('fs');
const path = require('path');

const { describeProgram, programContains } = require('../programFile');

/**
 * What kind of setup a file is, and how it is told to install by itself.
 * ─────────────────────────────────────────────────────────────────────────────
 * Nearly every setup in the world is made with one of a dozen tools, and each
 * tool has a switch for "install with your standard choices and ask nothing" —
 * a different one each time. This module recognises the tool by the marks it
 * leaves in the file, so nobody has to know the switch or press Next.
 *
 *   recogniseSetup(file) → { type, quiet, rights } | null
 *     quiet   it can install without showing anything
 *     rights  'admin'   it needs administrator rights (given once for the whole
 *                       batch, see host.js, instead of asked by every setup)
 *             'user'    it installs for the person logged in, and only for them
 *             'either'  it says it needs none, but may ask for itself half-way
 *
 *   commandFor(file, found, { window, switches }) → { file, args, env, hidden }
 *     what to start. `args` are finished pieces of a command line, quotes and
 *     all, because every installer parses its own its own way. `env` is what it
 *     finds in its environment besides the usual, if anything.
 *
 * The switches are the documented ones (Microsoft, Inno Setup, NSIS, WiX,
 * Advanced Installer, WinRAR) and, for makers with a setup of their own, those
 * in their winget manifests. A wrong guess is not a disaster: a setup that does
 * not know its switch opens its window, and the wizard takes it from there.
 */

const SYSTEM32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const inSystem = (name) => path.win32.join(SYSTEM32, name);
const POWERSHELL = path.win32.join(SYSTEM32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');

/** What each technology is told, so that it asks nothing and restarts nothing. */
const QUIET = {
  inno: '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP- /RESTARTEXITCODE=3010',
  nsis: '/S',
  burn: '/quiet /norestart',
  installshield: '/s /v"/qn /norestart"',
  advanced: '/exenoui /qn /norestart',
  squirrel: '--silent',
  winrar: '-s1',
  '7zip': '/S',
  '7zsfx': '-y /S',
  '7zmod': '-y -gm2',
  omaha: '/silent /install',
  chromium: '--system-level --do-not-launch-chrome',
  iexpress: '/Q /R:N',
  msbox: '/q /norestart',
};

/* ── Makers whose setup has words of its own ──────────────────────── */

const MAKERS = [
  { type: 'idm', is: (p) => /internet download manager installer/i.test(p.product), quiet: '/skipdlgs' },
  {
    type: 'anydesk',
    is: (p) => /^anydesk$/i.test(p.product),
    quiet: () => {
      const home = process.env['ProgramFiles(x86)'] || process.env.ProgramFiles || 'C:\\Program Files (x86)';
      return `--install "${home}\\AnyDesk" --start-with-win --create-shortcuts --create-desktop-icon --silent`;
    },
  },
  { type: 'java', is: (p) => /^java (platform se|\(tm\)|8)/i.test(p.product), quiet: '/s REBOOT=0 SPONSORS=0' },
  { type: 'nvidia', is: (p) => /nvidia package launcher/i.test(p.description), quiet: '-y -gm2 -s -n' },
  {
    type: 'adobe',
    is: (p) => /adobe/i.test(p.company) && /self.?extractor/i.test(p.description),
    quiet: '-sfx_nu /sAll /rs /msi EULA_ACCEPT=YES',
  },
  { type: 'zoom', is: (p) => /^zoom .*installer/i.test(p.product), quiet: '/silent' },
  { type: 'mozilla', is: (p) => /mozilla/i.test(p.company) && /7zs?/i.test(p.internal), quiet: '/S /PreventRebootRequired=true' },
];

/* ── Marks left by each tool ──────────────────────────────────────── */

const NSIS_MARK = Buffer.concat([Buffer.from([0xef, 0xbe, 0xad, 0xde]), Buffer.from('NullsoftInst')]);

/** Google's updater and the browsers that borrowed it. */
const OMAHA = /\b(google|bravesoftware|brave|microsoft edge|yandex|coccoc) ?updat(e|er)\b|updatersetup|\bomaha\b/i;

const TOOLS = [
  { type: 'inno', is: (p) => p.manifest.name === 'JR.Inno.Setup' || /inno setup/i.test(`${p.manifest.description} ${p.comments}`) },
  { type: 'burn', is: (p) => p.sections.includes('.wixburn') },
  { type: 'nsis', is: (p) => p.overlay.head.includes(NSIS_MARK) || /nullsoft\.nsis/i.test(p.manifest.name) },
  { type: 'advanced', is: (p) => p.overlay.tail.includes('ADVINSTSFX') },
  { type: 'winrar', is: (p) => /winrar sfx/i.test(p.manifest.name) },
  { type: 'installshield', is: (p) => /installshield/i.test(p.manifest.name) || Boolean(p.version.ISInternalDescription) },
  { type: '7zmod', is: (p) => /7zsfxmod/i.test(p.internal) },
  { type: '7zip', is: (p) => /^7-zip installer/i.test(p.description) },
  { type: '7zsfx', is: (p) => p.overlay.head.subarray(0, 32).includes(';!@Install@!UTF-8!') },
  { type: 'chromium', is: (p) => /^mini_installer/i.test(p.internal) },
  { type: 'omaha', is: (p) => OMAHA.test(`${p.internal} | ${p.product} | ${p.description}`) },
  { type: 'iexpress', is: (p) => /^wextract/i.test(p.internal) || /^wextract/i.test(p.original) },
  { type: 'msbox', is: (p) => p.sections.includes('.boxld01') },
];

/**
 * Tools whose manifest is a reliable answer to "does it need an administrator?".
 * The others always say they need none, and then start a part that does.
 */
const HONEST = new Set(['nsis', 'winrar', '7zsfx', '7zmod', 'iexpress']);

const PACKAGES = {
  '.msi': { type: 'msi', quiet: true, rights: 'admin' },
  '.msu': { type: 'msu', quiet: true, rights: 'admin' },
  '.msix': { type: 'appx', quiet: true, rights: 'user' },
  '.msixbundle': { type: 'appx', quiet: true, rights: 'user' },
  '.appx': { type: 'appx', quiet: true, rights: 'user' },
  '.appxbundle': { type: 'appx', quiet: true, rights: 'user' },
};

const SCRIPTS = { '.cmd': 'script', '.bat': 'script', '.vbs': 'script', '.ps1': 'ps1', '.reg': 'reg' };

/** What a script has to contain to be waiting for somebody. */
const ASKS = {
  '.cmd': /^\s*@?(.*[&|(]\s*)?(set\s+("?)\s*\/p\b|choice(\.exe)?\b)/im,
  '.bat': /^\s*@?(.*[&|(]\s*)?(set\s+("?)\s*\/p\b|choice(\.exe)?\b)/im,
  '.ps1': /\b(Read-Host|PromptForChoice|Out-GridView)\b/i,
  '.vbs': /\b(InputBox|MsgBox)\b/i,
};
const MAX_SCRIPT = 2 * 1024 * 1024;

const SETUP_NAME = /(^|[^a-z])(setup|installer|install|bootstrapper|redist|redistributable|sfx)([^a-z]|$)/i;

/**
 * Portable programs are often wrapped with the same tools as setups, and then
 * look exactly like one — but they only start the program. Their makers say so
 * in the name. (`.paf.exe` is the package that puts one on a drive: a setup.)
 */
const WRAPPERS = new Set(['nsis', 'winrar', '7zsfx', '7zmod']);

function isPortable(file, seen) {
  const texts = [path.basename(file, '.exe'), seen.product, seen.description, seen.internal, seen.original, seen.comments];
  return texts.some((text) => /portable/i.test(text))
    && !texts.some((text) => SETUP_NAME.test(text.replace(/_/g, ' ')))
    && !/\.paf\.exe$/i.test(seen.original);
}

/** Rights read from the manifest: what `asInvoker` means, and what silence does. */
function rightsFrom(level, { asInvoker, silent }) {
  if (/^(requireAdministrator|highestAvailable)$/i.test(level)) return 'admin';
  return /^asInvoker$/i.test(level) ? asInvoker : silent;
}
const OF_A_SETUP = { asInvoker: 'either', silent: 'admin' };
const OF_A_PROGRAM = { asInvoker: 'user', silent: 'user' };

/** An InstallShield setup is silent only around a Windows Installer package. */
function hasPackage(file, overlay) {
  const has = (name) => overlay.head.includes(name) || overlay.head.includes(Buffer.from(name, 'utf16le'));
  let beside = [];
  try {
    beside = fs.readdirSync(path.dirname(file)).map((name) => name.toLowerCase());
  } catch {
    /* judged by the file alone */
  }
  const scripted = has('setup.inx') || beside.some((name) => name === 'setup.inx' || name === 'data1.hdr');
  return !scripted && (has('.msi') || beside.some((name) => name.endsWith('.msi')));
}

function recogniseScript(file, ext) {
  const pattern = ASKS[ext];
  let asks = false;
  if (pattern) {
    const { size } = fs.statSync(file);
    asks = size <= MAX_SCRIPT && pattern.test(fs.readFileSync(file, 'latin1').replace(/^\s*(rem\b|::|').*$/gim, ''));
  }
  return { type: SCRIPTS[ext], quiet: !asks, rights: 'admin' };
}

async function recogniseSetup(file) {
  const ext = path.extname(file).toLowerCase();
  try {
    if (!fs.statSync(file).isFile()) return null;
    if (PACKAGES[ext]) return { ...PACKAGES[ext] };
    if (SCRIPTS[ext]) return recogniseScript(file, ext);
  } catch {
    return null;
  }

  if (ext !== '.exe') return null;
  const described = await describeProgram(file);
  // A program Windows can start but this cannot read: open it and see.
  if (!described) return { type: 'program', quiet: false, rights: 'user' };

  const { version, manifest } = described;
  const seen = {
    ...described,
    product: version.ProductName || '',
    description: version.FileDescription || '',
    company: version.CompanyName || '',
    internal: version.InternalName || '',
    original: version.OriginalFilename || '',
    comments: version.Comments || '',
  };

  const maker = MAKERS.find((entry) => entry.is(seen));
  if (maker) return { type: maker.type, quiet: true, rights: 'admin' };

  let type = TOOLS.find((entry) => entry.is(seen))?.type;
  if (!type && (await programContains(file, 'SquirrelTemp'))) type = 'squirrel';
  if (WRAPPERS.has(type) && isPortable(file, seen)) {
    return { type: 'program', quiet: false, rights: rightsFrom(manifest.level, OF_A_PROGRAM) };
  }

  if (type) {
    const quiet = type === 'installshield' ? hasPackage(file, described.overlay) : true;
    const rights = type === 'squirrel' ? 'user' : HONEST.has(type) ? rightsFrom(manifest.level, OF_A_SETUP) : 'admin';
    return { type, quiet, rights };
  }

  const says = [path.basename(file, ext).replace(/_/g, ' '), seen.product, seen.description, seen.internal, seen.original, manifest.name, manifest.description];
  if (says.some((text) => SETUP_NAME.test(text))) {
    return { type: 'setup', quiet: false, rights: rightsFrom(manifest.level, OF_A_SETUP) };
  }
  return { type: 'program', quiet: false, rights: rightsFrom(manifest.level, OF_A_PROGRAM) };
}

/**
 * Who does the work when this is installed directly:
 *
 *   'itself'  the setup, without showing anything
 *   'app'     this app: the setup opens its window and the wizard goes through it
 *   'person'  it opens for somebody to use — a program, or a script that asks
 */
function whoInstalls(found, { switches = null, byHand = false } = {}) {
  if (byHand) return 'person';
  if (switches || found.quiet) return 'itself';
  return found.type === 'program' || isScript(found) ? 'person' : 'app';
}

/** Run by a program of Windows' own, and without switches to give them. */
const SCRIPT_TYPES = new Set([...Object.values(SCRIPTS), 'appx']);
const isScript = (found) => SCRIPT_TYPES.has(found.type);

/* ── Command lines ────────────────────────────────────────────────── */

const quoted = (value) => `"${value}"`;

/** Text that comes out of one reading by `cmd` the way it went in. */
const forCmd = (line) => line.replace(/[()%!^"<>&|]/g, '^$&');

/** Switches as the admin wrote them; spaces still need their quotes. */
const written = (switches) => switches
  .map((value) => String(value).trim())
  .filter(Boolean)
  .map((value) => (/\s/.test(value) && !value.includes('"') ? quoted(value) : value));

/**
 * Adds a store package for the person using the PC. Where the package is travels
 * in the environment, so no name, however it is spelled, is read as a command.
 * Windows takes [ and ] in it for a pattern, and says nothing when no file fits:
 * the package would count as installed. A ` in front makes them plain characters.
 */
const ADD_PACKAGE = "$ErrorActionPreference='Stop'; Add-AppxPackage -Path ($env:SF_PACKAGE -replace '[`\\[\\]]', '`$0')";

function scriptCommand(file, quiet) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.reg') return { file: inSystem('reg.exe'), args: ['import', quoted(file)], hidden: true };

  if (quiet) {
    if (ext === '.ps1') return { file: POWERSHELL, args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', quoted(file)], hidden: true };
    if (ext === '.vbs') return { file: inSystem('cscript.exe'), args: ['//B', '//Nologo', quoted(file)], hidden: true };
    return { file: inSystem('cmd.exe'), args: ['/d', '/s', '/c', quoted(quoted(file))], hidden: true };
  }

  if (ext === '.vbs') return { file: inSystem('wscript.exe'), args: ['//Nologo', quoted(file)], hidden: false };
  // `start` is what gives it a console somebody can type into. It takes one more
  // reading by `cmd`, for which a path between two pairs of quotes has none.
  const inner = ext === '.ps1'
    ? `${quoted(POWERSHELL)} -NoProfile -ExecutionPolicy Bypass -File ${quoted(file)}`
    : `${quoted(inSystem('cmd.exe'))} /d /s /c ${quoted(quoted(forCmd(file)))}`;
  return { file: inSystem('cmd.exe'), args: ['/d', '/s', '/c', quoted(`start "" /wait ${inner}`)], hidden: true };
}

/**
 * @param {string}   file               the setup
 * @param {object}   found              what recogniseSetup said about it
 * @param {object}   [options]
 * @param {boolean}  [options.window]   open it as if it had been double-clicked
 * @param {string[]} [options.switches] written by the admin; they win
 */
function commandFor(file, found, { window = false, switches = null } = {}) {
  const own = Array.isArray(switches) && switches.length > 0 && !window ? written(switches) : null;

  if (Object.values(SCRIPTS).includes(found.type)) return scriptCommand(file, found.quiet && !window);

  if (found.type === 'msi') {
    const quiet = ['/qn', '/norestart', 'REBOOT=ReallySuppress'];
    return { file: inSystem('msiexec.exe'), args: ['/i', quoted(file), ...(own || (window ? [] : quiet))], hidden: false };
  }
  if (found.type === 'msu') {
    return { file: inSystem('wusa.exe'), args: [quoted(file), ...(own || (window ? [] : ['/quiet', '/norestart']))], hidden: false };
  }
  if (found.type === 'appx') {
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', quoted(ADD_PACKAGE)];
    return { file: POWERSHELL, args, env: { SF_PACKAGE: file }, hidden: true };
  }

  if (own) return { file, args: own, hidden: false };
  if (window || !found.quiet) return { file, args: [], hidden: false };

  const maker = MAKERS.find((entry) => entry.type === found.type);
  const line = maker ? maker.quiet : QUIET[found.type];
  return { file, args: [typeof line === 'function' ? line() : line], hidden: false };
}

module.exports = { recogniseSetup, commandFor, forCmd, whoInstalls, isScript };
