/** marks.js - the drawn buttons of the instrument rail that both pages carry. */

import { subscribe as onLocale, t } from './i18n.js';
import { dissolve } from './passage.js';
import { getCulture, setCulture, subscribe as onCulture } from './sky-culture.js';

const ICONS = {
  stars: `<path d="M12 3.5l1.9 6.6 6.6 1.9-6.6 1.9L12 20.5l-1.9-6.6L3.5 12l6.6-1.9z"/>`,
  figures: `<circle cx="5" cy="16.5" r="1.7"/><circle cx="10" cy="8.5" r="1.7"/><circle cx="16" cy="13" r="1.7"/>
    <circle cx="19.5" cy="5.5" r="1.7"/><path d="M5.9 15 9.1 10M11.4 9.5l3.2 2.5M16.6 11.4l2.3-4.3"/>`,
  lodges: `<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/>
    <path d="M12 3.5v6M12 14.5v6M3.5 12h6M14.5 12h6M6 6l4.2 4.2M13.8 13.8 18 18M18 6l-4.2 4.2M10.2 13.8 6 18"/>`,
  rubbing: `<path d="M12 4 3.5 8.5 12 13l8.5-4.5z"/><path d="M3.5 12.5 12 17l8.5-4.5M3.5 16.5 12 21l8.5-4.5"/>`,
  photo: `<rect x="3.5" y="5" width="17" height="14"/><circle cx="8.5" cy="10" r="1.5"/>
    <path d="M3.5 16.5 9 12l4 3.5 3-2.5 4.5 4"/>`,
};

/**
 * A layer's switch, as a drawing with a checkbox inside it.
 *
 * @param {Object} o
 * @param {string} o.id the checkbox's id
 * @param {string} o.icon
 * @param {string} o.label
 * @param {boolean} o.on
 * @param {function(boolean): void} o.set
 */
export function layerMark({ id, icon, label, on, set }) {
  const mark = document.createElement('label');
  mark.className = 'mark';
  mark.dataset.tip = label;
  mark.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none"
    stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round">${ICONS[icon]}</svg>`;
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.id = id;
  input.checked = on;
  input.setAttribute('aria-label', label);
  input.addEventListener('change', () => set(input.checked));
  mark.prepend(input);
  return mark;
}

/**
 * One button for the states of one thing, each press taking a step along and round again, with a
 * dot on its foot for every state that shows something.
 *
 * @param {Object} o
 * @param {string} o.id
 * @param {string} o.label what it is the states of
 * @param {{id: string, icon: string, label: string}[]} o.steps the last of them is out of sight
 * @param {string} o.step the state in force
 * @param {function(string): void} o.set
 */
export function cycleMark({ id, label, steps, step, set }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = id;
  button.className = 'mark is-cycle';
  const show = (at) => {
    const { icon, label: name } = steps[at];
    const isOff = at === steps.length - 1;
    const dots = steps.slice(0, -1).map((_, i) => `<i class="${i === at ? 'is-on' : ''}"></i>`);
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none"
      stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round">${ICONS[icon]}</svg>
      <span class="pips" aria-hidden="true">${dots.join('')}</span>`;
    button.classList.toggle('is-off', isOff);
    button.dataset.tip = `${label} ${name}`;
    button.setAttribute('aria-label', button.dataset.tip);
  };
  let at = steps.findIndex((s) => s.id === step);
  show(at);
  button.addEventListener('click', () => {
    at = (at + 1) % steps.length;
    show(at);
    set(steps[at].id);
  });
  return button;
}

/** The two skies there are to read, both named, and the one in force marked. */
export function wireCultureMark(host) {
  const buttons = ['song', 'iau'].map((culture) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mark is-word';
    button.addEventListener('click', () => dissolve(() => setCulture(culture)));
    host.append(button);
    return { culture, button };
  });
  const show = () => {
    for (const { culture, button } of buttons) {
      button.textContent = t(`culture.${culture}.short`);
      button.dataset.tip = t('culture.' + culture);
      button.setAttribute('aria-label', button.dataset.tip);
      button.setAttribute('aria-pressed', String(getCulture() === culture));
    }
  };
  onCulture(show);
  onLocale(show);
  show();
}
