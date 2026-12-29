// STAGE 0, pure reckoning
// How fine the picture may be on this machine (quality "auto" in the settings). It is always the finest one that still runs at 30 frames a
// second nearly all of the time: a stall now and then does not count, being slow does. Fed with the time of every frame; tells the level.
//
// Judged by the share of frames that come too late, not by their average: one stall of half a second spoils an average, and says nothing
// about whether the picture is too fine. Going up and going down ask for different things, and a level that has failed is left alone for a
// while, longer each time: so it never swings between two.
const LATE = 38, MANY = 0.12;   // ms: later than this is under 30 a second (and a little, for clocks that are not exact); how many of them make it slow
const GOAL = 34, STUCK = 60;    // ms: a finer level is tried when a frame of it ought to take no longer; a machine where half the frames take this long is not watched any further
const LOOK = 4, SURE = 6;       // s: how long it looks before it goes down, and up
const FIRST = 60;               // s: a level that has failed is not tried again for so long, then twice that, and so on

// levels, the coarsest first: { ratio: pixels to a point of the page, glow: whether the light spills over and the edges are soft }.
// dpr: of the screen. The finest goes past what a coarse screen has points for: every point of it is then made of several
export function levelsFor(dpr, touch) {
  const top = touch ? Math.min(2, dpr) : Math.min(2, Math.max(1.5, dpr)), out = [{ ratio: 0.7, glow: false }, { ratio: 0.85, glow: false }];
  for (const ratio of [1, 1.25, 1.5, 1.75, 2]) if (ratio <= top + 0.01) out.push({ ratio, glow: true });
  return out;
}
// what a frame of it costs against others, where the drawing is what takes the time
export const costOf = ({ ratio, glow }) => ratio * ratio * (glow ? 1.25 : 1) + 0.25;

export class Pace {
  constructor(levels, start) { this.levels = levels; this.at = Math.min(levels.length - 1, Math.max(0, start)); this.failed = new Map(); this.time = 0; this.count = 0; this.clear(); }
  clear() { this.frames = []; this.span = 0; }
  // ms: how long the last frame took; -> true when the level is another one now
  frame(ms) {
    if (!(ms > 0)) return false;
    this.time += ms / 1000;
    this.frames.push(ms); this.span += ms / 1000;
    while (this.span > SURE + 1 && this.frames.length > 1) this.span -= this.frames.shift() / 1000;
    // (not every frame: it takes a sort)
    if (++this.count % 15 || this.span < 1.5) return false;
    const all = this.frames.slice().sort((a, b) => a - b), half = all[all.length >> 1], late = all.filter((v) => v > LATE).length / all.length;
    if (this.at > 0 && all.length >= 15 && late > MANY && (this.span >= LOOK || half > STUCK)) {
      const was = this.failed.get(this.at)?.wait ?? FIRST / 2;
      this.failed.set(this.at, { wait: Math.min(1800, was * 2), until: this.time + Math.min(1800, was * 2) });
      return this.go(this.at - (half > STUCK && this.at > 1 ? 2 : 1));
    }
    if (this.at < this.levels.length - 1 && this.span >= SURE && late <= MANY / 2 && !(this.failed.get(this.at + 1)?.until > this.time)) {
      // (frames that all take the same wait for the screen, one held at 30 a second by a phone that saves power too: how long they would take is not known, so it is tried)
      const waits = all[Math.floor(all.length * 0.9)] - all[Math.floor(all.length * 0.1)] < 0.06 * half;
      if (waits || half * (costOf(this.levels[this.at + 1]) / costOf(this.levels[this.at])) <= GOAL) return this.go(this.at + 1);
    }
    return false;
  }
  go(at) { this.at = at; this.clear(); return true; }
}
