// STAGE 4, showing (docs/project-rules.md〈模組邊界〉). Reads the finished ground and draws, lights or stops the body by it. No shape is worked out here or
// borrowed from another file of this stage: straightened walls, rounded corners, pits and pool rims belong in the ground (js/, called by js/field.js).
// Light as a box of cells round the player. It comes from lamps, skylights and windows only, tinted by the place (Field.mood:
// slow fields of the position alone, so no line can show anywhere), and spreads through the
// air: along each axis in turn, forward and back, stopping at walls and floors. A cell is 1 x 0.8 x 1 m. The answer for a
// cell depends on the world and the place only, as long as it is MARGIN from the box's rim.
import { LOOKS } from './field-looks.js';

export const CELL_Y = 0.8, TOP = 6, MARGIN = 20;   // TOP: the brightest light a byte can hold
// how much of the light goes on to the next cell: a near spread (pools of light under lamps) and a far one (the room, the doorway)
const NEAR = 0.5, FAR = 0.915, FAR_Y = 0.9, NEAR_SHARE = 0.2, GAIN = 7;   // GAIN: what a source gives, all told
const AIR = 0.004;      // the air gives off next to nothing: where no lamp, window or skylight reaches it is dark
const FAINT = 1 / 32;   // the weight of a solid cell
// What the air passes on is even all over a room. What a lamp shines on straight is not, and that is what one sees a room by: bright under
// it, less and less towards the walls and between two lamps, nothing behind a corner. So the light of a cell is its share of the air's, LOW
// of it where no lamp is seen and more and more the more of them shine on it, up to LOW + MOST. It is never cut off sharply: in a hall full
// of lamps every tile would be at the limit, and all of them the same
const LOW = 0.55, LIT = 0.85, MOST = 9, GLOW = 0.3, REACH = 48;   // GLOW: how much of it goes to the sides, on the ceiling a lamp hangs from; REACH: how far a light is followed at most (m): to where next to nothing is left of it, or its end would show on a wall

