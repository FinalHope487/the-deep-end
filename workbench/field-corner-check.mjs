// Where the lane turns, no landing halfway up a flight with walls about it: one would climb a step or two and stand before a wall
// (user 2026-12-27). Only the ground is made, up to where the pools are sunk, so it takes seconds.
//   node workbench/field-corner-check.mjs [seeds]
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const from = process.argv.find((a) => a.startsWith('--js='))?.slice(5) ?? new URL('../js', import.meta.url).pathname.replace(/^\/(?=[A-Z]:)/i, ''), at = (f) => pathToFileURL(resolve(decodeURI(from), f)).href;
const { Field } = await import(at('field.js')), { areaPlan } = await import(at('field-areas.js')), seeds = process.argv.slice(2).filter((a) => !a.startsWith('--')).map(Number);
const { onSteps } = await import(at('field-grow.js'));
onSteps((_from, _to, name, F) => { if (name === 'pools') throw { ground: F }; });
const make = (seed, i) => { try { new Field(seed, areaPlan(i, 0)); } catch (e) { if (e.ground) return e.ground; throw e; } throw new Error('the pools were never begun'); };
const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
let bad = 0;
for (const seed of seeds.length ? seeds : [28, 13]) for (const i of [0, 1]) {
  const F = make(seed, i), walled = []; let turns = 0, halfway = 0;
  F.way.forEach(([x, z], k) => {
    const p = F.way[k - 1], n = F.way[k + 1];
    if (!p || !n || (n[0] - x === x - p[0] && n[1] - z === z - p[1])) return;
    turns++;
    const y = F.h[F.at(x, z)], ways = [p, n].map(([a, c]) => [Math.sign(a - x), Math.sign(c - z)]);
    // how the lane goes on from the landing, up to five metres each way
    const [a, b] = ways.map(([dx, dz]) => { for (let m = 3; m <= 5; m++) { const h = F.h[F.at(x + dx * m, z + dz * m)] - y; if (Math.abs(h) > 0.05) return h; } return 0; });
    if (a * b >= 0) return;
    halfway++;
    // (not by the hall one begins in: a flight that waited for such a corner would end up in it)
    if (F.hall && Math.hypot(x - F.hall.x, z - F.hall.z) < 40) return;
    if (D4.filter(([dx, dz]) => !ways.some((w) => w[0] === dx && w[1] === dz)).every(([dx, dz]) => { const o = F.at(x + dx * 4, z + dz * 4); return F.mass[o] || F.h[o] > y + 0.9; })) walled.push(`${x},${z}`);
  });
  if (!turns) throw new Error('no turns in the lane');
  // and no flight is carried onto the lane one begins on (user 2026-12-28)
  const raised = F.hall?.path.filter((t) => F.h[t] !== F.h[F.hall.path[0]]).length ?? 0;
  if (raised) { bad++; console.log(`FAIL seed ${seed} area ${i}: ${raised} tiles of the lane one begins on are not level`); }
  if (walled.length) bad++;
  console.log(`${walled.length ? 'FAIL' : 'PASS'} seed ${seed} area ${i}: ${turns} turns, ${halfway} halfway up a flight, ${walled.length} of them walled ${walled.join(' ')}`);
}
process.exit(bad ? 1 : 0);
