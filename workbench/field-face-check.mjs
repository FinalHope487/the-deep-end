// Is every wall one even face? Wherever two pieces of a flat (or softly rounded) wall meet, the joints of the tiles have to run on
// from one to the other, the tiles have to be of one size, and the shade may not jump. The same sums as the shader's
// (field-scene.js: three tiles to a metre, a course to 0.4 m, wallShade), without a picture.
// And is the underside of a flight one slant? A flight that is hollow under one step may not be solid under the next where one sees it.
//   node workbench/field-face-check.mjs seed,i,j [chunks from the middle] [-v]     PASS / FAIL, exit 1
// The limits are what is left where something else ends just there; a rule that is broken gives hundreds or thousands.
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { Field } from '../js/field.js';
import { areaPlan } from '../js/field-areas.js';
import { HALF, SIZE } from '../js/field-size.js';
import { soffit } from '../js/field-flights.js';
import { WALL_SHADE, WALL_TILES, COVE } from './js/field-wall-shade.js';

// (the page's own module, its imports as node wants them)
const own = new URL('./js/field-mesh.js', import.meta.url), tmp = new URL(`./js/.face-${process.pid}.mjs`, import.meta.url);
writeFileSync(tmp, readFileSync(own, 'utf8').replaceAll("'/v1js/", "'../../js/"));
let M;
try { M = await import(tmp.href); } finally { rmSync(tmp); }
const { meshChunk, CHUNK, KIND } = M;

