// Slits one metre wide, the dark cracks in corners, and ceilings that jump: node workbench/field-slit-check.mjs [seed] [--list] [--at=x,z]
// Looked for in the nine areas round the start and in the closed world, on the ground and on the lands:
//   crack   a floor shut in on two facing sides by wall or by floor too high to step up to
//   trench  seen from a floor beside it, a drop with floor or wall on the far side
// Two tiles or more in a row make one. A crack that is the only way somewhere is a passage, not a fault. PASS / FAIL, exit 1
import { World } from '../js/field-world.js';
import { Field } from '../js/field.js';
import { many } from './field-many.mjs';

const args = process.argv.slice(2), seed = Number(args.find((a) => /^\d+$/.test(a)) ?? 28), listAll = args.includes('--list');
const at = args.find((a) => a.startsWith('--at='))?.slice(5).split(',').map(Number);
const UP = 0.451, DOWN = 0.701, HEAD = 1.9, D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];

const steps = (s, t) => t.lo - s.lo <= UP && s.lo - t.lo <= DOWN && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) >= HEAD;
// what stands at (x, z) for one on a floor at height y: 'floor', 'wall' or 'drop'
function beside(F, x, z, y) {
  const c = F.column(x, z);
  if (c.some((t) => t.lo - y <= UP && y - t.lo <= DOWN && t.hi >= y + 1)) return 'floor';
  return c.some((t) => t.lo < y - DOWN && t.hi >= y + 1) ? 'drop' : 'wall';
}

function find(F, x0, z0, x1, z1) {
  const found = new Map(), put = (kind, x, z, y, axis, s) => found.set(`${kind},${axis},${x},${z},${Math.round(y * 10)}`, { kind, x, z, y, axis, s });
  for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
    const col = F.column(x, z);
    for (const s of col) {
      if (s.hi - s.lo < HEAD || s.k === 3) continue;
      for (let axis = 0; axis < 2; axis++) {
        const [dx, dz] = D4[axis];
        if (beside(F, x + dx, z + dz, s.lo) === 'wall' && beside(F, x - dx, z - dz, s.lo) === 'wall') put('crack', x, z, s.lo, axis, s);
      }
    }
    // a trench, asked from the floors on two of its sides (the other two come from the same floors)
    for (const [ex, ez] of D4) for (const t of F.column(x + ex, z + ez)) {
      if (t.hi - t.lo < HEAD || t.k === 3 || beside(F, x, z, t.lo) !== 'drop') continue;
      if (beside(F, x - ex, z - ez, t.lo) !== 'drop') put('trench', x, z, t.lo, ex ? 0 : 1, t);
    }
  }
  // tiles in a row, along the slit, are one
  const runs = [], seen = new Set();
  for (const [key, o] of found) {
    if (seen.has(key)) continue;
    const run = [o]; seen.add(key);
    for (const a of run) for (const e of [-1, 1]) {
      const x = a.x + (a.axis ? e : 0), z = a.z + (a.axis ? 0 : e);
      for (const d of [0, -4, 4, -3, 3, -2, 2, -1, 1]) { const k = `${a.kind},${a.axis},${x},${z},${Math.round(a.y * 10) + d}`; if (found.has(k) && !seen.has(k)) { seen.add(k); run.push(found.get(k)); break; } }
    }
    if (run.length >= 2) runs.push(run);
  }
  return runs;
}

// is the crack the only way between two of the places it leads to?
function needed(F, run) {
  const id = (x, z, y) => `${x},${z},${Math.round(y * 10)}`, inRun = new Set(run.map((o) => id(o.x, o.z, o.s.lo))), exits = new Map();
  for (const o of run) for (const [dx, dz] of D4) for (const t of F.column(o.x + dx, o.z + dz)) if (steps(o.s, t) && !inRun.has(id(o.x + dx, o.z + dz, t.lo))) exits.set(id(o.x + dx, o.z + dz, t.lo), [o.x + dx, o.z + dz, t]);
  if (exits.size < 2) return false;
  const [first, ...rest] = exits.keys(), left = new Set(rest), got = new Set([first]), q = [exits.get(first)];
  for (let n = 0; n < q.length && left.size && n < 6000; n++) {
    const [x, z, s] = q[n];
    for (const [dx, dz] of D4) for (const t of F.column(x + dx, z + dz)) {
      const k = id(x + dx, z + dz, t.lo);
      if (got.has(k) || inRun.has(k) || !steps(s, t)) continue;
      got.add(k); left.delete(k); q.push([x + dx, z + dz, t]);
    }
  }
  return left.size > 0;
}

