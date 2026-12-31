/** glossary-tip.js - the one tooltip: a themed card for [data-gloss] and [data-tip]. */

// `data-gloss` is a term's definition, drawn as a reading card; `data-tip` is a control's name,
// drawn as the compact `.is-label` chip. Both are plain text. Never use a native `title`.
// Listeners are delegated on the document, since panels are rebuilt constantly.
import { NARROW } from './desk.js';

const SELECTOR = '[data-gloss],[data-tip]';

// What opens out of a button of the rail.
const OPENED = '[role="menu"], .fold-menu';

const MARGIN = 8; // between the term and the card
const EDGE = 8; // viewport padding, for the horizontal clamp

// How long the card lingers after the pointer leaves the term, so that it can cross the gap and
// select the definition.
const GRACE = 150;

let tip = null;
let activeEl = null;
let hideTimer = null;

// ---- The card ----

function ensureTip() {
  if (tip) return tip;
  tip = document.createElement('div');
  tip.className = 'glossary-tip';
  tip.setAttribute('role', 'tooltip');

  // Hovering the card keeps it alive across that gap. Bound once: the card outlives every panel.
  tip.addEventListener('mouseenter', cancelHide);
  tip.addEventListener('mouseleave', scheduleHide);
  document.body.append(tip);
  return tip;
}

function position(target) {
  const el = ensureTip();

  // A control as tall as the page has no room over it, and names the part its card stands by.
  const r = (target.querySelector('[data-tip-at]') ?? target).getBoundingClientRect();

  // Measure after the content and the visibility class are set, or the width is the empty card's.
  const tw = el.offsetWidth;
  const th = el.offsetHeight;
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;

  const centre = r.left + r.width / 2;
  let left = centre - tw / 2;
  left = Math.max(EDGE, Math.min(left, vw - tw - EDGE));

  // Above by preference, below when there is no room. A row of an opened group has rows over and
  // under it, so its card stands beside the group.
  let top = r.top - th - MARGIN;
  const group = target.closest(OPENED);
  const beside = group ? group.getBoundingClientRect().left - tw - MARGIN : 0;
  const isBeside = !!group && beside >= EDGE;
  if (isBeside) {
    left = beside;
    top = Math.max(EDGE, Math.min(r.top + (r.height - th) / 2, vh - th - EDGE));
  }
  const isRoom = isBeside || (top >= EDGE && !target.closest('.fold-menu'));
  const below = !isRoom && r.bottom + MARGIN + th <= vh - EDGE;
  if (below) top = r.bottom + MARGIN;
  el.classList.toggle('is-below', below);
  el.classList.toggle('is-beside', isBeside);

  // The arrow keeps pointing at the term after the clamp has moved the card off centre.
  const arrow = Math.max(10, Math.min(centre - left, tw - 10));
  el.style.setProperty('--tip-arrow', arrow + 'px');
  el.style.left = Math.round(left) + 'px';
  el.style.top = Math.round(top) + 'px';
}

function scheduleHide() {
  clearTimeout(hideTimer);
  hideTimer = setTimeout(hide, GRACE);
}

function cancelHide() {
  clearTimeout(hideTimer);
  hideTimer = null;
}

function show(target) {
  const text = target.getAttribute('data-gloss') || target.getAttribute('data-tip');
  if (!text) return;

  // A tool on a phone or in an opened group has its name written by it, and only a tip that says
  // more earns a card.
  const named = target.hasAttribute('aria-label') ? target : target.querySelector('[aria-label]');
  const isWritten = target.closest(innerWidth <= NARROW ? '#spine, .tray' : '.fold-menu');
  if (isWritten && text === named?.getAttribute('aria-label')) return;
  cancelHide();
  activeEl = target;
  const el = ensureTip();
  el.classList.toggle('is-label', !target.hasAttribute('data-gloss'));
  el.textContent = text;
  el.style.left = '-9999px'; // off-screen first, so position() measures a laid-out card
  el.classList.add('is-visible');
  position(target);
}

function hide() {
  cancelHide();
  activeEl = null;
  if (tip) tip.classList.remove('is-visible');
}

// ---- Pointer and keyboard ----

// What was last pressed. It has been read by then, and stays quiet until the pointer has left it.
let pressed = null;

function onOver(e) {
  const target = e.target.closest && e.target.closest(SELECTOR);
  if (e.buttons) return;
  if (e.type === 'mouseover' && target !== pressed) pressed = null;
  if (!target || target === activeEl || target === pressed) return;

  // The rail writes out its own names under a pointer, and only a finger still needs the card.
  if (lastPointerType !== 'touch' && target.closest('#instruments') && !target.closest(OPENED)) return;
  show(target);
}

function onOut(e) {
  if (!activeEl) return;
  const to = e.relatedTarget;
  if (to && activeEl.contains(to)) return;
  if (to && to.closest && to.closest(SELECTOR) === activeEl) return;

  // Delayed: the card's mouseenter or another term's show cancels this.
  scheduleHide();
}

// ---- Touch ----

// A touchscreen never hovers, so a tap shows or dismisses the card. The click handler acts only
// when the pointerdown before it was a touch.

let lastPointerType = '';
let lastTapTarget = null;

function onPointerDown(e) {
  lastPointerType = e.pointerType || '';
  if (lastPointerType === 'touch' || !e.target.closest) return;
  pressed = e.target.closest(SELECTOR);
  if (pressed) hide();
}

function onClick(e) {
  if (lastPointerType !== 'touch') return;
  const target = (e.target.closest && e.target.closest(SELECTOR)) || null;

  // Compare against the previous tap's element, not activeEl: a tap fires a synthetic mouseover
  // before its click, so activeEl is already this target.
  const prev = lastTapTarget;
  lastTapTarget = target;
  if (!target) {
    hide();
    return;
  }
  if (target === prev && activeEl === target) {
    hide();
    lastTapTarget = null;
    return;
  }
  show(target);
}

// ---- Boot ----

function init() {
  // Capture phase throughout, so a panel that stops propagation cannot drop its own definitions.
  document.addEventListener('mouseover', onOver, true);
  document.addEventListener('mouseout', onOut, true);

  // Focus too, so definitions are reachable by keyboard.
  document.addEventListener('focusin', onOver, true);
  document.addEventListener('focusout', onOut, true);
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('click', onClick, true);

  // Escape shuts whatever a term stands in, and nothing says the pointer has left what is gone.
  document.addEventListener('keydown', (e) => e.key === 'Escape' && hide(), true);

  // The card is placed in viewport coordinates, so scrolling or resizing invalidates it.
  window.addEventListener('scroll', hide, true);
  window.addEventListener('resize', hide, true);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
