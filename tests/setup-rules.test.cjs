/**
 * The rules direct installs run by, on their own: what an exit code means, which
 * processes are part of a setup, and which button a person would have pressed.
 */
const assert = require('node:assert/strict');
const { describe, test } = require('node:test');

const { readExitCode } = require('../electron/services/setup/exitCodes');

describe('what an exit code says', () => {
  test('zero is installed', () => {
    assert.deepEqual(readExitCode(0), { result: 'done' });
  });

  test('restart codes are installed, with a restart owed', () => {
    for (const code of [3010, 1641]) assert.deepEqual(readExitCode(code), { result: 'done', restart: true });
    assert.deepEqual(readExitCode(8, { type: 'inno' }), { result: 'failed', reason: 'restart-first', code: 8 });
  });

  test('the same or a newer version being there already is not a failure', () => {
    assert.deepEqual(readExitCode(1638), { result: 'done', already: true });
    assert.deepEqual(readExitCode(2359302, { type: 'msu' }), { result: 'done', already: true });
  });

  test('bundles report Windows codes wrapped as HRESULT', () => {
    assert.deepEqual(readExitCode(0x80070666), { result: 'done', already: true }); // 1638
    assert.deepEqual(readExitCode(-2147023258), { result: 'done', already: true }); // the same, signed
    assert.deepEqual(readExitCode(0x80070642), { result: 'closed' }); // 1602
    assert.deepEqual(readExitCode(0x80070bc2), { result: 'done', restart: true }); // 3010
  });

  test('Windows Installer being busy is worth waiting for', () => {
    assert.deepEqual(readExitCode(1618), { result: 'busy' });
  });

  test('a person closing the window is not an error', () => {
    assert.deepEqual(readExitCode(1602), { result: 'closed' });
    assert.deepEqual(readExitCode(1, { type: 'nsis', window: true }), { result: 'closed' });
    assert.deepEqual(readExitCode(2, { type: 'inno' }), { result: 'closed' });
    assert.deepEqual(readExitCode(5, { type: 'inno' }), { result: 'closed' });
  });

  test('without a window nobody can have closed it: code 1 is a failure', () => {
    assert.deepEqual(readExitCode(1, { type: 'nsis' }), { result: 'failed', reason: 'setup', code: 1 });
    assert.deepEqual(readExitCode(2, { type: 'nsis' }), { result: 'failed', reason: 'setup', code: 2 });
  });

  test('permission refused inside the setup', () => {
    assert.deepEqual(readExitCode(1223), { result: 'declined' });
  });

  test('failures carry a reason that can be put into words', () => {
    assert.equal(readExitCode(1603).reason, 'setup');
    assert.equal(readExitCode(1603).code, 1603);
    assert.equal(readExitCode(1619).reason, 'damaged');
    assert.equal(readExitCode(1625).reason, 'blocked');
    assert.equal(readExitCode(1633).reason, 'wrong-pc');
    assert.equal(readExitCode(5100).reason, 'wrong-pc');
    assert.equal(readExitCode(0x80240017, { type: 'msu' }).reason, 'wrong-pc');
    assert.equal(readExitCode(0xc0000005).reason, 'crashed');
    assert.equal(readExitCode(0xc0000135).reason, 'crashed');
  });

  test('no code at all (ended from outside) is a failure, not a success', () => {
    assert.deepEqual(readExitCode(null), { result: 'failed', reason: 'ended', code: null });
  });

  test('a script reports whatever its last command did', () => {
    assert.deepEqual(readExitCode(0, { type: 'script' }), { result: 'done' });
    assert.deepEqual(readExitCode(128, { type: 'script' }), { result: 'done', code: 128 });
    // These two mean what they say.
    assert.equal(readExitCode(1, { type: 'reg' }).result, 'failed');
    assert.equal(readExitCode(1, { type: 'ps1' }).result, 'failed');
  });

  test('a program that is not a setup has simply been closed again', () => {
    assert.deepEqual(readExitCode(0, { type: 'program' }), { result: 'done' });
    assert.deepEqual(readExitCode(1, { type: 'program' }), { result: 'done' });
    assert.equal(readExitCode(0xc0000005, { type: 'program' }).result, 'failed');
  });
});

