// Exact sun through ceiling openings (user, 2026-12-13: sun patches with straight edges; design docs/handoff/exact-sun-patches-2026-12-13.md).
// The ceiling, the light wells' walls and the sun's lid no longer cast into the sun's shadow map (its texels made the patch edges stairs): the sun's
// depth material drops them in the sun's shadow pass only (castFor); the lamps' passes still draw everything. Instead the
// tile shader follows each point's ray to the sun up to the ceiling plane and to each opening's top, and lets the sun through only inside an opening.
// That is exactly what the lid did: a ray that meets the ceiling plane over the plan and outside every opening is blocked; one that meets it
// outside the plan (out of a window) is not. Walls, columns and the rest still cast as before. First step: ceiling openings only, not windows.
import * as THREE from 'three';

export const MAX_SUN_RECTS = 32;
// below this height of the sun (|dir.y| of the normalised direction) the mask is not used and the lid casts as before
export const MIN_SUN_UP = 0.05;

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
  const [cx, cz] = hit(room.ceiling), up = p[1] >= room.ceiling - 1e-3;
  if (cx < 0 || cz < 0 || cx > room.w * room.unit || cz > room.d * room.unit) return true;
  const inside = ([x, z], r) => x > r[0] && x < r[2] && z > r[1] && z < r[3];
  const own = (r) => up && p[0] >= r[0] - 1e-3 && p[0] <= r[2] + 1e-3 && p[2] >= r[1] - 1e-3 && p[2] <= r[3] + 1e-3;
  return rects.some((r) => (own(r) || inside([cx, cz], r)) && inside(hit(r[4]), r));
}

const GLSL = `
uniform vec4 uSunRect[${MAX_SUN_RECTS}];
uniform float uSunTop[${MAX_SUN_RECTS}];
uniform int uSunCount;
uniform vec3 uSunDir;
uniform float uSunCeil;
uniform vec2 uSunPlan;
varying vec3 vSWorld;
// how much of this pixel's ray footprint at q falls inside rectangle r: the signed distance to its nearest edge over one pixel
float sunCover(vec2 q, vec4 r) {
  float d = min(min(q.x - r.x, r.z - q.x), min(q.y - r.y, r.w - q.y));
  return clamp(0.5 + d / max(fwidth(d), 1e-6), 0.0, 1.0);
}
// the sun is at least MIN_SUN_UP high whenever this runs (state.set turns the mask off otherwise)
float sunOpen(vec3 p) {
  vec3 l = -uSunDir;
  vec2 qc = p.xz + l.xz * max((uSunCeil - p.y) / l.y, 0.0);
  float dOut = max(max(-qc.x, -qc.y), max(qc.x - uSunPlan.x, qc.y - uSunPlan.y)); // > 0: the ray leaves over no plan (out of a window)
  float m = clamp(0.5 + dOut / max(fwidth(dOut), 1e-6), 0.0, 1.0);
  float up = step(uSunCeil - 1e-3, p.y); // a light well's wall lies on its opening's edge: for its own well only the well top counts
  for (int i = 0; i < ${MAX_SUN_RECTS}; i++) {
    if (i >= uSunCount) break;
    vec4 r = uSunRect[i];
    float own = up * step(-1e-3, min(min(p.x - r.x, r.z - p.x), min(p.z - r.y, r.w - p.z)));
    vec2 qt = p.xz + l.xz * max((uSunTop[i] - p.y) / l.y, 0.0);
    m = max(m, min(max(sunCover(qc, r), own), sunCover(qt, r)));
  }
  return m;
}
`;

export function createSunMask() {
  const uniforms = {
    uSunRect: { value: Array.from({ length: MAX_SUN_RECTS }, () => new THREE.Vector4()) },
    uSunTop: { value: new Array(MAX_SUN_RECTS).fill(0) },
    uSunCount: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, -1, 0) }, uSunCeil: { value: 0 }, uSunPlan: { value: new THREE.Vector2() },
  };
  const pass = { value: 0 }; // 1 while the sun's shadow map is drawn
  const state = {
    uniforms, on: false,
    // obj stops casting at or above height `cut` (-Infinity: not at all) in the sun's shadow pass; returns its depth material, to dispose
    castFor(obj, cut, sunCamera) {
      const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uSunPass = pass;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vSY;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSY = (modelMatrix * vec4(transformed, 1.0)).y;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vSY; uniform float uSunPass;')
          .replace('void main() {', `void main() {\n  if (uSunPass > 0.5 && vSY > ${Number.isFinite(cut) ? cut.toFixed(6) : '-1e30'}) discard;`);
      };
      m.customProgramCacheKey = () => `sun-cut:${cut}`;
      obj.customDepthMaterial = m;
      // called before each shadow draw of obj, with that pass's camera; the uniform is uploaded on the draw that follows (a new camera refreshes it)
      obj.onBeforeShadow = (renderer, object, camera, shadowCamera) => { pass.value = shadowCamera === sunCamera() ? 1 : 0; };
      return m;
    },
    // on only with a sun at least MIN_SUN_UP high, ceiling openings that fit, and the preset asking for it; returns the rectangles (or null)
    set(room, want) {
      const src = room.sources.find((s) => s.type === 'sun'), up = src ? -src.dir[1] / Math.hypot(...src.dir) : 0;
      const rects = want && up >= MIN_SUN_UP && room.ceilingOpeningCells.size ? sunOpenings(room) : null;
      state.on = !!rects;
      if (!rects) return null;
      rects.forEach((r, i) => { uniforms.uSunRect.value[i].set(r[0], r[1], r[2], r[3]); uniforms.uSunTop.value[i] = r[4]; });
      uniforms.uSunCount.value = rects.length;
      uniforms.uSunDir.value.set(...src.dir).normalize();
      uniforms.uSunCeil.value = room.ceiling;
      uniforms.uSunPlan.value.set(room.w * room.unit, room.d * room.unit);
      return rects;
    },
    // scales the directional (sun) light by the mask. Runs after caustics.patch: it opens lights_fragment_begin itself when nothing has yet.
    patch(sh, lightsChunk) {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSWorld;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      let fs = sh.fragmentShader.replace('#include <lights_fragment_begin>', lightsChunk);
      const at = fs.indexOf('NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'), call = at < 0 ? -1 : fs.indexOf('RE_Direct( directLight', at);
      if (call < 0) throw new Error('sun mask: the directional light loop of lights_fragment_begin was not found');
      fs = `${fs.slice(0, call)}directLight.color *= sunOpen(vSWorld);\n\t\t${fs.slice(call)}`;
      sh.fragmentShader = fs.replace('#include <common>', `#include <common>\n${GLSL}`);
    },
  };
  return state;
}
