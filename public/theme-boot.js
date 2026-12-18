/**
 * Applies the saved theme and text direction before the first paint.
 *
 * This runs as a blocking classic script in <head>, ahead of the React bundle,
 * so a light-theme or Arabic user never sees a flash of dark/LTR before the app
 * mounts. It lives in its own file rather than inline because the app ships a
 * strict CSP (script-src 'self') — no inline execution allowed.
 */
(function () {
  try {
    var root = document.documentElement;
    root.setAttribute('data-theme', localStorage.getItem('sf-theme') || 'dark');
    var lang = localStorage.getItem('sf-lang') || 'en';
    root.setAttribute('lang', lang);
    root.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
  } catch (e) {
    /* storage disabled — the defaults in the markup are already correct */
  }
})();