const { nextStep, plainName } = require('../electron/services/setup/wizard');

/** A setup window as the watcher describes it, from a short list of controls. */
function page({ title = 'Example Setup', text = '', buttons = [], checks = [], radios = [], combo = false, progress = false }) {
  const controls = [];
  const add = (type, spec) => {
    const [name, { off = false, on = false } = {}] = Array.isArray(spec) ? spec : [spec];
    controls.push({ id: `${type}:${name}`, type, name, enabled: !off, on });
  };
  buttons.forEach((b) => add('button', b));
  checks.forEach((c) => add('check', c));
  radios.forEach((r) => add('radio', r));
  if (combo) add('combo', 'Language');
  if (progress) add('progress', 'Progress');
  return { title, text, controls };
}
const press = (name) => ({ do: 'press', id: `button:${name}`, name });
const steps = (spec) => nextStep(page(spec)).steps;
const person = (spec) => nextStep(page(spec)).person;

describe('pressing Next in the technician\'s place', () => {
  test('names are compared without accelerators, arrows and spelling variants', () => {
    assert.equal(plainName('&Next >'), 'next');
    assert.equal(plainName('< &Back'), 'back');
    assert.equal(plainName('التالي (&N) >'), 'التالي');
    assert.equal(plainName('إنهاء'), plainName('انهاء'));
    assert.equal(plainName('  Install   Now… '), 'install now');
  });

  test('the ordinary pages, in English and Arabic', () => {
    assert.deepEqual(steps({ buttons: ['&Next >', 'Cancel'] }), [press('&Next >')]);
    assert.deepEqual(steps({ buttons: ['< &Back', '&Next >', 'Cancel'] }), [press('&Next >')]);
    assert.deepEqual(steps({ buttons: ['< Back', 'Install', 'Cancel'] }), [press('Install')]);
    assert.deepEqual(steps({ buttons: ['السابق', 'التالي >', 'إلغاء الأمر'] }), [press('التالي >')]);
    assert.deepEqual(steps({ buttons: ['تثبيت', 'إلغاء'] }), [press('تثبيت')]);
    assert.deepEqual(steps({ buttons: ['I &Agree', 'Cancel'] }), [press('I &Agree')]);
    assert.deepEqual(steps({ buttons: [['< Back', { off: true }], '&Finish', ['Cancel', { off: true }]] }), [press('&Finish')]);
  });

  test('the licence is accepted first, then Next', () => {
    const licence = (accepted) => ({
      text: 'License Agreement. Please read the following.',
      radios: [['I &accept the agreement', { on: accepted }], ['I &do not accept the agreement', { on: !accepted }]],
      buttons: ['< Back', ['&Next >', { off: !accepted }], 'Cancel'],
    });
    assert.deepEqual(steps(licence(false)), [{ do: 'select', id: 'radio:I &accept the agreement', name: 'I &accept the agreement' }]);
    assert.deepEqual(steps(licence(true)), [press('&Next >')]);

    const box = (on) => ({ checks: [['أوافق على شروط الترخيص', { on }]], buttons: [['التالي', { off: !on }], 'إلغاء'] });
    assert.equal(steps(box(false))[0].do, 'select');
    assert.deepEqual(steps(box(true)), [press('التالي')]);
  });

  test('"I do not accept" is never what gets chosen', () => {
    const only = { radios: [['I do not accept the terms', { on: true }]], buttons: [['Next', { off: true }], 'Cancel'] };
    assert.equal(steps(only), undefined);
  });

  test('the last page: nothing is launched and the PC is not restarted', () => {
    assert.deepEqual(
      steps({ checks: [['&Run Example', { on: true }], ['Show &Readme', { on: true }], ['Create a desktop icon', { on: true }]], buttons: ['&Finish'] }),
      [
        { do: 'clear', id: 'check:&Run Example', name: '&Run Example' },
        { do: 'clear', id: 'check:Show &Readme', name: 'Show &Readme' },
        press('&Finish'),
      ],
    );
    const restart = nextStep(page({
      radios: [['Reboot now', { on: true }], ['I want to manually reboot later', {}]],
      buttons: ['&Finish'],
    }));
    assert.deepEqual(restart.steps.map((s) => s.name), ['I want to manually reboot later', '&Finish']);
    assert.equal(restart.restart, true);
  });

  test('options on earlier pages are left as the setup proposes them', () => {
    assert.deepEqual(
      steps({ checks: [['Run at Windows startup', { on: true }]], buttons: ['Next', 'Cancel'] }),
      [press('Next')],
    );
  });

  test('a language question is answered with the proposed language', () => {
    assert.deepEqual(steps({ title: 'Installer Language', text: 'Please select a language.', combo: true, buttons: ['OK', 'Cancel'] }), [press('OK')]);
  });

  // Word for word from the Arabic language files of NSIS and Inno Setup.
  test('Arabic setups say things their own way', () => {
    const licence = 'إتفاقية‏ الترخيص. الرجاء مراجعة إتفاقية‏ الترخيص قبل تنصيب البرنامج.';
    assert.deepEqual(steps({ text: licence, buttons: ['< ال&سابق', 'موافق&', 'إلغاء'] }), [press('موافق&')]);
    assert.equal(steps({ text: licence, checks: ['&أوافق على شروط اتفاقية الترخيص'], buttons: [['ال&تالي >', { off: true }]] })[0].do, 'select');
    assert.deepEqual(
      steps({
        radios: [['قرأت وأ&وافق على كل ما ذكر في هذه الإتفاقية', {}], ['أنا &لا أوافق على هذه الإتفاقية', { on: true }]],
        buttons: [['ال&تالي >', { off: true }], 'إلغاء الأمر'],
      }).map((s) => s.name),
      ['قرأت وأ&وافق على كل ما ذكر في هذه الإتفاقية'],
    );
    assert.deepEqual(steps({ buttons: ['< ال&سابق', '&تنصيب', 'إلغاء'] }), [press('&تنصيب')]);
    assert.deepEqual(
      steps({ checks: [['&شغل المثال', { on: true }], ['اعرض& أقرأني', { on: true }]], buttons: ['&إنهاء'] }).map((s) => `${s.do} ${s.name}`),
      ['clear &شغل المثال', 'clear اعرض& أقرأني', 'press &إنهاء'],
    );
    assert.deepEqual(steps({ text: 'إنتهى التنصيب', buttons: ['إ&غلاق'] }), [press('إ&غلاق')]);
    for (const [now, later] of [
      ['أعد التشغيل الآن', 'أرغب في إعادة تشغيل الجهاز في وقت لاحق'],
      ['&نعم أعد تشغيل الكومبيوتر الآن', '&لا، سأعيد تشغيل الكمبيوتر لاحقًا'],
      ['&Yes, restart the computer now', '&No, I will restart the computer later'],
    ]) {
      const last = nextStep(page({ radios: [[now, { on: true }], [later, {}]], buttons: ['إ&نهاء'] }));
      assert.deepEqual(last.steps.map((s) => s.name), [later, 'إ&نهاء']);
      assert.equal(last.restart, true);
    }
  });

  test('"for all users or only for me" takes what the setup recommends', () => {
    assert.deepEqual(
      steps({ title: 'Select Setup Install Mode', buttons: ['Install for &all users (recommended)', 'Install for &me only', 'Cancel'] }),
      [press('Install for &all users (recommended)')],
    );
    assert.deepEqual(
      steps({ buttons: ['تثبيت ل&كافة المستخدمين', 'تثبيت في حسابي &فقط (مستحسن)', 'إلغاء الأمر'] }),
      [press('تثبيت في حسابي &فقط (مستحسن)')],
    );
  });

  test('while it copies files there is nothing to press', () => {
    assert.deepEqual(nextStep(page({ progress: true, buttons: [['< Back', { off: true }], ['Next >', { off: true }], 'Cancel'] })), { wait: true });
    assert.deepEqual(nextStep(page({ buttons: ['Cancel'] })), { wait: true });
    assert.deepEqual(nextStep(page({})), { wait: true });
  });

  test('"Close" is pressed only once the setup says it is through', () => {
    assert.deepEqual(steps({ text: 'Installation completed successfully.', buttons: ['Close'] }), [press('Close')]);
    assert.deepEqual(steps({ text: 'تم التثبيت بنجاح', buttons: ['إغلاق'] }), [press('إغلاق')]);
    assert.equal(person({ text: 'Setup could not find the device.', buttons: ['Close'] }), 'message');
  });

  test('questions and messages are left to a person', () => {
    assert.equal(person({ text: 'Remove all user data?', buttons: ['Yes', 'No'] }), 'question');
    assert.equal(person({ text: 'هل تريد المتابعة؟', buttons: ['نعم', 'لا'] }), 'question');
    assert.equal(person({ text: 'Please close Google Chrome.', buttons: ['OK'] }), 'message');
    assert.equal(person({ text: 'الرجاء إغلاق البرنامج', buttons: ['موافق'] }), 'message');
    assert.equal(person({ text: 'Error writing file', buttons: ['Abort', 'Retry', 'Ignore'] }), 'question');
  });

  test('an existing installation is never removed or repaired on its own', () => {
    assert.equal(person({ radios: [['Repair', { on: true }], ['Remove', {}]], buttons: ['Next', 'Cancel'] }), 'installed');
    assert.equal(person({ buttons: ['Install', 'Uninstall'] }), 'installed');
    assert.equal(person({ radios: ['إصلاح', 'إزالة'], buttons: ['التالي'] }), 'installed');
  });

  test('an offer with Accept and Decline is not a licence', () => {
    assert.equal(person({ text: 'Get the Search Toolbar for faster browsing!', buttons: ['Accept', 'Decline'] }), 'offer');
    assert.deepEqual(steps({ text: 'End User License Agreement', buttons: ['Accept', 'Decline'] }), [press('Accept')]);
  });

  test('a serial number cannot be guessed', () => {
    const asks = page({ text: 'Enter your serial number', buttons: [['Next >', { off: true }], 'Cancel'] });
    asks.controls.push({ id: 'edit:1', type: 'edit', name: 'Serial', enabled: true, on: false });
    assert.equal(nextStep(asks).person, 'input');
  });
});

