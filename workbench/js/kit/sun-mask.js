// Exact sun through ceiling openings (user, 2026-12-13: sun patches with straight edges; design docs/handoff/exact-sun-patches-2026-12-13.md).
// The ceiling, the light wells' walls and the sun's lid no longer cast into the sun's shadow map (its texels made the patch edges stairs): the sun's
// depth material drops them in the sun's shadow pass only (castFor); the lamps' passes still draw everything. Instead the
// tile shader follows each point's ray to the sun up to the ceiling plane and to each opening's top, and lets the sun through only inside an opening.
// That is exactly what the lid did: a ray that meets the ceiling plane over the plan and outside every opening is blocked; one that meets it
// outside the plan (out of a window) is not.
// Second step: the openings in the outer wall that the sun comes in by (a through windowRow that reaches the outside, an "opening" of "=" cells).
// Each is a box-shaped tunnel through the wall. Around it, the wall from one post to the other (half a cell into each post) no longer casts for the
// sun; the shader decides instead: a ray that crosses the wall's inner face up to a cell beyond the mouth (inside the posts) and below the ceiling
// gets through only if it also leaves by the outer mouth (the tunnel is a box, so both mouths decide). Interior walls, doorways, arches, niches,
// interior windows, columns and the rest still cast as before.
import * as THREE from 'three';

export const MAX_SUN_RECTS = 32;
export const MAX_SUN_WALLS = 32;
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
  if (groups.size > MAX_SUN_RECTS) return null;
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

