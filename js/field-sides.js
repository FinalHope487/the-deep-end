// STAGE 3, placing (docs/project-rules.md〈模組邊界〉). Reads the finished ground (F.column, F.forms, F.vias), writes its own list and nothing else
// What asks one off the main line: where the way to a place with a name leaves it, a small plate says what is there and how far; before some a
// notice says to keep out, and nothing keeps one out; and now and then someone with wet feet has gone that way.
//   laySides(F, { giants }) -> [{ kind: 'side' | 'ban' | 'feet', id, ... }], in the form of js/field-giants.js layGiants, drawn with them
import { hash2, mulberry32 } from './rng.js';
import { LOOKS, zoneAt } from './field-looks.js';
import { BANS, SIDES } from './field-words.js';
import { clear, hushed, wallFor } from './field-sight.js';
import { HALF } from './field-size.js';

const WAYS = [[1, 0], [-1, 0], [0, 1], [0, -1]], FAR = 170, LEAST = 7;   // steps from the line: further off it is no side way, nearer one sees it anyhow
const REACH = 9, STRIDE = 0.72, PRINTS = 11;

export function laySides(F, { giants = [] } = {}) {
  const r = mulberry32(hash2(F.seed, 5, 3, 9947)), zone = zoneAt(F.ox + 0.5), out = [], on = new Set((F.vias ?? []).map((v) => v.id));
  if (!F.line.length) return out;
  const hush = hushed(F);
  // what there is to go to that the line leaves out
  const goals = [...(F.forms ?? []).filter((f) => SIDES[f.form]).map((f) => ({ id: f.form, x: (f.see ?? [f.x])[0], z: (f.see ?? [0, f.z])[1], y: f.y })),
    ...F.reaches.filter((R) => LOOKS[R.look]?.rare && SIDES[LOOKS[R.look].id]).map((R) => { const s = F.inside(Math.floor(R.x), Math.floor(R.z)) && F.column(Math.floor(R.x), Math.floor(R.z))[0]; return s && { id: LOOKS[R.look].id, x: R.x, z: R.z, y: s.lo }; }).filter(Boolean)].filter((g) => !on.has(g.id));
  const at = (x, z, y) => F.inside(x, z) && F.column(x, z).find((s) => Math.abs(s.lo - y) < 0.62 && s.far < 9999);
  for (const g of goals) {
    // from the floor beside it back to the line, step by step; then the other way round
    let from = null;
    for (let c = -11; c <= 11; c++) for (let a = -11; a <= 11; a++) { const x = Math.floor(g.x) + a, z = Math.floor(g.z) + c, s = at(x, z, g.y); if (s && (!from || s.far + Math.hypot(a, c) < from.worth)) from = { x, z, y: s.lo, worth: s.far + Math.hypot(a, c) }; }
    if (!from) continue;
    const path = [from];
    for (let n = 0; n < FAR + 1; n++) { const p = path.at(-1), s = at(p.x, p.z, p.y); if (!s || !s.far) break; const [dx, dz] = [[1, 0], [0, 1], [-1, 0], [0, -1]][s.home] ?? []; if (dx === undefined) break; const q = F.inside(p.x + dx, p.z + dz) ? F.column(p.x + dx, p.z + dz).reduce((b, t) => (t.far < s.far && (!b || Math.abs(t.lo - p.y) < Math.abs(b.lo - p.y)) ? t : b), null) : null; if (!q) break; path.push({ x: p.x + dx, z: p.z + dz, y: q.lo }); }
    path.reverse();
    if (path.length < LEAST || path.length > FAR || at(path[0].x, path[0].z, path[0].y)?.far) continue;
    // where one comes along the line, before the way parts and after it
    const k = F.line.findIndex((p) => p.x === path[0].x && p.z === path[0].z && Math.abs(p.y - path[0].y) < 0.3), eyes = [k - 7, k - 4, k + 4, k + 7].map((n) => F.line[n]).filter(Boolean);
    const plate = (nearTo, w, h, mid, tell) => {
      let best = null; const p = path[Math.min(nearTo, path.length - 1)];
      for (let c = -REACH; c <= REACH; c++) for (let a = -REACH; a <= REACH; a++) for (const [nx, nz] of WAYS) {
        const x = p.x + a, z = p.z + c, s = at(x, z, p.y); if (!s) continue;
        const y = Math.max(s.lo, s.wl > s.lo ? s.wl : s.lo) + mid, X = nx ? x + (nx > 0 ? 0 : 1) : x + 0.5, Z = nz ? z + (nz > 0 ? 0 : 1) : z + 0.5;
        if (Math.max(Math.abs(X), Math.abs(Z)) > HALF - 8 || hush(X, Z)) continue;
        const seen = eyes.filter((e) => { const dx = e.x + 0.5 - X, dz = e.z + 0.5 - Z, d = Math.hypot(dx, dz); return d < 17 && (dx * nx + dz * nz) / d > 0.35; }).length, worth = seen * 2 - Math.hypot(a, c) * 0.5;
        if (!seen || (best && worth <= best.worth) || !wallFor(F, x, z, y, nx, nz) || F.shape().shift(x, z, y).moved || F.shape().shift(x + 1, z + 1, y).moved) continue;
        if ([...giants, ...out].some((q) => q.kind !== 'feet' && Math.abs(q.y - y) < q.h / 2 + h && Math.hypot(q.x - X, q.z - Z) < q.w / 2 + w)) continue;
        if (!eyes.some((e) => clear(F, e.x + 0.5, e.y + 1.6, e.z + 0.5, X + nx * 0.15, y, Z + nz * 0.15))) continue;
        best = { worth, x: X, y, z: Z, nx, nz, r: [nz, 0, -nx], u: [0, 1, 0], n: [nx, 0, nz], w, h, ...tell(X, Z, nx, nz) };
      }
      return best && { ...best, zone, ink: 'dark' };
    };
    // the arrow: to where the way is a few steps on. Into the wall is straight up
    const way = (X, Z, nx, nz) => { const near = path.reduce((b, p, n) => (Math.hypot(p.x + 0.5 - X, p.z + 0.5 - Z) < Math.hypot(path[b].x + 0.5 - X, path[b].z + 0.5 - Z) ? n : b), 0), q = path[Math.min(path.length - 1, near + 7)], dx = q.x + 0.5 - X, dz = q.z + 0.5 - Z; return { turn: Math.round(Math.atan2(dx * nz - dz * nx, -(dx * nx + dz * nz)) / (Math.PI / 4)) * (Math.PI / 4) }; };
    const S = plate(3, 1.7, 0.94, 1.78, way);
    if (S) out.push({ kind: 'side', id: g.id, far: Math.max(5, Math.round(path.length / 5) * 5), to: [g.x, g.z], ...S });
    if (BANS[g.id] && !out.some((q) => q.kind === 'ban')) { const B = plate(Math.min(9, path.length - 1), 1.56, 0.78, 1.66, () => ({})); if (B) out.push({ kind: 'ban', id: g.id, ...B }); }
    // (only over dry floor does a wet foot leave a mark)
    if (zone && !out.some((q) => q.kind === 'feet') && path.length > 12 && path.slice(0, 11).every((p) => { const s = at(p.x, p.z, p.y); return s && !(s.wl > s.lo) && !hush(p.x, p.z) && Math.abs(p.y - path[0].y) < 0.02; })) {
      const soft = path.slice(0, 13).map((p, n, all) => { const b = all[Math.max(0, n - 1)], e = all[Math.min(all.length - 1, n + 1)]; return [(b.x + p.x + e.x) / 3 + 0.5, (b.z + p.z + e.z) / 3 + 0.5]; }), pts = [];
      let need = 0.3 + r() * 0.2;
      for (let n = 1; n < soft.length && pts.length < PRINTS; n++) { const [ax, az] = soft[n - 1], dx = soft[n][0] - ax, dz = soft[n][1] - az, d = Math.hypot(dx, dz); for (; need <= d && pts.length < PRINTS; need += STRIDE) { const left = pts.length & 1 ? 1 : -1, t = need / d; pts.push([Math.round((ax + dx * t - (dz / d) * 0.1 * left) * 100) / 100, Math.round((az + dz * t + (dx / d) * 0.1 * left) * 100) / 100, Math.round(Math.atan2(dx, dz) * 100) / 100, left]); } need -= d; }
      if (pts.length > 7) out.push({ kind: 'feet', id: g.id, zone, ink: 'dark', x: path[5].x + 0.5, y: path[0].y, z: path[5].z + 0.5, nx: 0, nz: 0, r: [1, 0, 0], u: [0, 0, -1], n: [0, 1, 0], w: 0.3, h: 0.3, pts });
    }
  }
  return out.map(({ worth: _worth, ...q }) => q);
}
