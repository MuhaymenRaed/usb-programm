/**
 * How the app keeps itself up to date — the only numbers there are to change.
 *
 * What is done with them: services/updates.js
 * How a new version is published: docs/RELEASING.md
 *
 * The address updates come from is not here. It is written into each setup when
 * it is built (scripts/update-feed.cjs), so a setup always asks the repository
 * it was published in.
 */
module.exports = {
  /** Look for a new version this often while the app is open. */
  checkEveryHours: 6,

  /**
   * The first look comes a random moment after the app opens, in this range.
   * Never at once — starting up has better things to do — and random so that a
   * shop full of PCs switched on together does not ask in the same second.
   */
  firstCheckSeconds: [15, 60],

  /** How long "Later" keeps quiet about a version. */
  remindAfterHours: 24,

  /** A download that has not moved for this long is stopped and tried again. */
  stalledAfterSeconds: 60,
};
