// Does the shading of a floor or ceiling run on from one piece to the next? At points on an edge of a triangle the sums of the shader
// (flatShade, and on a ceiling coveOfCeiling) are done for this piece and for the one just across the edge, both at the one place. Where they
// part is counted; there may be no more of those places than there were. The limit only ever goes down: bring it down with what is mended.
//   node workbench/field-ceiling-check.mjs [seed,i,j ...] [--mesh=file] [-v]
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Field } from '../js/field.js';
import { areaPlan } from '../js/field-areas.js';
import { HALF } from '../js/field-size.js';
import { JUTS } from '../js/field-shape.js';
import { COVE } from './js/field-wall-shade.js';

// MIRRORS is the sum of the shader's slant(), slants(), flatShade() and coveOfCeiling(), comments and spaces left out. look() below
// does their sums over again: after changing them there, change them here too, then put the new sum here.
const MIRRORS = 2948509874;
// The places there are now. Their kinds are only told, to look for the cause by: "patch" is what a rounded corner cuts off or adds
const LIMIT = { '28,0,0': 307, '1,0,0': 281, '7,0,0': 354 };

const args = process.argv.slice(2), jobs = args.filter((q) => q[0] !== '-'), loud = args.includes('-v'), given = args.find((q) => q.startsWith('--mesh='));
const fail = (why) => { console.log('FAIL', why); process.exitCode = 1; };

const scene = readFileSync(new URL('./js/field-scene.js', import.meta.url), 'utf8'), from = scene.indexOf('// The straightened walls'), to = scene.indexOf('${WALL_SHADE}', from);
const code = scene.slice(from, to).replace(/\/\/.*$/gm, '').replace(/\s+/g, ''), sum = [...code].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0, 0x811c9dc5);
if (from < 0 || to < 0 || sum !== MIRRORS) fail(`the shader changed (sum ${sum}): bring look() in this file up to date, then MIRRORS`);

const own = given ? pathToFileURL(resolve(given.slice(7))) : new URL('./js/field-mesh.js', import.meta.url), tmp = new URL(`./js/.ceil-${process.pid}.mjs`, import.meta.url);
writeFileSync(tmp, readFileSync(own, 'utf8').replaceAll("'/v1js/", "'../../js/"));
let M;
try { M = await import(tmp.href); } finally { rmSync(tmp); }

