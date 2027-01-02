// The way out (js/field-exit.js): is it there, can a body walk all of it down and back up, is it a long way down before there is
// water, does that close over the eyes on the stairs, is the window seen only after the last corner, does it outlive the hand-over between workers.
//   node workbench/field-exit-check.mjs [seeds]
import { Field } from '../js/field.js';
import { World } from '../js/field-world.js';
import { areaPlan, EXIT_MARK, markArea } from '../js/field-areas.js';
import { Walker } from '../js/field-walker.js';
import { spanAt } from '../js/field-sight.js';
import { plansOf, sunkenPlansOf, upToLeap } from '../js/field-exit.js';

// (step by step in all three directions: the window may lie right under the stairs)
function clear(W, ax, ay, az, bx, by, bz) {
  const n = Math.ceil(Math.hypot(bx - ax, by - ay, bz - az) * 4) || 1;
  for (let k = 1; k < n; k++) { const t = k / n; if (!spanAt(W, Math.floor(ax + (bx - ax) * t), Math.floor(az + (bz - az) * t), ay + (by - ay) * t)) return false; }
  return true;
}
let fails = 0;
const say = (ok, seed, what) => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'} seed ${seed}: ${what}`); };
// every plan there can be, before any rock is asked for
{
  const seen = new Map(), bad = []; let count = 0;
  for (let seed = 0; seed < 300; seed++) for (const p of plansOf(seed)) {
    count++; for (const n of p.names) seen.set(n, (seen.get(n) ?? 0) + 1);
    const w = p.way, wet = w.findIndex((q) => q.lo < p.wl), last = w.at(-1); let straight = 1;
    while (w.at(-straight - 1) && (w.at(-straight - 1).t === last.t || w.at(-straight - 1).s === last.s) && (w.at(-straight - 1).t === last.t) === (w.at(-2).t === last.t)) straight++;
    const why = w.some((q, k) => k && (Math.abs(q.t - w[k - 1].t) + Math.abs(q.s - w[k - 1].s) !== 1 || Math.abs(q.lo - w[k - 1].lo) > 0.41)) ? 'the way has a gap' : wet < 40 ? `water after ${wet} m` : p.wl > -12 ? 'not deep' : straight > 16 ? `the window is seen from ${straight} m` : last.hi - last.lo < 3.5 ? 'a low hall'
      : p.tiles.filter((v) => v.lo === last.lo && (w.at(-2).t === last.t ? v.s === last.s && Math.abs(v.t - last.t) < 3 : v.t === last.t && Math.abs(v.s - last.s) < 3)).length < 5 ? 'something stands before the window'
      : last.hi > p.wl ? 'the hall is not full of water' : last.hi - last.lo < 5 ? 'the window is higher than the hall' : null;
    if (why) bad.push(`${seed} ${p.names.join(' ')}: ${why}`);
  }
  say(!bad.length, 'any', `${count} plans hold${bad.length ? `; not ${bad.length}: ${bad.slice(0, 4).join(' | ')}` : ''}`);
  say(seen.size === 20 && [...seen.values()].every((n) => n > count / 20), 'any', `each of the ${seen.size} pieces turns up (${[...seen].map((q) => q.join(' ')).join(', ')})`);
}
// and every one that begins on the bed of the abyss
{
  const seen = new Map(), bad = []; let count = 0, none = 0;
  for (let seed = 0; seed < 300; seed++) { const list = sunkenPlansOf(seed, 7.9); if (list.length < 20) none++; for (const p of list) {
    count++; for (const n of p.names) seen.set(n, (seen.get(n) ?? 0) + 1);
    const w = p.way, why = w.some((q, k) => k && (Math.abs(q.t - w[k - 1].t) + Math.abs(q.s - w[k - 1].s) !== 1 || Math.abs(q.lo - w[k - 1].lo) > 0.41)) ? 'the way has a gap' : w.length < 20 || w.length > 34 ? `${w.length} m long` : p.tiles.some((q) => q.hi > p.wl) ? 'not full of water' : p.tiles.some((q) => q.t < 1) ? 'it comes out into the pool' : null;
    if (why) bad.push(`${seed} ${p.names.join(' ')}: ${why}`);
  } }
  say(!bad.length && !none && seen.size === 12, 'any', `${count} plans under the abyss hold, ${seen.size - 1} pieces${bad.length ? `; not ${bad.slice(0, 4).join(' | ')}` : ''}`);
}
const seeds = process.argv.slice(2).map(Number);
for (const seed of seeds.length ? seeds : [28, 7]) {
  const W = new World(), plan = areaPlan(...markArea(EXIT_MARK)), A = Field.from(structuredClone(new Field(seed, plan).pack()));
  W.add(A);
  const m = W.marks.find((q) => q.n === EXIT_MARK), o = m.out;
  if (!o) { say(false, seed, 'the way out lies under water'); continue; }
  const L = W.line, from = L.findIndex((p) => p.x === m.foot[0] && p.z === m.foot[2] && Math.abs(p.y - m.foot[1]) < 0.1);
  say(from > 0 && m.step === L.length - 1 && L.at(-1).x === o.x && L.at(-1).z === o.z, seed, `the line goes on down to the window, ${L.length - from} m from the first step`);
  say(L.every((p, k) => !k || p.x !== L[k - 1].x || p.z !== L[k - 1].z || p.y !== L[k - 1].y) && L.every((p, k) => !k || Math.abs(p.x - L[k - 1].x) + Math.abs(p.z - L[k - 1].z) <= 1), seed, 'the line has no gap');
  // a body walks it, there and back
  const P = new Walker(), way = L.slice(from - 1);
  const walk = (list) => {
    let left = 0, under = 0, most = 0, jump = 0;
    for (const p of list) {
      for (left = 400; left > 0 && (P.air || Math.hypot(p.x + 0.5 - P.x, p.z + 0.5 - P.z) > 0.25); left--) {
        P.yaw = Math.atan2(-(p.x + 0.5 - P.x), -(p.z + 0.5 - P.z));
        const y = P.y;
        P.update(W, 1 / 30, { x: 0, z: 1, run: false });
        jump = Math.max(jump, Math.abs(P.y - y));
        if (P.dive && P.y < P.wl) under += P.speed / 30;
        most = Math.max(most, P.wl - P.y || 0);
      }
      if (!left) return { stuck: p };
    }
    return { under, most, jump };
  };
  P.reset(way[0].x + 0.5, way[0].z + 0.5, 0, way[0].y); P.teleport(W, way[0].x + 0.5, way[0].z + 0.5, 0, way[0].y);
  const down = walk(way), there = Math.hypot(P.x - o.x - 0.5, P.z - o.z - 0.5) < 1.5 && Math.abs(P.floorH - o.y) < 0.3;
  say(!down.stuck && there, seed, `a body gets to the window${down.stuck ? `, stuck at ${JSON.stringify(down.stuck)}` : ''}`);
  const wetAt = way.findIndex((p) => W.column(p.x, p.z).some((s) => s.dive && Math.abs(s.lo - p.y) < 0.05));
  if (m.leap) {
    const fell = way.findIndex((p, k) => k && way[k - 1].y - p.y > 3);
    say(fell > 0 && way[fell - 1].y - way[fell].y > 8 && way.length - fell > 20 && way.length - fell < 48, seed, `one steps off, ${(way[fell - 1].y - way[fell].y).toFixed(1)} m down, and walks ${way.length - fell} m on the bed`);
  } else say(wetAt > 40 && way[0].y - way[wetAt].y > 12, seed, `${wetAt - 1} m of dry stairs, ${(way[0].y - way[wetAt].y).toFixed(1)} m down, before the first water`);
  say(down.under > 18 && down.most > 3, seed, `${down.under?.toFixed(0)} m of it with the eyes under water, ${down.most?.toFixed(1)} m deep`);
  say(down.jump < (m.leap ? 0.45 : 0.35), seed, `the eye never jumps (${down.jump?.toFixed(2)} m)`);
  say(Boolean(W.footing(P.x, P.z, P.floorH)) && Math.abs(W.footing(P.x, P.z, P.floorH).y - P.floorH) < 0.05, seed, 'who saves down there goes on from there');
  const up = m.leap ? { stuck: null } : walk(way.slice().reverse());
  if (m.leap) { const dry = upToLeap(W, L); P.teleport(W, m.leap.x + 0.5, m.leap.z + 0.5, 0, m.leap.y); const back = walk(dry.slice(-14).reverse()); say(!back.stuck && !P.dive, seed, 'who thinks better of it walks back down the board'); } else say(!up.stuck && !P.dive, seed, 'and up again');
  // where on the way is the window first seen?
  const first = way.findIndex((p) => clear(W, p.x + 0.5, p.y + 1.6, p.z + 0.5, o.x + 0.5, o.y + 2, o.z + 0.5)), far = way.length - 1 - first;
  say(first > wetAt + 10 && far >= 7 && far <= 16, seed, `the window comes into sight ${far} m before it, ${first} m after the first step`);
  const lights = way.slice(1).map((p) => W.lamps.filter((l) => Math.hypot(l.x - p.x - 0.5, l.z - p.z - 0.5) < 4 && l.y > p.y && l.y < p.y + 2.6).length);
  if (!m.leap) say(lights.slice(0, wetAt).some(Boolean) && lights.slice(wetAt + 2, wetAt + 12).some(Boolean) && !lights.slice(wetAt + 15).some(Boolean), seed, 'lamps on the way down, one shining in the water, and none after it');
}
console.log(`FAILS ${fails}`);
process.exitCode = fails ? 1 : 0;
