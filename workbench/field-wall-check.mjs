// Walls at the height of the eye, over every floor one gets to. As drawn they are straight, have square (rounded) corners, or go at
// 45 degrees (and meet a wall in a point of 135): no waves, and every number the picture is made of is one (a wall with a broken normal is drawn black). As built they have few small jogs: offsets of a metre or two that would show as steps.
// node workbench/field-wall-check.mjs [seed ...]     PASS / FAIL, exit 1
import { readFileSync } from 'node:fs';
import { Field, SIZE, HALF } from '../js/field.js';
import { areaPlan } from '../js/field-areas.js';
import { jogs, SIDES } from '../js/field-comb.js';

const root = new URL('../', import.meta.url).href, code = readFileSync(new URL('js/field-mesh.js', import.meta.url), 'utf8').replaceAll("'/v1js/", `'${root}js/`).replaceAll("from './", `from '${root}workbench/js/`);
const { outlines, meshChunk, indexAdd, CHUNK } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const seeds = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number), GO = [[1, 0], [0, 1], [-1, 0], [0, -1]], JOGS = 132, WAVES = 15;   // (JOGS: from one area to the next it goes from 80 to 132, seeds 42 and 67)
let bad = 0;
const tell = (ok, text) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${text}`); if (!ok) bad++; };

function waves(F, O) {
  const got = F.reach(false), seen = new Set(), list = [], memo = new Map();
  const open = (x, z, y) => { const k = `${x},${z},${y}`; let v = memo.get(k); if (v === undefined) memo.set(k, v = F.look(x, z).some((s) => s.lo < y && s.hi > y)); return v; };
  const ends = (x, z, y) => { const a = open(x, z - 1, y), b = open(x, z, y), c = open(x - 1, z, y), d = open(x - 1, z - 1, y), o = []; if (a !== b) o.push(0); if (b !== c) o.push(1); if (c !== d) o.push(2); if (d !== a) o.push(3); return o; };
  for (let i = 0; i < SIZE * SIZE; i++) if (got[i] && !F.foreign[i]) {
    const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF;
    F.column(x, z).forEach((s, n) => {
      if (!(got[i] >>> n & 1) || s.k === 3) return;
      const y = Math.round((s.lo + 1.5) * 1000) / 1000;
      for (const [X, Z] of [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]]) {
        const k = `${X},${Z},${y}`, e = seen.has(k) ? [] : ends(X, Z, y);
        seen.add(k);
        if (e.length !== 2) continue;
        const at = (p, q) => { const v = O.shift(p, q, y); return [p + v.x, q + v.z, v.moved]; }, P = at(X, Z), [A, B] = e.map((d) => at(X + GO[d][0], Z + GO[d][1]));
        if (!P[2] && !A[2] && !B[2]) continue;   // all as built: straight or square
        const u = [P[0] - A[0], P[1] - A[1]], v = [B[0] - P[0], B[1] - P[1]], turn = Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1])) * 180 / Math.PI;
        if (turn > 3 && Math.abs(turn - 45) > 3 && Math.abs(turn - 90) > 3 && Math.abs(turn - 135) > 3) list.push([X + F.ox, s.lo, Z + F.oz, Math.round(turn)]);
      }
    });
  }
  return { points: seen.size, list };
}
function steps(F) {
  const N = SIZE * SIZE, got = F.reach(false), heights = new Map(), list = [], told = new Set(), col = (o) => F.column((o % SIZE) - HALF, Math.floor(o / SIZE) - HALF);
  for (let o = 0; o < N; o++) col(o).forEach((s, n) => { if (s.k !== 3 && got[o] >>> n & 1) heights.set(s.lo, (heights.get(s.lo) ?? 0) + 1); });
  for (const [y, many] of heights) if (many >= 8) {
    const solid = new Uint8Array(N), eye = y + 1.5;
    for (let o = 0; o < N; o++) solid[o] = col(o).some((s) => s.lo < eye && s.hi > eye) ? 0 : 1;
    for (const p of jogs(solid, SIZE)) { const o = p.i + SIDES(SIZE)[p.k], n = col(o).findIndex((s) => Math.abs(s.lo - y) < 0.05); if (n >= 0 && got[o] >>> n & 1 && !F.foreign[o] && !told.has(o)) { told.add(o); list.push([(o % SIZE) - HALF + F.ox, y, Math.floor(o / SIZE) - HALF + F.oz]); } }   // (a wall along two floors a step apart is one wall: each place counts once)
  }
  return list;
}
// what is drawn, all of it: numbers that are none
function broken(F) {
  let points = 0, bad = 0;
  const list = [], n = Math.ceil(HALF / CHUNK);
  indexAdd(F, F);
  for (let c = -n; c < n; c++) for (let a = -n; a < n; a++) for (const B of Object.values(meshChunk(F, a, c))) if (B?.pos) {
    const many = B.pos.length / 3;
    points += many;
    for (const [name, v] of Object.entries(B)) for (let i = 0; i < v.length; i++) if (!Number.isFinite(v[i])) { bad++; if (list.length < 4 && name !== 'idx') { const q = Math.floor(i / (v.length / many)) * 3; list.push(`${name} at (${[...B.pos.slice(q, q + 3)].map((w) => w.toFixed(1)).join(', ')})`); } }
  }
  return { points, bad, list };
}
for (const seed of seeds.length ? seeds : [28]) for (const [i, j] of [[0, 0], [1, 0]]) {
  const F = new Field(seed, areaPlan(i, j)), O = outlines(F, F.windows), w = waves(F, O), s = steps(F), name = `[${seed} ${i},${j}]`, few = (l) => l.slice(0, 4).map((q) => `(${q.map((v) => Math.round(v * 10) / 10).join(', ')})`).join(' ');
  tell(w.list.length <= WAVES, `${name} points of walls that wave: ${w.list.length} of ${w.points} (<=${WAVES}) ${few(w.list)}`);
  tell(s.length <= JOGS, `${name} small jogs: ${s.length} (<=${JOGS}) ${few(s)}`);
  const b = broken(F);
  tell(b.points > 100000 && !b.bad, `${name} numbers in the picture that are none: ${b.bad} in ${b.points} points ${b.list.join(' ')}`);
  if (!i) { const { shift } = O; O.shift = (x, z, y) => { const v = shift(x, z, y); return v.moved ? v : { x: 0.12 * ((x + z) & 1), z: 0, moved: true }; }; tell(waves(F, O).list.length > 1000, `${name} control: points pushed about at random are seen`); }
}
process.exit(bad ? 1 : 0);
