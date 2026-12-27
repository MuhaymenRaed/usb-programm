import React, { memo, useEffect, useRef, useState } from 'react';
import AppIcon from './AppIcon.jsx';
import { useLang } from '../context/LangContext.jsx';
import { useInstallList, useInstallStatus, useInstallWindowOpen, useInstalls } from '../context/InstallsContext.jsx';
import { useFollow, useGlide } from '../hooks/useGlide.js';
import { LOST, PENDING, inFrontOf, inOrder, justInstalled, percentCopied, tally } from '../lib/installList.js';
import { canOpenByHand, clockText, explain, frontText, nameOf, stageText, summary } from '../lib/installText.js';
import { inlineSize } from '../lib/stageLabels.js';

/**
 * The install window — follows the programs the app installs by itself.
 *
 * On one side, large, the program whose turn it is: the gold ring from the
 * brand's portrait fills while the program arrives, goes round while it is
 * installed and closes when it is. On the other side, quiet, the whole list.
 *
 * It never has to be watched. The list lives in the main process, so this window
 * can be sent to the background at any time (InstallPill brings it back), and
 * nothing in it is needed for the next program to start — except where a setup
 * asks for a decision, and then the others go on meanwhile.
 *
 * Only true things are shown: a percentage while a file is copied, because that
 * can be measured, and the time while a setup runs, because it cannot.
 */
export default function InstallModal() {
  const { lang } = useLang();
  const list = useInstallList();
  const open = useInstallWindowOpen();

  // A list that was put away is still needed while the window fades out.
  const last = useRef(list);
  if (list.items.length > 0) last.current = list;
  if (last.current.items.length === 0) return null;
  return <InstallWindow list={last.current} open={open} lang={lang} />;
}

/** How long a program that was just installed keeps its place, in ms. */
const BEAT = 1100;

/**
 * What is in front — and for one beat what was, when it was installed.
 * `next` is then the id of the one that waits for its place.
 */
function useFront(list) {
  const front = inFrontOf(list);
  const id = front.item?.id;
  const [seen, setSeen] = useState({ id, kept: null });
  const now = seen.id === id ? seen : { id, kept: justInstalled(seen.id, front, list.items) };
  if (now !== seen) setSeen(now);

  useEffect(() => {
    if (!now.kept) return undefined;
    const timer = setTimeout(() => setSeen({ id, kept: null }), BEAT);
    return () => clearTimeout(timer);
  }, [now.kept, id]);

  const kept = now.kept && list.items.find((item) => item.id === now.kept);
  return kept ? { kind: 'item', item: kept, next: id } : front;
}

/** What rests while the window is open: everything but the window's own buttons. */
const BEHIND = '.app-shell > :not(.main, .inst), .main > .content, .topbar > :not(.wc)';

