// Exact sun through ceiling openings (user, 2026-12-13: sun patches with straight edges; design docs/handoff/exact-sun-patches-2026-12-13.md).
// The ceiling, the light wells' walls and the sun's lid no longer cast into the sun's shadow map (its texels made the patch edges stairs): the sun's
// depth material drops them in the sun's shadow pass only (castFor); the lamps' passes still draw everything. Instead the
// tile shader follows each point's ray to the sun up to the ceiling plane and to each opening's top, and lets the sun through only inside an opening.
// That is exactly what the lid did: a ray that meets the ceiling plane over the plan and outside every opening is blocked; one that meets it
// outside the plan (out of a window) is not.
// Then the openings through walls (sunWalls): windows, niches, "=" openings, ports, doorways and arches. Each is a tunnel of one convex
// cross-section through a wall slab. Around it, the wall from one post to the other (half a cell into each post) no longer casts for the sun; the
// shader decides instead: a ray that crosses the slab's first face up to a cell beyond the mouth (inside the posts) and below the ceiling gets
// through only by both mouths. Every test says "blocked" only where the ray really crosses solid wall, so the tests multiply: a ray through a
// doorway and then a skylight is right too. Wall paths, columns, railings and the rest still cast as before.
import * as THREE from 'three';
import { columnTop } from '../column.js';
export const MAX_SUN_RECTS = 32;
export const MAX_SUN_WALLS = 32;
export const MAX_SUN_BOXES = 48;
// below this height of the sun (|dir.y| of the normalised direction) the mask is not used and the lid casts as before
export const MIN_SUN_UP = 0.05;
// How far off a surface a point may be and still count as on it (a well wall, a tunnel's sides): a small part of a cell, so that a point just
// beside a small opening is never taken for one inside it.
export const sunTol = (room) => Math.min(1e-3, room.unit / 100);

// The ceiling openings as rectangles in metres [x0, z0, x1, z1, topY], one per surfaceOpening. null when the mask cannot stand in for the lid:
// an opening that is not a whole rectangle of cells (joined rooms rebuild the cells), more openings than the shader holds, or tops at
// different heights (a ray out of a lower top could still meet a taller well's wall, and those walls no longer cast for the sun).
export function sunOpenings(room) {
  const groups = new Map();
  for (const [k, o] of room.ceilingOpeningCells) {
    const x = k % room.w, z = Math.floor(k / room.w);
    const g = groups.get(o) ?? { x0: x, x1: x, z0: z, z1: z, n: 0, topY: o.topY ?? room.ceiling };
    g.x0 = Math.min(g.x0, x); g.x1 = Math.max(g.x1, x); g.z0 = Math.min(g.z0, z); g.z1 = Math.max(g.z1, z); g.n++;
    groups.set(o, g);
  }
  if (groups.size > MAX_SUN_RECTS || room.surfaceOpenings?.some((o) => o.round)) return null; // K1: a round opening is no rectangle: the lid (with its edge pieces) casts
  const u = room.unit, rects = [];
  for (const g of groups.values()) {
    if (g.n !== (g.x1 - g.x0 + 1) * (g.z1 - g.z0 + 1)) return null;
    rects.push([g.x0 * u, g.z0 * u, (g.x1 + 1) * u, (g.z1 + 1) * u, g.topY]);
  }
  return rects.every((r) => Math.abs(r[4] - rects[0][4]) < 1e-6) ? rects : null;
}

// The same test on the CPU, without the one-pixel soft edge: is the sun let through at point p (dir: the way the light travels)?
// A point at or above the ceiling is in a light well (its wall lies on the opening's edge): for that well only the well top counts.
export function sunOpenAt(room, rects, p, dir) {
  const n = Math.hypot(...dir), l = dir.map((v) => -v / n);
  const hit = (y) => { const t = Math.max((y - p[1]) / l[1], 0); return [p[0] + l[0] * t, p[2] + l[2] * t]; };
  const T = sunTol(room), [cx, cz] = hit(room.ceiling), up = p[1] >= room.ceiling - T;
  if (cx < 0 || cz < 0 || cx > room.w * room.unit || cz > room.d * room.unit) return true;
  const inside = ([x, z], r) => x > r[0] && x < r[2] && z > r[1] && z < r[3];
  const own = (r) => up && p[0] >= r[0] - T && p[0] <= r[2] + T && p[2] >= r[1] - T && p[2] <= r[3] + T;
  return rects.some((r) => (own(r) || inside([cx, cz], r)) && inside(hit(r[4]), r));
}