// box: { x, y, z } its corner (world metres; x and z whole, y a multiple of CELL_Y), n: cells along x and z, ny: cells up
// -> { ...box, n, ny, data, haze, wet }  wet: two bytes a cell, how near the air there is to a surface of water, and how much mist hangs in it;
//    both spread as the light does, so neither goes through a wall.  data: RGBA bytes, x first, then y, then z, as a WebGL 3D texture of size (n, ny, n) wants
//    them. a: weight, 1 in air and next to nothing in what is solid; r, g, b: weight * sqrt(light / TOP). Read between cells
//    and divided by the weight, a point beside a wall takes the light of its own side only. haze: a byte per cell
export function lightBox(F, { x: X, y: Y, z: Z }, n, ny) {
  const N = n * ny * n, id = new Uint8Array(N), lo = new Float32Array(N), hi = new Float32Array(N), src = new Float32Array(N * 4), damp = new Float32Array(N * 2);
  const sy = n, sz = n * ny, drowned = new Map();   // cells of the flooded stairwell: how much their water takes of a weak light
  const O = F.shape();
  // Hall lighting palettes: each themed hall owns its own colour within 22 m; beyond 22 m untouched
  const hallCenters = (F.marks ?? []).filter((m) => ['core', 'skylight', 'inverted', 'broken', 'ring', 'abyss'].includes(m.kind));
  // all else has the lamps of what it is made of (js/field-looks.js): their colour and how strong they are
  const lookAt = (x, z, s) => (s ? F.skin(Math.floor(x), Math.floor(z), s)[0] : 0);
  const hallTone = (x, z, base) => {
    for (const h of hallCenters) {
      const d = Math.hypot(x - h.x, z - h.z);
      if (d < 22) {
        const k = Math.min(1, Math.max(0, (22 - d) / 8));
        const tgt = h.kind === 'core' ? COOL_DAY : h.kind === 'inverted' ? AQUA_POOL : h.kind === 'broken' ? SLATE_DIM : h.kind === 'ring' ? RING_DIM : h.kind === 'abyss' ? ABYSS_DEEP : PURE_DAY;
        return mix(base, tgt, k);
      }
    }
    return base;
  };
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) O.room(X + i, Z + k).forEach((s, m) => {
    if (s.hi <= Y || s.lo >= Y + ny * CELL_Y) return;
    const M = F.mood(X + i, Z + k, s.lo, s.far ?? 255), own = F.skin(X + i, Z + k, s)[0], c3 = hallTone(X + i + 0.5, Z + k + 0.5, TINT[own]), high = Math.max(1, (s.hi - s.lo) / 6), e = POWER[own] * (AIR * LOOKS[own].air / high ** 0.35);
    for (let j = Math.max(0, Math.floor((s.lo - Y) / CELL_Y)); j < ny && Y + j * CELL_Y < s.hi; j++) {
      const c = k * sz + j * sy + i, a = Math.max(s.lo, Y + j * CELL_Y), b = Math.min(s.hi, Y + (j + 1) * CELL_Y);
      if (b - a < 0.12 || b - a <= hi[c] - lo[c]) continue;
      id[c] = m + 1; lo[c] = a; hi[c] = b;
      if (s.dive) drowned.set(c, 10 * Math.min(1, Math.max(0, (s.wl - a) / 4)));
      // (in the way out the water shines of itself, in the deep pool before it hardly: js/field-exit.js)
      const own = e * (s.dive && a < s.wl ? (s.well ? 60 : 8) : s.well ? 4 : 1);
      src[c * 4] = own * c3[0]; src[c * 4 + 1] = own * c3[1]; src[c * 4 + 2] = own * c3[2]; src[c * 4 + 3] = M.haze;
      // (the water is warm in some places and cold in others, by the same slow field as the haze)
      if (s.wl > s.lo && a < s.wl + 0.05) { damp[c * 2] = 1; damp[c * 2 + 1] = Math.min(1, Math.max(0, (M.haze - 0.4) / 0.22)); }
    }
  });
  const paneTint = (w) => PANE[lookAt(w.x, w.z, F.column(w.x, w.z).find((q) => q.hi > w.y0 + 0.5 && q.lo < w.y0 + 0.5))];
  // lamps and windows: into the cells of air just before them
  const give = (x, y, z, e, tint, rx = 1, ry = 1, rz = 1) => {
    const i0 = Math.floor(x - X), j0 = Math.floor((y - Y) / CELL_Y), k0 = Math.floor(z - Z);
    if (i0 < -rx || k0 < -rz || i0 >= n + rx || k0 >= n + rz) return;
    for (let k = k0 - rz; k <= k0 + rz; k++) for (let j = j0 - ry; j <= j0 + ry; j++) for (let i = i0 - rx; i <= i0 + rx; i++) if (i >= 0 && j >= 0 && k >= 0 && i < n && j < ny && k < n) { const c = k * sz + j * sy + i; if (id[c]) for (let q = 0; q < 3; q++) src[c * 4 + q] += GAIN * e * tint[q]; }
  };
  for (const l of F.lamps) {
    if (l.kind === 'wall') {
      if (l.hall === 'broken') { give(l.x, l.y, l.z, l.power * 0.44, SLATE_DIM, 1, 1, 1); continue; }
      if (l.hall === 'ring') { give(l.x, l.y, l.z, l.power * 0.26, RING_DIM, 0, 1, 0); continue; }
      if (l.hall === 'abyss') { give(l.x, l.y, l.z, l.power * 0.56, ABYSS_DEEP, 1, 1, 1); continue; }
      give(l.x, l.y, l.z, l.power, hallTone(l.x, l.z, mix(TINT[lookAt(l.x, l.z, F.column(Math.floor(l.x), Math.floor(l.z)).find((q) => q.hi > l.y && q.lo < l.y))], SUN, 0.2)), 0, 1, 0);
      continue;
    }
    if (l.hall === 'abyss' && l.kind === 'panel') {
      // Restrained cold-teal spotlight down onto the white diving board; upper walls remain the darkest of all six halls while walkways & railings stay legible
      const s = F.column(Math.floor(l.x), Math.floor(l.z)).find((q) => q.hi >= l.y - 0.5 && q.lo < l.y), foot = s ? s.lo : l.y - 24;
      give(l.x, l.y - 0.6, l.z, 0.22 * l.power, ABYSS_DEEP, 1, 1, 1);
      for (let y = l.y - 1.4; y > foot; y -= CELL_Y) give(l.x, y, l.z, 0.14 * l.power, ABYSS_DEEP, 1, 0, 1);
      continue;
    }
    if (l.hall === 'broken' && l.kind === 'panel') {
      // High perimeter linear ceiling strips wash the entire shaft evenly from top to bottom with no ceiling hotspot so neither ceiling blotches nor high-perch exposure darkening occur
      const s = F.column(Math.floor(l.x), Math.floor(l.z)).find((q) => q.hi >= l.y - 0.5 && q.lo < l.y), foot = s ? s.lo : l.y - 24;
      const rx = Math.max(2, Math.round((l.hx ?? 1) * 0.85)), rz = Math.max(2, Math.round((l.hz ?? 1) * 0.85));
      for (let y = l.y - 0.8; y > foot; y -= CELL_Y) {
        const drop = (l.y - y) / Math.max(4, l.y - foot);
        const w = 0.065 + 0.165 * drop;   // gentler at ceiling, richer lower down so stairs & balconies read clearly from upper gallery
        give(l.x, y, l.z, w * l.power, SLATE_DIM, rx, 0, rz);
      }
      continue;
    }
    if (l.hall === 'inverted') {
      // Cool cyan-aqua illumination emitted downward from the inverted ceiling pool and upward into its backlit basin
      const s = F.column(Math.floor(l.x), Math.floor(l.z)).find((q) => q.hi >= l.y - 0.5 && q.lo < l.y), foot = s ? s.lo : l.y - 24;
      const rx = Math.max(2, Math.round((l.hx ?? l.r) * 0.55)), rz = Math.max(2, Math.round((l.hz ?? l.r) * 0.55));
      // Even backlit pool cavity and outer housing surround so the inverted pool skirt has no sudden shadow band
      const outerX = Math.max(3, Math.round((l.hx ?? l.r) + 2.5)), outerZ = Math.max(3, Math.round((l.hz ?? l.r) + 2.5));
      for (let y = l.y - 0.4; y <= (l.bedY ?? l.y + 2.0); y += CELL_Y) {
        give(l.x, y, l.z, 1.25 * l.power, AQUA_BRIGHT, Math.max(2, Math.round(l.hx ?? l.r)), 0, Math.max(2, Math.round(l.hz ?? l.r)));
        give(l.x, y, l.z, 0.14 * l.power, AQUA_POOL, outerX, 0, outerZ);
      }
      // Medium cool aqua glow descending smoothly to the dry empty floor below
      for (let y = l.y - 0.8; y > foot; y -= CELL_Y) give(l.x, y, l.z, 0.22 * l.power, AQUA_POOL, rx, 0, rz);
      continue;
    }
    const sky = l.kind === 'sky', R = Math.round(l.r);
    // daylight falls as far as the air goes: a shaft of light seen from every floor about it
    const s = F.column(Math.floor(l.x), Math.floor(l.z)).find((q) => q.hi >= l.y - 0.5 && q.lo < l.y), foot = s ? s.lo : l.y - 6, own = lookAt(l.x, l.z, s), t = hallTone(l.x, l.z, TINT[own]), K = l.hall ? 1 : POWER[own];
    // a panel throws a weaker one, and leaves a pool of light on the floor under it
    if (!sky) { give(l.x, l.y - 0.6, l.z, 2 * l.power * K, t); for (let y = l.y - 1.4; y > foot; y -= CELL_Y) give(l.x, y, l.z, 0.7 * l.power * K, t, 1, 0, 1); continue; }
    if (l.hall === 'ring' && sky) {
      // Cold-white light confined strictly to the ring interior so outer floor & walls stay dramatically dim
      for (let y = l.y - 0.6; y > foot; y -= CELL_Y) give(l.x, y, l.z, 0.16 * l.power, RING_COLD, 1, 0, 1);
    } else if (l.focus) {
      // Smooth cool-neutral diffuse shaft tight around the column, fading evenly into deep dark outer walls
      const cr = Math.max(1, Math.min(2, Math.round(l.r * 0.42)));
      for (let y = l.y - 0.6; y > foot; y -= CELL_Y) give(l.x, y, l.z, 0.24 * l.power, COOL_DAY, cr, 0, cr);
    } else if (l.bright) {
      // Crisp daylight white concentrated over the central pool so outer walkways & corners step down visibly in brightness
      const br = Math.max(2, Math.round(l.r * 0.36));
      for (let y = l.y - 0.6; y > foot; y -= CELL_Y) give(l.x, y, l.z, 0.48 * l.power, PURE_DAY, br, 0, br);
    } else {
      for (let y = l.y - 0.6; y > foot; y -= CELL_Y) give(l.x, y, l.z, 0.95 * l.power * K, mix(t, DAY, 0.35), Math.max(1, R - 1), 0, Math.max(1, R - 1));
    }
  }
  // the arch at the bottom of the abyss (js/field-exit.js) lights the bed and the sunken pillars before it, and the first metres behind it
  for (const m of F.marks ?? []) if (m.hall?.gate) {
    const { x, z, dx, dz, y: y0, high } = m.hall.gate, ox = m.of?.ox ?? 0, oz = m.of?.oz ?? 0;
    for (let d = -3; d < 7; d++) for (let y = y0 + 0.6; y < y0 + high; y += CELL_Y) give(x + ox - dx * (d + 0.5), y, z + oz - dz * (d + 0.5), 1.5 * Math.exp(-Math.abs(d) / 3.2), ABYSS_SUB, dz ? 1 : 0, 0, dx ? 1 : 0);
  }
  // the window at the way out, far down in the water, is the only light there is about it: it lies along the last reach, and a little of it gets round the corner
  for (const { out: o } of F.marks ?? []) if (o) for (let d = 0; d < 14; d++) {
    if (!F.column(o.x + o.ux * d, o.z + o.uz * d).some((s) => s.dive && s.lo < o.y + 2 && s.hi > o.y + 2)) break;   // (where the hall turns, as far as the wall over against it)
    for (let y = o.y + 0.6; y < o.y + 4; y += CELL_Y) give(o.x + 0.5 + o.ux * d, y, o.z + 0.5 + o.uz * d, 1.5 * Math.exp(-d / 4.5), lamp(1, 0.95, 0.78), o.axis ? 1 : 0, 0, o.axis ? 0 : 1);
  }
  for (const w of F.windows) { const t = hallTone(w.x + 0.5, w.z + 0.5, paneTint(w)); for (let k = 0; k < w.w; k += 2) for (let y = w.y0 + 0.4; y < w.y1; y += 1.6) give(w.x + (w.dz ? k : 0) + 0.5, y, w.z + (w.dx ? k : 0) + 0.5, 0.9, t, 0, 0, 0); }
  // and the sun through them: it slants down into the place and lies on the floor or the water
  for (const w of F.windows) {
    if (w.x < X - 22 || w.z < Z - 22 || w.x > X + n + 22 || w.z > Z + n + 22) continue;
    const t = hallTone(w.x + 0.5, w.z + 0.5, mix(paneTint(w), SUN, 0.3)), top = w.y1 - 0.4;
    for (let k = 0; k < w.w; k++) for (let y = top; y > w.y0; y -= 0.8) for (let d = 0.5; d < 14; d += 1) {
      const x = w.x + (w.dz ? k + 0.5 : w.dx > 0 ? d : 1 - d), z = w.z + (w.dx ? k + 0.5 : w.dz > 0 ? d : 1 - d), h = y - d * 0.62;
      if (!F.column(Math.floor(x), Math.floor(z)).some((s) => s.lo < h + 0.62 && s.hi > h)) break;
      give(x, h, z, 0.3, t, 0, 0, 0);
    }
  }
  // which cells pass light on to the next along x, y and z
  const open = new Uint8Array(N);
  for (let c = 0; c < N; c++) {
    if (!id[c]) continue;
    const i = c % n, j = Math.floor(c / n) % ny, k = Math.floor(c / sz);
    const meets = (o) => id[o] && Math.min(hi[c], hi[o]) - Math.max(lo[c], lo[o]) > 0.25;
    if (i + 1 < n && meets(c + 1)) open[c] |= 1;
    if (j + 1 < ny && id[c + sy] === id[c]) open[c] |= 2;
    if (k + 1 < n && meets(c + sz)) open[c] |= 4;
  }
  const spread = (f, step, bit, a) => {
    const b = 1 - a, s4 = step * 4;
    for (let c = step; c < N; c++) if (id[c] && open[c - step] & bit) { const p = c * 4; for (let q = p; q < p + 4; q++) f[q] = a * f[q - s4] + b * f[q]; }
    for (let c = N - 1 - step; c >= 0; c--) if (open[c] & bit) { const p = c * 4; for (let q = p; q < p + 4; q++) f[q] = a * f[q + s4] + b * f[q]; }
  };
  // the same for what comes off the water: its light goes up walls and ceilings some metres, mist stays low
  const rise = (step, bit, a0, a1) => {
    for (let c = step; c < N; c++) if (id[c] && open[c - step] & bit) { const q = c * 2, p = (c - step) * 2; damp[q] = a0 * damp[p] + (1 - a0) * damp[q]; damp[q + 1] = a1 * damp[p + 1] + (1 - a1) * damp[q + 1]; }
    for (let c = N - 1 - step; c >= 0; c--) if (open[c] & bit) { const q = c * 2, p = (c + step) * 2; damp[q] = a0 * damp[p] + (1 - a0) * damp[q]; damp[q + 1] = a1 * damp[p + 1] + (1 - a1) * damp[q + 1]; }
  };
  rise(1, 1, 0.7, 0.55); rise(sz, 4, 0.7, 0.55); rise(sy, 2, 0.82, 0.45); rise(1, 1, 0.5, 0.4); rise(sz, 4, 0.5, 0.4);
  const wet = new Uint8Array(N * 2);
  for (let c = 0; c < N; c++) if (id[c]) { wet[c * 2] = 255 * Math.min(1, damp[c * 2] * 2.6); wet[c * 2 + 1] = 255 * Math.min(1, damp[c * 2 + 1] * 1.8); }
  const near = src.slice();
  for (const [step, bit] of [[1, 1], [sz, 4], [sy, 2]]) spread(near, step, bit, NEAR);
  const far = near.slice();
  for (let r = 0; r < 3; r++) { spread(far, 1, 1, FAR); spread(far, sz, 4, FAR); spread(far, sy, 2, FAR_Y); }
  // (the last pass runs along rows: a row with a lamp in it would stand out against the next one, a wall black beside a bright one)
  spread(far, 1, 1, NEAR); spread(far, sz, 4, NEAR);
  spread(near, 1, 1, NEAR); spread(near, sz, 4, NEAR);
  const seen = straight({ X, Y, Z, n, ny, id, lo, hi, open }, F);
  const data = new Uint8Array(N * 4), thick = new Uint8Array(N), full = new Uint8Array(N);
  for (let c = 0; c < N; c++) if (id[c]) {
    full[c] = 1;
    const direct = LIT * seen[c] ** 1.5, k0 = drowned.has(c) ? 1 : LOW + direct / (1 + direct / MOST);   // (under water in the stairwell there is a reckoning of its own, below)
    for (let q = 0; q < 3; q++) data[c * 4 + q] = Math.round(255 * Math.sqrt(Math.min(1, k0 * (NEAR_SHARE * near[c * 4 + q] + (1 - NEAR_SHARE) * far[c * 4 + q]) / TOP)));
    // (deep down what is dim is all but dark, and what is bright stays so)
    const k = drowned.get(c);
    if (k) for (let q = 0; q < 3; q++) { const v = data[c * 4 + q]; data[c * 4 + q] = Math.round((v * v) / (v + k)); }
    thick[c] = Math.round(255 * Math.min(1, far[c * 4 + 3]));
    data[c * 4 + 3] = 255;
  }
  // what is solid takes the light of the air beside it, for the few points that have no air within reach
  for (let ring = 1; ring <= 2; ring++) for (let c = 0; c < N; c++) {
    if (full[c]) continue;
    const i = c % n, j = Math.floor(c / n) % ny, k = Math.floor(c / sz);
    let m = 0, r = 0, g = 0, b = 0, h = 0;
    for (const [ok, o] of [[i > 0, c - 1], [i + 1 < n, c + 1], [k > 0, c - sz], [k + 1 < n, c + sz], [j > 0, c - sy], [j + 1 < ny, c + sy]]) if (ok && full[o] && full[o] <= ring) { m++; r += data[o * 4]; g += data[o * 4 + 1]; b += data[o * 4 + 2]; h += thick[o]; }
    if (m) { data[c * 4] = r / m; data[c * 4 + 1] = g / m; data[c * 4 + 2] = b / m; thick[c] = h / m; full[c] = ring + 1; }
  }
  for (let c = 0; c < N; c++) if (!id[c]) { for (let q = 0; q < 3; q++) data[c * 4 + q] = Math.round(data[c * 4 + q] * FAINT); data[c * 4 + 3] = full[c] ? Math.round(255 * FAINT) : 0; }
  return { x: X, y: Y, z: Z, n, ny, data, haze: thick, wet, id };
}

