// Dread is pure data: node workbench/field-dread-check.mjs
import { Dread, FLOORS, curve, MAX_DEAD } from '../js/field-dread.js';
import { MARK_COUNT } from '../js/field-areas.js';

let fails = 0;
const ok = (name, cond, extra = '') => { if (!cond) fails++; console.log(cond ? 'PASS' : 'FAIL', name, extra); };

let rising = true;
for (let t = 0, last = 0; t <= 2000; t += 1) { const d = curve(t); rising &&= d >= last && d >= 0 && d <= 1; last = d; }
ok('legacy curve rises from 0 to 1 and no further', rising && curve(0) === 0 && curve(2000) === 1);
ok('FLOORS match 5 halls + exit', FLOORS.length === MARK_COUNT + 1 && FLOORS.join(',') === '0,0.2,0.4,0.58,0.76,0.9,1', FLOORS.join(','));

const LIMIT = { far: [0.72, 1], near: [0.68, 1], dim: [0, 0.14], drain: [0, 0.8], cold: [0, 1], vignette: [0, 0.21], blur: [0, 1], double: [0, 0.31], grain: [0, 0.32], sway: [-0.02, 0.02], warp: [0, 0.8], crawl: [0, 1], flicker: [0.6, 1] };

// Route through 5 halls (halls 1..4 cross an area border; hall 0 and exit stay in one area)
const LEGS = [
  { wells: 0, parts: [{ area: '0,0', toMark: true, len: 220 }] },
  { wells: 1, parts: [{ area: '0,0', toMark: false, len: 160 }, { area: '1,0', toMark: true, len: 170 }] },
  { wells: 2, parts: [{ area: '1,0', toMark: false, len: 150 }, { area: '2,0', toMark: true, len: 180 }] },
  { wells: 3, parts: [{ area: '2,0', toMark: false, len: 160 }, { area: '3,0', toMark: true, len: 165 }] },
  { wells: 4, parts: [{ area: '3,0', toMark: false, len: 155 }, { area: '4,0', toMark: true, len: 175 }] },
  { wells: 5, parts: [{ area: '4,0', toMark: true, len: 150 }] },
];

function walkRoute(seed, speed, opts = {}) {
  const d = new Dread(seed, opts), view = {}, dt = 1 / 30, out = [], worst = {};
  let grows = true, inside = true, maxStep = 0, last = d.D, dips = 0, under = false, fastest = Infinity, began = -Infinity, stepIdx = 0;
  let crossJump = 0, calmMotion = 0;
  const tick = (args) => {
    d.update(dt, args);
    d.apply(view);
    const delta = d.D - last;
    grows &&= delta >= -1e-12;
    maxStep = Math.max(maxStep, Math.abs(delta));
    last = d.D;
    for (const [k, [lo, hi]] of Object.entries(LIMIT)) {
      inside &&= view[k] >= lo - 1e-9 && view[k] <= hi + 1e-9;
      worst[k] = k === 'far' || k === 'near' || k === 'flicker' ? Math.min(worst[k] ?? 1, view[k]) : Math.max(worst[k] ?? 0, view[k]);
    }
    if (opts.calm) calmMotion = Math.max(calmMotion, Math.abs(view.sway), view.warp, view.double, view.crawl);
    if (view.flicker < 0.95 && !under) { fastest = Math.min(fastest, stepIdx * dt - began); began = stepIdx * dt; dips++; }
    under = view.flicker < 0.95;
    if (stepIdx % 600 === 0) out.push([d.D, view.far, view.flicker, view.sway].map((v) => v.toFixed(5)).join(','));
    stepIdx++;
  };
  for (const leg of LEGS) {
    for (let pi = 0; pi < leg.parts.length; pi++) {
      const part = leg.parts[pi];
      let walked = 0;
      const beforeCross = d.D;
      while (walked < part.len) {
        const move = Math.min(speed * dt, part.len - walked);
        walked += move;
        // Simulate brief missing-area gap and small backtrack on leg 1
        const missing = leg.wells === 1 && pi === 0 && walked > 40 && walked < 46;
        const detour = leg.wells === 2 && pi === 1 && walked > 60 && walked < 75 ? 18 : 0;
        const left = missing ? null : Math.max(0, Math.round(part.len - walked + detour));
        tick({ moved: move, wells: leg.wells, left, toMark: part.toMark, area: part.area });
        if (walked === move && pi > 0) crossJump = Math.max(crossJump, d.D - beforeCross);
      }
    }
  }
  return { grows, inside, maxStep, crossJump, calmMotion, out: out.join(' '), worst, dips, fastest, D: d.D, view };
}

const fast = walkRoute(28, 6.0);
const mid = walkRoute(28, 5.1);
const slow = walkRoute(28, 3.3);
const fast2 = walkRoute(28, 6.0);
const other = walkRoute(29, 6.0);
const spread = Math.max(fast.D, mid.D, slow.D) - Math.min(fast.D, mid.D, slow.D);

ok('D only grows', fast.grows && mid.grows && slow.grows);
ok('per-frame delta < 0.01', fast.maxStep < 0.01 && mid.maxStep < 0.01 && slow.maxStep < 0.01, `max ${Math.max(fast.maxStep, mid.maxStep, slow.maxStep).toFixed(5)}`);
ok('crossing area boundary does not jump D', fast.crossJump < 0.01, fast.crossJump.toFixed(5));
ok('everything inside its limits', fast.inside && slow.inside, JSON.stringify(fast.worst));
ok('6 / 5.1 / 3.3 m/s all reach >= 0.95 within 0.05 of each other', fast.D >= 0.95 && mid.D >= 0.95 && slow.D >= 0.95 && spread <= 0.05, `6:${fast.D.toFixed(3)} 5.1:${mid.D.toFixed(3)} 3.3:${slow.D.toFixed(3)} diff:${spread.toFixed(3)}`);
ok('same seed, same run', fast.out === fast2.out);
ok('another seed, another run', fast.out !== other.out);
ok('never three dips a second', slow.dips > 0 && slow.fastest > 1 / 3 && fast.fastest > 1 / 3, `dips ${slow.dips}, closest ${Math.min(slow.fastest, fast.fastest).toFixed(2)} s apart`);

