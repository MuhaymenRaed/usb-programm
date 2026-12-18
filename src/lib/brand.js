/**
 * The brand mark — the Sajad Tech portrait in its gold ring — as a data URL.
 * Same source image as the taskbar icon (see scripts/make-brand-assets.cjs).
 *
 * Exported from one module rather than each component reading `__APP_ICON__`
 * directly, because `define` is a *textual* substitution: three references
 * would mean three copies of the base64 in the bundle. One reference, one copy.
 */
export const APP_ICON = __APP_ICON__;

/** The product name, in both scripts. The Arabic leads, as on the shop sign. */
export const BRAND = {
  en: 'Sajad Tech',
  ar: 'سجاد تيك',
};
