// Openings a metre wide in a way that is wider: from one tile one steps to the next, on both sides of that there is wall at the
// height of the eye, and before or behind it is three metres broad or more. The body fits through, but it reads as a fault: a
// wide way ends in a wall with a gap in its corner. Four areas are joined, so the borders count too. node workbench/field-pinch-check.mjs [seed ...]     PASS / FAIL, exit 1
import { Field } from '../js/field.js';
import { areaPlan } from '../js/field-areas.js';
import { World } from '../js/field-world.js';

const seeds = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number), LIMIT = 100;   // (what is left are ways that are narrow by themselves, one or two dozen to an area; none at a border)
let bad = 0;
for (const seed of seeds.length ? seeds : [28]) {
  const W = new World(), at = [];
  for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) W.add(new Field(seed, areaPlan(i, j)));
  const spans = new Map(), col = (x, z) => { const k = x * 4096 + z; let v = spans.get(k); if (!v) spans.set(k, v = W.column(x, z)); return v; };
  const steps = (s, t) => t.lo - s.lo <= 0.451 && s.lo - t.lo <= 0.451 && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) >= 1.75;
  // across from (x, z) at about height y along (dx, dz)?
  const over = (x, z, dx, dz, y) => col(x, z).some((s) => Math.abs(s.lo - y) <= 0.85 && col(x + dx, z + dz).some((t) => steps(s, t)));
  // is there no air beside the opening, seen from it?
  const air = (x, z, y) => col(x, z).some((s) => s.lo < y + 1.3 && s.hi > y + 1.5), shut = (x, z, dx, dz, y) => !(air(x, z, y) && air(x + dx, z + dz, y));
  // how broad it is there, across the way
  const breadth = (x, z, ax, az, y) => { let n = 1; for (const e of [-1, 1]) for (let k = 1; k < 6 && col(x + ax * k * e, z + az * k * e).some((s) => Math.abs(s.lo - y) < 0.75); k++) n++; return n; };
  for (const A of W.areas) {
    const got = A.reach(true), near = (x, z) => !A.foreign[A.at(x - A.ox, z - A.oz)];
    for (let z = A.oz - 192; z < A.oz + 192; z++) for (let x = A.ox - 192; x < A.ox + 192; x++) {
      if (!A.inside(x - A.ox, z - A.oz) || !near(x, z)) continue;
      const c = col(x, z), g = got[A.at(x - A.ox, z - A.oz)];
      for (let n = 0; n < c.length; n++) {
        const s = c[n];
        if (!(g >>> n & 1) || s.hi - s.lo < 1.75 || s.k === 3) continue;   // (only where one gets to)
        for (const [dx, dz] of [[1, 0], [0, 1]]) {
          const t = col(x + dx, z + dz).find((q) => q.k !== 3 && steps(s, q));
          if (!t || over(x + dz, z + dx, dx, dz, s.lo) || over(x - dz, z - dx, dx, dz, s.lo) || !shut(x + dz, z + dx, dx, dz, s.lo) || !shut(x - dz, z - dx, dx, dz, s.lo)) continue;
          if (Math.max(breadth(x, z, dz, dx, s.lo), breadth(x + dx, z + dz, dz, dx, s.lo)) < 3) continue;
          at.push({ x, z, y: s.lo, dx, dz, border: W.areaAt(x + dx, z + dz) !== A, agreed: Boolean(A.agreed?.[A.at(x - A.ox, z - A.oz)]) });
        }
      }
    }
  }
  // tiles in a row are one crack
  const seen = new Set(), runs = [];
  for (const p of at) { if (seen.has(p)) continue; const run = [p]; seen.add(p); for (const a of run) for (const b of at) if (!seen.has(b) && b.dx === a.dx && Math.abs(b.x - a.x) + Math.abs(b.z - a.z) === 1 && Math.abs(b.y - a.y) < 0.5) { seen.add(b); run.push(b); } runs.push(run); }
  const one = runs.filter((r) => r.length === 1), long = runs.filter((r) => r.length > 1), ok = runs.length <= LIMIT && !runs.some((r) => r.some((p) => p.border));
  if (!ok) bad++;
  console.log(`${ok ? 'PASS' : 'FAIL'} [${seed}] openings a metre wide: ${runs.length} (one tile deep ${one.length}, longer ${long.length}; at a border ${runs.filter((r) => r.some((p) => p.border)).length}, in ways both sides work out ${runs.filter((r) => r.some((p) => p.agreed)).length}) in four areas`);
  for (const r of runs.slice(0, process.argv.includes('--all') ? 1e9 : 12)) console.log(`INFO [${seed}] (${r[0].x}, ${r[0].y.toFixed(1)}, ${r[0].z}) along ${r[0].dx ? 'x' : 'z'}, ${r.length} deep${r.some((p) => p.border) ? ', border' : ''}${r.some((p) => p.agreed) ? ', agreed' : ''}`);
}
process.exit(bad ? 1 : 0);