// Staying 30 minutes in segment 1 (both walking in circles and standing still) never exceeds 0.2
const lingerWalk = new Dread(28);
const lingerStill = new Dread(28);
let lingerJump = 0, lastW = 0;
for (let i = 0; i < 1800 * 10; i++) {
  lingerWalk.update(0.1, { moved: 0.4, wells: 0, left: 200, toMark: true, area: '0,0' });
  lingerStill.update(0.1, { moved: 0, wells: 0, left: null });
  lingerJump = Math.max(lingerJump, Math.abs(lingerWalk.D - lastW));
  lastW = lingerWalk.D;
}
ok('staying 30 min in segment 1 never exceeds 0.2', lingerWalk.D <= 0.2 && lingerStill.D <= 0.2 && lingerWalk.D > 0.05 && lingerJump < 0.01, `walk:${lingerWalk.D.toFixed(3)} still:${lingerStill.D.toFixed(3)}`);

// Sudden floor jump (skipping straight to hall 3) eases over tens of seconds, < 0.01 per frame
const jumpTest = new Dread(28);
let maxFloorStep = 0, prevF = 0;
for (let i = 0; i < 30 * 5; i++) {
  jumpTest.update(1 / 30, { moved: 0, wells: 3, left: null });
  maxFloorStep = Math.max(maxFloorStep, jumpTest.D - prevF);
  prevF = jumpTest.D;
}
const after5s = jumpTest.D;
for (let i = 0; i < 30 * 120; i++) jumpTest.update(1 / 30, { moved: 0, wells: 3, left: null });
ok('landmark floor eases in smoothly over tens of seconds', maxFloorStep < 0.01 && after5s < 0.2 && jumpTest.D >= FLOORS[3], `step:${maxFloorStep.toFixed(5)} @5s:${after5s.toFixed(3)} @125s:${jumpTest.D.toFixed(3)}`);

// Save resume from goal + seconds
const r0 = new Dread(28, { at: 0, wells: 0 });
const r2 = new Dread(28, { at: 600, wells: 2 });
const r5 = new Dread(28, { at: 1200, wells: 5 });
const rFull = new Dread(28, { at: 0, wells: MARK_COUNT });
const rDebug = new Dread(28, { D: 0.6 });
ok('save resume gives sensible D from goal and seconds', r0.D === 0 && r2.D >= FLOORS[2] && r2.D <= FLOORS[3] && r5.D >= FLOORS[5] && r5.D <= 1 && rFull.D === 1 && Math.abs(rDebug.D - 0.6) < 1e-9, `0:${r0.D} 2:${r2.D.toFixed(3)} 5:${r5.D.toFixed(3)} dbg:${rDebug.D}`);

// Reduced motion: four motion effects stay 0; drain & blur increase across stages 4 and 5
const calmRun = walkRoute(28, 5.1, { calm: true });
const calmView = (D) => new Dread(28, { D, calm: true }).apply({});
const c3 = calmView(0.58), c4 = calmView(0.76), c5 = calmView(1);
ok('reduced motion keeps sway/warp/double/crawl at 0 and intensifies drain/blur in stages 4-5',
  calmRun.calmMotion === 0 && c4.drain > c3.drain + 0.15 && c5.drain > c4.drain + 0.15 && c4.blur > c3.blur + 0.15 && c5.blur > c4.blur + 0.1,
  `motion:${calmRun.calmMotion} drain:${c3.drain.toFixed(2)}->${c4.drain.toFixed(2)}->${c5.drain.toFixed(2)} blur:${c3.blur.toFixed(2)}->${c4.blur.toFixed(2)}->${c5.blur.toFixed(2)}`);

// Stage spotlights: each stage's lead effect turns on cleanly in its own stage
const atD = (D) => new Dread(28, { D }).apply({});
const v0 = atD(0), v1 = atD(0.2), v2 = atD(0.4), v3 = atD(0.58), v4 = atD(0.76), v5 = atD(1);
ok('each stage introduces its own lead effect',
  v0.drain === 0 && v1.drain > 0.2 && v1.cold === 0 && v1.far === 1 && v1.blur === 0 &&
  v2.cold > 0.8 && v2.far < 0.78 && v2.blur === 0 && v2.grain === 0 &&
  v3.blur > 0.55 && v3.grain > 0.22 && v3.crawl === 0 && v3.warp === 0 &&
  v4.crawl > 0.8 && v4.warp > 0.6 && v4.double === 0 &&
  v5.double > 0.25 && v5.far === v4.far && v5.blur === v4.blur && v5.crawl === v4.crawl && v5.warp === v4.warp,
  `s1.drain=${v1.drain.toFixed(2)} s2.cold=${v2.cold.toFixed(2)},far=${v2.far.toFixed(2)} s3.blur=${v3.blur.toFixed(2)},grain=${v3.grain.toFixed(2)} s4.crawl=${v4.crawl.toFixed(2)},warp=${v4.warp.toFixed(2)} s5.double=${v5.double.toFixed(2)}`);

ok('MAX_DEAD', MAX_DEAD === 4);
console.log('FAILS', fails);
process.exit(fails ? 1 : 0);
