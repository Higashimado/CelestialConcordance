/** phone.js - on a phone, the rail goes into sheets that open over a bar of names at the foot. */

import { NARROW } from './desk.js';

// What each sheet takes in, in order. A page without one of these, or without the sheet, passes on.
const TRAYS = {
  library: ['#chart-picker > *'],
  points: ['#align-arm', '#save', '.io-foot'],
  solve: ['#solve'],
  kit: ['#view-marks', '#layer-marks', '#compare-marks'],
};

// How far a sheet is drawn down, in pixels, before letting go puts it away.
const AWAY = 56;

// By when a sheet that was put away has faded, in milliseconds. MUST exceed --dur.
const GONE_MS = 300;

/**
 * Move the tools into the sheets at a phone's width, and back otherwise. Move them, never copy, so
 * a tool has one state and one set of listeners.
 *
 * @param {{open: function(string|null): void}} journal
 */
export function layPhone(journal) {
  const narrow = matchMedia(`(max-width: ${NARROW}px)`);
  const host = document.getElementById('journal');
  let homes = [];

  const move = (el, to) => {
    const mark = document.createComment('');
    el.replaceWith(mark);
    to.append(el);
    homes.push({ el, mark });
  };

  const gather = () => {
    for (const [leaf, wanted] of Object.entries(TRAYS)) {
      const body = host.querySelector(`[data-leaf='${leaf}'] > .panel-body`);
      if (!body) continue;
      const tray = document.createElement('div');
      tray.className = 'tray';
      body.prepend(tray);
      for (const selector of wanted) {
        for (const el of document.querySelectorAll(selector)) if (!el.closest('.tray')) move(el, tray);
      }
    }
    for (const el of document.querySelectorAll('#settings > *')) move(el, document.getElementById('view-marks'));
  };

  // Last out first: the settings went into a group that had itself been moved.
  const scatter = () => {
    for (const { el, mark } of homes.reverse()) mark.replaceWith(el);
    homes = [];
    for (const tray of host.querySelectorAll('.tray')) tray.remove();
    journal.open(null);
  };

  if (narrow.matches) gather();
  narrow.addEventListener('change', () => (narrow.matches ? gather() : scatter()));

  // The map ends where an open sheet begins, so its middle stays in the middle of what is seen.
  const sheets = [host, document.getElementById('align')].filter(Boolean);
  const field = document.getElementById('field');
  const fit = () => {
    const up = Math.max(...sheets.map((sheet) => (sheet.hidden ? 0 : sheet.offsetHeight)));
    field.style.bottom = narrow.matches && up ? `calc(var(--dock) + ${up}px)` : '';
  };
  const drawBack = new ResizeObserver(fit);

  // A sheet put away keeps its size until it has gone, and the map has to be behind it by then.
  const putAway = new MutationObserver(fit);
  for (const sheet of sheets) {
    drawBack.observe(sheet);
    putAway.observe(sheet, { attributeFilter: ['hidden'] });
    drawDown(sheet, narrow);
  }

  document.querySelector("#spine [data-leaf='library']").addEventListener('click', () => {
    host.querySelector('.chart-row.is-current')?.scrollIntoView({ block: 'center' });
  });
  document.getElementById('compass').addEventListener('click', () => document.querySelector('.cc-upright').click());
}

/** Put a sheet away by drawing its head down. */
function drawDown(panel, narrow) {
  let from = null;
  panel.addEventListener('pointerdown', (ev) => {
    const head = ev.target.closest('.panel-head');
    if (!narrow.matches || !head || ev.target.closest('button')) return;
    from = ev.clientY;
    panel.classList.add('is-held');
    head.setPointerCapture(ev.pointerId);
  });
  panel.addEventListener('pointermove', (ev) => {
    if (from !== null) panel.style.translate = `0 ${Math.max(0, ev.clientY - from)}px`;
  });
  const release = (ev) => {
    if (from === null) return;
    const away = ev.type === 'pointerup' && ev.clientY - from > AWAY;
    from = null;
    panel.classList.remove('is-held');
    if (!away) {
      panel.style.translate = '';
      return;
    }

    // It leaves from where it was let go, and is put back in place once out of sight.
    ev.target.closest('.panel-head').querySelector('[data-close]').click();
    setTimeout(() => (panel.style.translate = ''), GONE_MS);
  };
  for (const type of ['pointerup', 'pointercancel']) panel.addEventListener(type, release);
}