// how much of the lamps, the daylight and the windows comes to each cell of air: 1 on the floor right under a lamp, however high that hangs.
// It falls off with the distance and the angle alone, and goes to a place through the air: the longer the way round a corner, the less of it.
// So dark and light meet only where one sees why: at a corner, a doorway, a step of the ceiling. (Lines of sight through cells of a metre
// would end in the middle of a wall, and leave blots there that nothing casts)
function straight({ X, Y, Z, n, ny, id, lo, hi, open }, F) {
  const N = n * ny * n, sy = n, sz = n * ny, out = new Float32Array(N), way = new Float32Array(N), of = new Uint32Array(N), queued = new Uint8Array(N), queue = new Int32Array(1 << 16);
  let turn = 0;
  const DIAG = Math.SQRT2;
  // a light at (x, y, z), as broad as `wide`, that gives `all` at a metre straight ahead, followed for R metres; to: which way it looks, none: every way
  const shine = (x, y, z, all, wide, R, to, sharp = 2, glow = GLOW, soft = 2.2) => {
    const I = Math.floor(x - X), K = Math.floor(z - Z), J = Math.min(to && to[1] < 0 ? ny - 1 : ny, Math.floor((y - 0.3 - Y) / CELL_Y)), i0 = Math.max(0, Math.floor(I - R)), i1 = Math.min(n - 1, Math.ceil(I + R)), k0 = Math.max(0, Math.floor(K - R)), k1 = Math.min(n - 1, Math.ceil(K + R));
    if (I < 0 || K < 0 || I >= n || K >= n || J < 0 || J >= ny) return;   // (its light would end inside the box's rim, which nobody sees: MARGIN; daylight from above the box comes in by its top)
    const r = Math.ceil(R / CELL_Y), j0 = Math.max(0, J - r), j1 = Math.min(ny - 1, to && to[1] < 0 ? J + 1 : J + r);
    let from = K * sz + J * sy + I;
    if (!id[from]) { from = J > 0 && id[from - sy] ? from - sy : -1; if (from < 0) return; }
    turn++;
    let head = 0, tail = 0;
    const reach = (c, d) => { if (id[c] && (of[c] !== turn || d < way[c] - 0.001)) { of[c] = turn; way[c] = d; if (!queued[c]) { queued[c] = 1; queue[tail++ & 0xffff] = c; } } };
    reach(from, 0);
    const J0 = Math.floor(from / sy) % ny;
    while (head !== tail) {
      const c = queue[head++ & 0xffff], d = way[c], i = c % n, j = Math.floor(c / sy) % ny, k = Math.floor(c / sz);
      queued[c] = 0;
      const e = i < i1 && open[c] & 1, w = i > i0 && open[c - 1] & 1, s = k < k1 && open[c] & 4, o = k > k0 && open[c - sz] & 4;
      if (e) reach(c + 1, d + 1); if (w) reach(c - 1, d + 1); if (s) reach(c + sz, d + 1); if (o) reach(c - sz, d + 1);
      if (j < j1 && open[c] & 2) reach(c + sy, d + CELL_Y); if (j > j0 && open[c - sy] & 2) reach(c - sy, d + CELL_Y);
      // (slantwise where one can go either way about)
      if (e && s && open[c + 1] & 4 && open[c + sz] & 1) reach(c + 1 + sz, d + DIAG);
      if (w && s && open[c - 1] & 4 && open[c + sz - 1] & 1) reach(c - 1 + sz, d + DIAG);
      if (e && o && open[c + 1 - sz] & 4 && open[c - sz] & 1) reach(c + 1 - sz, d + DIAG);
      if (w && o && open[c - 1 - sz] & 4 && open[c - sz - 1] & 1) reach(c - 1 - sz, d + DIAG);
    }
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = k * sz + j * sy + i;
      if (of[c] !== turn) continue;
      const dx = X + i + 0.5 - x, dz = Z + k + 0.5 - z, dy = (lo[c] + hi[c]) / 2 - y, d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2), ahead = to ? Math.max(0, dx * to[0] + dy * to[1] + dz * to[2]) / Math.max(d, 0.01) : 0.8;
      const a = Math.abs(i - I), b = Math.abs(k - K), about = Math.max(0, way[c] - Math.max(a, b) - (DIAG - 1) * Math.min(a, b) - CELL_Y * Math.abs(j - J0)), edge = Math.min(1, Math.max(0, (R - d) / (0.4 * R)));
      const cone = to ? glow + (1 - glow) * (sharp === 2 ? ahead * ahead : ahead ** sharp) : ahead;
      out[c] += ((all * cone) / (d2 + wide * wide)) * Math.exp(-about / soft) * edge * edge * (3 - 2 * edge);
    }
  };
  const DOWN = [0, -1, 0];
  for (const l of F.lamps) {
    if (l.kind === 'wall') {
      if (l.hall === 'broken') { shine(l.x + (l.nx ?? 0) * 0.35, l.y, l.z + (l.nz ?? 0) * 0.35, 1.8 * l.power, 2.2, 18, null, 2, GLOW, 5.5); continue; }
      if (l.hall === 'ring') { shine(l.x + (l.nx ?? 0) * 0.35, l.y, l.z + (l.nz ?? 0) * 0.35, 1.1 * l.power, 1.0, 11, null, 2, GLOW, 4.0); continue; }
      if (l.hall === 'abyss') { shine(l.x + (l.nx ?? 0) * 0.35, l.y, l.z + (l.nz ?? 0) * 0.35, 2.25 * l.power, 1.8, 16, null, 2, GLOW, 5.2); continue; }
      shine(l.x + (l.nx ?? 0) * 0.3, l.y, l.z + (l.nz ?? 0) * 0.3, 3.6 * l.power, 0.9, 12);
      continue;
    }
    const s = F.column(Math.floor(l.x), Math.floor(l.z)).find((q) => q.hi >= l.y - 0.5 && q.lo < l.y), drop = Math.max(2, l.y - (s ? s.lo : l.y - 6) - 0.4), high = drop, sky = l.kind === 'sky', wide = sky ? Math.max(1.2, l.r) : 1.1;
    if (l.hall === 'abyss' && l.kind === 'panel') {
      // Soft downward pool of light onto the white diving board & surrounding pool rim so board, walkways and railings stay clearly outlined
      shine(l.x, l.y - 0.1, l.z, 1.85 * l.power * (high * high + 9.0), 3.0, Math.min(REACH, high + 10), DOWN, 6.0, 0.035, 5.5);
    } else if (l.hall === 'broken' && l.kind === 'panel') {
      // Split each long linear ceiling strip into two smooth wide emitters along its length so the ceiling stays silky smooth (no cloudy single-point blobs)
      // and light carries evenly all the way down to the lower broken stairs & balconies
      const w = 13.5, sx = (l.hx ?? 0) > (l.hz ?? 0) ? (l.hx ?? 0) * 0.52 : 0, sz = (l.hz ?? 0) > (l.hx ?? 0) ? (l.hz ?? 0) * 0.52 : 0;
      const each = 0.21 * l.power * (high * high + w * w);
      for (const sgn of [-1, 1]) shine(l.x + sx * sgn, l.y - 0.15, l.z + sz * sgn, each, w, Math.min(REACH, high + 20), l.slant ?? DOWN, 1.35, 0.42, 7.0);
    } else if (l.hall === 'inverted') {
      const w = Math.max(4.5, wide * 0.62);
      shine(l.x, l.y - 0.1, l.z, 1.75 * l.power * (high * high + w * w), w, Math.min(REACH, high + 16), DOWN, 5.2, 0.06, 6.0);
    } else if (sky && l.hall === 'ring') {
      // Laser-focused cold-white shaft locked inside the deep-teal column ring, leaving outer hall floor & walls strongly dim
      shine(l.x, l.y - 0.1, l.z, 3.8 * l.power * (high * high + 3.24), 1.8, Math.min(REACH, high + 8), DOWN, 14.0, 0.008, 5.0);
    } else if (sky && l.focus) {
      // Wide-area ring skylight with very soft penumbra (no stair-grid blotches), strong spotlight on column & dark walls
      shine(l.x, l.y - 0.1, l.z, 2.9 * l.power * (high * high + 10.24), 3.2, Math.min(REACH, high + 14), DOWN, 6.2, 0.04, 6.0);
    } else if (sky && l.bright) {
      // Giant daylight skylight: brilliant under the skylight & over the central pool, stepping down visibly toward corners and walkways
      const w = Math.max(4.0, wide * 0.52);
      shine(l.x, l.y - 0.1, l.z, 2.7 * l.power * (high * high + w * w), w, REACH, DOWN, 6.0, 0.04, 6.0);
    } else {
      shine(l.x, l.y - 0.1, l.z, (l.hall ? 1 : POWER[s ? F.skin(Math.floor(l.x), Math.floor(l.z), s)[0] : 0]) * (sky ? 0.45 : (1.5 * l.power) / Math.max(1, high / 4.2)) * (high * high + wide * wide), wide, Math.min(REACH, Math.max(12, 3 * high)), DOWN);
    }
  }
  for (const w of F.windows) {
    const parts = Math.max(1, Math.round(w.w / 3)), y = (w.y0 + w.y1) / 2;
    for (let q = 0; q < parts; q++) { const m = ((q + 0.5) * w.w) / parts; shine(w.x + (w.dz ? m : 0.5) + w.dx * 0.6, y, w.z + (w.dx ? m : 0.5) + w.dz * 0.6, 3.2 * Math.max(1, w.y1 - w.y0), 1.4, 18, [w.dx, 0, w.dz]); }
  }
  return out;
}