function InstallWindow({ list, open, lang }) {
  const { retry, stopAll, clear, hide } = useInstalls();
  const [asksToSkip, setAsksToSkip] = useState(false); // everything that waits
  const boxRef = useRef(null);
  const rowsRef = useRef(null);
  const ar = lang === 'ar';

  const front = useFront(list);
  const { total, over, waiting } = tally(list.items);
  const lost = list.items.filter((item) => LOST.has(item.stage)).map((item) => item.id);
  const finished = front.kind === 'over';
  const single = total === 1;
  const skipping = asksToSkip && waiting > 0;

  useGlide(rowsRef);
  useFollow(rowsRef, front.item?.id, open);

  const back = useRef(null);
  back.current = () => (skipping ? setAsksToSkip(false) : hide());

  useEffect(() => {
    if (!open) {
      setAsksToSkip(false);
      return undefined;
    }
    const before = document.activeElement;
    const behind = [...document.querySelectorAll(BEHIND)];
    behind.forEach((element) => { element.inert = true; });
    boxRef.current.focus({ preventScroll: true });

    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation(); // the drawer below would close as well
      back.current();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      behind.forEach((element) => { element.inert = false; });
      before?.focus?.({ preventScroll: true });
    };
  }, [open]);

  const title = finished
    ? (ar ? 'انتهى التثبيت' : 'Installation finished')
    : (ar ? 'تثبيت البرامج' : 'Installing programs');

  const foot = (
    <footer className="inst__foot">
      {skipping ? (
        <>
          <p className="inst__ask" role="alert">
            {ar ? `لن تُثبَّت البرامج المنتظرة (${waiting}).` : `${waiting} ${waiting === 1 ? 'program' : 'programs'} will not be installed.`}
          </p>
          <button type="button" className="btn btn--ghost" onClick={() => setAsksToSkip(false)}>
            {ar ? 'متابعة' : 'Keep going'}
          </button>
          <button type="button" className="btn btn--primary" onClick={() => { setAsksToSkip(false); stopAll(); }}>
            {ar ? 'تخطّيها' : 'Skip them'}
          </button>
        </>
      ) : finished ? (
        <>
          {!single && lost.length > 1 && (
            <button type="button" className="btn btn--ghost" onClick={() => retry(lost)}>
              <i className="ti ti-refresh" aria-hidden="true" />
              {ar ? `إعادة محاولة الكل (${lost.length})` : `Try all ${lost.length} again`}
            </button>
          )}
          {single && lost.length > 0
            ? <button type="button" className="btn btn--ghost inst__done" onClick={clear}>{ar ? 'إغلاق' : 'Close'}</button>
            : <button type="button" className="btn btn--primary inst__done" onClick={clear}>{ar ? 'تم' : 'Done'}</button>}
        </>
      ) : (
        <>
          {!single && waiting > 0 && (
            <button type="button" className="inst__link" onClick={() => setAsksToSkip(true)}>{ar ? 'تخطّي الباقي' : 'Skip the rest'}</button>
          )}
          <button type="button" className="btn btn--ghost inst__done" onClick={hide}>
            {ar ? 'متابعة في الخلفية' : 'Go on in the background'}
          </button>
        </>
      )}
    </footer>
  );

  return (
    <div
      className="inst"
      data-open={open}
      onMouseDown={(event) => { if (event.target === event.currentTarget) hide(); }}
    >
      <section
        className={`inst__box${single ? ' is-single' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={boxRef}
        tabIndex={-1}
      >
        <div className="inst__stage">
          <Stage list={list} front={front} open={open} lang={lang}>{single && foot}</Stage>
        </div>

        {!single && (
          <div className="inst__side">
            <header className="inst__head">
              <h2 className="inst__title">{title}</h2>
              {!finished && <span className="inst__count">{ar ? `${over} من ${total}` : `${over} of ${total}`}</span>}
            </header>
            <div
              className="inst__bar"
              style={{ '--p': (over / total) * 100 }}
              role="progressbar"
              aria-label={title}
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={over}
            />
            <ol className="inst__rows" ref={rowsRef}>
              {inOrder(list.items).map((item) => (
                <InstallRow key={item.id} listed={item} isFront={item.id === front.item?.id} isNext={item.id === front.next} lang={lang} />
              ))}
            </ol>
            {foot}
          </div>
        )}
      </section>
    </div>
  );
}

/* ── The large side ───────────────────────────────────────────────── */

/**
 * How the ring looks: it fills while that can be measured, goes round while the
 * app is at work, stands whole, or calls for somebody.
 */
const RING = { waiting: 'turn', copying: 'fill', ready: 'turn', installing: 'turn', open: 'full', attention: 'call', done: 'full' };
const TONE = { attention: 'call', done: 'done' };

/** `children`: the buttons of the window itself, when there is no list to hold them. */
function Stage({ list, front, open, lang, children }) {
  const ar = lang === 'ar';
  const only = list.items.length === 1 ? list.items[0] : null;
  // One program that did not install is still about that program.
  const listed = front.item || (front.kind === 'over' && only && LOST.has(only.stage) ? only : null);
  const item = useInstallStatus(listed?.id) || listed; // with every step of the copy

  if (front.kind === 'asking') {
    return (
      <>
        <Ring look="call" about="asking">
          <i className="ti ti-shield-half-filled inst-ring__sign" aria-hidden="true" />
        </Ring>
        <Words
          about="asking"
          title={ar ? 'يطلب ويندوز الإذن' : 'Windows asks for permission'}
          text={ar
            ? 'اختر «نعم» مرة واحدة، ثم تُثبَّت القائمة كلها وحدها. إن لم تظهر النافذة فابحث عن درع يومض في شريط المهام.'
            : 'Choose Yes once, and the whole list installs by itself. If you do not see it, look for a flashing shield in the taskbar.'}
        />
        <div className="inst__do">{children}</div>
      </>
    );
  }

  if (!item) {
    const { title, text } = summary(list.items, lang);
    const { total, left, done } = tally(list.items);
    return (
      <>
        {/* It closes all the way only when everything that was wanted is there. */}
        <Ring look={done > 0 ? 'closed' : 'rest'} about="over" percent={done > 0 ? (done / (total - left)) * 100 : 0}>
          {done > 0 ? <Check /> : <i className="ti ti-circle-off inst-ring__sign" aria-hidden="true" />}
        </Ring>
        <Words about="over" title={title} text={text} />
        <div className="inst__do">{children}</div>
      </>
    );
  }

  const copying = item.stage === 'copying';
  const text = copying && item.total > 0
    ? (ar
      ? `${inlineSize(item.copied) || 0} من ${inlineSize(item.total)}`
      : `${inlineSize(item.copied) || 0} of ${inlineSize(item.total)}`)
    : explain(item, lang);

  return (
    <>
      <Ring look={RING[item.stage] || 'rest'} about={item.id} percent={copying ? percentCopied(item) || 0 : undefined}>
        <AppIcon appId={item.id} name={item.name} offline size="fit" />
        {item.stage === 'done' && <Check />}
      </Ring>
      <Words
        about={item.id}
        title={nameOf(item, lang)}
        status={frontText(item, lang)}
        tone={LOST.has(item.stage) ? 'lost' : TONE[item.stage] || 'busy'}
        clock={open && item.stage === 'installing' && !item.slow ? item.startedAt : null}
        text={text}
      />
      <div className="inst__do">
        <Buttons item={item} others={list.items.some((other) => other.id !== item.id && PENDING.has(other.stage))} large lang={lang} />
        {children}
      </div>
    </>
  );
}

/**
 * The ring stays; what is in it changes. The plate is keyed by what it is about,
 * so the next program settles in while the ring goes on. Without a percentage it
 * is either empty, at rest, or whole.
 */
function Ring({ look, about, percent = look === 'rest' ? 0 : 100, children }) {
  return (
    <div className="inst-ring" data-look={look}>
      <span className="inst-ring__fill" style={{ '--p': percent }} />
      <span className="inst-ring__plate" key={about}>{children}</span>
    </div>
  );
}

function Check() {
  return (
    <svg className="inst-check" viewBox="0 0 48 48" aria-hidden="true">
      <path d="M12.5 25.5 20.5 33.5 36 16" pathLength="1" />
    </svg>
  );
}

function Words({ about, title, status, tone, clock, text }) {
  return (
    <div className="inst-words" key={about}>
      <h3 className="inst-words__title"><bdi>{title}</bdi></h3>
      {status && (
        <p className="inst-words__status" data-tone={tone}>
          <span role="status">{status}</span>
          {clock && <Clock since={clock} />}
        </p>
      )}
      {text && <p className="inst-words__text">{text}</p>}
    </div>
  );
}

/** Time since a setup started. Ticks on its own, so nothing else is drawn again. */
function Clock({ since }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <time className="inst-words__clock">{clockText(now - since)}</time>;
}

/* ── What can be done about one program ───────────────────────────── */

function Buttons({ item, others = false, large = false, lang }) {
  const { retry, skip, release, showSetup } = useInstalls();
  const [sure, setSure] = useState(null); // the stage it was asked in
  const ar = lang === 'ar';
  const { id, stage } = item;

  if (item.stopping) return null;

  if (sure === stage) {
    return (
      <div className="inst-buttons">
        <p className="inst-buttons__ask" role="alert">
          {ar ? 'قد تبقى أجزاء منه على هذا الحاسوب.' : 'Parts of it may stay on this PC.'}
        </p>
        <button type="button" className="btn btn--ghost" onClick={() => setSure(null)}>{ar ? 'دعه يكتمل' : 'Let it finish'}</button>
        <button type="button" className="btn btn--danger" onClick={() => { setSure(null); skip(id); }}>{ar ? 'إيقافه' : 'Stop it'}</button>
      </div>
    );
  }

  const show = { label: ar ? 'إظهار نافذته' : 'Show its window', run: () => showSetup(id) };
  const stop = { label: ar ? 'إيقافه' : 'Stop it', run: () => setSure(stage), quiet: true };
  let buttons = [];
  if (PENDING.has(stage)) {
    buttons = [{ label: ar ? 'تخطّي' : 'Skip', run: () => skip(id), quiet: true }];
  } else if (stage === 'installing') {
    buttons = [...(item.slow || item.by === 'app' ? [show] : []), stop];
  } else if (stage === 'open') {
    const goOn = { label: ar ? 'متابعة البقية' : 'Go on with the others', run: () => release(id) };
    buttons = [...(others && !item.aside ? [goOn] : []), { ...show, quiet: others && !item.aside }];
  } else if (stage === 'attention') {
    buttons = [{ ...show, main: true }, stop];
  } else if (stage !== 'done') {
    buttons = [
      { label: LOST.has(stage) ? (ar ? 'إعادة المحاولة' : 'Try again') : (ar ? 'تثبيته' : 'Install it'), run: () => retry([id]), main: large },
      ...(canOpenByHand(item)
        ? [{ label: ar ? 'فتح نافذة المثبّت' : 'Open its setup window', run: () => retry([id], { byHand: true }), quiet: true }]
        : []),
    ];
  }

  return (
    <div className="inst-buttons">
      {buttons.map(({ label, run, main, quiet }) => (
        <button
          key={label}
          type="button"
          className={quiet ? 'inst__link' : `btn ${main ? 'btn--primary' : 'btn--ghost'}`}
          onClick={run}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/* ── The list ─────────────────────────────────────────────────────── */

const SIGNS = {
  done: 'ti-check', failed: 'ti-alert-triangle', closed: 'ti-alert-triangle', declined: 'ti-shield-x',
  attention: 'ti-hand-click', open: 'ti-app-window',
};

const InstallRow = memo(function InstallRow({ listed, isFront, isNext, lang }) {
  const { skip } = useInstalls();
  const item = useInstallStatus(listed.id) || listed;
  const { stage } = item;
  const ar = lang === 'ar';

  const pending = PENDING.has(stage);
  // The program in front has its words and buttons on the large side.
  const details = !isFront && !isNext && !pending && (stage !== 'done' || item.restart || item.code);
  const text = details ? explain(item, lang) : '';
  const skipIt = ar ? 'تخطّي' : 'Skip';

  return (
    <li className="inst-row" data-id={item.id} data-stage={stage} data-front={isFront}>
      <AppIcon appId={item.id} name={item.name} offline size="sm" />
      <div className="inst-row__body">
        <bdi className="inst-row__name bidi">{nameOf(item, lang)}</bdi>
        {text && <p className="inst-row__text">{text}</p>}
        {details && stage !== 'done' && <Buttons item={item} lang={lang} />}
      </div>
      <span className="inst-row__status">
        {SIGNS[stage] && <i className={`ti ${SIGNS[stage]}`} aria-hidden="true" />}
        {isFront ? frontText(item, lang) : stageText(item, lang)}
      </span>
      {pending && (
        <button type="button" className="inst-row__skip" onClick={() => skip(item.id)} title={skipIt} aria-label={`${skipIt}: ${nameOf(item, lang)}`}>
          <i className="ti ti-x" aria-hidden="true" />
        </button>
      )}
    </li>
  );
});