// The openings through walls, in metres: through windowRows and niches, "=" openings, ports, doorways and arches. Each is a tunnel of one
// cross-section through a wall slab: axis: the axis across the wall ('x' or 'z'); inner, outer: the slab's two faces on it (for an outer wall
// inner faces the room; a niche's outer is its back wall, closed); a0..a1 along the wall and sill..head: the mouth, under a circular head of
// radius R when R > 0 (an arch; its crown is at head); r0..r1: the stretch of the faces the shader answers for (to a little short of the far
// side of each post). An opening whose sides are not solid wall over the whole slab, or whose floor or mouths are not flat, is left out: it
// keeps casting into the shadow map as before.
export function sunWalls(room) {
  const u = room.unit, w = room.w, d = room.d, E = Math.min(1e-3, u / 4), out = []; // E < u / 2: the cut boxes (sunCutBoxes) stay inside r0..r1
  const inPlan = (x, z) => x >= 0 && z >= 0 && x < w && z < d;
  const wall = (x, z) => inPlan(x, z) && room.plan[z][x] === '#' && !room.doorHeights.has(z * w + x);
  const ramp = (x, z) => room.ramps.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
  const flat = (x, z) => inPlan(x, z) && room.plan[z][x] === '.' && !ramp(x, z) && !room.floorOpeningCells.has(z * w + x);
  const floorY = (x, z) => (room.floor ? Number(room.floor[z][x]) * room.floorStep : 0);
  const add = (axis, inner, outer, a0, a1, sill, head, more = {}) => out.push({ axis, inner, outer, a0, a1, sill, sillIn: sill, sillOut: sill, head, R: 0, gap: 0, closed: false, ...more, r0: a0 - u + E, r1: a1 + u - E });
  // a box of cells k across (ax, az) and run deep (px, pz) from cell c: its faces and mouth span in metres
  const box = (c, ax, az, px, pz, k, run) => {
    const xs = [c[0], c[0] + ax * (k - 1) + px * (run - 1)], zs = [c[1], c[1] + az * (k - 1) + pz * (run - 1)];
    const x0 = Math.min(...xs) * u, x1 = (Math.max(...xs) + 1) * u, z0 = Math.min(...zs) * u, z1 = (Math.max(...zs) + 1) * u;
    return px !== 0 ? { axis: 'x', inner: px > 0 ? x0 : x1, outer: px > 0 ? x1 : x0, a0: z0, a1: z1 } : { axis: 'z', inner: pz > 0 ? z0 : z1, outer: pz > 0 ? z1 : z0, a0: x0, a1: x1 };
  };
  const posts = (c, ax, az, px, pz, k, run) => [-1, k].every((lat) => Array.from({ length: run }, (_, r) => r).every((r) => wall(c[0] + ax * lat + px * r, c[1] + az * lat + pz * r)));
  for (const a of room.windowApertures) {
    if (a.mode === 'through' && !a.exterior && !a.far.length) continue;
    const [ix, iz] = a.inward; // from the room into the wall; posts beside it are checked when the room is read
    const more = { closed: a.mode === 'niche', kind: a.mode === 'niche' ? 'niche' : a.exterior ? 'window' : 'inner window' };
    if (ix !== 0) add('x', ix === 1 ? a.x0 : a.x1, ix === 1 ? a.x1 : a.x0, a.z0, a.z1, a.sill, a.head, more);
    else add('z', iz === 1 ? a.z0 : a.z1, iz === 1 ? a.z1 : a.z0, a.x0, a.x1, a.sill, a.head, more);
  }
  const groups = new Map();
  for (const [k, op] of room.openings) (groups.get(op) ?? groups.set(op, []).get(op)).push([k % w, Math.floor(k / w)]);
  for (const [op, cells] of groups) {
    const alongX = op.wall === 'N' || op.wall === 'S', as = cells.map(([x, z]) => (alongX ? x : z)), lo = Math.min(...as), hi = Math.max(...as);
    const row = alongX ? (op.wall === 'N' ? 0 : d - 1) : (op.wall === 'W' ? 0 : w - 1), step = op.wall === 'N' || op.wall === 'W' ? 1 : -1;
    const at = (a, r) => (alongX ? [a, r] : [r, a]);
    const ok = cells.length === hi - lo + 1 && cells.every(([x, z]) => (alongX ? z : x) === row) && wall(...at(lo - 1, row)) && wall(...at(hi + 1, row))
      && cells.every(([x, z]) => { const [fx, fz] = alongX ? [x, z + step] : [x + step, z]; return inPlan(fx, fz) && room.plan[fz][fx] === '.'; });
    if (!ok || !(op.head <= room.ceiling + 1e-6)) continue;
    const inner = (step === 1 ? row + 1 : row) * u, outer = (step === 1 ? row : row + 1) * u;
    add(alongX ? 'z' : 'x', inner, outer, lo * u, (hi + 1) * u, op.sill, op.head, { kind: 'opening' });
  }
  // doorways and arches (a carved run of cells through an inner wall) and ports (one cell through the outer wall): sill at the tunnel's floor;
  // each mouth's own sill at the higher of that and the floor in front of it (a step up there is a riser in that face only), head at floor +
  // height. An arch's head is the circle about its centre that touches the profile's segments from inside (up to 5 mm under the arc), so the
  // opening counted is never larger than the mesh's.
  const DIR = { N: [0, 1, 1, 0], S: [0, -1, 1, 0], E: [-1, 0, 0, 1], W: [1, 0, 0, 1] }; // [pass x, pass z, across x, across z]
  const tunnel = (c, side, k, height, rise, kind) => {
    const [px, pz, ax, az] = DIR[side], h = room.doorHeights;
    let run = -1;
    for (let a = 0; a < k; a++) {
      let x = c[0] + ax * a, z = c[1] + az * a, r = 0;
      while (inPlan(x, z) && h.get(z * w + x) === height && r <= w + d) { x += px; z += pz; r++; }
      if (r === 0 || (run !== -1 && r !== run)) return;
      run = r;
    }
    const cells = [];
    for (let a = 0; a < k; a++) for (let r = 0; r < run; r++) cells.push([c[0] + ax * a + px * r, c[1] + az * a + pz * r]);
    const mouths = [];
    for (let a = 0; a < k; a++) mouths.push([c[0] + ax * a - px, c[1] + az * a - pz], [c[0] + ax * a + px * run, c[1] + az * a + pz * run]);
    const floors = new Set(cells.map(([x, z]) => floorY(x, z)));
    if (floors.size !== 1 || cells.some(([x, z]) => !flat(x, z) || room.ceilingOpeningCells.has(z * w + x)) || !posts(c, ax, az, px, pz, k, run)) return;
    const base = [...floors][0], outside = mouths.filter(([x, z]) => !inPlan(x, z));
    if (mouths.some(([x, z]) => inPlan(x, z) && (!flat(x, z) || h.has(z * w + x)))) return;
    if (outside.length && outside.length !== k) return; // all of one mouth is outside (a port), or none
    const at = (j) => (inPlan(...mouths[j]) ? Math.max(base, floorY(...mouths[j])) : base); // mouths: [inner, outer] for each cell across
    const ins = Array.from({ length: k }, (_, a) => at(2 * a)), outs = Array.from({ length: k }, (_, a) => at(2 * a + 1));
    if (ins.some((y) => y !== ins[0]) || outs.some((y) => y !== outs[0])) return; // a step along a mouth: left to the shadow map
    const sillIn = ins[0], sillOut = outs[0];
    const top = Math.min(height, room.ceiling - base), bx = box(c, ax, az, px, pz, k, run);
    if (!(top > Math.max(sillIn, sillOut) - base + 1e-6)) return;
    let R = 0, gap = 0, head = base + top;
    if (rise > 0) {
      const profile = room.archCells.get(c[1] * w + c[0])?.profile;
      if (!profile) return;
      const Rarc = ((k * u / 2) ** 2 + rise * rise) / (2 * rise), cx = k * u / 2, cy = top - Rarc;
      R = Infinity;
      for (let j = 0; j + 1 < profile.length; j++) { // distance from the centre to each segment
        const [x0, y0] = profile[j], [x1, y1] = profile[j + 1], dx = x1 - x0, dy = y1 - y0, t = Math.max(0, Math.min(1, ((cx - x0) * dx + (cy - y0) * dy) / (dx * dx + dy * dy)));
        R = Math.min(R, Math.hypot(x0 + dx * t - cx, y0 + dy * t - cy));
      }
      head = base + cy + R; gap = Rarc - R;
    }
    add(bx.axis, bx.inner, bx.outer, bx.a0, bx.a1, base, head, { sillIn, sillOut, R, gap, kind: rise > 0 ? 'arch' : kind });
  };
  for (const dw of room.doorways) tunnel(dw.cell, dw.side, Math.round(dw.width / u), dw.height, dw.archRise, 'doorway');
  for (const p of room.ports) { // walked from the wall row outwards (DIR of the opposite side points out of the plan)
    const alongX = p.wall === 'N' || p.wall === 'S', row = p.wall === 'N' || p.wall === 'W' ? 0 : (alongX ? d : w) - 1;
    tunnel(alongX ? [p.from, row] : [row, p.from], { N: 'S', S: 'N', W: 'E', E: 'W' }[p.wall], p.to - p.from, p.height, 0, 'port');
  }
  return out.length <= MAX_SUN_WALLS ? out : [];
}