// The outer-wall openings the sun comes in by, in metres. axis: the axis across the wall ('x' or 'z'); inner, outer: the wall's two faces on it;
// a0..a1 along the wall and sill..head: the mouth; r0..r1: the stretch of the inner face the shader answers for (to a little short of the far side
// of each post). An opening whose posts are not wall cells is left out: it keeps casting into the shadow map as before.
export function sunWalls(room) {
  const u = room.unit, w = room.w, d = room.d, E = Math.min(1e-3, u / 4), out = []; // E < u / 2: the cut boxes (sunCutBoxes) stay inside r0..r1
  const wall = (x, z) => x >= 0 && z >= 0 && x < w && z < d && room.plan[z][x] === '#';
  const add = (axis, inner, outer, a0, a1, sill, head) => out.push({ axis, inner, outer, a0, a1, sill, head, r0: a0 - u + E, r1: a1 + u - E });
  for (const a of room.windowApertures) {
    if (a.mode !== 'through' || !a.exterior) continue;
    const [ix, iz] = a.inward; // from the room into the wall; posts beside it are checked when the room is read
    if (ix !== 0) add('x', ix === 1 ? a.x0 : a.x1, ix === 1 ? a.x1 : a.x0, a.z0, a.z1, a.sill, a.head);
    else add('z', iz === 1 ? a.z0 : a.z1, iz === 1 ? a.z1 : a.z0, a.x0, a.x1, a.sill, a.head);
  }
  const groups = new Map();
  for (const [k, op] of room.openings) (groups.get(op) ?? groups.set(op, []).get(op)).push([k % w, Math.floor(k / w)]);
  for (const [op, cells] of groups) {
    const alongX = op.wall === 'N' || op.wall === 'S', as = cells.map(([x, z]) => (alongX ? x : z)), lo = Math.min(...as), hi = Math.max(...as);
    const row = alongX ? (op.wall === 'N' ? 0 : d - 1) : (op.wall === 'W' ? 0 : w - 1), step = op.wall === 'N' || op.wall === 'W' ? 1 : -1;
    const at = (a, r) => (alongX ? [a, r] : [r, a]);
    const ok = cells.length === hi - lo + 1 && cells.every(([x, z]) => (alongX ? z : x) === row) && wall(...at(lo - 1, row)) && wall(...at(hi + 1, row))
      && cells.every(([x, z]) => { const [fx, fz] = alongX ? [x, z + step] : [x + step, z]; return fx >= 0 && fz >= 0 && fx < w && fz < d && room.plan[fz][fx] === '.'; });
    if (!ok || !(op.head <= room.ceiling + 1e-6)) continue;
    const inner = (step === 1 ? row + 1 : row) * u, outer = (step === 1 ? row : row + 1) * u;
    add(alongX ? 'z' : 'x', inner, outer, lo * u, (hi + 1) * u, op.sill, op.head);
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

// The wall test on the CPU, without the soft edge: does the outer wall let the sun through to p? (Other casters are not looked at.)
export function sunWallAt(room, walls, p, dir) {
  const n = Math.hypot(...dir), l = dir.map((v) => -v / n);
  const T = sunTol(room);
  return walls.every((o) => {
    const i = o.axis === 'x' ? 0 : 2, a = o.axis === 'x' ? 2 : 0, s = Math.sign(o.outer - o.inner), li = l[i];
    const own = s * (p[i] - o.inner) >= -T && s * (o.outer - p[i]) >= -T && p[a] >= o.a0 - T && p[a] <= o.a1 + T && p[1] >= o.sill - T && p[1] <= o.head + T;
    const at = (c) => { const t = (c - p[i]) / li; return [p[a] + l[a] * t, p[1] + l[1] * t, t]; };
    const mouth = ([qa, qy]) => qa > o.a0 && qa < o.a1 && qy > o.sill && qy < o.head;
    if (own) return Math.abs(li) >= 1e-6 && mouth(at(s * li > 0 ? o.outer : o.inner)); // as the shader: an almost parallel ray never leaves
    if (!(s * li >= 1e-6)) return true;
    const q = at(o.inner);
    if (!(q[2] >= -T / 10 && q[0] > o.r0 && q[0] < o.r1 && q[1] < room.ceiling)) return true;
    return mouth(q) && mouth(at(o.outer));
  });
}

// The arrays are as long as this room needs (a fixed 32 would cost every phone's fragment uniforms); the counts are in the program's cache key.
const glsl = (nr, nw) => `
${nr ? `uniform vec4 uSunRect[${nr}];
uniform float uSunTop[${nr}];` : ''}
${nw ? `uniform vec4 uWallA[${nw}]; // inner, outer, a0, a1
uniform vec4 uWallB[${nw}]; // sill, head, 1 when the wall's faces are planes of z, unused
uniform float uWallM; // r0 = a0 - uWallM, r1 = a1 + uWallM` : ''}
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
// the outer-wall openings: every term is computed for every pixel (fwidth needs it) and gated by mix
float sunWall(vec3 p) {
  float m = 1.0;
${nw ? `  vec3 l = -uSunDir;
  for (int i = 0; i < ${nw}; i++) {
    vec4 A = uWallA[i], B = uWallB[i];
    bool zw = B.z > 0.5;
    float pi = zw ? p.z : p.x, pa = zw ? p.x : p.z, li = zw ? l.z : l.x, la = zw ? l.x : l.z, s = sign(A.y - A.x);
    float lq = abs(li) < 1e-6 ? 1e-6 * s : li; // for the divisions only: an almost parallel ray goes neither way (outward below)
    vec4 mouth = vec4(A.z, B.x, A.w, B.y);
    float own = step(-uSunTol, min(min(s * (pi - A.x), s * (A.y - pi)), min(min(pa - A.z, A.w - pa), min(p.y - B.x, B.y - p.y))));
    float ti = (A.x - pi) / lq, to = (A.y - pi) / lq;
    vec2 qi = vec2(pa + la * ti, p.y + l.y * ti), qo = vec2(pa + la * to, p.y + l.y * to);
    float cin = sunCover(qi, mouth), cout = sunCover(qo, mouth);
    float outward = step(1e-6, s * li);
    float entered = outward * step(-0.1 * uSunTol, ti) * step(A.z - uWallM, qi.x) * step(qi.x, A.w + uWallM) * step(qi.y, uSunCeil);
    float fOwn = mix(cin, cout, outward); // from inside the tunnel the ray leaves by the outer mouth, or by the inner one into the room
    float f = mix(min(cin, cout), fOwn, own);
    m = min(m, mix(1.0, f, max(own, entered)));
  }` : ''}
  return m;
}
`;

export function createSunMask() {
  const uniforms = {
    uSunRect: { value: [] }, uSunTop: { value: [] }, uWallA: { value: [] }, uWallB: { value: [] }, uWallM: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, -1, 0) }, uSunCeil: { value: 0 }, uSunTol: { value: 1e-3 }, uSunPlan: { value: new THREE.Vector2() },
  };
  // the stretches of outer wall that do not cast for the sun (sunCutBoxes); the depth programs are built for their number
  const cutMin = { value: [] }, cutMax = { value: [] }, roomCut = { value: 1e30 };
  const pass = { value: 0 }; // 1 while the sun's shadow map is drawn
  const state = {
    uniforms, on: false, ceilingOn: false, walls: [], key: '',
    // In the sun's shadow pass obj stops casting above the ceiling (when the ceiling openings are exact) and inside the outer-wall stretches;
    // whole: not at all (the lid). Returns its depth material, to dispose.
    castFor(obj, sunCamera, whole = false) {
      const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), n = whole ? 0 : cutMin.value.length;
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, { uSunPass: pass, uSunCut: whole ? { value: -1e30 } : roomCut }, n ? { uCutMin: cutMin, uCutMax: cutMax } : {});
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vSW; uniform float uSunPass, uSunCut;${n ? ` uniform vec3 uCutMin[${n}], uCutMax[${n}];` : ''}
bool sunCut(vec3 p) {
  if (p.y > uSunCut) return true;${n ? `
  for (int i = 0; i < ${n}; i++) if (all(greaterThanEqual(p, uCutMin[i])) && all(lessThanEqual(p, uCutMax[i]))) return true;` : ''}
  return false;
}`).replace('void main() {', 'void main() {\n  if (uSunPass > 0.5 && sunCut(vSW)) discard;');
      };
      m.customProgramCacheKey = () => `sun-cut:${n}`;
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
      const walls = want && up > 1e-3 ? sunWalls(room) : [];
      Object.assign(state, { on: !!rects || walls.length > 0, ceilingOn: !!rects, walls, key: `${rects?.length ?? 0}:${walls.length}` });
      roomCut.value = rects ? room.ceiling - sunTol(room) : 1e30;
      uniforms.uSunRect.value = (rects ?? []).map((r) => new THREE.Vector4(r[0], r[1], r[2], r[3]));
      uniforms.uSunTop.value = (rects ?? []).map((r) => r[4]);
      uniforms.uWallA.value = walls.map((o) => new THREE.Vector4(o.inner, o.outer, o.a0, o.a1));
      uniforms.uWallB.value = walls.map((o) => new THREE.Vector4(o.sill, o.head, o.axis === 'z' ? 1 : 0, 0));
      uniforms.uWallM.value = walls.length ? walls[0].a0 - walls[0].r0 : 0;
      const boxes = sunCutBoxes(room, walls);
      cutMin.value = boxes.map(([a]) => new THREE.Vector3(...a)); cutMax.value = boxes.map(([, b]) => new THREE.Vector3(...b));
      if (!state.on) return null;
      uniforms.uSunDir.value.set(...src.dir).normalize();
      uniforms.uSunCeil.value = room.ceiling;
      uniforms.uSunTol.value = sunTol(room);
      uniforms.uSunPlan.value.set(room.w * room.unit, room.d * room.unit);
      return rects;
    },
    // scales the directional (sun) light by the mask. Runs after caustics.patch: it opens lights_fragment_begin itself when nothing has yet.
    patch(sh, lightsChunk) {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSWorld;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      let fs = sh.fragmentShader.replace('#include <lights_fragment_begin>', lightsChunk);
      const at = fs.indexOf('NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'), call = at < 0 ? -1 : fs.indexOf('RE_Direct( directLight', at);
      if (call < 0) throw new Error('sun mask: the directional light loop of lights_fragment_begin was not found');
      fs = `${fs.slice(0, call)}directLight.color *= sunOpen(vSWorld) * sunWall(vSWorld);\n\t\t${fs.slice(call)}`;
      sh.fragmentShader = fs.replace('#include <common>', `#include <common>\n${glsl(state.uniforms.uSunRect.value.length, state.walls.length)}`);
    },
  };
  return state;
}
