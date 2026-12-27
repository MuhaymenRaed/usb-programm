/**
 * Which of the files about to be added the app will install itself.
 *
 * One switch for all of them, and exceptions: `except` holds the paths that are
 * switched the other way. So a file that is dropped in later follows the switch
 * like the others.
 */
export const NONE = { all: false, except: [] };

export const chooseAll = (all) => ({ all, except: [] });

export const chooseOne = ({ all, except }, path) => ({
  all,
  except: except.includes(path) ? except.filter((other) => other !== path) : [...except, path],
});

/** `by` is null for what can only be downloaded (electron/services/library.js, inspect). */
export const isDirect = ({ all, except }, { path, by }) => Boolean(by) && all !== except.includes(path);

/** For files that make up one program: it is installed as soon as one of them is. */
export const isDirectTogether = (choice, items) =>
  items.length === 0 ? choice.all : items.some((item) => isDirect(choice, item));
