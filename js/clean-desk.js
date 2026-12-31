/** clean-desk.js - put every control away and leave the plate, by a button or the H key. */

import { dissolve } from './passage.js';

// The stylesheets decide what goes.
const CLASS = 'is-clean';

/**
 * @param {HTMLElement} button the way in, among the controls that are put away
 * @param {HTMLElement} exit the way back, shown only while the desk is clean
 */
export function wireCleanDesk(button, exit) {
  const set = (on) => {
    if (on === document.body.classList.contains(CLASS)) return;
    dissolve(() => {
      document.body.classList.toggle(CLASS, on);
      exit.hidden = !on;
      (on ? exit : button).focus({ preventScroll: true });
    });
  };
  exit.hidden = true;
  button.addEventListener('click', () => set(true));
  exit.addEventListener('click', () => set(false));

  addEventListener('keydown', (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat) return;
    if (ev.target instanceof Element && ev.target.matches('input, textarea, select')) return;
    if (ev.key.toLowerCase() === 'h') set(!document.body.classList.contains(CLASS));
    else if (ev.key === 'Escape') set(false);
  });
}
