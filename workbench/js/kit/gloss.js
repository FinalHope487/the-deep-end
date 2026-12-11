// Item 36: gloss on tiled surfaces. A glazed tile reflects the bright openings of the room (wall openings, window rows to the
// outside, skylights) as blurred rectangles; nothing else of the room is mirrored. glossRects is pure; glossPatch edits the shader.
// No occlusion: a column between a tile and a window does not block the window's reflection.

import { unit, tangents } from './lamp-math.js';

export const GLOSS_MAX = 16, GLOSS_LOW = 4;

// The bright rectangles: { c, a, b, n, L, area }. c centre, a and b half-axis vectors (m), n the normal into the room, L radiance
// (linear sky colour x skyStrength: the horizon for a wall opening, the top for a skylight). A derived window-row opening is already
// in room.sources, so a window counts once; niches are not sources and give nothing. A wall opening is placed on the inner face of
// the wall it cuts (the first walkable cell along its normal), where the bright hole is seen. A declared opening becomes the runs of whole
// "=" cells that room.openings gives it (a declaration may span a solid post, overlap another or own no cell); a derived window opening
// has no "=" cells and stays whole. The largest `max` by area are kept.
export function glossRects(room, light, lin, max = GLOSS_MAX, lamps = []) {
  const panels = light.lampGloss ? lamps.filter((l) => l.type === 'rect' && l.glow > 0) : []; // item 25: the glowing panels, lighting or not
  if (!(light.skyStrength > 0) && !panels.length) return [];
  const u = room.unit, W = room.w * u, D = room.d * u, k = light.skyStrength;
  const hor = lin(light.skyHorizon).map((c) => c * k), top = lin(light.skyTop).map((c) => c * k);
  const IN = { N: [0, 0, 1], S: [0, 0, -1], W: [1, 0, 0], E: [-1, 0, 0] };
  const list = [];
  const runs = (s) => { // [from, to] in cells: a derived opening whole; a declared one as the runs of "=" cells the parser gave it
    if (s.derived) return [[s.from, s.to]];
    const alongX = s.wall === 'N' || s.wall === 'S', len = alongX ? room.w : room.d;
    const outer = s.wall === 'N' ? 0 : s.wall === 'S' ? room.d - 1 : s.wall === 'W' ? 0 : room.w - 1, out = [];
    for (let k = 0; k < len; k++) { // the wall's own length, whatever from and to say
      if (room.openings.get(alongX ? outer * room.w + k : k * room.w + outer) !== s) continue;
      const last = out.at(-1);
      if (last && last[1] === k) last[1] = k + 1; else out.push([k, k + 1]);
    }
    return out; // a declaration that owns no cell gives nothing
  };
  for (const o of light.skyStrength > 0 ? room.sources : []) for (const [from, to] of o.type === 'opening' ? runs(o) : []) {
    const s = { ...o, from, to };
    const mid = ((s.from + s.to) / 2) * u, half = ((s.to - s.from) * u) / 2, y = (s.sill + s.head) / 2, hy = (s.head - s.sill) / 2;
    if (!(half > 0 && hy > 0)) continue;
    const alongX = s.wall === 'N' || s.wall === 'S', n = IN[s.wall];
    // march from the outside in, at the middle of the opening, to the first walkable cell
    const cells = alongX ? room.d : room.w, line = Math.min(Math.floor(mid / u), (alongX ? room.w : room.d) - 1);
    let depth = 0;
    for (let i = 0; i < cells; i++) {
      const j = s.wall === 'N' || s.wall === 'W' ? i : cells - 1 - i;
      if ((alongX ? room.plan[j]?.[line] : room.plan[line]?.[j]) === '.') break;
      depth = i + 1;
    }
    const inner = depth * u;
    const c = s.wall === 'N' ? [mid, y, inner] : s.wall === 'S' ? [mid, y, D - inner] : s.wall === 'W' ? [inner, y, mid] : [W - inner, y, mid];
    list.push({ c, a: alongX ? [half, 0, 0] : [0, 0, half], b: [0, hy, 0], n, L: hor, area: 4 * half * hy });
  }
  for (const o of light.skyStrength > 0 ? room.surfaceOpenings : []) {
    if (o.surface !== 'ceiling') continue;
    const hx = (o.bounds.x1 - o.bounds.x0) / 2, hz = (o.bounds.z1 - o.bounds.z0) / 2;
    list.push({ c: [o.bounds.x0 + hx, room.ceiling, o.bounds.z0 + hz], a: [hx, 0, 0], b: [0, 0, hz], n: [0, -1, 0], L: top, area: 4 * hx * hz });
  }
  for (const l of panels) { // the lamp colour is linear already; gain and "lights" do not change what the panel looks like
    const dir = unit(l.dir), [ta, tb] = tangents(dir);
    list.push({ c: l.pos, a: ta.map((v) => (v * l.size[0]) / 2), b: tb.map((v) => (v * l.size[1]) / 2), n: dir, L: l.colour.map((v) => v * l.glow), area: l.size[0] * l.size[1] });
  }
  return list.map((r, i) => [r, i]).sort((p, q) => q[0].area - p[0].area || p[1] - q[1]).slice(0, max).map(([r]) => r);
}