// The boxes [min, max] in which the room's casters stop casting for the sun: each opening's wall from half way into one post to half way into
// the other, up to the ceiling. Inside r0..r1 of its opening, so the shader answers for every ray that could have met a dropped caster.
export function sunCutBoxes(room, walls) {
  const h = room.unit / 2, T = sunTol(room);
  return walls.map((o) => {
    const c0 = Math.min(o.inner, o.outer) - T, c1 = Math.max(o.inner, o.outer) + T, a0 = o.a0 - h, a1 = o.a1 + h, x = o.axis === 'x';
    return [[x ? c0 : a0, -1e30, x ? a0 : c0], [x ? c1 : a1, room.ceiling + T, x ? a1 : c1]];
  });
}

// signed distance (m, > 0 inside) of the point (qa along, qy up) to an opening's mouth: the rectangle, or under an arch the rectangle up to the
// spring line and the circle of radius R through the crown (the head is that circle; the profile's segments stay within 5 mm of it)
export function sunMouthDist(o, qa, qy, sill = o.sill) {
  const side = Math.min(qa - o.a0, o.a1 - qa, qy - sill);
  if (!(o.R > 0)) return Math.min(side, o.head - qy);
  const cx = (o.a0 + o.a1) / 2, cy = o.head - o.R, half = (o.a1 - o.a0) / 2, spring = cy + Math.sqrt(Math.max(o.R * o.R - half * half, 0));
  return Math.min(side, Math.max(spring - qy, o.R - Math.hypot(qa - cx, qy - cy)));
}

