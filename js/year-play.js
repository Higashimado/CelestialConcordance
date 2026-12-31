/** year-play.js - run the year by itself, stopping on the dates the chart turns on. */

// Years to the second, how long a stop is held, and how often the year is written.
const RATE = 90;
const PAUSE_MS = 1500;
const TICK_MS = 40;

/**
 * The stops of one run, in order. From the end of the scale it runs back to the first date; from
 * anywhere else it runs on to the end.
 *
 * @param {number} year where the needle stands
 * @param {number[]} dates the years worth stopping on
 * @param {number} end where the scale ends
 * @returns {number[]}
 */
export function stopsFrom(year, dates, end) {
  if (year >= end) return dates.filter((d) => d < year).sort((a, b) => b - a);
  return [...dates, end].filter((d) => d > year).sort((a, b) => a - b);
}

/** The year after travelling toward a stop for some milliseconds, never past it. */
export function travel(from, stop, ms) {
  const gone = Math.round((ms / 1000) * RATE);
  return stop > from ? Math.min(stop, from + gone) : Math.max(stop, from - gone);
}

export class YearPlayer {
  /**
   * @param {Object} o
   * @param {number[]} o.dates
   * @param {number} o.end where the scale ends
   * @param {function(): number} o.read the year in force
   * @param {function(number): void} o.write
   * @param {function(number): void} o.onStop told each stop as it is reached
   * @param {function(boolean): void} o.onState told whether it is running
   */
  constructor(o) {
    Object.assign(this, o);
    this.timer = null;
  }

  get playing() {
    return this.timer !== null;
  }

  toggle() {
    if (this.playing) {
      this.stop();
      return;
    }
    const stops = stopsFrom(this.read(), this.dates, this.end);
    if (!stops.length) return;

    // A reader who asked for less motion gets the next stop itself and none of the way there.
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.write(stops[0]);
      this.onStop(stops[0]);
      return;
    }
    this._run(stops);
    this.onState(true);
  }

  stop() {
    if (!this.playing) return;
    clearInterval(this.timer);
    this.timer = null;
    this.onState(false);
  }

  _run(stops) {
    let from = this.read();
    let left = performance.now();
    this.timer = setInterval(() => {
      const now = performance.now();
      if (now < left) return;
      const year = travel(from, stops[0], now - left);
      if (year !== this.read()) this.write(year);
      if (year !== stops[0]) return;
      this.onStop(stops.shift());
      if (!stops.length) {
        this.stop();
        return;
      }
      from = year;
      left = now + PAUSE_MS;
    }, TICK_MS);
  }
}