// The shader part. `rects` from glossRects (not empty); `stretch` false is the low-cost form (no grazing stretch).
// Needs patchGrout's tileM (format 2) and the per-vertex aGloss and aGlossRough.
export function glossPatch(sh, rects, stretch, THREE) {
  const N = rects.length;
  const arr = (key) => ({ value: rects.map((r) => new THREE.Vector3(...r[key])) });
  Object.assign(sh.uniforms, { glossC: arr('c'), glossA: arr('a'), glossB: arr('b'), glossN: arr('n'), glossL: arr('L') });
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGloss, aGlossRough; varying float vGloss, vGlossRough; varying vec3 vGlossW;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGloss = aGloss; vGlossRough = aGlossRough; vGlossW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
#define GLOSS_N ${N}
uniform vec3 glossC[GLOSS_N], glossA[GLOSS_N], glossB[GLOSS_N], glossN[GLOSS_N], glossL[GLOSS_N];
varying float vGloss, vGlossRough; varying vec3 vGlossW;
float glossBox(float x, float b) { b = max(b, 1e-5); return 1.0 - smoothstep(1.0 - b, 1.0 + b, abs(x)); } // equal edges are undefined`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
if (vGloss > 0.0) {
  vec3 gNor = inverseTransformDirection(normal, viewMatrix), gV = normalize(cameraPosition - vGlossW), gR = reflect(-gV, gNor), gSum = vec3(0.0);
  float gF = 0.04 + 0.96 * pow(1.0 - clamp(dot(gNor, gV), 0.0, 1.0), 5.0);
  for (int gi = 0; gi < GLOSS_N; gi++) {
    vec3 gn = glossN[gi], gc = glossC[gi];
    float rn = dot(gR, gn);
    if (dot(gn, vGlossW - gc) <= 0.0 || abs(rn) < 1e-3) continue;
    float gt = dot(gc - vGlossW, gn) / rn;
    if (gt <= 0.0) continue;
    vec3 gh = vGlossW + gR * gt - gc;
    float la = length(glossA[gi]), lb = length(glossB[gi]);
    vec3 ea = glossA[gi] / la, eb = glossB[gi] / lb;
    float gb = vGlossRough * gt, bu = gb, bv = gb;${stretch ? `
    vec3 rp = gR - gn * rn; float lp = length(rp);
    if (lp > 1e-4) {
      float s2 = 1.0 / (max(abs(rn), 0.2) * max(abs(rn), 0.2)), da = dot(rp, ea) / lp, db = dot(rp, eb) / lp;
      bu = gb * sqrt(max(s2 * da * da + 1.0 - da * da, 0.0)); bv = gb * sqrt(max(s2 * db * db + 1.0 - db * db, 0.0));
    }` : ''}
    gSum += glossL[gi] * glossBox(dot(gh, ea) / la, bu / la) * glossBox(dot(gh, eb) / lb, bv / lb);
  }
  reflectedLight.indirectSpecular += gSum * gF * vGloss * tileM;
}`);
}