const C = Number(COVE), clamp = (v) => Math.min(1, Math.max(0, v)), near = (d, r) => { const k = 1 - clamp(d / r); return k * k; };
const EVEN = [[1, 0], [0, 1], [-1, 0], [0, -1]];
// what the shader makes of a point: the slant of the cove (a ceiling's only), and the shade
function look(floor, w, [u, v], ao, ex) {
  const fx = u - Math.floor(u), fz = v - Math.floor(v), nose = Math.round(ao[2]), has = (n) => walls >> n & 1;
  let walls = Math.round(ao[0]);
  const mid = [w[0] - Math.floor(u) - 0.5, w[2] - Math.floor(v) - 0.5];
  const slant = (line, ends, at, p) => {
    if (line < 1 || line > 8) return [0, 0, 99, 0];
    const even = line > 4, K = even ? 1 : 0.70711, a = even ? EVEN[line - 5] : [line - 1 & 1 ? 1 : -1, line - 1 & 2 ? 1 : -1], run = [a[1], -a[0]];
    const off = (a[0] * p[0] + a[1] * p[1] - at) * K, t = (run[0] * mid[0] + run[1] * mid[1]) * K * K;
    const past = (t - Math.min(((ends >> 5 & 31) - 16) / 4, Math.max(((ends & 31) - 16) / 4, t))) / K;
    if (!past) return [a[0] * K, a[1] * K, off, 0];
    const q = [0, 1].map((n) => (a[n] * off + run[n] * past) * K), l = Math.hypot(...q);
    return [q[0] / Math.max(l, 0.001), q[1] / Math.max(l, 0.001), l, Math.abs(past)];
  };
  const more = walls > 0 ? walls >> 8 : 0, line = Math.round(ao[1]);
  const S = [slant(line & 15, nose >> 4, ao[3], [w[0], w[2]]), slant(more & 15, line >> 4, ((more >> 4) - 16) / 2, mid)];
  const cut = (line >> 14) / 100;
  let bent = false;
  if (cut >= 0.64) {
    const turn = (line >> 14) - 64, r = JUTS[turn >> 1], way = turn & 1 ? 1 : -1, n = EVEN[(more & 15) - 5], run = [n[1] * way, -n[0] * way];
    const a = n[0] * mid[0] + n[1] * mid[1] - ((more >> 4) - 16) / 2 + r, b = run[0] * mid[0] + run[1] * mid[1] - way * ((line >> (turn & 1 ? 9 : 4) & 31) - 16) / 4 + r;
    if (a > 0 && b > 0) { const l = Math.hypot(a, b); S[1] = [(n[0] * a + run[0] * b) / l, (n[1] * a + run[1] * b) / l, Math.max(0, l - r), S[1][3]]; }
  } else if (cut) {
    const way = (n) => (n > 4 ? EVEN[n - 5] : [n - 1 & 1 ? 0.70711 : -0.70711, n - 1 & 2 ? 0.70711 : -0.70711]), n = way(line & 15), m = way(more & 15), k = (q) => ((q & 15) > 4 ? 1 : 0.70711);
    const d = n[0] * w[0] + n[1] * w[2] - ao[3] * k(line), g = m[0] * mid[0] + m[1] * mid[1] - ((more >> 4) - 16) / 2 * k(more), c = n[0] * m[0] + n[1] * m[1], h = 1 - c * c, r = cut * Math.sqrt((1 + c) / (1 - c));
    const e = [0, 1].map((i) => (m[i] - c * n[i]) / Math.sqrt(h)), q = [0, 1].map((i) => ((d - c * g) * n[i] + (g - c * d) * m[i]) / h + r * n[i] + cut * e[i]);
    if (q[0] * e[0] + q[1] * e[1] > 0 && q[0] * (n[0] - c * m[0]) + q[1] * (n[1] - c * m[1]) > 0) { const l = Math.hypot(...q); S[0] = [q[0] / l, q[1] / l, Math.max(0, l - r), 0]; S[1][2] = 99; bent = true; } else for (const v of S) if (v[2] < -0.02) v[2] = 99;
  }
  if (!bent && (S[0][3] || S[1][3])) S[S[0][2] > S[1][2] ? 0 : 1][2] = 99;
  const strength = floor ? 0.46 : 0.36, d = [1 - fx, 1 - fz, fx, fz];
  let s = 1, tx = 0, tz = 0;
  if (walls >= 0) for (let i = 0; i < 4; i++) {
    const r = JUTS[nose >> 14 + 2 * i & 3];
    if (!r) continue;
    const a = i === 0 || i === 3 ? 0 : 2, b = i < 2 ? 1 : 3, own = has(a) ? a : has(b) ? b : has(4 + i) ? 4 + i : -1, cx = a === 0 ? 1 : 0, cz = b === 1 ? 1 : 0;
    const wx = (cx * 2 - 1) * (own === b || own < 0 ? -1 : 1), wz = (cz * 2 - 1) * (own === a || own < 0 ? -1 : 1), px = fx - cx - wx * r, pz = fz - cz - wz * r;
    if (px * wx > 0 || pz * wz > 0) continue;
    const l = Math.hypot(px, pz), far = Math.max(0, l - r), t = (1 - clamp(far / C)) / l;
    s *= 1 - strength * near(far, 0.75); tx += px * t; tz += pz * t; if (own >= 0) walls &= ~(1 << own);
  }
  for (let i = 0; i < 4; i++) {
    if (has(i)) s *= 1 - strength * near(d[i], 0.75);
    if (floor && nose >> i & 1 && d[i] < 0.085) s *= 0.74;
  }
  for (const q of S) if (q[2] < 0.75) s *= 1 - strength * near(Math.max(0, q[2]), 0.75);
  for (let i = 0; i < 4; i++) {
    const a = i === 0 || i === 3 ? 0 : 2, b = i < 2 ? 1 : 3;
    if (!has(4 + i) || has(a) || has(b)) continue;
    s *= 1 - strength * near(Math.hypot(d[a], d[b]), 0.75);
    const ox = fx - (a === 0 ? 1 : 0), oz = fz - (b === 1 ? 1 : 0), l = Math.hypot(ox, oz), t = (1 - clamp(l / C)) / Math.max(l, 0.001);
    tx += ox * t; tz += oz * t;
  }
  const qx = w[0] - ex[0], qz = w[2] - ex[1];
  if (ex[3] > 0.5 && ex[3] < 2.5) s *= 1 - 0.52 * near((ex[3] < 1.5 ? Math.hypot(qx, qz) : Math.max(Math.abs(qx), Math.abs(qz))) - ex[2], 0.55);
  else if (ex[3] > 3.5) { s *= 1 - strength; const l = Math.hypot(qx, qz) || 1; tx += qx / l; tz += qz / l; }
  if (floor) return { to: [0, 0], shade: s };
  if (has(0)) tx -= 1 - clamp((1 - fx) / C);
  if (has(1)) tz -= 1 - clamp((1 - fz) / C);
  if (has(2)) tx += 1 - clamp(fx / C);
  if (has(3)) tz += 1 - clamp(fz / C);
  for (const q of S) if (q[2] < C) { const a = 1 - clamp(q[2] / C); tx += q[0] * a; tz += q[1] * a; }
  const l = Math.hypot(tx, 1, tz), down = clamp(1 / l);
  return { to: [tx, tz], shade: s * ((0.8 + 0.11 * tx / l + 0.05 * tz / l) * (1 - down) + 0.74 * down) };
}

