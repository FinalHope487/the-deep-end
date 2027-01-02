// STAGE 3, placing (docs/project-rules.md〈模組邊界〉). Reads the finished ground (F.column, F.line, F.reaches), writes its own list and nothing else
// What is written or drawn large: a whole wall one walks towards, the bed of a pool beside the way, a low ceiling over it. Along the main
// line there is one every so often, always where it looks at whoever comes; a few more hang in the large spaces off it.
//   layGiants(F, { moved }) -> [{ kind, id?, lines?, then?, zone, ink, x, y, z, nx, nz, r, u, n, w, h }]
//     kind: 'words' 'eyes' 'holes' 'hands' 'tally' 'swimmer' 'ruler'; x, y, z: its middle; r, u, n: to its right, up it, out of it; ink: 'dark' or 'pale', as the wall wants it
// Positions are the area's own (add A.ox, A.oz for the world's).
import { HALF } from './field-size.js';
import { LAY, LOOKS, zoneAt } from './field-looks.js';
import { dealOf } from './field-deal.js';
import { SETS, setOut, textsOf } from './field-words.js';
import { spanAt, clear, hushed } from './field-sight.js';

const FIRST = 22, FROM = 52, TO = 88;   // metres along the line: to the first, and from one to the next
const TURNS = [0, 0.2, -0.2, 0.42, -0.42, 0.7, -0.7], SIGHT = 22;
const WIDE = [8, 7, 6, 5, 4.2, 3.4, 2.7], LOW = 0.3, TALL = 3.8;
const MORE = 6, APART = 34;   // off the line: so many at most, metres from any other
// what there is to see besides words, and how large
const DRAWN = { eyes: [6, 3.2], holes: [3.6, 3], hands: [3.2, 3.2], tally: [5, 2.5], swimmer: [5, 3.57], ruler: [1.2, 6] };

