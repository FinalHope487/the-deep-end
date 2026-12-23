// The way out under water (js/field-exit.js): is it there, can a body walk all of it down and back up, does the water close over
// the eyes on the stairs, is the door seen only after the last corner, does it outlive the hand-over between workers.
//   node workbench/field-exit-check.mjs [seeds]
import { Field } from '../js/field.js';
import { World } from '../js/field-world.js';
import { areaPlan } from '../js/field-areas.js';
import { Player } from '../js/player.js';
import { clear } from '../js/field-signs.js';

let fails = 0;
const say = (ok, seed, what) => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'} seed ${seed}: ${what}`); };
const seeds = process.argv.slice(2).map(Number);
for (const seed of seeds.length ? seeds : [28, 7]) {
  const W = new World(), plan = areaPlan(1, 0), A = Field.from(structuredClone(new Field(seed, plan).pack()));
  W.add(A);
  const m = W.marks.find((q) => q.n === 3), o = m.out;
  if (!o) { say(false, seed, 'the door lies under water'); continue; }
  const L = W.line, from = L.findIndex((p) => p.x === m.foot[0] && p.z === m.foot[2] && Math.abs(p.y - m.foot[1]) < 0.1);
  say(from > 0 && m.step === L.length - 1 && L.at(-1).x === o.x && L.at(-1).z === o.z, seed, `the line goes on down to the door, ${L.length - from} m from the first step`);
  say(L.every((p, k) => !k || p.x !== L[k - 1].x || p.z !== L[k - 1].z || p.y !== L[k - 1].y) && L.every((p, k) => !k || Math.abs(p.x - L[k - 1].x) + Math.abs(p.z - L[k - 1].z) <= 1), seed, 'the line has no gap');
  // a body walks it, there and back
  const P = new Player(), way = L.slice(from - 1);
  const walk = (list) => {
    let left = 0, under = 0, most = 0, jump = 0;
    for (const p of list) {
      for (left = 200; left > 0 && Math.hypot(p.x + 0.5 - P.x, p.z + 0.5 - P.z) > 0.25; left--) {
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
  say(!down.stuck && there, seed, `a body gets to the door${down.stuck ? `, stuck at ${JSON.stringify(down.stuck)}` : ''}`);
  say(down.under > 18 && down.most > 3, seed, `${down.under?.toFixed(0)} m of it with the eyes under water, ${down.most?.toFixed(1)} m deep`);
  say(down.jump < 0.35, seed, `the eye never jumps (${down.jump?.toFixed(2)} m)`);
  say(Boolean(W.footing(P.x, P.z, P.floorH)) && Math.abs(W.footing(P.x, P.z, P.floorH).y - P.floorH) < 0.05, seed, 'who saves down there goes on from there');
  const [sx, sz] = [o.ux ? 0 : 1, o.ux ? 1 : 0];
  say([-1.75, 1.75].every((e) => W.blockedBy(o.x + 0.5 + sx * e, o.z + 0.5 + sz * e, o.y)) && !W.blockedBy(o.x + 0.5, o.z + 0.5, o.y), seed, 'the posts of the door are solid, the door is open');
  const up = walk(way.slice().reverse());
  say(!up.stuck && !P.dive, seed, 'and up again');
  // where on the way is the door first seen?
  const first = way.findIndex((p) => clear(W, p.x + 0.5, p.y + 1.6, p.z + 0.5, o.x + 0.5, o.y + 2, o.z + 0.5)), far = way.length - 1 - first;
  say(first > 15 && far >= 8 && far <= 20, seed, `the door comes into sight ${far} m before it, ${first} m after the first step`);
  say(way.filter((p) => W.column(p.x, p.z).some((s) => s.dive && s.hi <= s.wl && Math.abs(s.lo - p.y) < 0.05)).length > 25, seed, 'under a ceiling and full of water');
}
console.log(`FAILS ${fails}`);
process.exitCode = fails ? 1 : 0;
