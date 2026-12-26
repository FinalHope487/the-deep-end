// Does every wall and ceiling piece go on into another at its edges? A point of an upright edge of a wall, or of any edge of a
// ceiling, is closed where some other triangle passes it: through it, or leaving from it another way. Where it is not, and another
// such open edge lies 2 to 40 cm off at the same height, one looks through a slit. Takes no account of why a piece was drawn.
//   node workbench/field-gap-check.mjs [seed,i,j ...] [--mesh=file] [-v]
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Field } from '../js/field.js';
import { areaPlan } from '../js/field-areas.js';
import { HALF } from '../js/field-size.js';

const args = process.argv.slice(2), jobs = args.filter((q) => q[0] !== '-'), loud = args.includes('-v'), given = args.find((q) => q.startsWith('--mesh='));
const own = given ? pathToFileURL(resolve(given.slice(7))) : new URL('./js/field-mesh.js', import.meta.url), tmp = new URL(`./js/.gap-${process.pid}.mjs`, import.meta.url);
writeFileSync(tmp, readFileSync(own, 'utf8').replaceAll("'/v1js/", "'../../js/"));
let M;
try { M = await import(tmp.href); } finally { rmSync(tmp); }
const { meshChunk, CHUNK, KIND } = M;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const along = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s], len = (a) => Math.hypot(...a);
const toSegment = (p, a, b) => { const d = sub(b, a), s = Math.max(0, Math.min(1, dot(sub(p, a), d) / (dot(d, d) || 1))); return len(sub(p, along(a, d, s))); };
// how far p is from triangle t, and whether it lies well within it
function from(p, [a, b, c]) {
  const u = sub(b, a), v = sub(c, a), w = sub(p, a), uu = dot(u, u), uv = dot(u, v), vv = dot(v, v), wu = dot(w, u), wv = dot(w, v), D = uu * vv - uv * uv;
  const edge = Math.min(toSegment(p, a, b), toSegment(p, b, c), toSegment(p, c, a));
  if (D < 1e-12) return { far: edge, inside: false };
  const s = (vv * wu - uv * wv) / D, t = (uu * wv - uv * wu) / D;
  if (s < 0 || t < 0 || s + t > 1) return { far: edge, inside: false };
  return { far: len(sub(w, along(along([0, 0, 0], u, s), v, t))), inside: edge > 0.005 };
}