export function layGiants(F, { moved = () => false } = {}) {
  const zone = zoneAt(F.ox + 0.5), out = [], deal = dealOf(F.base), tell = (q) => ({ kind: 'words', id: q.id, lines: q.lines, ...(q.then && zone ? { then: q.then } : {}) });
  // what comes next: words, words, then a picture. Nothing is said twice: read a second time it is only a wall with words on it
  const words = textsOf(deal, zone).map(tell), drawn = deal.drawn[zone].map((kind) => ({ kind })), queue = [];
  while (words.length || drawn.length) { queue.push(...words.splice(0, 2)); if (drawn.length) queue.push(drawn.shift()); }
  // none in the last hall: there is one white window there and one who stands before it, and nothing else to look at
  const hush = hushed(F);

  const dark = (x, z) => { const i = F.at(x, z), l = LOOKS[F.reaches[F.own[i]]?.look], c = l?.wall.a; return c ? 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2] < 0.5 : zone > 1; };
  const over = (x, y, z, how) => out.some((g) => Math.abs(g.y - y) < 5 && Math.hypot(g.x - x, g.z - z) < how);
  // a flat piece of wall, so wide about c (metres along it) and from y0 to y1, with nothing on it and nothing before it
  const flat = (ax, az, nx, nz, c, w, y0, y1) => {
    const along = nz !== 0, from = Math.floor(c - w / 2 - 0.25), to = Math.floor(c + w / 2 + 0.25);
    for (let k = from; k <= to; k++) {
      const X = along ? k : ax, Z = along ? az : k;
      if (Math.max(Math.abs(X + 0.5), Math.abs(Z + 0.5)) > HALF - 8 || F.foreign[F.at(X, Z)]) return false;
      const s = spanAt(F, X, Z, (y0 + y1) / 2);
      if (!s || s.lo > y0 - 0.04 || s.hi < y1 + 0.12 || s.well || s.dive) return false;
      if (F.column(X - nx, Z - nz).some((t) => t.lo < y1 + 0.1 && t.hi > y0 - 0.1)) return false;
      // (and for four metres before it neither a column nor a wall comes between, nor a ceiling so low that it hides the upper edge)
      for (const q of [0.2, 1.2, 2.2, 3.2, 4]) if (F.blockedBy(X + 0.5 + nx * q, Z + 0.5 + nz * q, y0, 0) || (q > 1 && !((spanAt(F, Math.floor(X + 0.5 + nx * q), Math.floor(Z + 0.5 + nz * q), (y0 + y1) / 2)?.hi ?? -99) > y1 - 0.15))) return false;
    }
    for (let k = from; k <= to + 1; k++) for (const y of [y0, (y0 + y1) / 2, y1]) if (along ? moved(k, az + (nz > 0 ? 0 : 1), y) : moved(ax + (nx > 0 ? 0 : 1), k, y)) return false;
    const mx = along ? c : ax + (nx > 0 ? 0 : 1), mz = along ? az + (nz > 0 ? 0 : 1) : c, far = (q, more = 0) => Math.hypot(q.x - mx, q.z - mz) < w / 2 + more;
    return !(F.taken?.some((q) => far(q, 1)) || F.windows.some((q) => Math.hypot(q.x + 0.5 - mx, q.z + 0.5 - mz) < w / 2 + 1 && q.y0 < y1 + 0.2 && q.y1 > y0 - 0.2) || F.lamps.some((l) => l.nx !== undefined && far(l, 0.5) && l.y > y0 - 0.5 && l.y < y1 + 0.5)
      || F.arches.some((a) => far(a, 1.5) && y1 > a.y - 0.3) || F.slides.some((q) => q.pts.some(([px, py, pz]) => Math.hypot(px - mx, pz - mz) < w / 2 + 1 && py > y0 - 1 && py < y1 + 1)));
  };
  // the best wall for `what` to one who stands at p and looks along (hx, hz)
  const wallOf = (p, hx, hz, what) => {
    let best = null;
    const x0 = p.x + 0.5, z0 = p.z + 0.5, y = p.y + 1.8;
    for (const turn of TURNS) {
      const c = Math.cos(turn), q = Math.sin(turn), dx = hx * c - hz * q, dz = hx * q + hz * c;
      let ax = p.x, az = p.z, hit = null;
      for (let t = 0.25; t < SIGHT; t += 0.25) {
        const X = Math.floor(x0 + dx * t), Z = Math.floor(z0 + dz * t);
        if (F.blockedBy(x0 + dx * t, z0 + dz * t, y - 1, -0.1)) break;
        if (X === ax && Z === az) continue;
        if (!F.inside(X, Z)) break;
        if (!spanAt(F, X, Z, y)) { if ((X === ax) !== (Z === az)) hit = [ax - X, az - Z, t]; break; }
        ax = X; az = Z;
      }
      if (!hit || hit[2] < 2.5) continue;
      const [nx, nz, far] = hit, face = -(nx * dx + nz * dz), s = spanAt(F, ax, az, y), foot = Math.max(s.lo, s.wl > s.lo ? s.wl : s.lo) + LOW, room = s.hi - 0.3 - foot;
      if (face < 0.45 || LOOKS[F.reaches[F.own[F.at(ax, az)]]?.look]?.wall.lay === LAY.check || (what.kind === 'holes' && dark(ax, az))) continue;   // (black holes are nothing on a black wall, and words nothing on a chequered one)
      const mid = nz ? x0 + dx * far : z0 + dz * far, sizes = what.kind === 'words' ? WIDE.map((w) => setOut(what.lines, w, Math.min(TALL, room), SETS[zone])) : (what.kind === 'ruler' ? [1, 0.84, 0.7] : [1, 0.85, 0.72, 0.6, 0.5]).map((k) => ({ w: DRAWN[what.kind][0] * k, h: DRAWN[what.kind][1] * k }));
      for (const { w, h } of sizes) {
        if (h > room || h < 0.9 || w < 1.1 || (what.kind === 'words' && w < 2.2)) continue;
        const y0 = what.kind === 'ruler' ? foot - LOW + 0.05 : Math.max(foot, Math.min(foot + room - h, p.y + 1.75 - h / 2)), worth = face * 1.2 + Math.min(1.4, w / 5) + Math.min(1.3, h / 2.4) * 0.8 - Math.abs(far - 9) / 14 - Math.abs(turn) * 0.6;
        if (best && worth <= best.worth) break;
        const at = [0, 1, -1, 2, -2, 3, -3].map((k) => mid + k).find((c2) => flat(ax, az, nx, nz, c2, w, y0, y0 + h));
        if (at === undefined) continue;
        const x = nz ? at : ax + (nx > 0 ? 0 : 1), z = nz ? az + (nz > 0 ? 0 : 1) : at;
        if (over(x, y0 + h / 2, z, 14) || hush(x, z) || F.marks.some((m) => Math.hypot(m.x - x, m.z - z) < 6) || !clear(F, x0, y, z0, x + nx * 0.3, y0 + h / 2, z + nz * 0.3)) continue;
        best = { worth, ...what, zone, ink: dark(ax, az) ? 'pale' : 'dark', x, y: y0 + h / 2, z, nx, nz, r: [nz, 0, -nx], u: [0, 1, 0], n: [nx, 0, nz], w, h };
        break;
      }
    }
    return best;
  };
  // on the bed of a pool (bed), or on the ceiling: read by one who comes along (hx, hz), one of the four ways
  const level = (p, hx, hz, what, bed) => {
    let best = null;
    for (const w0 of [8, 6, 4.5]) {
      const { w, h } = setOut(what.lines, w0, 4, SETS[zone]);
      for (let fore = 3; fore <= 10; fore++) for (const side of bed ? [0, 2, -2, 4, -4, 6, -6] : [0]) {
        const cx = p.x + 0.5 + hx * fore - hz * side, cz = p.z + 0.5 + hz * fore + hx * side, sx = Math.abs(hz) * w + Math.abs(hx) * h, sz = Math.abs(hx) * w + Math.abs(hz) * h, s0 = spanAt(F, Math.floor(cx), Math.floor(cz), p.y + 1.2);
        if (!s0 || (bed ? !(s0.wl - s0.lo > 0.35 && s0.wl - s0.lo < 6) : s0.hi - p.y > 4.6 || s0.hi - p.y < 2.4)) continue;
        const worth = (bed ? Math.min(2, s0.wl - s0.lo) : 1) + w / 6 - Math.abs(side) * 0.12 - Math.abs(fore - 5) * 0.08;
        if (best && worth <= best.worth) continue;
        let ok = !over(cx, bed ? s0.lo : s0.hi, cz, 14) && !hush(cx, cz);
        for (let z = Math.floor(cz - sz / 2 - 0.2); ok && z <= Math.floor(cz + sz / 2 + 0.2); z++) for (let x = Math.floor(cx - sx / 2 - 0.2); ok && x <= Math.floor(cx + sx / 2 + 0.2); x++) {
          const s = F.inside(x, z) && !F.foreign[F.at(x, z)] && spanAt(F, x, z, p.y + 1.2);
          ok = Boolean(s) && !s.dive && !s.well && (bed ? Math.abs(s.lo - s0.lo) < 0.02 && s.wl === s0.wl : Math.abs(s.hi - s0.hi) < 0.02 && !F.lamps.some((l) => Math.abs(l.x - x - 0.5) < 1.2 && Math.abs(l.z - z - 0.5) < 1.2 && Math.abs(l.y - s.hi) < 0.6)) && !F.blockedBy(x + 0.5, z + 0.5, bed ? s.lo : s.hi - 1.9, 0);
        }
        if (!ok) continue;
        best = { worth, ...what, zone, ink: (bed ? zone > 1 : dark(Math.floor(cx), Math.floor(cz))) ? 'pale' : 'dark', x: cx, y: bed ? s0.lo : s0.hi, z: cz, nx: 0, nz: 0, r: [-hz, 0, hx], u: bed ? [hx, 0, hz] : [-hx, 0, -hz], n: [0, bed ? 1 : -1, 0], w, h, ...(bed ? { deep: s0.wl - s0.lo } : {}) };
      }
    }
    return best;
  };
  const put = (g) => { const { worth: _worth, ...rest } = g; for (const k of ['x', 'y', 'z', 'w', 'h']) rest[k] = Math.round(rest[k] * 1000) / 1000; out.push(rest); };

  // ---------- along the line ----------
  const L = F.line, d = [0];
  for (let k = 1; k < L.length; k++) d.push(d[k - 1] + Math.hypot(L[k].x - L[k - 1].x, L[k].z - L[k - 1].z));
  const heading = (k) => { const a = L[k], b = L[Math.min(L.length - 1, k + 6)], n = Math.hypot(b.x - a.x, b.z - a.z); return n < 2 ? null : [(b.x - a.x) / n, (b.z - a.z) / n]; };
  let next = FIRST, bed = 0, roof = zone < 2 ? 1 : 0, last = 0;
  while (queue.length && next < d.at(-1)) {
    // all of the stretch, and the best of it. (A picture or a text that goes nowhere on it lets the one after it go first)
    let best = null, which = 0;
    for (let n = 0; n < Math.min(3, queue.length) && !best; n++) for (let k = d.findIndex((v) => v >= next); k >= 0 && k < L.length && d[k] < next + TO - FROM; k += 4) {
      const h = heading(k), what = queue[n];
      if (!h) continue;
      const g = wallOf(L[k], ...h, what);
      if (g && (!best || g.worth > best.worth)) { best = { ...g, d: d[k] }; which = n; }
      // (once in an area it lies on the bed of a pool, and in the later ones once overhead)
      if (what.kind !== 'words' || (bed && roof) || out.length < 1) continue;
      const q = Math.abs(h[0]) > Math.abs(h[1]) ? [Math.sign(h[0]), 0] : [0, Math.sign(h[1])];
      for (const b of [true, false]) { if (b ? bed : roof) continue; const f = level(L[k], ...q, what, b); if (f && (!best || f.worth + 1.3 > best.worth)) { best = { ...f, worth: f.worth + 1.3, d: d[k], lies: b ? 'bed' : 'roof' }; which = n; } }
    }
    if (!best) { next += 14; if (next - last > 170) last = next; continue; }
    queue.splice(which, 1);
    const { d: at, lies, ...g } = best; put(g);
    if (lies === 'bed') bed++; else if (lies === 'roof') roof++;
    last = at; next = at + FROM;
  }
  // ---------- and in the large spaces off it ----------
  const spaces = F.reaches.map((R, k) => ({ R, k, n: 0 })); for (let i = 0; i < F.own.length; i++) if (!F.mass[i] && !F.foreign[i]) spaces[F.own[i]].n++;
  let more = 0;
  for (const { R } of spaces.filter((q) => q.n > 260).sort((a, b) => b.n - a.n)) {
    if (!queue.length || more === MORE) break;
    const x = Math.floor(R.x), z = Math.floor(R.z), s = F.inside(x, z) && F.column(x, z).find((q) => q.far < 9999 && q.hi - q.lo > 2.4);
    if (!s || over(x, s.lo + 1.5, z, APART)) continue;
    let best = null;
    for (let a = 0; a < 8; a++) { const g = wallOf({ x, z, y: s.lo }, Math.cos((a * Math.PI) / 4), Math.sin((a * Math.PI) / 4), queue[0]); if (g && (!best || g.worth > best.worth)) best = g; }
    if (best) { put(best); queue.shift(); more++; }
  }
  return out;
}
