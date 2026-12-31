/** desk.js - the room the instruments take and the folded journal. */

/** The scale along the edge of the page, in pixels from it inwards. */
export const NEAT = 20;

/** The same on a phone, where it carries its divisions and no figures. */
const NEAT_NARROW = 9;

/** The ring round a round chart, in pixels from its edge outwards. */
export const DIAL = { gap: 5, band: 19, minor: 3, major: 6, figures: 15 };

/** At this width and under it the desk is laid out for a phone. MUST equal the media queries. */
export const NARROW = 700;

/** How much of the edge of a page this wide its scale takes. */
export const neatRoom = (width) => (width <= NARROW ? NEAT_NARROW : NEAT);

// Down to the foot of what stands in the corners, in pixels.
const HEAD = 82;

// Between the edge of the page and a framed chart, and between the chart and the scale under it.
const MARGIN = 14;

// From the page's edge to the inside of the rail, in pixels, and what a sheet keeps clear of it.
const RAIL = 72;
const BESIDE = 86;

// The same past the ring of a round chart, whose figures already stand off from everything.
const NEAR = 2;

/** How far the ring round a round chart reaches past it. A phone has no room for the lodges. */
export const dialRoom = (width) => DIAL.gap + (width <= NARROW ? 0 : DIAL.band) + DIAL.figures + 7;

/**
 * Whether a framed chart passes between the things in the corners at the head of the page.
 *
 * @param {number[]} size the map's width and height in pixels
 * @param {number[]} pad what is left clear round the chart, in the order CSS writes it
 * @param {{ring: number|null, aspect: number}} shape the reach of a disc's ring past it, or null
 *        for a sheet, and the width of the picture over its height
 * @param {{left: number, right: number, bottom: number}[]} corners what stands there, in pixels
 * @returns {boolean}
 */
export function passesUnder([width, height], [top, right, bottom, left], { ring, aspect }, corners) {
  const [w, h] = [width - left - right, height - top - bottom];
  const across = Math.min(w, h * aspect);
  const [x, y] = [left + w / 2, top + h / 2];
  return corners.every((box) => {
    let half = across / 2;
    if (ring === null) {
      if (y - half / aspect >= box.bottom) return true;
    } else {
      const [reach, up] = [half + ring, y - box.bottom];
      if (up >= reach) return true;
      half = Math.sqrt(reach ** 2 - Math.max(0, up) ** 2);
    }
    return box.right + MARGIN < x - half || box.left - MARGIN > x + half;
  });
}

/** What stands in the corners at the head of the page, on it as it is laid out now. */
function headCorners() {
  return ['cartouche', 'pages', 'settings']
    .map((id) => document.getElementById(id)?.getBoundingClientRect())
    .filter((box) => box?.width);
}

/**
 * The map's size with nothing open over it, so that a chart framed under a phone's sheet does not
 * stay small once the sheet is put away.
 *
 * @param {number[]} size the map's width and height in pixels
 * @returns {number[]}
 */
export function deskSize([width, height]) {
  if (width > NARROW) return [width, height];
  const foot = ['rule', 'spine'].map((id) => document.getElementById(id)?.getBoundingClientRect());
  return [width, foot.find((box) => box?.height)?.top ?? height];
}

/**
 * What to leave clear around a chart being framed, in the order CSS writes it, equal left and
 * right so the chart stands over the middle of the year scale.
 *
 * @param {number[]} size the map's width and height in pixels
 * @param {boolean} round whether the chart is a disc, which has a ring of readings round it
 * @param {number} aspect the width of the picture over its height
 * @returns {number[]}
 */
export function deskPadding([width, height], round, aspect) {
  const dock = document.getElementById('rule')?.getBoundingClientRect();
  const notice = parseFloat(getComputedStyle(document.body).getPropertyValue('--notice')) || 0;
  const under = (dock?.height ? height - dock.top : NEAT) + notice;
  const ring = round ? dialRoom(width) : 0;
  if (width <= NARROW) return [72 + ring, 18 + ring, under + (round ? 24 : 104) + ring, 18 + ring];
  const clear = round ? ring + NEAR : MARGIN;
  const side = round ? RAIL + clear : BESIDE;
  const pad = [NEAT + clear, side, under + clear, side];
  if (!passesUnder([width, height], pad, { ring: round ? ring : null, aspect }, headCorners())) pad[0] = HEAD + clear;
  return pad;
}