const SLITS = 5;
function measure(name, F, box) {
  const runs = find(F, ...box), count = { crack: 0, trench: 0 }, ways = [], level = { ground: 0, lands: 0 };
  for (const run of runs) {
    const o = run[0];
    if (o.kind === 'crack' && needed(F, run)) { ways.push(run); continue; }
    count[o.kind]++; level[o.s.k >= 4 ? 'lands' : 'ground']++;
  }
  const where = (run) => `${run[0].kind} (${run[0].x},${run[0].z}) y ${run[0].y.toFixed(1)} k ${run[0].s.k} ${run.length} m along ${run[0].axis ? 'x' : 'z'}`;
  // (a few stay an area: links between upper storeys that are a metre wide all along. One area alone, which only the checks
  // look at, may have more than the mean of nine)
  const all = count.crack + count.trench, areas = Math.max(1, ((box[2] - box[0]) / 320) ** 2), most = areas < 2 ? 12 : Math.round(SLITS * areas), total = all > most ? all : 0;
  console.log(`${total ? 'FAIL' : 'PASS'} [${seed}] ${name}, slits: ${all} (<=${most}; crack ${count.crack}, trench ${count.trench}; ground ${level.ground}, lands ${level.lands}); ${ways.length} one-metre passages that are the only way`);
  for (const run of ways.slice(0, listAll ? 1e9 : 5)) console.log(`INFO [${seed}] ${name} only way: ${where(run)}`);
  for (const run of runs) if (listAll || (at && run.some((o) => Math.hypot(o.x - at[0], o.z - at[1]) < 8))) console.log(`INFO [${seed}] ${name} ${where(run)}`);
  return total;
}

// Ceilings: two tiles whose air runs together have either one height or two that are plainly meant. A step of 5 to 35 cm looks
// like a crack or a mistake. (Steps of 40 cm are the underside of flights, drawn as one slope; larger ones are necks, storeys
// and shafts.) Some stay where a ceiling is agreed on with a neighbour or has no room to move: up to LIPS metres an area
const LIPS = 300;
function ceilings(name, fields) {
  let lips = 0;
  const heights = [];
  for (const F of fields) for (let z = -190; z < 190; z++) for (let x = -190; x < 190; x++) {
    if (F.foreign[F.at(x, z)]) continue;
    for (const s of F.column(x, z)) {
      if (s.k === 0) heights.push(s.hi - (s.wl > s.lo ? s.wl : s.lo));
      if (s.k === 2 || s.k === 3) continue;
      for (const [dx, dz] of [[1, 0], [0, 1]]) for (const t of F.column(x + dx, z + dz)) {
        const by = Math.abs(s.hi - t.hi);
        if (t.k !== 2 && t.k !== 3 && by >= 0.05 && by <= 0.35 && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) >= 1.5) lips++;
      }
    }
  }
  heights.sort((a, b) => a - b);
  const most = fields.length > 1 ? LIPS : LIPS * 1.5, bad = lips > most * fields.length;   // (one area alone may have more than the mean of nine)
  console.log(`${bad ? 'FAIL' : 'PASS'} [${seed}] ${name}, ceilings: ${Math.round(lips / fields.length)} m of small steps an area (<=${most}), ground clearance median ${heights[heights.length >> 1].toFixed(1)} m`);
  return bad ? 1 : 0;
}

const cells = []; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) cells.push([i, j]);
const W = new World();
const made = await many(seed, cells, 4);
for (const F of made) W.add(F);
let total = measure('nine areas', W, [-448, -448, 448, 448]);
const closed = new Field(seed);
total += measure('closed world', closed, [-192, -192, 192, 192]);
total += ceilings('nine areas', made) + ceilings('closed world', [closed]);
process.exitCode = total ? 1 : 0;