const lamp = (r, g, b) => { const l = 0.3 * r + 0.55 * g + 0.15 * b; return [r / l, g / l, b / l]; };
const DAY = lamp(1, 1, 0.97), PURE_DAY = lamp(0.98, 1.0, 1.02), COOL_DAY = lamp(0.93, 0.99, 1.05), AQUA_POOL = lamp(0.76, 1.03, 1.18), AQUA_BRIGHT = lamp(0.84, 1.04, 1.12), SLATE_DIM = lamp(0.87, 0.95, 1.07), RING_COLD = lamp(0.85, 0.99, 1.15), RING_DIM = lamp(0.76, 0.92, 1.08), ABYSS_DEEP = lamp(0.68, 0.96, 1.04), ABYSS_SUB = lamp(0.62, 1.06, 1.02), RUN = [lamp(1.22, 0.97, 0.58), lamp(1.14, 1, 0.74), DAY, lamp(0.8, 1.07, 0.8), lamp(0.64, 1.06, 1.06), lamp(0.68, 0.96, 1.32)];
const SUN = lamp(1.12, 1, 0.8);
const mix = (a, b, t) => a.map((v, q) => v + (b[q] - v) * t);
// of the lamps and the windows of each look
const TINT = LOOKS.map((l) => lamp(...l.lamp.c)), POWER = LOOKS.map((l) => l.lamp.k), PANE = LOOKS.map((l) => lamp(...l.pane));

// the box for an eye at (x, y, z): it moves in steps of 16 m (and 4 m up), so that it is asked for seldom
export function boxAt(x, y, z, n, ny) {
  const s = (v, step) => Math.round(v / step) * step;
  return { x: s(x - n / 2, 16), y: s(y - (ny * CELL_Y) / 2, CELL_Y * 5), z: s(z - n / 2, 16) };
}
