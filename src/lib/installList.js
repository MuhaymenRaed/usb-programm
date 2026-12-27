/**
 * Reading the list of installs.
 *
 * The list itself is made in the main process (electron/services/installs.js)
 * and arrives as plain items: { id, name, nameAr, by, stage, over, aside,
 * copied, total, startedAt, … }. These are the questions the page asks it.
 */

export const PENDING = new Set(['waiting', 'copying', 'ready']);

/** It ended without the program being installed. */
export const LOST = new Set(['failed', 'declined', 'closed']);

/** Somebody chose not to have it installed. */
const LEFT_OUT = new Set(['skipped', 'stopped']);

/**
 * The one thing worth showing large: the program whose turn it is, or what
 * everybody waits for.
 *
 * @returns {{ kind: 'asking' | 'over' | 'item', item?: object }}
 */
export function inFrontOf({ active, asking, items }) {
  if (!active) return { kind: 'over' };
  if (asking) return { kind: 'asking' };

  const first = (is) => items.find((item) => !item.over && is(item));
  const item = first(({ stage, aside }) => !aside && !PENDING.has(stage))
    || first(({ stage }) => stage === 'copying')
    || first(({ stage }) => stage === 'attention')
    || first(({ stage }) => stage !== 'open')
    || first(() => true);
  return { kind: 'item', item };
}

/**
 * The program that was in front until now, if it is not any more because it was
 * installed: its ring may close before the next one takes its place. Not when
 * somebody is needed, and not at the end, which has a picture of its own.
 *
 * @param {string|undefined} before  id of what was in front
 * @returns {string|null}
 */
export function justInstalled(before, { kind, item }, items) {
  if (kind !== 'item' || item.id === before || item.stage === 'attention') return null;
  return items.some(({ id, stage }) => id === before && stage === 'done') ? before : null;
}

/** The list in numbers. */
export function tally(items) {
  const count = (is) => items.filter(is).length;
  return {
    total: items.length,
    over: count(({ over }) => over),
    done: count(({ stage }) => stage === 'done'),
    lost: count(({ stage }) => LOST.has(stage)),
    left: count(({ stage }) => LEFT_OUT.has(stage)),
    stopped: count(({ stage }) => stage === 'stopped'),
    waiting: count(({ stage }) => PENDING.has(stage)),
    needsYou: count(({ stage }) => stage === 'attention'),
    restart: count(({ stage, restart }) => stage === 'done' && restart),
  };
}

/** Nothing is left to install — a tool somebody is using may still be open. */
export const isSettled = (items) => items.length > 0 && items.every(({ over, stage }) => over || stage === 'open');

/**
 * The order rows are shown in: as they get their turn, but whatever needs
 * somebody goes first. That is a setup with a question while the list runs, and
 * what did not install once it is over.
 */
export function inOrder(items) {
  const over = items.every((item) => item.over);
  const rank = ({ stage }) => {
    if (stage === 'attention') return 0;
    if (!over) return 1;
    return LOST.has(stage) ? 0 : LEFT_OUT.has(stage) ? 2 : 1;
  };
  return [...items].sort((a, b) => rank(a) - rank(b));
}

/** `after`, or `before` itself when nothing in it changed. */
export function sameOr(before, after) {
  if (!before) return after;
  const keys = Object.keys(after);
  const same = keys.length === Object.keys(before).length && keys.every((key) => before[key] === after[key]);
  return same ? before : after;
}

/** How much of its file has arrived, in percent; undefined while unknown. */
export function percentCopied({ copied, total }) {
  return total > 0 ? Math.min(100, Math.floor((copied / total) * 100)) : undefined;
}