const { ProcessTree } = require('../electron/services/setup/processTree');

describe('which processes are part of a setup', () => {
  const dir = 'C:\\Users\\T\\AppData\\Local\\Temp\\sajad-tech-setup\\s1\\3';
  const temp = ['C:\\Users\\T\\AppData\\Local\\Temp', 'C:\\Windows\\Temp'];
  const at = (seconds) => 1_000_000 + seconds * 1000;
  const proc = (pid, parent, path, started) => ({ pid, parent, path, started: at(started) });
  const make = () => new ProcessTree({ root: 100, startedAt: at(10), dir, temp });
  const pids = (list) => list.map((p) => p.pid).sort((a, b) => a - b);

  const setup = proc(100, 50, `${dir}\\Setup.exe`, 10);
  const strangers = [proc(50, 1, 'C:\\App\\App.exe', 0), proc(60, 1, 'C:\\Windows\\explorer.exe', 0)];

  test('the setup, its children and their children', () => {
    const tree = make();
    const now = tree.update([...strangers, setup, proc(101, 100, `${temp[0]}\\is-1\\Setup.tmp`, 11), proc(102, 101, 'C:\\Windows\\System32\\cmd.exe', 12)]);
    assert.equal(now.root, true);
    assert.deepEqual(pids(now.ours), [100, 101, 102]);
    assert.equal(now.through, false);
  });

  test('a setup that hands over and exits is not through yet', () => {
    const tree = make();
    tree.update([...strangers, setup, proc(101, 100, `${temp[0]}\\x\\real.exe`, 11)]);
    const now = tree.update([...strangers, proc(101, 100, `${temp[0]}\\x\\real.exe`, 11)]);
    assert.equal(now.root, false);
    assert.equal(now.through, false, 'the child still installs');
    assert.equal(tree.update(strangers).through, true);
  });

  test('grandchildren are followed even when the link between them is gone', () => {
    const tree = make();
    tree.update([setup, proc(101, 100, `${dir}\\boot.exe`, 11)]);
    const now = tree.update([proc(102, 101, 'C:\\Windows\\System32\\msiexec.exe', 12)]);
    assert.deepEqual(pids(now.ours), [102]);
    assert.equal(now.through, false, 'Windows Installer is still at work for it');
  });

  test('a child seen too late is recognised by where it runs from', () => {
    const tree = make();
    tree.update([setup]);
    // Its parent lived for a moment between two looks: nobody saw it.
    const orphanInDir = proc(130, 129, `${dir}\\bin\\stage2.exe`, 12);
    const orphanInTemp = proc(131, 129, `${temp[1]}\\stage3.exe`, 12);
    assert.deepEqual(pids(tree.update([orphanInDir, orphanInTemp]).ours), [130, 131]);
  });

  test('other people\'s processes in the temp folder are not ours', () => {
    const tree = make();
    const older = proc(140, 9, `${temp[0]}\\someone.exe`, 2); // from before the setup
    const elsewhere = [proc(60, 1, 'C:\\Windows\\explorer.exe', 0), proc(141, 60, `${temp[0]}\\browser-dl.exe`, 12)];
    assert.deepEqual(pids(tree.update([setup, older, ...elsewhere]).ours), [100]);
  });

  test('nor is what they started there before they left', () => {
    const tree = make();
    const look = (seconds, ...list) => pids(tree.update([...strangers, setup, ...list], null, at(seconds)).ours);
    // Another setup, opened by hand: it starts its second half and is gone.
    look(12.5, proc(142, 60, 'E:\\Other Setup.exe', 12));
    assert.deepEqual(look(13.5, proc(143, 142, `${temp[0]}\\other\\real.exe`, 13)), [100]);
    assert.deepEqual(look(14.5, proc(144, 143, `${temp[0]}\\other\\more.exe`, 14)), [100]);
    // Windows hands out numbers again: later on, this one may have been ours.
    assert.deepEqual(look(21, proc(145, 142, `${temp[0]}\\is-2\\part.exe`, 20)), [100, 145]);
  });

  test('one that nobody saw being started is waited for, but it may be somebody else\'s', () => {
    const tree = make();
    tree.update([...strangers, setup]);
    const certain = [setup, proc(132, 100, `${temp[0]}\\is-1\\Setup.tmp`, 11), proc(130, 129, `${dir}\\bin\\stage2.exe`, 12)];
    const stray = proc(131, 128, `${temp[0]}\\stage3.exe`, 12);
    const now = tree.update([...strangers, ...certain, stray, proc(133, 131, `${temp[0]}\\stage4.exe`, 13)]);
    assert.deepEqual(pids(now.working), [100, 130, 131, 132, 133]);
    assert.deepEqual(pids(now.certain), [100, 130, 132]);
  });

  test('the program that was just installed may keep running', () => {
    const tree = make();
    tree.update([setup]);
    const now = tree.update([proc(150, 100, 'C:\\Program Files\\Example\\Example.exe', 40)]);
    assert.deepEqual(pids(now.ours), [150]);
    assert.equal(now.through, true, 'nobody waits for it to be closed');
    assert.deepEqual(pids(now.working), []);
  });

  test('one that Windows tells nothing about is waited for', () => {
    const tree = make();
    tree.update([setup]);
    // It started itself once more as administrator, and we are not one.
    const elevated = proc(170, 100, null, 12);
    const now = tree.update([...strangers, elevated], at(13));
    assert.deepEqual([pids(now.working), now.through], [[170], false]);
    // Or it left while the list was made, after starting somebody who is not in it yet.
    const next = proc(171, 170, `${temp[0]}\\x\\real.exe`, 14);
    assert.deepEqual(pids(tree.update([...strangers, next], at(13)).working), [171]);
    assert.equal(tree.update(strangers, at(13)).through, true);
  });

  test('a process number given to somebody else is not the setup any more', () => {
    const tree = make();
    tree.update([setup]);
    const reused = proc(100, 60, 'C:\\Windows\\System32\\notepad.exe', 99);
    const now = tree.update([reused], at(50));
    assert.equal(now.root, false);
    assert.deepEqual(pids(now.ours), []);
    assert.equal(now.through, true);
  });

  test('the same when the setup was over before the first look', () => {
    const now = make().update([proc(100, 60, 'C:\\Windows\\System32\\notepad.exe', 11)], at(10.5));
    assert.deepEqual([now.root, pids(now.ours), now.through], [false, [], true]);
  });

  test('nor are the children of whoever has its number now', () => {
    const tree = make();
    tree.update([...strangers, setup]);
    const next = proc(100, 60, 'C:\\Windows\\System32\\cmd.exe', 30);
    const child = proc(160, 100, `${temp[0]}\\else\\where.exe`, 31);
    const now = tree.update([...strangers, next, child], at(20));
    assert.deepEqual([now.root, pids(now.ours), now.through], [false, [], true]);
  });

  test('nor those of whoever has the number of something it started', () => {
    const helper = proc(101, 100, `${temp[0]}\\is-1\\Setup.tmp`, 11);
    const child = proc(161, 101, `${temp[0]}\\else\\where.exe`, 31);
    const after = (...list) => {
      const tree = make();
      tree.update([...strangers, setup, helper], null, at(12));
      tree.update([...strangers, setup], null, at(20));
      const { ours, certain } = tree.update([...strangers, setup, child, ...list], null, at(32));
      return [pids(ours), pids(certain)];
    };
    assert.deepEqual(after(proc(101, 60, 'C:\\Windows\\System32\\cmd.exe', 30)), [[100], [100]]);
    assert.deepEqual(after(), [[100, 161], [100]], 'when that one came and went unseen, nobody can tell');
  });

  test('somebody Windows left out of one list is still there', () => {
    const tree = make();
    const helper = proc(101, 100, 'C:\\Windows\\System32\\cmd.exe', 11);
    tree.update([...strangers, setup, helper], null, at(12));
    tree.update([...strangers, setup], null, at(13));
    tree.update([...strangers, setup, helper], null, at(14));
    const now = tree.update([...strangers, proc(102, 101, `${temp[0]}\\x\\real.exe`, 14.5)], at(15), at(15));
    assert.deepEqual(pids(now.certain), [102]);
  });

  test('a list that still shows the setup is older than the news of its end', () => {
    const tree = make();
    // It started its second half and left while the answer was on its way.
    assert.equal(tree.update([...strangers, setup], at(10.4)).through, false);
    const now = tree.update([...strangers, proc(101, 100, `${temp[0]}\\x\\real.exe`, 10.3)], at(10.4));
    assert.deepEqual([pids(now.ours), now.through], [[101], false]);
  });

  test('what it started is recognised even when it was over before the first look', () => {
    const now = make().update([...strangers, proc(102, 100, 'C:\\Windows\\System32\\msiexec.exe', 10.3)], at(10.4));
    assert.deepEqual([pids(now.ours), now.through], [[102], false]);
  });

  test('Windows\' clock and ours may differ a little', () => {
    const tree = make();
    tree.update([...strangers, setup]);
    // Started just before the setup left, and by the numbers just after.
    const next = proc(101, 100, `${temp[0]}\\x\\real.exe`, 20.02);
    assert.deepEqual(pids(tree.update([...strangers, next], at(20)).certain), [101]);
  });

  test('nothing is decided from an empty list: that is a failed look', () => {
    const tree = make();
    tree.update([setup]);
    assert.equal(tree.update([]).through, false);
  });
});

