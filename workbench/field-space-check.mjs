// Every space, in every variation tried and all four turns: can one walk from each way in to each other, and does it mesh?
// node workbench/field-space-check.mjs [name]
import { SPACES, makeSpace } from '../js/spaces/index.js';
import { stamp } from '../js/field-patch.js';
import { roomOf } from '../js/field-room.js';
import { STEP_UP, STEP_DOWN, HEAD, BODY } from '../js/field.js';

let fails = 0;
const ok = (name, cond, extra = '') => { if (!cond) { fails++; console.log('FAIL', name, extra); } };

// the tiles one can get to from a floor, by the player's steps
function reach(F, from) {
  const key = (x, z, y) => `${x},${z},${y.toFixed(1)}`, seen = new Set([key(from[0], from[1], from[2])]), todo = [from];
  while (todo.length) {
    const [x, z, y] = todo.pop();
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (const s of F.column(x + dx, z + dz)) {
        if (s.hi - Math.max(s.lo, y) < BODY || s.hi - s.lo < HEAD || s.lo - y > STEP_UP + 1e-3 || y - s.lo > STEP_DOWN + 1e-3 || F.blockedBy(x + dx + 0.5, z + dz + 0.5, s.lo)) continue;
        const k = key(x + dx, z + dz, s.lo);
        if (!seen.has(k)) { seen.add(k); todo.push([x + dx, z + dz, s.lo]); }
      }
    }
  }
  return seen;
}

const only = process.argv[2];
for (const name of Object.keys(SPACES).filter((n) => !only || n === only)) {
  for (let vary = 0; vary < 6; vary++) {
    const patch = makeSpace(name, vary), tag = `${name}/${vary}`;
    for (let turn = 0; turn < 4; turn++) {
      const F = roomOf(name, patch);
      // (roomOf stamps turn 0: clear it and stamp this turn)
      F.spans.fill([]); F.mass.fill(1); F.columns = []; F.windows = []; F.lamps = []; F.arches = []; F.slides = []; F.patches = []; F.by = new Map();
      const kept = stamp(F, name, patch, -(patch.w >> 1), -(patch.d >> 1), turn);
      const gates = kept.gates.map((g) => [...g.tiles[1] ?? g.tiles[0], g.y]);
      for (const g of gates) ok(`${tag} turn ${turn}: a floor at every way in`, F.column(g[0], g[1]).some((s) => Math.abs(s.lo - g[2]) < 0.05), String(g));
      const from = reach(F, gates[0]);
      for (const g of gates.slice(1)) ok(`${tag} turn ${turn}: from one way in to another`, from.has(`${g[0]},${g[1]},${g[2].toFixed(1)}`), String(g));
    }
  }
  console.log('checked', name);
}
console.log('FAILS', fails);
process.exit(fails ? 1 : 0);
