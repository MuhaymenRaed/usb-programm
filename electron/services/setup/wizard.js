/**
 * What a person would press on a setup's page.
 * ─────────────────────────────────────────────────────────────────────────────
 * Most setups install without showing anything (setupType.js). A few cannot, or
 * ignore the request, and stand there with a "Next" button. Instead of waiting
 * for somebody to come and press it, the watcher describes the window and this
 * module says what to press.
 *
 * It is deliberately timid. It presses the way forward — Next, Install, I agree,
 * Finish — with the choices the setup proposes, and nothing else. Anything that
 * is a real decision goes to a person:
 *
 *   · a yes/no question, a message, an error
 *   · an existing installation offering to repair or remove itself
 *   · an "Accept / Decline" that is an offer and not a licence
 *   · a serial number, or any other field that has to be filled in
 *
 * On the last page it clears "run it now" and "show the readme", and chooses to
 * restart later: a technician installing twenty programs wants none of those.
 *
 * Pure rules, no Windows in here: a page goes in as plain data and the answer
 * comes out as plain data, which is what the tests feed it.
 *
 *   page   { title, text, controls: [{ id, type, name, enabled, on }] }
 *          type: button | check | radio | combo | edit | progress
 *   answer { steps: [{ do: 'press'|'select'|'clear', id, name }], last?, restart? }
 *        | { wait: true }                  nothing to press right now
 *        | { person: why }                 installed | question | message | offer | input
 *
 * nextStep() judges one page. Wizard goes through a whole setup with it: it
 * knows which page is in front, waits for a press to take effect, and notices
 * when it is getting nowhere (person: 'stuck' | 'unknown').
 */

