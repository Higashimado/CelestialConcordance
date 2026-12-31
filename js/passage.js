/** passage.js - carry the page from one state to the next by a dissolve or a glide. */

// On the root while a dissolve runs, for the stylesheet.
const CLASS = 'is-dissolving';

// Glide times in milliseconds: MOVE for the middle; TURN from next to nothing to half a circle.
const MOVE = 300;
const TURN = [260, 700];

// The same pair for a run of years, the second for SCALE years; TICK is how often one is written.
const YEARS = [350, 900];
const SCALE = 2000;
const TICK = 16;

// The most one step may advance, in milliseconds, so that a held-up page does not leap.
const STRIDE = 50;

let running = null;

/** Whether nothing should move: the reader asked for that, or no frame is drawn in a hidden tab. */
const still = () => document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Make a change to the page and fade from what it was into what it is. The change is put off to
 * the next frame, so nothing that needs its outcome may follow the call.
 *
 * @param {function(): void} change
 */
export function dissolve(change) {
  if (!document.startViewTransition || still()) {
    change();
    return;
  }
  const root = document.documentElement;
  root.classList.add(CLASS);
  const passage = document.startViewTransition(change);
  running = passage;

  // Refused whenever a later one cuts it short, which is no error.
  passage.ready.catch(() => {});
  passage.finished.finally(() => {
    if (running === passage) root.classList.remove(CLASS);
  });
}

/** The shorter way round from one angle to another, in radians. */
export function turnBetween(from, to) {
  const whole = 2 * Math.PI;
  return ((((to - from + Math.PI) % whole) + whole) % whole) - Math.PI;
}

/** How long a turn takes, growing with the square root of its angle. */
export function turnTime(radians) {
  const [least, most] = TURN;
  return Math.round(least + (most - least) * Math.sqrt(Math.min(1, Math.abs(radians) / Math.PI)));
}

/** Turn the map upright, by the shorter way. */
export function glideUpright(view) {
  view.cancelAnimations();
  if (still()) view.setRotation(0);
  else view.animate({ rotation: 0, duration: turnTime(turnBetween(view.getRotation(), 0)) });
}

/** How long a run of years takes, by the square root as a turn does. */
export function yearsTime(years) {
  const [least, most] = YEARS;
  return Math.round(least + (most - least) * Math.sqrt(Math.min(1, Math.abs(years) / SCALE)));
}

/**
 * Take the year to another through the years between. On a timer: the year has to arrive even in
 * a hidden tab, where animation frames stop.
 *
 * @param {function(): number} read the year in force
 * @param {function(number): void} write
 * @returns {{to: function(number): void, stop: function(): void}}
 */
export function yearGlide(read, write) {
  let timer = null;
  const stop = () => {
    clearInterval(timer);
    timer = null;
  };

  const to = (year) => {
    stop();
    const from = read();
    if (Math.abs(year - from) < 2 || still()) {
      write(year);
      return;
    }
    const lasts = yearsTime(year - from);
    let last = performance.now();
    let gone = 0;
    timer = setInterval(() => {
      const now = performance.now();
      gone += Math.min(STRIDE, now - last);
      last = now;
      const part = still() ? 1 : Math.min(1, gone / lasts);
      if (part === 1) stop();
      write(Math.round(from + (year - from) * part * part * (3 - 2 * part)));
    }, TICK);
  };
  return { to, stop };
}

/** Bring a place to the middle of the map. */
export function glideTo(view, center) {
  if (still()) view.setCenter(center);
  else view.animate({ center, duration: MOVE });
}