// The wall test on the CPU, without the soft edge: do the walls' openings let the sun through to p? A ray that crosses a slab's first face
// (on its way to the sun) inside r0..r1 below the ceiling gets through only by both mouths; one from inside a tunnel by the mouth it heads for.
export function sunWallAt(room, walls, p, dir) {
  const n = Math.hypot(...dir), l = dir.map((v) => -v / n);
  const T = sunTol(room);
  return walls.every((o) => {
    const i = o.axis === 'x' ? 0 : 2, a = o.axis === 'x' ? 2 : 0, s = Math.sign(o.outer - o.inner), li = l[i];
    const at = (c) => { const t = (c - p[i]) / li; return [p[a] + l[a] * t, p[1] + l[1] * t, t]; };
    const mouthAt = (c, closed) => { const [qa, qy] = at(c); return !closed && sunMouthDist(o, qa, qy, c === o.inner ? o.sillIn : o.sillOut) > 0; };
    const leaves = (c, closed) => !closed && (Math.abs(at(c)[2]) <= T || mouthAt(c, false)); // a point the ray leaves the face from is out already
    const fwd = s * li >= 1e-6, back = -s * li >= 1e-6; // heading from inner to outer, or the other way; neither: almost parallel, never leaves
    // inside the tunnel: an arch's mesh lies up to gap outside the circle counted (the profile's segments are outside it)
    const own = s * (p[i] - o.inner) >= -T && s * (o.outer - p[i]) >= -T && sunMouthDist(o, p[a], p[1]) >= -T - o.gap;
    if (own) return fwd ? leaves(o.outer, o.closed) : back && leaves(o.inner, false);
    if (!fwd && !back) return true;
    const q = at(fwd ? o.inner : o.outer);
    if (!(q[2] >= -T / 10 && q[0] > o.r0 && q[0] < o.r1 && q[1] < room.ceiling)) return true;
    return mouthAt(o.inner, false) && mouthAt(o.outer, o.closed);
  });
}

