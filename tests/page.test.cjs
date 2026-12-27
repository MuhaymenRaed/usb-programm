const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');

/** The page's own rules — what is not a component and not a style (src/lib). */
const lib = (name) => import(`../src/lib/${name}.js`);

const category = (id, ids) => ({ id, name: id, nameAr: null, icon: 'ti-folder', ids, sections: [{ title: id, ids }] });

describe('choosing programs or folders', () => {
  const apps = new Map([
    ['chrome', { id: 'chrome', name: 'Chrome', group: 'program' }],
    ['fonts', { id: 'fonts', name: 'Fonts', group: 'files' }],
    ['drivers', { id: 'drivers', name: 'Drivers.zip', group: 'files' }],
    ['vlc', { id: 'vlc', name: 'VLC', group: 'program' }],
  ]);
  const categories = [category('web', ['chrome']), category('mixed', ['fonts', 'vlc']), category('files', ['drivers'])];
  const everything = async () => {
    const { buildGroups } = await lib('filter');
    return buildGroups({ categories, apps, lang: 'en' });
  };

  it('counts what there is of each', async () => {
    const { countTypes } = await lib('filter');
    assert.deepEqual(countTypes(await everything()), { all: 4, program: 2, files: 2 });
  });

  it('can leave only what the app is able to install', async () => {
    const { narrow } = await lib('filter');
    const groups = narrow(await everything(), (app) => app.id === 'vlc');
    assert.deepEqual(groups.map((group) => [group.title, group.ids, group.apps.length]), [['mixed', ['vlc'], 1]]);
  });

  it('shows only programs, and only the categories that have some', async () => {
    const { onlyType } = await lib('filter');
    const groups = onlyType(await everything(), 'program');
    assert.deepEqual(groups.map((group) => [group.title, group.ids]), [['web', ['chrome']], ['mixed', ['vlc']]]);
    assert.deepEqual(groups[1].apps.map((app) => app.name), ['VLC']);
  });

  it('shows only folders and archives', async () => {
    const { onlyType } = await lib('filter');
    assert.deepEqual(onlyType(await everything(), 'files').flatMap((group) => group.ids), ['fonts', 'drivers']);
  });

  it('leaves everything as it is when nothing is chosen', async () => {
    const { onlyType } = await lib('filter');
    const groups = await everything();
    assert.equal(onlyType(groups, 'all'), groups);
  });
});

/* ── The list of installs ─────────────────────────────────────────── */

const item = (id, stage, more = {}) => ({
  id,
  name: id,
  nameAr: null,
  by: 'itself',
  stage,
  over: ['done', 'closed', 'failed', 'declined', 'skipped', 'stopped'].includes(stage),
  aside: false,
  copied: 0,
  total: 100,
  ...more,
});
const list = (items, more = {}) => ({ active: items.some((i) => !i.over), asking: false, items, ...more });

describe('what the install window shows large', () => {
  const inFront = async (...args) => {
    const { inFrontOf } = await lib('installList');
    const { kind, item: shown } = inFrontOf(list(...args));
    return shown ? `${kind} ${shown.id}` : kind;
  };

  it('is the program whose turn it is', async () => {
    assert.equal(await inFront([item('a', 'done'), item('b', 'installing'), item('c', 'copying')]), 'item b');
    assert.equal(await inFront([item('a', 'done'), item('b', 'open'), item('c', 'ready')]), 'item b');
  });

  it('is the one being copied while nothing is installed yet', async () => {
    assert.equal(await inFront([item('a', 'waiting'), item('b', 'copying')]), 'item b');
  });

  it('is the question of Windows for as long as it is open', async () => {
    assert.equal(await inFront([item('a', 'copying'), item('b', 'installing')], { asking: true }), 'asking');
  });

  it('is one that needs somebody once nothing else is going on', async () => {
    const asks = item('a', 'attention', { aside: true });
    assert.equal(await inFront([asks, item('b', 'installing')]), 'item b');
    assert.equal(await inFront([asks, item('b', 'done')]), 'item a');
  });

  it('is never one that stepped aside while another has its turn', async () => {
    assert.equal(await inFront([item('a', 'installing', { aside: true, slow: true }), item('b', 'installing')]), 'item b');
    assert.equal(await inFront([item('a', 'open', { aside: true }), item('b', 'waiting')]), 'item b');
    assert.equal(await inFront([item('a', 'open', { aside: true }), item('b', 'done')]), 'item a');
  });

  it('is the result when everything is over', async () => {
    assert.equal(await inFront([item('a', 'done'), item('b', 'failed')]), 'over');
  });

  it('stays a moment longer when it was installed, so that can be seen', async () => {
    const { inFrontOf, justInstalled } = await lib('installList');
    const kept = (before, items, more) => {
      const state = list(items, more);
      return justInstalled(before, inFrontOf(state), state.items);
    };
    assert.equal(kept('a', [item('a', 'done'), item('b', 'installing')]), 'a');
    assert.equal(kept('b', [item('a', 'done'), item('b', 'installing')]), null, 'it is still in front');
    assert.equal(kept('a', [item('a', 'failed'), item('b', 'installing')]), null, 'only what went well');
    assert.equal(kept('a', [item('a', 'done'), item('b', 'attention')]), null, 'nobody waits for a picture');
    assert.equal(kept('a', [item('a', 'done'), item('b', 'ready')], { asking: true }), null, 'nor does Windows');
    assert.equal(kept('a', [item('a', 'done'), item('b', 'done')]), null, 'the end has a picture of its own');
    assert.equal(kept('old', [item('b', 'installing')]), null, 'it was in another list');
    assert.equal(kept(undefined, [item('b', 'installing')]), null);
  });
});