/** A control's name as it is compared: no accelerators, arrows or variants. */
function plainName(name) {
  return String(name || '')
    .replace(/\(\s*&?[\p{L}\p{N}]\s*\)/gu, ' ') // "التالي (N)"
    .replace(/&/g, '')
    .replace(/[<>«»‹›←→…]|\.{2,}/g, ' ')
    .replace(/[\u0640\u064B-\u0652]/g, '') // tatweel and vowel marks
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const names = (...list) => new Set(list.map(plainName));

const FINISH = names('Finish', 'Done', 'إنهاء', 'انتهاء', 'إتمام', 'تم');
const INSTALL = names('Install', 'Install now', 'Start installation', 'Begin installation', 'Extract', 'تثبيت', 'تثبيت الآن', 'تنصيب', 'ثبّت');
const AGREE = names(
  'I agree', 'Agree', 'I accept', 'Accept', 'Accept and install', 'Agree and install', 'Agree and continue',
  'Accept and continue', 'I accept the agreement', 'أوافق', 'أقبل', 'قبول', 'أوافق وتابع',
);
const NEXT = names('Next', 'Continue', 'التالي', 'متابعة', 'استمرار');
const OK = names('OK', 'موافق', 'حسنًا', 'حسنا');
const CLOSE = names('Close', 'Exit', 'إغلاق', 'خروج');
const DECLINE = names('Decline', 'I decline', 'Disagree', 'I do not agree', 'I do not accept', 'Skip', 'No thanks', 'رفض', 'لا أوافق', 'تخطي');
const QUESTION = names(
  'Yes', 'No', 'Yes to all', 'No to all', 'Abort', 'Retry', 'Ignore', 'Try again',
  'نعم', 'لا', 'إعادة المحاولة', 'تجاهل', 'إحباط', 'حاول مجددًا',
);

/** Repair, remove, change: this program is on the PC already. */
const MAINTENANCE = /\b(uninstall|remove|repair|modify)\b|ازاله|اصلاح|الغاء التثبيت|تعديل/;

const ACCEPTS = /\b(accept|agree)\b|اوافق|اقبل|موافق علي/;
const REFUSES = /\b(not|don'?t|decline|disagree|never)\b|^لا |لا اوافق|لا اقبل|ارفض|غير موافق/;
const LICENCE = /licen[sc]e|agreement|terms|eula|privacy|ترخيص|اتفاقيه|شروط/;
const LANGUAGE = /language|لغه|اللغه/;
const THROUGH = /complete|success|finished|has been installed|بنجاح|اكتمل|انتهي/;

/** "Run it now", "Show the readme", "Visit our site" — on the last page only. */
const AFTERWARDS = /^(run|launch|start|open|show|view|visit|read|display)\b|readme|release notes|website|^شغل|تشغيل|عرض|زياره|^افتح|فتح/;
const RESTART_NOW = /\b(reboot|restart)\b|(اعاده|اعد|ساعيد) (ال)?تشغيل/;
const LATER = /\b(later|manually)\b|^no\b|لاحق|يدويا/;
/** Inno Setup asks for whom to install, and marks the answer it would give. */
const RECOMMENDED = /^(install|تثبيت|التثبيت) .*\((recommended|مستحسن)\)$/;

function nextStep(page) {
  const controls = (page.controls || []).map((control) => ({ ...control, plain: plainName(control.name) }));
  const text = plainName(`${page.title || ''} ${page.text || ''}`);

  const buttons = controls.filter((c) => c.type === 'button');
  const ready = buttons.filter((c) => c.enabled);
  const choices = controls.filter((c) => c.type === 'radio' || c.type === 'check');
  const find = (set) => ready.find((c) => set.has(c.plain));
  const step = (what, control) => ({ do: what, id: control.id, name: control.name });

  if ([...buttons, ...choices.filter((c) => c.type === 'radio')].some((c) => c.enabled && MAINTENANCE.test(c.plain))) {
    return { person: 'installed' };
  }

  // The licence: choose "I accept" first, whatever Next looks like meanwhile.
  const accept = choices.find((c) => c.enabled && ACCEPTS.test(c.plain) && !REFUSES.test(c.plain));
  if (accept && !accept.on) return { steps: [step('select', accept)] };

  const recommended = ready.find((c) => RECOMMENDED.test(c.plain));
  if (recommended) return { steps: [step('press', recommended)] };

  // Arabic setups label "I agree" with the same word as "OK".
  const agree = find(AGREE) || (LICENCE.test(text) && buttons.length > 1 && find(OK));
  if (agree) {
    // A bare "Accept / Decline" is as often an unwanted extra as a licence.
    const offer = find(DECLINE) && !LICENCE.test(text);
    return offer ? { person: 'offer' } : { steps: [step('press', agree)] };
  }

  if (ready.some((c) => QUESTION.has(c.plain))) return { person: 'question' };

  const install = find(INSTALL);
  if (install) return { steps: [step('press', install)] };

  const next = find(NEXT);
  if (next) return { steps: [step('press', next)] };

  const finish = find(FINISH);
  if (finish) {
    const steps = choices
      .filter((c) => c.type === 'check' && c.enabled && c.on && AFTERWARDS.test(c.plain))
      .map((c) => step('clear', c));

    const restarts = choices.some((c) => RESTART_NOW.test(c.plain) && !LATER.test(c.plain));
    const later = choices.find((c) => c.type === 'radio' && c.enabled && LATER.test(c.plain));
    if (restarts && later && !later.on) steps.push(step('select', later));
    if (restarts && !later) return { person: 'question' };

    steps.push(step('press', finish));
    return { steps, last: true, ...(restarts ? { restart: true } : {}) };
  }

  const ok = find(OK);
  if (ok) {
    const askingLanguage = controls.some((c) => c.type === 'combo') && LANGUAGE.test(text);
    return askingLanguage ? { steps: [step('press', ok)] } : { person: 'message' };
  }

  const close = find(CLOSE);
  if (close) return THROUGH.test(text) ? { steps: [step('press', close)], last: true } : { person: 'message' };

  // Next is there but switched off while a field stands open: it wants typing.
  const waitingForInput = controls.some((c) => c.type === 'edit' && c.enabled)
    && !controls.some((c) => c.type === 'progress')
    && buttons.some((c) => !c.enabled && (NEXT.has(c.plain) || INSTALL.has(c.plain)));
  if (waitingForInput) return { person: 'input' };

  return { wait: true };
}

/** A press takes a moment to show; pressing again before that skips a page. */
const REPEAT_AFTER = 2500;
const REPEATS = 3;
/** Pages change in steps. Only one that stays is worth calling somebody for. */
const SETTLED = 2500;
/** A window that offers nothing to press, while nothing is being installed. */
const UNKNOWN_AFTER = 20000;
const MOST_PRESSES = 60;

class Wizard {
  constructor({ clock = Date.now } = {}) {
    this.clock = clock;
    this.restart = false;
    this.finished = false;
    this.presses = 0;
    this.last = null; //   { print, at, times }: what was pressed last
    this.settling = null; // { print, since }: a page waiting to be judged
    this.idleSince = null;
  }

  /**
   * @param {object[]} pages            the setup's open windows, front ones last
   * @param {object}   [state]
   * @param {boolean}  [state.working]  it is busy, whatever its window shows
   * @returns {{ steps } | { wait: true } | { person, window, text }}
   */
  see(pages, { working = true } = {}) {
    // A dialog switches off the window behind it, so what is on is in front.
    const seen = pages.filter((page) => page.enabled).map((page) => ({ page, answer: nextStep(page) }));
    if (seen.length === 0) return this.wait();

    const { page, answer } = seen.find((s) => s.answer.steps) || seen.find((s) => s.answer.person) || seen[seen.length - 1];
    const print = fingerprint(page);
    if (answer.steps) return this.take(page, print, answer);
    if (answer.person) return this.hasSettled(print) ? this.call(answer.person, page) : { wait: true };

    // Nothing to press. Fine while it copies files; otherwise this may be a
    // window drawn by hand, whose buttons cannot be seen from outside.
    if (working || page.controls.some((c) => c.type === 'progress')) return this.wait();
    this.idleSince ??= this.clock();
    return this.clock() - this.idleSince >= UNKNOWN_AFTER ? this.call('unknown', page) : { wait: true };
  }

  take(page, print, { steps, last, restart }) {
    const now = this.clock();
    const again = this.last?.print === print;
    if (again && now - this.last.at < REPEAT_AFTER) return { wait: true };
    if ((again && this.last.times >= REPEATS) || this.presses >= MOST_PRESSES) return this.call('stuck', page);

    this.last = { print, at: now, times: again ? this.last.times + 1 : 1 };
    this.presses += 1;
    this.settling = null;
    this.idleSince = null;
    if (last) this.finished = true;
    if (restart) this.restart = true;
    return { steps };
  }

  hasSettled(print) {
    if (this.settling?.print !== print) this.settling = { print, since: this.clock() };
    return this.clock() - this.settling.since >= SETTLED;
  }

  wait() {
    this.settling = null;
    this.idleSince = null;
    return { wait: true };
  }

  call(person, page) {
    return { person, window: page.window, text: excerpt(page.text) };
  }
}

const fingerprint = (page) => JSON.stringify([
  page.window, page.title, page.text, page.controls.map((c) => [c.type, c.name, c.enabled, c.on]),
]);

/** What a message says, short enough to be repeated in the app. */
function excerpt(text) {
  const whole = String(text || '').replace(/\s+/g, ' ').trim();
  return whole.length > 220 ? `${whole.slice(0, 219).trimEnd()}…` : whole;
}

module.exports = { nextStep, plainName, Wizard };