// The arrays are as long as this room needs (a fixed 32 would cost every phone's fragment uniforms); the counts are in the program's cache key.
const glsl = (nr, nw, nb) => `
${nr ? `uniform vec4 uSunRect[${nr}];
uniform float uSunTop[${nr}];` : ''}
${nw ? `uniform vec4 uWallA[${nw}]; // inner, outer, a0, a1
uniform vec4 uWallB[${nw}]; // inner mouth's sill, head, outer mouth's sill, R (an arch's radius; 0: a flat head)
uniform vec4 uWallK[${nw}]; // across z, closed
uniform float uWallM; // r0 = a0 - uWallM, r1 = a1 + uWallM` : ''}
${nb ? `uniform vec3 uBoxMin[${nb}], uBoxMax[${nb}];` : ''}
uniform vec3 uSunDir;
uniform float uSunCeil;
uniform float uSunTol; // sunTol
uniform vec2 uSunPlan;
varying vec3 vSWorld;
// how much of this pixel's ray footprint at q falls inside rectangle r: the signed distance to its nearest edge over one pixel
float sunCover(vec2 q, vec4 r) {
  float d = min(min(q.x - r.x, r.z - q.x), min(q.y - r.y, r.w - q.y));
  return clamp(0.5 + d / max(fwidth(d), 1e-6), 0.0, 1.0);
}
// the sun is at least MIN_SUN_UP high whenever the ceiling part is on (state.set leaves it out otherwise)
float sunOpen(vec3 p) {
  float m = 1.0;
${nr ? `  vec3 l = -uSunDir;
  vec2 qc = p.xz + l.xz * max((uSunCeil - p.y) / l.y, 0.0);
  float dOut = max(max(-qc.x, -qc.y), max(qc.x - uSunPlan.x, qc.y - uSunPlan.y)); // > 0: the ray leaves over no plan (out of a window)
  m = clamp(0.5 + dOut / max(fwidth(dOut), 1e-6), 0.0, 1.0);
  float up = step(uSunCeil - uSunTol, p.y); // a light well's wall lies on its opening's edge: for its own well only the well top counts
  for (int i = 0; i < ${nr}; i++) {
    vec4 r = uSunRect[i];
    float own = up * step(-uSunTol, min(min(p.x - r.x, r.z - p.x), min(p.z - r.y, r.w - p.z)));
    vec2 qt = p.xz + l.xz * max((uSunTop[i] - p.y) / l.y, 0.0);
    m = max(m, min(max(sunCover(qc, r), own), sunCover(qt, r)));
  }` : ''}
  return m;
}
// the openings through walls (sunWalls): every term is computed for every pixel (fwidth needs it) and gated by mix
float sunMouth(vec2 q, vec4 A, vec4 B, float sill) { // signed distance to the mouth (sunMouthDist)
  float side = min(min(q.x - A.z, A.w - q.x), q.y - sill);
  float hw = 0.5 * (A.w - A.z), cy = B.y - B.w, spring = cy + sqrt(max(B.w * B.w - hw * hw, 0.0)); // hw: half the width ('half' is reserved)
  float arch = max(spring - q.y, B.w - length(q - vec2(0.5 * (A.z + A.w), cy)));
  return min(side, B.w > 0.0 ? arch : B.y - q.y);
}
float sunCoverD(float d) { return clamp(0.5 + d / max(fwidth(d), 1e-6), 0.0, 1.0); }
// the boxes (sunBoxes): d is how far the ray runs inside a box beyond uSunTol, negative when it misses; it changes smoothly across the edge of
// the shadow, so a pixel there gets the part of it in shadow. A point on a box's own lit face leaves at once (d about -uSunTol): lit.
float sunBox(vec3 p) {
  float m = 1.0;
${nb ? `  vec3 l = -uSunDir, inv = 1.0 / mix(l, vec3(1e-6), step(abs(l), vec3(1e-6)));
  for (int i = 0; i < ${nb}; i++) {
    vec3 t0 = (uBoxMin[i] - p) * inv, t1 = (uBoxMax[i] - p) * inv, a = min(t0, t1), b = max(t0, t1);
    float d = min(min(b.x, b.y), b.z) - max(max(max(a.x, a.y), a.z), uSunTol);
    m = min(m, 1.0 - sunCoverD(d));
  }` : ''}
  return m;
}
float sunWall(vec3 p) {
  float m = 1.0;
${nw ? `  vec3 l = -uSunDir;
  for (int i = 0; i < ${nw}; i++) {
    vec4 A = uWallA[i], B = uWallB[i], K = uWallK[i]; // K.x: 1 when the faces are planes of z; K.y: 1 when the outer face is closed (a niche); K.z: the tunnel's floor
    bool zw = K.x > 0.5;
    float pi = zw ? p.z : p.x, pa = zw ? p.x : p.z, li = zw ? l.z : l.x, la = zw ? l.x : l.z, s = sign(A.y - A.x);
    float lq = abs(li) < 1e-6 ? 1e-6 * s : li; // for the divisions only: an almost parallel ray goes neither way (fwd, back)
    float own = step(-uSunTol, min(s * (pi - A.x), s * (A.y - pi))) * step(-uSunTol - K.w, sunMouth(vec2(pa, p.y), A, B, K.z)); // K.w: an arch's mesh is up to that outside its circle
    float t0 = (A.x - pi) / lq, t1 = (A.y - pi) / lq;
    vec2 q0 = vec2(pa + la * t0, p.y + l.y * t0), q1 = vec2(pa + la * t1, p.y + l.y * t1);
    float c0 = sunCoverD(sunMouth(q0, A, B, B.x)), c1 = sunCoverD(sunMouth(q1, A, B, B.z)) * (1.0 - K.y);
    float fwd = step(1e-6, s * li), back = step(1e-6, -s * li);
    float te = mix(t1, t0, fwd); vec2 qe = mix(q1, q0, fwd); // the face the ray meets first
    float entered = (fwd + back) * step(-0.1 * uSunTol, te) * step(A.z - uWallM, qe.x) * step(qe.x, A.w + uWallM) * step(qe.y, uSunCeil);
    float fOwn = fwd * max(c1, step(abs(t1), uSunTol) * (1.0 - K.y)) + back * max(c0, step(abs(t0), uSunTol)); // from inside the tunnel: the mouth it heads for (leaving from that face: out already)
    float f = mix(min(c0, c1), fOwn, own);
    m = min(m, mix(1.0, f, max(own, entered)));
  }` : ''}
  return m;
}
`;

// Step 4 (user, 2026-12-13): the sun's shadows of square columns and of the parts of small props (blocks, grilles' slats), each an axis-aligned box
// [x0, y0, z0, x1, y1, z1]. Whole objects up to MAX_SUN_BOXES boxes; the rest keep casting into the shadow map. owners: the objects taken.
function boxesOf(room) {
  const boxes = [], owners = new Set();
  const take = (o, bs) => { if (boxes.length + bs.length > MAX_SUN_BOXES) return; boxes.push(...bs); owners.add(o); };
  for (const c of room.columns) if (c.shape === 'square') { const h = c.baseSize / 2; take(c, [[c.center[0] - h, c.baseY, c.center[1] - h, c.center[0] + h, columnTop(c), c.center[1] + h]]); }
  for (const p of room.props) take(p, p.parts.map((b) => [b.x0, b.y0, b.z0, b.x1, b.y1, b.z1]));
  return { boxes, owners };
}
export const sunBoxes = (room) => boxesOf(room).boxes;

// CPU copy of sunBox: true when the ray from p towards the sun (dir: the sun's direction of travel) runs through none of the boxes
export function sunBoxAt(room, boxes, p, dir) {
  const n = Math.hypot(...dir), l = dir.map((v) => -v / n), T = sunTol(room);
  return boxes.every((b) => {
    let tn = T, tf = Infinity;
    for (let k = 0; k < 3; k++) {
      const li = Math.abs(l[k]) < 1e-6 ? 1e-6 : l[k], t0 = (b[k] - p[k]) / li, t1 = (b[k + 3] - p[k]) / li;
      tn = Math.max(tn, Math.min(t0, t1)); tf = Math.min(tf, Math.max(t0, t1));
    }
    return !(tf - tn > 0);
  });
}

export function createSunMask() {
  const uniforms = {
    uSunRect: { value: [] }, uSunTop: { value: [] }, uBoxMin: { value: [] }, uBoxMax: { value: [] }, uWallA: { value: [] }, uWallB: { value: [] }, uWallK: { value: [] }, uWallM: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, -1, 0) }, uSunCeil: { value: 0 }, uSunTol: { value: 1e-3 }, uSunPlan: { value: new THREE.Vector2() },
  };
  // the stretches of outer wall that do not cast for the sun (sunCutBoxes); the depth programs are built for their number
  const cutMin = { value: [] }, cutMax = { value: [] }, roomCut = { value: 1e30 };
  const pass = { value: 0 }; // 1 while the sun's shadow map is drawn
  const state = {
    uniforms, on: false, ceilingOn: false, walls: [], boxes: [], owners: new Set(), key: '',
    // In the sun's shadow pass obj stops casting above the ceiling (when the ceiling openings are exact) and inside the outer-wall stretches;
    // whole: not at all (the lid). Returns its depth material, to dispose.
    // own (from owned(), for meshes whose vertices are the surfaces' own, in the same order, like the shell): the vertices of the boxes' objects,
    // which then do not cast for the sun either; it is decided on the surfaces as built, never on moved positions (the shell is pushed inwards).
    castFor(obj, sunCamera, whole = false, own = null) {
      const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), n = whole ? 0 : cutMin.value.length, nb = own ? 1 : 0;
      if (own) obj.geometry.setAttribute('aSunOwn', new THREE.Float32BufferAttribute(own, 1));
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, { uSunPass: pass, uSunCut: whole ? { value: -1e30 } : roomCut }, n ? { uCutMin: cutMin, uCutMax: cutMax } : {});
        sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vSW;${nb ? '\nattribute float aSunOwn;\nvarying float vSOwn;' : ''}`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>\nvSW = (modelMatrix * vec4(transformed, 1.0)).xyz;${nb ? '\nvSOwn = aSunOwn;' : ''}`);
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vSW; uniform float uSunPass, uSunCut;${n ? ` uniform vec3 uCutMin[${n}], uCutMax[${n}];` : ''}${nb ? ' varying float vSOwn;' : ''}
bool sunCut(vec3 p) {
  if (p.y > uSunCut) return true;${nb ? `
  if (vSOwn > 0.5) return true;` : ''}${n ? `
  for (int i = 0; i < ${n}; i++) if (all(greaterThanEqual(p, uCutMin[i])) && all(lessThanEqual(p, uCutMax[i]))) return true;` : ''}
  return false;
}`).replace('void main() {', 'void main() {\n  if (uSunPass > 0.5 && sunCut(vSW)) discard;');
      };
      m.customProgramCacheKey = () => `sun-cut:${n}:${nb}`;
      obj.customDepthMaterial = m;
      // called before each shadow draw of obj, with that pass's camera; the uniform is uploaded on the draw that follows (a new camera refreshes it)
      obj.onBeforeShadow = (renderer, object, camera, shadowCamera) => { pass.value = shadowCamera === sunCamera() ? 1 : 0; };
      return m;
    },
    // The ceiling part is on with a sun at least MIN_SUN_UP high and ceiling openings that fit; the wall part with a sun above the horizon and
    // outer-wall openings that fit; both only when the preset asks. on: either part. Returns the rectangles (or null).
    set(room, want) {
      const src = room.sources.find((s) => s.type === 'sun'), up = src ? -src.dir[1] / Math.hypot(...src.dir) : 0;
      const rects = want && up >= MIN_SUN_UP && room.ceilingOpeningCells.size ? sunOpenings(room) : null;
      const walls = want && up > 1e-3 ? sunWalls(room) : [], { boxes, owners } = want && up > 1e-3 ? boxesOf(room) : { boxes: [], owners: new Set() };
      Object.assign(state, { on: !!rects || walls.length > 0 || boxes.length > 0, ceilingOn: !!rects, walls, boxes, owners, key: `${rects?.length ?? 0}:${walls.length}:${boxes.length}` });
      uniforms.uBoxMin.value = boxes.map((b) => new THREE.Vector3(b[0], b[1], b[2])); uniforms.uBoxMax.value = boxes.map((b) => new THREE.Vector3(b[3], b[4], b[5]));
      roomCut.value = rects ? room.ceiling - sunTol(room) : 1e30;
      uniforms.uSunRect.value = (rects ?? []).map((r) => new THREE.Vector4(r[0], r[1], r[2], r[3]));
      uniforms.uSunTop.value = (rects ?? []).map((r) => r[4]);
      uniforms.uWallA.value = walls.map((o) => new THREE.Vector4(o.inner, o.outer, o.a0, o.a1));
      uniforms.uWallB.value = walls.map((o) => new THREE.Vector4(o.sillIn, o.head, o.sillOut, o.R));
      uniforms.uWallK.value = walls.map((o) => new THREE.Vector4(o.axis === 'z' ? 1 : 0, o.closed ? 1 : 0, o.sill, o.gap));
      uniforms.uWallM.value = walls.length ? walls[0].a0 - walls[0].r0 : 0;
      const cuts = sunCutBoxes(room, walls);
      cutMin.value = cuts.map(([a]) => new THREE.Vector3(...a)); cutMax.value = cuts.map(([, b]) => new THREE.Vector3(...b));
      if (!state.on) return null;
      uniforms.uSunDir.value.set(...src.dir).normalize();
      uniforms.uSunCeil.value = room.ceiling;
      uniforms.uSunTol.value = sunTol(room);
      uniforms.uSunPlan.value.set(room.w * room.unit, room.d * room.unit);
      return rects;
    },
    // surf: the surfaces as built (buildSurfaces, its part and marks). 1 for each vertex of an object whose boxes are in the mask (square
    // columns, props), else 0; null when there are none. By the object each vertex was built for, never by where it is.
    owned(surf) {
      if (!state.boxes.length) return null;
      return Float32Array.from(surf.part, (k) => (k >= 0 && state.owners.has(surf.marks[k][1]) ? 1 : 0));
    },
    // scales the directional (sun) light by the mask. Runs after caustics.patch: it opens lights_fragment_begin itself when nothing has yet.
    patch(sh, lightsChunk) {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSWorld;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      let fs = sh.fragmentShader.replace('#include <lights_fragment_begin>', lightsChunk);
      const at = fs.indexOf('NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'), call = at < 0 ? -1 : fs.indexOf('RE_Direct( directLight', at);
      if (call < 0) throw new Error('sun mask: the directional light loop of lights_fragment_begin was not found');
      fs = `${fs.slice(0, call)}directLight.color *= sunOpen(vSWorld) * sunWall(vSWorld) * sunBox(vSWorld);\n\t\t${fs.slice(call)}`;
      sh.fragmentShader = fs.replace('#include <common>', `#include <common>\n${glsl(state.uniforms.uSunRect.value.length, state.walls.length, state.boxes.length)}`);
    },
  };
  return state;
}