describe('the list of installs in numbers', () => {
  it('tells installed, not installed and left out apart', async () => {
    const { tally } = await lib('installList');
    const items = [
      item('a', 'done'), item('b', 'done', { restart: true }), item('c', 'failed'), item('d', 'closed'),
      item('e', 'declined'), item('f', 'skipped'), item('g', 'stopped'), item('h', 'attention'), item('i', 'waiting'),
    ];
    assert.deepEqual(tally(items), { total: 9, over: 7, done: 2, lost: 3, left: 2, stopped: 1, waiting: 1, needsYou: 1, restart: 1 });
  });

  it('is settled when what is left is a program somebody is using', async () => {
    const { isSettled } = await lib('installList');
    assert.equal(isSettled([item('a', 'done'), item('b', 'open')]), true);
    assert.equal(isSettled([item('a', 'done'), item('b', 'open'), item('c', 'ready')]), false);
    assert.equal(isSettled([item('a', 'attention')]), false);
    assert.equal(isSettled([]), false);
  });

  it('puts what needs somebody first, and what went wrong when it is over', async () => {
    const { inOrder } = await lib('installList');
    const running = [item('a', 'done'), item('b', 'failed'), item('c', 'installing'), item('d', 'attention')];
    assert.deepEqual(inOrder(running).map((i) => i.id), ['d', 'a', 'b', 'c']);
    const over = [item('a', 'done'), item('b', 'skipped'), item('c', 'failed'), item('d', 'done')];
    assert.deepEqual(inOrder(over).map((i) => i.id), ['c', 'a', 'd', 'b']);
  });

  it('keeps an item that did not change, so its row is not drawn again', async () => {
    const { sameOr } = await lib('installList');
    const before = item('a', 'installing', { slow: true });
    assert.equal(sameOr(before, { ...before }), before);
    const { slow, ...calm } = before;
    assert.deepEqual(sameOr(before, calm), calm);
    assert.notEqual(sameOr(before, calm), before);
    assert.equal(sameOr(undefined, calm), calm);
  });
});

/* ── What the app says about it ───────────────────────────────────── */

/** The engine only tells codes. Reading them from it leaves none without words. */
const source = (name) => fs.readFileSync(path.join(__dirname, '..', 'electron', 'services', name), 'utf8');
const LANGS = ['en', 'ar'];
const isArabic = (text) => /[\u0600-\u06FF]/.test(text);

