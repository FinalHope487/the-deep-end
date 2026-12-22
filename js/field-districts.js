// Wide and narrow. There is one open space, and masses press into it from the sides. Where two of them come nearest there is
// a neck: a few metres wide and only a few metres long, opening out at once on both sides like the waist of an hourglass, so
// that one sees through it into the next wide part. There are no passages. From any wide part two or three necks lead on.
import { SIZE, HALF } from './field-size.js';

const B = 4, NB = SIZE / B, N = SIZE * SIZE;

// u(a, b, salt) 0..1, noise(salt, x, z, wave) 0..1; fixed: [[x, z]] places that lie in the middle of a reach
export function layDistricts(u, noise, { salt, spacing = 46, fixed = [], squeeze = 0.66, extra = 0.2 }) {
  const sites = fixed.map(([x, z]) => ({ x, z })), n = Math.ceil(SIZE / spacing);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5 + (u(i, j, salt) - 0.5) * 0.7) * (SIZE / n) - HALF, z = (j + 0.5 + (u(i, j, salt + 1) - 0.5) * 0.7) * (SIZE / n) - HALF;
    if (fixed.every(([a, b]) => Math.hypot(a - x, b - z) > spacing * 0.72)) sites.push({ x, z });
  }
  const own = new Int16Array(NB * NB), pair = new Int32Array(NB * NB), thick = new Uint8Array(NB * NB);
  for (let j = 0; j < NB; j++) for (let i = 0; i < NB; i++) {
    const x = i * B - HALF + 2, z = j * B - HALF + 2, X = x + (noise(salt + 2, x, z, 34) - 0.5) * 34, Z = z + (noise(salt + 3, x, z, 34) - 0.5) * 34;
    let a = -1, b = -1, da = Infinity, db = Infinity;
    sites.forEach((s, k) => { const d = Math.hypot(s.x - X, s.z - Z); if (d < da) { b = a; db = da; a = k; da = d; } else if (d < db) { b = k; db = d; } });
    const c = j * NB + i;
    own[c] = a; pair[c] = Math.min(a, b) * 1000 + Math.max(a, b);
    if (db - da < 7 + 13 * noise(salt + 4, x, z, 26) && !fixed.some(([p, q]) => Math.hypot(p - x, q - z) < 15)) thick[c] = 1;
  }
  // straight ways through the solid, by the two reaches they would join
  const ways = new Map();
  for (const axis of [0, 1]) for (let l = 2; l < NB - 2; l++) for (let p = 2, from = -1; p < NB - 2; p++) {
    const c = axis ? p * NB + l : l * NB + p;
    if (thick[c]) continue;
    if (from >= 0 && p - from > 1 && p - from <= 7) {
      const a = own[axis ? from * NB + l : l * NB + from], b = own[c];
      if (a !== b) { const k = Math.min(a, b) * 1000 + Math.max(a, b); (ways.get(k) ?? ways.set(k, []).get(k)).push({ axis, l, p0: from + 1, p1: p - 1 }); }
    }
    from = p;
  }
  const up = sites.map((_, k) => k), root = (a) => { while (up[a] !== a) a = up[a]; return a; }, degree = new Uint8Array(sites.length), links = [];
  for (const [k, list] of [...ways].map((e) => [e[0], e[1], u(e[0] % 65536, 7, salt + 5)]).sort((p, q) => p[2] - q[2] || p[0] - q[0])) {
    const a = Math.floor(k / 1000), b = k % 1000, joined = root(a) === root(b);
    if (joined && (u(k % 65536, 8, salt + 5) > extra || degree[a] > 2 || degree[b] > 2)) continue;
    const mid = list.reduce((s, w) => s + (w.axis ? w.l : (w.p0 + w.p1) / 2), 0) / list.length, mz = list.reduce((s, w) => s + (w.axis ? (w.p0 + w.p1) / 2 : w.l), 0) / list.length;
    const far = (w) => Math.hypot((w.axis ? w.l : (w.p0 + w.p1) / 2) - mid, (w.axis ? (w.p0 + w.p1) / 2 : w.l) - mz) + (w.p1 - w.p0) * 1.2;
    const w = list.reduce((s, q) => (far(q) < far(s) ? q : s));
    up[root(a)] = root(b); degree[a]++; degree[b]++;
    links.push({ ...w, a, b, narrow: u(k % 65536, 9, salt + 5) < squeeze, v: u(k % 65536, 10, salt + 5), low: 2.3 + 0.8 * u(k % 65536, 11, salt + 5) });
  }
  const solid = new Uint8Array(N), cap = new Float32Array(N).fill(NaN), way = new Uint8Array(N);
  for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) solid[z * SIZE + x] = thick[Math.floor(z / B) * NB + Math.floor(x / B)];
  for (const L of links) {
    const w = L.narrow ? 2 + Math.floor(L.v * 3) : 9 + 2 * Math.floor(L.v * 4), from = L.p0 * B, to = (L.p1 + 1) * B, waist = Math.round((from + to) / 2), s0 = L.l * B + 2 - Math.floor(w / 2);
    for (let p = from; p < to; p++) {
      // the waist is four metres long; from there the sides fall back, three metres for every three
      const off = Math.max(0, Math.ceil((Math.abs(p + 0.5 - waist) - 2) / 3)), wide = off * 3;
      for (let s = s0 - wide; s < s0 + w + wide; s++) {
        const i = L.axis ? p * SIZE + s : s * SIZE + p;
        if (s < 5 || s >= SIZE - 5) continue;
        if (solid[i]) solid[i] = 0; else if (off) continue;
        way[i] = 1;
        if (L.narrow && off < 1) cap[i] = Math.round(L.low * 10) / 10; else if (cap[i] !== cap[i] && off) way[i] = 2;
      }
    }
    L.at = L.axis ? [L.l * B + 2 - HALF, waist - HALF] : [waist - HALF, L.l * B + 2 - HALF]; L.w = w;
  }
  return { solid, cap, way, links, sites };
}
