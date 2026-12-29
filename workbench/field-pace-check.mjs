// Quality "auto" (js/field-pace.js), played through without a picture: a machine is a time per frame for each level, now and then a stall.
//   node workbench/field-pace-check.mjs        at once
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { Pace, levelsFor, costOf } = await import(`data:text/javascript,${encodeURIComponent(readFileSync(new URL('./js/field-pace.js', import.meta.url), 'utf8'))}`);
// ms: what a frame costs at level 1.0 with everything; shown at the pace of a 60 Hz screen. stalls: one of 250 ms every so many seconds
function play(pace, seconds, ms, { stalls = 0, hz = 60 } = {}) {
  const one = costOf({ ratio: 1, glow: true }), tick = 1000 / hz, seen = [], times = [];
  for (let t = 0, next = stalls; t < seconds;) {
    const need = (ms * costOf(pace.levels[pace.at])) / one, stall = stalls && t > next;
    if (stall) next += stalls;
    const took = stall ? 250 : Math.ceil(need / tick - 1e-6) * tick;
    t += took / 1000; times.push(took);
    if (pace.frame(took)) seen.push({ t, at: pace.at });
  }
  return { seen, late: times.filter((v) => v > 38).length / times.length };
}
const fresh = (dpr = 1, touch = false) => { const l = levelsFor(dpr, touch); return new Pace(l, l.findLastIndex((q) => q.ratio <= Math.min(dpr, touch ? 1.25 : 1.5) + 0.01)); };
const ratio = (p) => p.levels[p.at].ratio;

{ const p = fresh(); play(p, 60, 3); assert.equal(p.at, p.levels.length - 1); console.log(`PASS a fast machine goes up to the finest, ${ratio(p)}`); }
{ const p = fresh(3, true), from = ratio(p); play(p, 60, 6); assert.ok(ratio(p) > from && ratio(p) === 2); console.log(`PASS so does a fast phone, ${from} to ${ratio(p)}`); }
{ const p = fresh(), top = p.levels.length - 1; play(p, 60, 3); const { seen } = play(p, 300, 3, { stalls: 10 }); assert.equal(p.at, top); assert.equal(seen.length, 0); play(p, 20, 60); assert.ok(p.at < top, 'still watched after five minutes'); console.log('PASS a stall every ten seconds changes nothing'); }
{ const p = fresh(); play(p, 120, 16, { stalls: 10 }); assert.ok(ratio(p) > 1); console.log(`PASS 30 frames a second are enough to go up, stalls and all: ${ratio(p)}`); }
{ const p = fresh(1.5); const { seen } = play(p, 30, 60); assert.ok(seen[0].t < 4 && ratio(p) < 1); console.log(`PASS a slow machine goes down within ${seen[0].t.toFixed(1)} s, to ${ratio(p)}`); }
{ const p = fresh(); for (const ms of [8, 12, 16, 20, 24, 28, 33, 40]) { const { seen, late } = play(p, 600, ms); const q = play(p, 60, ms); assert.ok(seen.length <= 14, `${ms} ms: ${seen.length} changes`); assert.ok(p.at === 0 || q.late < 0.12, `${ms} ms: ${(q.late * 100).toFixed(0)}% late at ${ratio(p)}`); assert.ok(late < 0.2 || p.at === 0, `${ms}: ${late}`); } console.log('PASS whatever the machine, it settles and stays at 30 a second or more'); }
{ // its guess is wrong: the next level costs three times what it ought to
  const p = fresh(), real = p.at; let ups = 0;
  for (let t = 0; t < 1200;) { const took = p.at > real ? 50 : 16.7; t += took / 1000; const was = p.at; if (p.frame(took) && p.at > was) ups++; }
  assert.ok(ups >= 3 && ups <= 6, `${ups} tries`); console.log(`PASS a level that fails is tried ${ups} times in 20 minutes, not over and over`);
}
{ const p = fresh(3, true), from = p.at; play(p, 60, 5, { hz: 30 }); assert.ok(p.at > from); console.log('PASS a phone held at 30 a second goes up too'); }
{ const p = fresh(); play(p, 60, 3); const at = p.at; for (let q = 0; q < 40; q++) { p.frame(30000); play(p, 1.9, 3); } assert.equal(p.at, at); console.log('PASS one endless frame, as after a hidden page, changes nothing'); }
{ const p = fresh(); play(p, 60, 3); play(p, 20, 45); const low = p.at; play(p, 400, 3); assert.ok(p.at > low); console.log('PASS it comes back once the machine is free again'); }
