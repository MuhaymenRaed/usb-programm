/**
 * "5 apps" / "5 برامج".
 *
 * Arabic has its own forms: one and two are said without the numeral, three to
 * ten take the plural, and everything above takes the singular.
 */
export function appsCount(n, lang) {
  if (lang !== 'ar') return `${n} ${n === 1 ? 'app' : 'apps'}`;
  if (n === 1) return 'برنامج واحد';
  if (n === 2) return 'برنامجان';
  return `${n} ${n >= 3 && n <= 10 ? 'برامج' : 'برنامج'}`;
}