const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-4);
for (const job of jobs.length ? jobs : ['28,0,0', '1,0,0', '7,0,0']) {
  const [seed, i = 0, j = 0] = job.split(',').map(Number), F = Field.from(new Field(seed, areaPlan(i, j)).pack()), O = F.shape(), most = Math.floor(HALF / M.CHUNK) - 1;
  const tris = [], cells = new Map(), walls = new Map(), treads = new Map(), uneven = new Set(), pieces = { floor: 0, ceiling: 0 };
  const put = (map, K, v) => (map.get(K) ?? map.set(K, []).get(K)).push(v);
  for (let cz = -most; cz < most; cz++) for (let cx = -most; cx < most; cx++) {
    const B = M.meshChunk(F, cx, cz).solid;
    for (let t = 0; t < B.idx.length; t += 3) {
      const at = [B.idx[t], B.idx[t + 1], B.idx[t + 2]], kind = B.kind[at[0]], ny = B.nor[at[0] * 3 + 1];
      const get = (name, n) => at.map((a) => Array.from({ length: n }, (_, k) => B[name][a * n + k]));
      if (kind === M.KIND.step && ny > 0.7) {
        // (all steps of a flight are alike: the fine steps within one tile are shaded by the same numbers)
        const a = at[0], mid = [0, 2].map((k) => Math.floor(at.reduce((n, v) => n + B.pos[v * 3 + k], 0) / 3)), h = B.pos[a * 3 + 1], K = `${mid},${Math.floor((h + 0.01) / 0.4)}`, look = [B.ao[a * 4], B.ao[a * 4 + 1], B.ao[a * 4 + 2] & ~15].join();   // (but for which edge is its front)
        if (!treads.has(K)) treads.set(K, look); else if (treads.get(K) !== look) uneven.add(K);
        continue;
      }
      if ((kind === M.KIND.wall || kind === M.KIND.step) && Math.abs(ny) < 0.3) {
        const p = get('pos', 3), W = { p, n: [B.nor[at[0] * 3], B.nor[at[0] * 3 + 2]] }, xs = p.map((v) => v[0]), zs = p.map((v) => v[2]);
        for (let a = Math.floor(Math.min(...xs) - 0.1); a <= Math.floor(Math.max(...xs) + 0.1); a++) for (let b = Math.floor(Math.min(...zs) - 0.1); b <= Math.floor(Math.max(...zs) + 0.1); b++) put(walls, `${a},${b}`, W);
        continue;
      }
      const sort = kind === M.KIND.ceiling && ny < -0.7 ? 'ceiling' : kind === M.KIND.floor && ny > 0.7 ? 'floor' : null;
      if (!sort) continue;
      const p = get('pos', 3), det = (p[1][0] - p[0][0]) * (p[2][2] - p[0][2]) - (p[2][0] - p[0][0]) * (p[1][2] - p[0][2]);
      if (Math.abs(det) < 1e-5) continue;
      const T = { sort, p, det, uv: get('uv', 2), ao: get('ao', 4), ex: get('ex', 4) }, xs = p.map((v) => v[0]), zs = p.map((v) => v[2]);
      tris.push(T); pieces[sort]++;
      for (let a = Math.floor(Math.min(...xs) - 0.01); a <= Math.floor(Math.max(...xs) + 0.01); a++) for (let b = Math.floor(Math.min(...zs) - 0.01); b <= Math.floor(Math.max(...zs) + 0.01); b++) put(cells, `${sort},${a},${b}`, T);
    }
  }
  const weights = (T, x, z) => { const p = T.p, s = ((x - p[0][0]) * (p[2][2] - p[0][2]) - (p[2][0] - p[0][0]) * (z - p[0][2])) / T.det, t = ((p[1][0] - p[0][0]) * (z - p[0][2]) - (x - p[0][0]) * (p[1][2] - p[0][2])) / T.det; return [1 - s - t, s, t]; };
  const mixed = (rows, w) => rows[0].map((_, k) => rows[0][k] * w[0] + rows[1][k] * w[1] + rows[2][k] * w[2]);
  const read = (T, x, z) => { const w = weights(T, x, z); return [mixed(T.uv, w), mixed(T.ao, w), mixed(T.ex, w)]; };
  // is (x, z) at this height behind a wall (or within 3 cm of one)? By the nearest wall that reaches it
  const hidden = (x, h, z) => {
    let best = 0.45, behind = false;
    for (const W of walls.get(`${Math.floor(x)},${Math.floor(z)}`) ?? []) {
      if (h < Math.min(W.p[0][1], W.p[1][1], W.p[2][1]) || h > Math.max(W.p[0][1], W.p[1][1], W.p[2][1])) continue;
      const cut = [];
      for (let k = 0; k < 3; k++) { const a = W.p[k], b = W.p[(k + 1) % 3]; if ((a[1] - h) * (b[1] - h) <= 0 && a[1] !== b[1]) { const f = (h - a[1]) / (b[1] - a[1]); cut.push([a[0] + (b[0] - a[0]) * f, a[2] + (b[2] - a[2]) * f]); } }
      if (cut.length < 2) continue;
      const [a, b] = cut, d = [b[0] - a[0], b[1] - a[1]], s = clamp(((x - a[0]) * d[0] + (z - a[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1] || 1)), q = [a[0] + d[0] * s, a[1] + d[1] * s], far = Math.hypot(x - q[0], z - q[1]);
      if (far < best - 1e-6) { best = far; behind = (x - q[0]) * W.n[0] + (z - q[1]) * W.n[1] < 0.03; }
    }
    return behind;
  };
  const found = new Map();
  for (const A of tris) for (let k = 0; k < 3; k++) {
    const a = A.p[k], b = A.p[(k + 1) % 3], o = A.p[(k + 2) % 3], l = Math.hypot(b[0] - a[0], b[2] - a[2]), floor = A.sort === 'floor';
    if (l < 0.05) continue;
    let n = [-(b[2] - a[2]) / l, (b[0] - a[0]) / l];
    if (n[0] * (o[0] - a[0]) + n[1] * (o[2] - a[2]) > 0) n = [-n[0], -n[1]];
    for (let s = Math.min(0.1, l / 2); s < l; s += 0.2) {
      const x = a[0] + (b[0] - a[0]) * s / l, z = a[2] + (b[2] - a[2]) * s / l, X = x + n[0] * 0.003, Z = z + n[1] * 0.003;
      const y = a[1] + (b[1] - a[1]) * s / l;   // (the underside of a flight slopes)
      const B = (cells.get(`${A.sort},${Math.floor(X)},${Math.floor(Z)}`) ?? []).find((T) => { if (T === A) return false; const w = weights(T, X, Z); return w.every((v) => v >= -1e-6) && Math.abs(T.p[0][1] * w[0] + T.p[1][1] * w[1] + T.p[2][1] * w[2] - y) < 0.03; });
      if (!B) continue;
      const x0 = x - n[0] * 0.003, z0 = z - n[1] * 0.003;
      if (!weights(A, x0, z0).every((v) => v >= -1e-6)) continue;   // (in the very tip of a piece there is no such place)
      const mine = read(A, x0, z0), theirs = read(B, X, Z), on = read(B, x0, z0);
      // (where what B says goes on from A as one, there is no seam to see)
      if (mine.every((q, m) => same(q, on[m]))) continue;
      const p = look(floor, [x0, y, z0], ...mine), q = look(floor, [X, y, Z], ...theirs), cove = Math.hypot(p.to[0] - q.to[0], p.to[1] - q.to[1]), shade = Math.abs(p.shade / q.shade - 1);
      if (!(cove > 0.15 || shade > 0.1) || hidden(x, y + (floor ? 0.04 : -0.04), z)) continue;
      const K = `${A.sort},${Math.floor(x)},${Math.round(y * 10)},${Math.floor(z)}`, worst = Math.max(cove, shade * 3);
      if (!found.has(K) || found.get(K).worst < worst) found.set(K, { x, y, z, worst, cove, shade, A, B });
    }
  }
  const kinds = {};
  for (const f of found.values()) {
    const either = (test) => [f.A, f.B].some(test);
    let arc = false;
    for (let c = -1; c <= 2 && !arc; c++) for (let d = -1; d <= 2 && !arc; d++) { const w = O.round(Math.floor(f.x) + d, Math.floor(f.z) + c, f.y + (f.A.sort === 'floor' ? 0.05 : -0.05)); if (w && Math.hypot(w.corner[0] - f.x, w.corner[1] - f.z) < 1.2) arc = true; }
    const kind = either((T) => T.ex[0][3] === 4 || (T.ao[0][0] === 0 && T.ao[0][2] >= 16384)) ? 'patch' : either((T) => T.ao[0][1] > 0.5) ? 'slant' : arc ? 'arc' : either((T) => (Math.round(T.ao[0][0]) & 255) >> 4) ? 'corner' : 'other';
    (kinds[`${f.A.sort} ${kind}`] ??= []).push(f);
  }
  console.log(`[${job}] ${pieces.floor} floor and ${pieces.ceiling} ceiling pieces, ${found.size} places`);
  if (!pieces.floor || !pieces.ceiling || !treads.size) fail(`[${job}] nothing to check`);
  if (uneven.size) fail(`[${job}] ${uneven.size} of ${treads.size} tiles of steps where the fine steps differ in shade: ${[...uneven].slice(0, 3).join(' | ')}`);
  const limit = LIMIT[`${seed},${i},${j}`];
  if (found.size > limit) fail(`[${job}] ${found.size} places, limit ${limit}`);
  if (limit === undefined) console.log('     (no limit is kept for this map)');
  for (const [kind, list] of Object.entries(kinds).sort((a, b) => b[1].length - a[1].length)) {
    console.log(`     ${kind}: ${list.length}`);
    if (loud) for (const f of list.sort((a, b) => b.worst - a.worst).slice(0, 3)) console.log(`        ${f.x.toFixed(1)}, ${f.y.toFixed(1)}, ${f.z.toFixed(1)}  cove ${f.cove.toFixed(2)} shade ${(f.shade * 100).toFixed(0)}%`);
  }
}
console.log(process.exitCode ? 'FAIL' : 'PASS');