for (const job of jobs.length ? jobs : ['28,0,0', '1,0,0', '7,0,0', '28,1,0']) {
  const [seed, i = 0, j = 0] = job.split(',').map(Number), F = Field.from(new Field(seed, areaPlan(i, j)).pack()), most = Math.floor(HALF / CHUNK) - 1;
  const tris = [], cells = new Map(), C = 0.5, key = (a, b, c) => `${a},${b},${c}`;
  let shifted = 0;
  for (let cz = -most; cz < most; cz++) for (let cx = -most; cx < most; cx++) {
    const got = meshChunk(F, cx, cz);
    // (the face of a lamp is drawn apart: it closes what it lies in, its own edges are not asked about)
    for (const [B, lit] of [[got.solid, false], [got.glow, true]]) for (let t = 0; t < B.idx.length; t += 3) {
      const at = [0, 1, 2].map((k) => B.idx[t + k]), p = at.map((a) => [B.pos[a * 3], B.pos[a * 3 + 1], B.pos[a * 3 + 2]]);
      const T = { p, kind: lit ? -1 : Math.round(B.kind[at[0]]), ny: B.nor[at[0] * 3 + 1] };
      // (the courses of a wall go by the height)
      if (T.kind === KIND.wall && Math.abs(T.ny) < 0.3 && at.some((a) => Math.abs(B.uv[a * 2 + 1] - B.pos[a * 3 + 1]) > 0.03)) { shifted++; if (loud && shifted % 25 === 1) console.log('     courses', p[0].map((v) => v.toFixed(2)).join(), at.map((a) => (B.uv[a * 2 + 1] - B.pos[a * 3 + 1]).toFixed(3)).join()); }
      tris.push(T);
      const lo = [0, 1, 2].map((q) => Math.floor((Math.min(...p.map((v) => v[q])) - 0.02) / C)), hi = [0, 1, 2].map((q) => Math.floor((Math.max(...p.map((v) => v[q])) + 0.02) / C));
      for (let a = lo[0]; a <= hi[0]; a++) for (let b = lo[1]; b <= hi[1]; b++) for (let c = lo[2]; c <= hi[2]; c++) { const K = key(a, b, c); (cells.get(K) ?? cells.set(K, []).get(K)).push(T); }
    }
  }
  const open = { wall: [], ceiling: [] };
  for (const A of tris) {
    const sort = A.kind === KIND.wall && Math.abs(A.ny) < 0.3 ? 'wall' : A.kind === KIND.ceiling ? 'ceiling' : null;
    if (!sort) continue;
    for (let k = 0; k < 3; k++) {
      const a = A.p[k], b = A.p[(k + 1) % 3], e = sub(b, a), l = len(e);
      if (l < 0.04 || (sort === 'wall' && Math.hypot(e[0], e[2]) > 0.01)) continue;
      const t = e.map((v) => v / l), across = (q) => { const d = sub(q, a), r = along(d, t, -dot(d, t)), n = len(r); return n < 1e-6 ? null : r.map((v) => v / n); };
      const mine = across(A.p[(k + 2) % 3]);
      if (!mine) continue;
      for (let s = Math.min(0.05, l / 2); s < l; s += 0.1) {
        const p = along(a, t, s), list = cells.get(key(...p.map((v) => Math.floor(v / C)))) ?? [];
        const closed = list.some((T) => {
          if (T === A) return false;
          const { far, inside } = from(p, T.p);
          // (a lamp lies 2 cm up in its frame)
          if (T.kind === KIND.lamp && far < 0.04) return true;
          if (far > 0.015) return false;
          if (inside) return true;
          const d = across([0, 1, 2].map((q) => (T.p[0][q] + T.p[1][q] + T.p[2][q]) / 3));
          return d !== null && dot(d, mine) < 0.966;
        });
        if (!closed) open[sort].push({ p, t, mine });
      }
    }
  }
  if (shifted || Object.values(open).length === 0) process.exitCode = 1;
  console.log(`[${job}] ${shifted} upright wall pieces whose courses start at another height`);
  for (const [sort, list] of Object.entries(open)) {
    const at = new Map();
    for (const q of list) { const K = key(...q.p.map((v) => Math.floor(v / C))); (at.get(K) ?? at.set(K, []).get(K)).push(q); }
    const slits = new Map();
    for (const q of list) {
      const c = q.p.map((v) => Math.floor(v / C));
      let best = null;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) for (const o of at.get(key(c[0] + a, c[1] + b, c[2] + d)) ?? []) {
        const D = sub(o.p, q.p), far = len(D);
        if (far > 0.02 && far < 0.4 && Math.abs(dot(D, q.t)) < 0.06 && Math.abs(dot(q.t, o.t)) > 0.9 && (!best || far < best)) best = far;
      }
      if (!best) continue;
      const K = sort === 'wall' ? `${q.p[0].toFixed(1)},${q.p[2].toFixed(1)},${Math.floor(q.p[1] / 2.4)}` : `${Math.round(q.p[0])},${q.p[1].toFixed(1)},${Math.round(q.p[2])}`;
      const s = slits.get(K) ?? slits.set(K, { at: q.p, wide: 0, points: 0 }).get(K);
      s.points++;
      if (best > s.wide) { s.wide = best; s.at = q.p; }
    }
    const found = [...slits.values()].filter((s) => s.points > 1).sort((a, b) => b.wide * b.points - a.wide * a.points);
    if (found.length) process.exitCode = 1;
    console.log(`     ${found.length ? 'FAIL' : 'PASS'} ${sort}: ${list.length} open points of edges; ${found.length} places with another open edge 2-40 cm off`);
    for (const s of found.slice(0, loud ? 12 : 3)) console.log(`       ${s.at.map((v) => v.toFixed(2)).join(',')}  ${(s.wide * 100).toFixed(1)} cm, ${s.points} points`);
  }
}