const { Wizard } = require('../electron/services/setup/wizard');

describe('going through a setup page by page', () => {
  const at = { now: 0 };
  const start = () => { at.now = 0; return new Wizard({ clock: () => at.now }); };
  const later = (ms) => { at.now += ms; };
  const open = (spec, more = {}) => ({ window: 1, pid: 100, enabled: true, ...page(spec), ...more });
  const pressed = (answer) => answer.steps?.map((s) => s.name);

  const welcome = open({ text: 'Welcome', buttons: ['Next >', 'Cancel'] });
  const folder = open({ text: 'Where to', buttons: ['< Back', 'Install', 'Cancel'] });

  test('one press per page, however often it is looked at', () => {
    const wizard = start();
    assert.deepEqual(pressed(wizard.see([welcome])), ['Next >']);
    later(500);
    assert.deepEqual(wizard.see([welcome]), { wait: true }, 'the press may still be on its way');
    later(500);
    assert.deepEqual(pressed(wizard.see([folder])), ['Install']);
  });

  test('a press that was lost is repeated, but not for ever', () => {
    const wizard = start();
    wizard.see([welcome]);
    for (let i = 0; i < 2; i += 1) {
      later(3000);
      assert.deepEqual(pressed(wizard.see([welcome])), ['Next >']);
    }
    later(3000);
    assert.deepEqual(wizard.see([welcome]), { person: 'stuck', window: 1, text: 'Welcome' });
  });

  test('a page still being drawn is given a moment before anyone is called', () => {
    const wizard = start();
    const message = open({ title: 'Example', text: 'Please close Chrome.\n', buttons: ['OK'] }, { window: 7 });
    assert.deepEqual(wizard.see([message]), { wait: true });
    later(1000);
    assert.deepEqual(wizard.see([message]), { wait: true });
    later(2000);
    assert.deepEqual(wizard.see([message]), { person: 'message', window: 7, text: 'Please close Chrome.' });
  });

  test('once the person has answered, it goes on by itself', () => {
    const wizard = start();
    const message = open({ text: 'Close Chrome', buttons: ['OK'] });
    wizard.see([message]);
    later(5000);
    assert.ok(wizard.see([message]).person);
    assert.deepEqual(pressed(wizard.see([folder])), ['Install']);
  });

  test('a dialog in front of the page is answered first: the page behind it is switched off', () => {
    const wizard = start();
    const behind = { ...welcome, enabled: false };
    const language = open({ title: 'Installer Language', combo: true, buttons: ['OK', 'Cancel'] }, { window: 2 });
    assert.deepEqual(pressed(wizard.see([behind, language])), ['OK']);
  });

  test('a window without a single known button is noticed once nothing moves any more', () => {
    const wizard = start();
    const drawn = open({ title: 'Fancy Setup' });
    for (let s = 0; s < 40; s += 1) { assert.deepEqual(wizard.see([drawn], { working: true }), { wait: true }); later(1000); }
    for (let s = 0; s < 19; s += 1) { assert.deepEqual(wizard.see([drawn], { working: false }), { wait: true }); later(1000); }
    later(3000);
    assert.equal(wizard.see([drawn], { working: false }).person, 'unknown');
  });

  test('a page that only shows progress is never called stuck', () => {
    const wizard = start();
    const copying = open({ text: 'Installing', progress: true, buttons: ['Cancel'] });
    for (let s = 0; s < 120; s += 1) { assert.deepEqual(wizard.see([copying], { working: false }), { wait: true }); later(1000); }
  });

  test('no window, nothing to do', () => {
    assert.deepEqual(start().see([]), { wait: true });
  });

  test('remembers that a restart is owed and that the end was reached', () => {
    const wizard = start();
    assert.equal(wizard.finished, false);
    wizard.see([open({ radios: [['Reboot now', { on: true }], ['I want to manually reboot later', {}]], buttons: ['Finish'] })]);
    assert.equal(wizard.restart, true);
    assert.equal(wizard.finished, true);
  });

  test('a setup that runs in circles ends up with a person', () => {
    const wizard = start();
    let answer;
    for (let i = 0; i < 80 && !answer?.person; i += 1) {
      answer = wizard.see([open({ text: `page ${i}`, buttons: ['Next'] })]);
      later(800);
    }
    assert.equal(answer.person, 'stuck');
  });
});
