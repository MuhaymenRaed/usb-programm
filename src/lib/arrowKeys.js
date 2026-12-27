/** Arrow keys move inside a group of options, as in any set of radio buttons. */
export function moveWithArrows(event) {
  const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
  const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
  if (!forward && !back) return;
  event.preventDefault();
  const options = [...event.currentTarget.querySelectorAll('[role="radio"]:not(:disabled)')];
  const rtl = document.documentElement.dir === 'rtl' && event.key.match(/Left|Right/);
  const step = forward === !rtl ? 1 : -1;
  const next = options[(options.indexOf(document.activeElement) + step + options.length) % options.length];
  next.focus();
  next.click();
}