describe('the wording of installs', () => {
  const STAGES = [
    'waiting', 'copying', 'ready', 'installing', 'open', 'attention',
    'done', 'closed', 'failed', 'declined', 'skipped', 'stopped',
  ];

  it('has a short word for every stage, in both languages', async () => {
    const { stageText } = await lib('installText');
    for (const stage of STAGES) {
      const [en, ar] = LANGS.map((lang) => stageText(item('a', stage), lang));
      assert.ok(en && !isArabic(en), `${stage}: ${en}`);
      assert.ok(isArabic(ar), `${stage}: ${ar}`);
    }
  });

  it('has a sentence for every reason the engine can give', async () => {
    const { explain } = await lib('installText');
    const files = ['installs.js', 'setup/runner.js', 'setup/exitCodes.js', 'setup/hostClient.js', 'setup/host.js'];
    const given = files.flatMap((name) => [...source(name).matchAll(/reason: '([a-z-]+)'/g)].map((match) => match[1]));
    const codes = [...source('setup/exitCodes.js').matchAll(/\[\d+, '([a-z-]+)'\]/g)].map((match) => match[1]);
    const reasons = new Set([...given, ...codes]);
    assert.ok(reasons.size >= 14, `found only ${[...reasons]}`);

    const fallback = LANGS.map((lang) => explain(item('a', 'failed', { reason: 'no-such-reason' }), lang));
    for (const reason of reasons) {
      const [en, ar] = LANGS.map((lang) => explain(item('a', 'failed', { reason, code: 5 }), lang));
      assert.ok(en && !isArabic(en) && en !== fallback[0], `${reason}: ${en}`);
      assert.ok(isArabic(ar) && ar !== fallback[1], `${reason}: ${ar}`);
    }
  });

  it('has a sentence for everything a setup may need somebody for', async () => {
    const { explain } = await lib('installText');
    const text = source('setup/wizard.js');
    const whys = new Set([...text.matchAll(/person: '([a-z]+)'|call\('([a-z]+)'/g)].map((match) => match[1] || match[2]));
    assert.ok(whys.size >= 7, `found only ${[...whys]}`);

    const fallback = explain(item('a', 'attention', { why: 'no-such-why' }), 'en');
    for (const why of whys) {
      const [en, ar] = LANGS.map((lang) => explain(item('a', 'attention', { why }), lang));
      assert.ok(en && !isArabic(en), `${why}: ${en}`);
      assert.ok(isArabic(ar), `${why}: ${ar}`);
      if (why !== 'unknown') assert.notEqual(en, fallback, why);
    }
  });

  it('prepares people for a setup whose window opens', async () => {
    const { explain } = await lib('installText');
    assert.match(explain(item('a', 'installing', { by: 'app' }), 'en'), /Next/);
    assert.equal(explain(item('a', 'installing', { by: 'itself' }), 'en'), '');
  });

  it('says how far a copy is, and that a running one takes long', async () => {
    const { stageText } = await lib('installText');
    assert.equal(stageText(item('a', 'copying', { copied: 62, total: 100 }), 'en'), 'Downloading 62%');
    assert.equal(stageText(item('a', 'copying', { copied: 0, total: 0 }), 'en'), 'Downloading');
    assert.equal(stageText(item('a', 'installing'), 'en'), 'Installing');
    assert.notEqual(stageText(item('a', 'installing', { slow: true }), 'en'), 'Installing');
    assert.notEqual(stageText(item('a', 'installing', { stopping: true }), 'en'), 'Installing');
  });

  it('never says that the one everybody waits for is waiting', async () => {
    const { frontText, pillText, stageText } = await lib('installText');
    for (const lang of LANGS) {
      const text = frontText(item('a', 'waiting'), lang);
      assert.notEqual(text, stageText(item('a', 'waiting'), lang));
      assert.equal(frontText(item('a', 'ready'), lang), text, 'nor that it is ready, when its setup is about to start');
      assert.equal(pillText(list([item('a', 'waiting')]), lang), text);
      for (const stage of STAGES.filter((one) => !['waiting', 'ready'].includes(one))) {
        assert.equal(frontText(item('a', stage), lang), stageText(item('a', stage), lang), stage);
      }
    }
  });

  it('tells a program that was used from one that was installed', async () => {
    const { stageText } = await lib('installText');
    assert.equal(stageText(item('a', 'done'), 'en'), 'Installed');
    assert.notEqual(stageText(item('a', 'done', { by: 'person' }), 'en'), 'Installed');
    assert.notEqual(stageText(item('a', 'done', { already: true }), 'en'), 'Installed');
    assert.notEqual(stageText(item('a', 'done', { restart: true }), 'en'), 'Installed');
  });

  it('has nothing to explain about an ordinary install', async () => {
    const { explain } = await lib('installText');
    for (const stage of ['waiting', 'copying', 'ready', 'installing', 'done', 'skipped']) {
      assert.equal(explain(item('a', stage), 'en'), '', stage);
    }
  });

  it('repeats what the setup itself says, and its error code', async () => {
    const { explain } = await lib('installText');
    assert.match(explain(item('a', 'attention', { why: 'message', text: 'Close it first.' }), 'en'), /Close it first\./);
    assert.match(explain(item('a', 'failed', { reason: 'setup', code: 1603 }), 'en'), /1603/);
    assert.doesNotMatch(explain(item('a', 'failed', { reason: 'setup' }), 'en'), /undefined|null/);
  });

  it('keeps a name or a quote in one piece inside a sentence that runs the other way', async () => {
    const { explain, summary } = await lib('installText');
    const { notChanged } = await lib('directText');
    const whole = (text) => `\u2068${text}\u2069`; // "Notepad++" would become "++Notepad"
    const asks = explain(item('a', 'attention', { why: 'question', text: 'Which codecs?' }), 'ar');
    assert.ok(asks.includes(whole('Which codecs?')), asks);
    assert.ok(summary([item('Notepad++', 'done')], 'ar').title.includes(whole('Notepad++')));
    assert.ok(notChanged([{ name: 'Notepad++', reason: 'gone' }], 'ar').includes(whole('Notepad++')));
  });

  it('offers the setup window only where a person could do better there', async () => {
    const { canOpenByHand } = await lib('installText');
    assert.equal(canOpenByHand(item('a', 'failed', { reason: 'setup' })), true);
    assert.equal(canOpenByHand(item('a', 'failed', { reason: 'crashed' })), true);
    assert.equal(canOpenByHand(item('a', 'closed')), true);
    assert.equal(canOpenByHand(item('a', 'failed', { reason: 'space' })), false);
    assert.equal(canOpenByHand(item('a', 'declined')), false);
    // It was open already.
    assert.equal(canOpenByHand(item('a', 'failed', { reason: 'setup', by: 'person' })), false);
  });

  it('sums up a list that is over', async () => {
    const { summary } = await lib('installText');
    const said = (items) => summary(items, 'en');
    assert.match(said([item('VLC', 'done')]).title, /VLC.? is installed$/);
    assert.equal(said([item('a', 'done'), item('b', 'done')]).title, 'All 2 are installed');
    assert.equal(said([item('a', 'done'), item('b', 'failed'), item('c', 'done')]).title, '2 of 3 are installed');
    assert.equal(said([item('a', 'failed'), item('b', 'closed')]).title, 'Nothing was installed');
    assert.match(said([item('a', 'done'), item('b', 'done'), item('c', 'skipped')]).text, /1 skipped/);
    assert.match(said([item('a', 'done'), item('b', 'stopped')]).text, /1 stopped/);
    assert.match(said([item('VLC', 'done', { restart: true })]).text, /[Rr]estart/);
    // A tool that was opened and closed again was not installed.
    assert.doesNotMatch(said([item('a', 'done'), item('b', 'done', { by: 'person' })]).title, /installed/);
    for (const items of [[item('VLC', 'done')], [item('a', 'done'), item('b', 'failed')], [item('a', 'failed')]]) {
      assert.ok(isArabic(summary(items, 'ar').title));
    }
  });

  it('shows time the way a clock does', async () => {
    const { clockText } = await lib('installText');
    assert.deepEqual([0, 9000, 84000, 3725000, -5].map(clockText), ['0:00', '0:09', '1:24', '1:02:05', '0:00']);
  });
});

/* ── What the admin decides ───────────────────────────────────────── */

describe('which of the files about to be added install directly', () => {
  const chrome = { path: 'C:\\Chrome.exe', by: 'itself' };
  const printer = { path: 'C:\\Printer.exe', by: 'app' };
  const fonts = { path: 'C:\\Fonts.zip', by: null };
  const direct = async (choice) => {
    const { isDirect } = await lib('directChoice');
    return [chrome, printer, fonts].filter((item) => isDirect(choice, item));
  };

  it('none, until the switch is on; then all that can', async () => {
    const { NONE, chooseAll } = await lib('directChoice');
    assert.deepEqual(await direct(NONE), []);
    assert.deepEqual(await direct(chooseAll(true)), [chrome, printer], 'an archive is only ever downloaded');
    assert.deepEqual(await direct(chooseAll(false)), []);
  });

  it('any one of them can be the exception, and stop being it', async () => {
    const { NONE, chooseAll, chooseOne } = await lib('directChoice');
    assert.deepEqual(await direct(chooseOne(NONE, printer.path)), [printer]);
    const without = chooseOne(chooseAll(true), printer.path);
    assert.deepEqual(await direct(without), [chrome]);
    assert.deepEqual(await direct(chooseOne(without, printer.path)), [chrome, printer]);
  });

  it('files that make up one program install when one of them does', async () => {
    const { NONE, chooseAll, chooseOne, isDirectTogether } = await lib('directChoice');
    assert.equal(isDirectTogether(chooseAll(true), []), true, 'the switch works before a file is chosen');
    assert.equal(isDirectTogether(chooseAll(true), [chrome, fonts]), true, 'a setup and the files it needs');
    assert.equal(isDirectTogether(chooseAll(true), [fonts]), false);
    const marked = chooseOne(NONE, chrome.path);
    assert.equal(isDirectTogether(marked, [chrome]), true, 'still marked when the others were taken out again');
    assert.equal(isDirectTogether(marked, [chrome, fonts]), true, 'and when they are combined');
    assert.equal(isDirectTogether(chooseOne(chooseAll(true), chrome.path), [chrome]), false);
  });
});

describe('the wording of the option', () => {
  it('says who does what for one program', async () => {
    const { directText } = await lib('directText');
    const said = new Set();
    for (const by of ['itself', 'app', 'person', undefined]) {
      const [en, ar] = LANGS.map((lang) => directText({ on: true, by }, lang));
      assert.ok(en && !isArabic(en) && isArabic(ar), String(by));
      said.add(en);
    }
    const off = directText({ on: false, by: 'itself' }, 'en');
    const never = directText({ on: false, by: null }, 'en');
    assert.match(off, /Downloads/);
    assert.equal(said.add(off).add(never).size, 6, 'every case says something of its own');
  });

  it('says how many of several', async () => {
    const { directSummary } = await lib('directText');
    const say = (direct, able, total, lang = 'en') => directSummary({ direct, able, total }, lang);
    assert.match(say(0, 5, 6), /Downloads/);
    assert.match(say(4, 5, 6), /4\b.*\b2\b.*Downloads/, 'both halves are named');
    assert.match(say(2, 3, 3), /The other one is saved/);
    assert.doesNotMatch(say(6, 6, 6), /Downloads/);
    assert.equal(new Set([say(0, 5, 6), say(4, 5, 6), say(6, 6, 6), say(0, 0, 6)]).size, 4);
    for (const counts of [[0, 5, 6], [4, 5, 6], [6, 6, 6], [0, 0, 6]]) {
      assert.ok(isArabic(say(...counts, 'ar')) && !isArabic(say(...counts)));
    }
  });

  it('explains every way in which a change can fail', async () => {
    const { notChanged } = await lib('directText');
    const text = source('library.js');
    const body = text.slice(text.indexOf('function setDirectInstall'), text.indexOf('/* ── Exporting'));
    const reasons = new Set([...body.matchAll(/(?:reason: |return )'([a-z-]+)'/g)].map((match) => match[1]));
    assert.ok(reasons.size >= 4, [...reasons].join());
    const said = new Set();
    for (const reason of reasons) {
      const [en, ar] = LANGS.map((lang) => notChanged([{ name: 'VLC', reason }], lang));
      assert.ok(en.includes('VLC') && !isArabic(en) && isArabic(ar), reason);
      said.add(en);
    }
    assert.equal(said.size, reasons.size, 'each has a sentence of its own');
  });

  it('names a few programs, not a hundred', async () => {
    const { notChanged } = await lib('directText');
    const failed = Array.from({ length: 9 }, (_, i) => ({ name: `App ${i + 1}`, reason: 'read-only' }));
    assert.equal(notChanged([], 'en'), '');
    const said = notChanged(failed, 'en').replace(/[\u2068\u2069]/g, '');
    assert.match(said, /App 1, App 2, App 3 and 6 more/);
    assert.doesNotMatch(said, /App 4/);
  });
});

/* ── One program, wherever it is shown ────────────────────────────── */

describe('where a program stands', () => {
  const plain = { id: 'a', name: 'A', kind: 'install', directInstall: false };
  const direct = { ...plain, directInstall: true };
  const state = async (more) => (await lib('programState')).programState({ app: direct, lang: 'en', ...more });
  const does = async (more) => (await state(more)).action.do;

  it('offers what the admin chose for it', async () => {
    assert.equal(await does({ app: plain }), 'download');
    assert.equal(await does({ app: direct }), 'install');
    assert.equal((await state({ app: { ...direct, kind: 'run' } })).action.label, 'Run');
    assert.equal((await state({ app: direct })).state, 'idle');
  });

  it('can be left out until its setup has started, and only watched after that', async () => {
    for (const stage of ['waiting', 'copying', 'ready']) assert.equal(await does({ install: item('a', stage) }), 'skip', stage);
    for (const stage of ['installing', 'open', 'attention']) assert.equal(await does({ install: item('a', stage) }), 'watch', stage);
  });

  it('fills its ring while it is copied and keeps it full from then on', async () => {
    const percent = async (install) => (await state({ install })).percent;
    assert.equal(await percent(item('a', 'waiting')), 0);
    assert.equal(await percent(item('a', 'copying', { copied: 40, total: 100 })), 40);
    assert.equal(await percent(item('a', 'ready')), 100);
    assert.equal(await percent(item('a', 'installing')), 100);
  });

  it('shows how the install ended', async () => {
    const done = await state({ install: item('a', 'done') });
    assert.deepEqual([done.state, done.text, done.action.do], ['done', 'Installed', 'install']);
    const lost = await state({ install: item('a', 'failed', { reason: 'setup' }) });
    assert.deepEqual([lost.state, lost.text, lost.action.do], ['error', 'Not installed', 'retry']);
    assert.equal((await state({ install: item('a', 'skipped') })).state, 'idle');
  });

  it('still shows a download, and whatever is running comes first', async () => {
    const copying = { appId: 'a', stage: 'copying', percent: 30, copied: 30, total: 100 };
    assert.equal(await does({ app: plain, download: copying }), 'cancel');
    assert.equal((await state({ app: plain, download: copying })).percent, 30);
    assert.equal(await does({ app: plain, download: { appId: 'a', stage: 'done', total: 5 } }), 'reveal');
    assert.equal(await does({ app: plain, download: { appId: 'a', stage: 'error' } }), 'download');
    assert.equal(await does({ app: plain, download: { appId: 'a', stage: 'cancelled' } }), 'download');

    assert.equal(await does({ download: copying, install: item('a', 'done') }), 'cancel');
    assert.equal(await does({ download: { appId: 'a', stage: 'done' }, install: item('a', 'installing') }), 'watch');
  });

  it('can still be installed after its file was saved to Downloads', async () => {
    for (const stage of ['done', 'error', 'missing']) {
      const now = await state({ app: direct, download: { appId: 'a', stage, total: 5 } });
      assert.deepEqual([now.state, now.action.do], ['idle', 'install'], stage);
    }
  });
});

describe('the one button under a selection', () => {
  const saved = (id) => ({ id, name: id, directInstall: false });
  const direct = (id) => ({ id, name: id, directInstall: true });
  const take = async (apps, lang = 'en') => (await lib('programState')).takeAll(apps, lang);

  it('installs, downloads, or does both and says so', async () => {
    assert.equal((await take([saved('a'), saved('b')])).label, 'Download all');
    assert.equal((await take([direct('a'), direct('b')])).label, 'Install all');
    assert.equal((await take([direct('a'), saved('b'), direct('c')])).label, 'Install 2, download 1');
    assert.equal((await take([direct('a')])).label, 'Install');
    assert.equal((await take([saved('a')])).label, 'Download');
  });

  it('hands every program to where it belongs, in the order they were chosen', async () => {
    const { install, download } = await take([direct('a'), saved('b'), direct('c')]);
    assert.deepEqual(install.map((app) => app.id), ['a', 'c']);
    assert.deepEqual(download.map((app) => app.id), ['b']);
  });

  it('says it in Arabic as well', async () => {
    const { label } = await take([direct('a'), saved('b')], 'ar');
    assert.match(label, /[\u0600-\u06FF]/);
    assert.match(label, /1/);
  });
});