/**
 * Say what is showing, for the stylesheet: the chart as it was drawn, or a drawn sky.
 *
 * @param {string} id the canvas
 * @param {Object} [entry] the chart's catalogue row
 */
export function showCanvas(id, entry) {
  const { dataset } = document.body;
  dataset.canvas = id === 'chart' ? 'chart' : 'sky';
  if (entry) dataset.sheet = entry.filter === 'rubbing' ? 'rubbing' : 'print';
}

/** Show the chart as the library photographed it, or as lines on the page. */
export function showPhoto(on) {
  document.body.dataset.tone = on ? 'photo' : 'lines';
}

// ---- The Journal ----

/**
 * Wire the tabs on the journal's spine to its leaves. One leaf is open at a time.
 *
 * @param {HTMLElement} spine holds a button per leaf, each naming it in data-leaf
 * @param {HTMLElement} journal holds the leaves, each named the same way
 * @param {function(string|null): void} [onLeaf] told which leaf is open, as it opens or shuts
 * @returns {{open: function(string|null): void}}
 */
export function wireJournal(spine, journal, onLeaf) {
  const tabs = [...spine.querySelectorAll('button[data-leaf]')];
  const leaves = [...journal.querySelectorAll('[data-leaf]')];
  let current = null;

  const open = (name) => {
    current = leaves.some((leaf) => leaf.dataset.leaf === name) ? name : null;
    if (current) journal.dataset.subject = tabs.find((t) => t.dataset.leaf === current).dataset.subject;
    journal.hidden = current === null;

    // The last leaf is left in a journal that is shut, or it would fade out with nothing in it.
    if (current) for (const leaf of leaves) leaf.hidden = leaf.dataset.leaf !== current;
    for (const tab of tabs) tab.setAttribute('aria-expanded', String(tab.dataset.leaf === current));
    const body = journal.querySelector('section:not([hidden]) > .panel-body');
    if (body) body.scrollTop = 0;
    onLeaf?.(current);
  };

  for (const tab of tabs) {
    tab.setAttribute('aria-controls', journal.id);
    tab.addEventListener('click', () => open(tab.dataset.leaf === current ? null : tab.dataset.leaf));
  }
  const close = () => {
    const tab = tabs.find((t) => t.dataset.leaf === current);
    open(null);
    tab?.focus();
  };
  for (const button of journal.querySelectorAll('[data-close]')) button.addEventListener('click', close);
  for (const host of [spine, journal]) {
    host.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || current === null) return;
      ev.stopPropagation();
      close();
    });
  }
  open(location.hash.slice(1) || null);
  return { open };
}

// ---- Whatever Opens Out Of A Button ----

/**
 * Hang a panel off a button. It shuts at a press anywhere else, and at Escape.
 *
 * @param {HTMLElement} button
 * @param {HTMLElement} panel
 * @param {function(): void} [onOpen] called as it opens, to put away what it would lie over
 * @returns {function(boolean): void} opens it or shuts it
 */
export function wireDrop(button, panel, onOpen) {
  const show = (on) => {
    if (on) onOpen?.();
    panel.hidden = !on;
    button.setAttribute('aria-expanded', String(on));
  };
  show(false);
  button.addEventListener('click', () => {
    show(panel.hidden);
    if (panel.hidden) return;
    const row = panel.querySelector('.is-current');
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: 'nearest' });
  });
  for (const host of [button, panel]) {
    host.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || panel.hidden) return;
      ev.stopPropagation();
      show(false);
      button.focus();
    });
  }
  document.addEventListener('pointerdown', (ev) => {
    if (!panel.hidden && !panel.contains(ev.target) && !button.contains(ev.target)) show(false);
  });
  return show;
}