const args = process.argv.slice(2), loud = args.includes('-v'), [job = '28,0,0', across = '99'] = args.filter((q) => q !== '-v'), [seed, i = 0, j = 0] = job.split(',').map(Number), name = `seed ${seed} area ${i},${j}`;
const F = Field.from(new Field(seed, areaPlan(i, j)).pack()), most = Math.min(Number(across), Math.floor(HALF / CHUNK) - 1);
const near = (d, r) => { const k = 1 - Math.min(1, Math.max(0, d / r)); return k * k; }, step = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
// what one sees at a point of a wall: its shade, whether it is plaster, the band
function look(kind, n, u, y, ao, ex) {
  let s = 0.8 + 0.11 * n[0] + 0.05 * n[2];
  if (kind === KIND.step) return { shade: s * 0.82, band: 0 };
  const e = Math.round(ex[2]), long = Math.max(0.05, ex[3] * 2.5), end = [step(0, long, u - ao[2]), step(0, long, ao[3] - u)], foot = (e & 1 ? end[0] : 1) * (e & 4 ? end[1] : 1), head = (e & 2 ? end[0] : 1) * (e & 8 ? end[1] : 1);
  if (ao[0] > -9000) s *= 1 - foot * 0.45 * near(y - ao[0], 0.75);
  const top = ao[1] > 15000 ? ao[1] - 20000 : ao[1];
  if (top < 9000) s *= 1 - head * 0.38 * near(top - y, 0.9);
  if (e & 16) s *= 1 - 0.3 * near(u - ao[2], 0.6);
  if (e & 32) s *= 1 - 0.3 * near(ao[3] - u, 0.6);
  return { shade: s, band: ex[1] > 0.5 && y > ex[0] - 0.4 && y < ex[0] + 0.4 ? 1 : 0, in: ao[1] < 9000 ? 0.34 * head - (ao[1] - y) : -1 };   // (in: how far into the plaster)
}
// these sums are the shader's: when that changes, change look() above and the 3, 2.5 and 0.34 in this file too, then set MIRRORS to the number told
const MIRRORS = 776207310, text = `${WALL_SHADE}${WALL_TILES}${COVE}`.replace(/\s+/g, ''), sum = [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0, 0x811c9dc5);
if (sum !== MIRRORS) { console.log(`FAIL the shader's sums for walls have changed and this check was not brought in line (MIRRORS = ${sum})`); process.exit(1); }
const cells = new Map(), bad = { size: [], joint: [], shade: [] }, C = 0.25, key = (p) => `${Math.floor(p[0] / C)},${Math.floor(p[1] / C)},${Math.floor(p[2] / C)}`;
let faces = 0, points = 0;
for (let cz = -most; cz < most; cz++) for (let cx = -most; cx < most; cx++) {
  const got = meshChunk(F, cx, cz), B = got.solid ?? got;
  const { pos, nor, uv, kind, ao, ex, idx } = B, P = (a) => [pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2]];
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]], k = Math.round(kind[a]);
    if (k !== KIND.wall && k !== KIND.step) continue;
    const n = [nor[a * 3], nor[a * 3 + 1], nor[a * 3 + 2]];
    if (Math.abs(n[1]) > 0.3) continue;
    const p = P(a), e1 = P(b).map((v, q) => v - p[q]), e2 = P(c).map((v, q) => v - p[q]), g = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], area = Math.hypot(...g) / 2;
    if (area < 0.002) continue;
    faces++;
    const du1 = uv[b * 2] - uv[a * 2], dv1 = uv[b * 2 + 1] - uv[a * 2 + 1], du2 = uv[c * 2] - uv[a * 2], dv2 = uv[c * 2 + 1] - uv[a * 2 + 1], det = du1 * dv2 - du2 * dv1;
    // metres to one of u and to one of v
    const U = [0, 1, 2].map((q) => (e1[q] * dv2 - e2[q] * dv1) / det), V = [0, 1, 2].map((q) => (e2[q] * du1 - e1[q] * du2) / det), wide = Math.hypot(...U), high = Math.hypot(...V), at = P(a).map((v, q) => v + (e1[q] + e2[q]) / 3);
    // (round a corner there has to be a whole number of them, so each is a little wider or narrower)
    const [least, broadest] = [b, c].some((v) => nor[v * 3] !== nor[a * 3] || nor[v * 3 + 2] !== nor[a * 3 + 2]) ? [0.66, 1.5] : [0.94, 1.2];
    if (!(wide > least && wide < broadest && Math.abs(high - 1) < 0.1 && Math.abs(U[1]) < 0.03)) bad.size.push({ at, how: `${wide.toFixed(2)} by ${high.toFixed(2)}`, area, k, n });
    // points just inside its edges, by which it is held against what lies beside it
    // (how what it is shaded by changes to one of u: along an arc it goes from that of one wall to that of the other)
    const more = [0, 1, 2, 3].map((q) => ((ao[b * 4 + q] - ao[a * 4 + q]) * dv2 - (ao[c * 4 + q] - ao[a * 4 + q]) * dv1) / det);
    const A = { n, k, U, more, ao: [...ao.slice(a * 4, a * 4 + 4)], ex: [...ex.slice(a * 4, a * 4 + 4)], id: faces };
    for (const [q, r] of [[a, b], [b, c], [c, a]]) {
      const Q = P(q), R = P(r), l = Math.hypot(R[0] - Q[0], R[1] - Q[1], R[2] - Q[2]);
      for (let m = 0.1; m < l; m += 0.2) {
        const w = m / l, at0 = [0, 1, 2].map((h) => Q[h] * (1 - w) + R[h] * w), uv0 = [0, 1].map((h) => uv[q * 2 + h] * (1 - w) + uv[r * 2 + h] * w), nn = [0, 1, 2].map((h) => nor[q * 3 + h] * (1 - w) + nor[r * 3 + h] * w), nl = Math.hypot(...nn) || 1;
        const s = { ao: [0, 1, 2, 3].map((h) => ao[q * 4 + h] * (1 - w) + ao[r * 4 + h] * w), at: at0, uv: uv0, n: nn.map((v) => v / nl), A };
        const K = key(at0); (cells.get(K) ?? cells.set(K, []).get(K)).push(s); points++;
      }
    }
  }
}
// each point against the nearest of every other face that goes on from there: in one plane with it, or nearly
const seen = new Set();
let held = 0;
for (const list of cells.values()) for (const s of list) {
  const [x, y, z] = s.at, c = [x, y, z].map((v) => Math.floor(v / C));
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) for (const q of cells.get(`${c[0] + a},${c[1] + b},${c[2] + d}`) ?? []) {
    if (q.A.id <= s.A.id) continue;
    const D = q.at.map((v, h) => v - s.at[h]), far = Math.hypot(...D);
    if (far > 0.11 || s.n[0] * q.n[0] + s.n[1] * q.n[1] + s.n[2] * q.n[2] < 0.97 || Math.abs(D[0] * s.n[0] + D[1] * s.n[1] + D[2] * s.n[2]) > 0.02) continue;
    held++;
    // along the wall, to the right as one looks at it
    const T = [s.n[2], 0, -s.n[0]], along = D[0] * T[0] + D[2] * T[2], frac = (v) => Math.abs(v - Math.round(v)), way = (o) => Math.sign(o.A.U[0] * T[0] + o.A.U[2] * T[2]) * o.uv[0] * 3;
    const dv = frac((q.uv[1] - s.uv[1] - D[1]) * 2.5), du = frac(way(q) - way(s) - along * 1.5 * (1 / Math.hypot(...s.A.U) + 1 / Math.hypot(...q.A.U)));
    const k = `${Math.round(x)},${Math.round(y)},${Math.round(z)}`;
    if ((du > 0.14 || dv > 0.12) && !seen.has(`j${k}`)) { seen.add(`j${k}`); bad.joint.push({ with: [s.uv, q.uv, D, q.n, s.A.id, q.A.id, s.A.ao, q.A.ao], at: s.at, how: `${du.toFixed(2)} of a tile across, ${dv.toFixed(2)} up`, k: [s.A.k, q.A.k], n: s.n }); }
    if (far < 0.05) {
      const p = look(s.A.k, s.n, s.uv[0], y, s.ao, s.A.ex), there = -along * Math.sign(q.A.U[0] * T[0] + q.A.U[2] * T[2]) / Math.hypot(...q.A.U), r = look(q.A.k, s.n, q.uv[0] + there, y, q.ao.map((v, h) => v + q.A.more[h] * there), q.A.ex);   // (both as they are at the one place)
      if ((Math.abs(p.shade / r.shade - 1) > 0.1 || (Math.abs(p.in) > 0.03 && Math.abs(r.in) > 0.03 && p.in > 0 !== r.in > 0)) && !seen.has(`s${k}`)) { seen.add(`s${k}`); bad.shade.push({ with: [s.uv, q.uv, D, s.ao, q.ao, s.A.ex, q.A.ex], at: s.at, how: `${p.shade.toFixed(2)} / ${r.shade.toFixed(2)}${p.in > 0 !== r.in > 0 ? ' plaster beside tile' : ''}`, k: [s.A.k, q.A.k], n: s.n }); }
    }
  }
}
if (process.env.FACES) writeFileSync(process.env.FACES, JSON.stringify(bad));   // (to look at them)
// flights: what is right under the steps, where it is open to a side
bad.flight = [];
const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]], under = (x, z, y) => { let b = -99; for (const t of F.look(x, z)) { const hi = t.slant ?? t.hi; if (hi <= y + 0.01) b = Math.max(b, hi); }; return y - b; };
for (let q = 0; q < SIZE * SIZE; q++) {
  if (F.foreign[q]) continue;
  const x = (q % SIZE) - HALF, z = Math.floor(q / SIZE) - HALF;
  for (const s of F.column(x, z)) {
    // the undersides of two tiles of a flight meet at one height (over a hollow that is only seen, by the heights alone: the lower steps of a flight can be plain floor)
    const low = (X, Z, y, dx, dz) => { const t = F.look(X, Z).find((c) => Math.abs(y - (c.slant ?? c.hi) - 0.4) < 0.05); if (!t) return null; const d = soffit(F, X, Z, t); if (d >= 0 && !(dx * [1, 0, -1, 0][d] + dz * [0, 1, 0, -1][d])) return null; return t.hi - (d < 0 ? 0 : 0.4 * (0.5 + 0.5 * (dx * [1, 0, -1, 0][d] + dz * [0, 1, 0, -1][d]))); };
    const seen = (X, Z, y) => F.look(X, Z).some((c) => c.ghost && Math.abs(y - (c.slant ?? c.hi) - 0.4) < 0.05);
    // (a landing where the flight turns is a step thicker: the part that goes up from it ends at its side, the part that goes down has to meet it)
    const sideOf = (X, Z, y, up) => up > 0.3 && F.look(X, Z).some((c) => c.slant !== undefined && Math.abs(y - c.slant - 0.4) < 0.05);
    for (const [dx, dz] of D4.slice(0, 2)) for (const t of F.column(x + dx, z + dz)) if (((s.k === 3 && t.k === 3) || (s.k !== 2 && t.k !== 2 && seen(x, z, s.lo) && seen(x + dx, z + dz, t.lo))) && Math.abs(t.lo - s.lo) < 0.45) { const a = low(x, z, s.lo, dx, dz), b = low(x + dx, z + dz, t.lo, -dx, -dz); if (a !== null && b !== null && Math.abs(a - b) > 0.05 && !(a < b ? sideOf(x, z, s.lo, t.lo - s.lo) : sideOf(x + dx, z + dz, t.lo, s.lo - t.lo))) bad.flight.push({ at: [x + 0.5, s.lo, z + 0.5], how: `underside steps ${Math.abs(a - b).toFixed(1)}`, k: 1, n: [0, 1, 0] }); }
    // (a landing against the rock is the rock's: there the flight ends at a wall)
    const goes = (dx, dz, e) => F.column(x + dx, z + dz).some((t) => t.k === 3 && Math.abs(t.lo - s.lo - e) < 0.05);
    if (s.k !== 3 || !D4.some(([dx, dz]) => goes(dx, dz, 0.4) && goes(-dx, -dz, -0.4)) || under(x, z, s.lo) < 0.9 || !D4.some(([dx, dz]) => F.look(x + dx, z + dz).some((t) => t.k !== 3 && t.lo < s.lo - 0.85 && t.hi > s.lo - 0.45))) continue;
    if (D4.some(([dx, dz]) => F.column(x + dx, z + dz).some((t) => t.k === 3 && Math.abs(t.lo - s.lo) < 0.45 && under(x + dx, z + dz, t.lo) < 0.5))) bad.flight.push({ at: [x + 0.5, s.lo, z + 0.5], how: 'solid under it', k: 0, n: [0, 1, 0] });
  }
}
let fails = 0;
if (!faces) { fails++; console.log(`FAIL ${name}: no faces looked at`); }
const says = { size: 'tiles stretched or squeezed', joint: 'joints that do not run on', shade: 'jumps of shade in one face', flight: 'steps where the underside of a flight breaks off' }, LIMIT = { size: 5, joint: 60, shade: 178, flight: 35 };
for (const [what, list] of Object.entries(bad)) {
  const over = list.length > LIMIT[what];
  if (over) fails++;
  console.log(`${over ? 'FAIL' : 'PASS'} ${name}: ${list.length} ${says[what]} (<=${LIMIT[what]})`);
  if (!over && !loud) continue;
  const kinds = new Map();
  for (const b of list) { const k = `${[b.k].flat().join('/')} ${what === 'joint' ? (Math.abs(b.n[0]) > 0.03 && Math.abs(b.n[2]) > 0.03 ? (Math.abs(Math.abs(b.n[0]) - Math.abs(b.n[2])) < 0.05 ? 'slant' : 'curve') : 'straight') : b.how.replace(/^[\d.]+ \/ [\d.]+/, '')}`; (kinds.get(k) ?? kinds.set(k, []).get(k)).push(b); }
  for (const [k, l] of [...kinds].sort((a, b) => b[1].length - a[1].length).slice(0, loud ? 14 : 4)) console.log(`   ${l.length} ${k}: ${l.filter((_, q) => q % Math.ceil(l.length / 3) === 0).map((b) => `(${b.at.map((v) => v.toFixed(1)).join(' ')}) ${b.how}`).join(' | ')}`);
}
console.log(`${name}: ${faces} faces, ${points} points, ${held} held against another, FAILS ${fails}`);
process.exitCode = fails ? 1 : 0;
