// Item 2, method 3: live lights only, no load-time gather. Pure functions (no three.js).
// The lamps, plus one fill light inside every opening (the light of the sky it shows), are lit per pixel without shadows, and one
// constant ambient value stands for all bounces: the room's total light spread over its surfaces. Nothing knows about walls
// between a light and a surface, except the sun's shadow map. Corner shade is in corner-shade.js.
import { createSurfaceTracer } from './surface-trace.js';
import { makeRoomExit } from './indirect.js';
import { lampIrradiance } from './lamp-math.js';
import { edgeCellOpenArea } from '../round-hole.js';

export const LIVE_RANGE = 12; // m, how far a fill light reaches

const skyColour = (light) => light.skyHorizon.map((c, k) => ((c + light.skyTop[k]) / 2) * light.skyStrength);

// one fill light per opening: a Lambertian aperture of area A and radiance L has intensity L x A along its normal.
// quality "low" merges neighbouring openings of one wall in pairs; the total strength stays.
export function fillLamps(room, light, quality = 'full') {
  if (!(light.skyStrength > 0)) return [];
  const u = room.unit, W = room.w * u, D = room.d * u, sky = skyColour(light), top = Math.max(...sky);
  if (!(top > 0)) return [];
  const colour = sky.map((c) => c / top);
  const IN = { N: [0, 0, 1], S: [0, 0, -1], W: [1, 0, 0], E: [-1, 0, 0] };
  let list = room.sources.filter((s) => s.type === 'opening').map((s) => {
    const mid = ((s.from + s.to) / 2) * u, y = (s.sill + s.head) / 2;
    const pos = s.wall === 'N' ? [mid, y, 0.05] : s.wall === 'S' ? [mid, y, D - 0.05] : s.wall === 'W' ? [0.05, y, mid] : [W - 0.05, y, mid];
    return { wall: s.wall, pos, dir: IN[s.wall], area: (s.to - s.from) * u * (s.head - s.sill) };
  });
  for (const k of room.ceilingOpeningCells.keys()) list.push({ wall: 'top', pos: [((k % room.w) + 0.5) * u, room.ceiling - 0.05, (Math.floor(k / room.w) + 0.5) * u], dir: [0, -1, 0], area: u * u });
  for (const k of room.ceilingEdgeCells?.keys() ?? []) list.push({ wall: 'top', pos: [((k % room.w) + 0.5) * u, room.ceiling - 0.05, (Math.floor(k / room.w) + 0.5) * u], dir: [0, -1, 0], area: edgeCellOpenArea(room, k) }); // K1: a round hole's edge cells open only part of the cell
  if (quality === 'low') {
    const merged = [];
    for (let i = 0; i < list.length; i += 2) {
      const a = list[i], b = list[i + 1];
      if (!b || b.wall !== a.wall) { merged.push(a); i -= 1; continue; }
      const area = a.area + b.area;
      merged.push({ wall: a.wall, dir: a.dir, area, pos: a.pos.map((p, k) => (p * a.area + b.pos[k] * b.area) / area) });
    }
    list = merged;
  }
  return list.map((o) => ({ pos: o.pos, dir: o.dir, colour, strength: top * o.area, range: LIVE_RANGE }));
}

// the one ambient value (radiance before albedo): flux x r / (pi x area x (1 - r x bounceGain)), where r is the mean albedo attenuated
// like methods 1 and 2 over one mean free path (4 x volume / area), so that the same light preset keys set its darkness
export function ambientOf(room, surf, light, samples) {
  const flux = [0, 0, 0];
  for (const s of samples) for (let k = 0; k < 3; k++) flux[k] += s.colour[k] * s.strength * Math.PI * (s.dir ? 1 : 4);
  // the sun entering through the openings: its irradiance x the opening's area seen from the sun
  const sun = room.sources.find((s) => s.type === 'sun');
  if (sun && light.sunStrength > 0) {
    const dir = sun.dir.map((v) => v / Math.hypot(...sun.dir)), u = room.unit;
    let area = Math.max(0, -dir[1]) * room.ceilingOpeningCells.size * u * u;
    for (const k of room.ceilingEdgeCells?.keys() ?? []) area += Math.max(0, -dir[1]) * edgeCellOpenArea(room, k);
    for (const o of room.sources) if (o.type === 'opening') area += Math.max(0, { N: dir[2], S: -dir[2], W: dir[0], E: -dir[0] }[o.wall]) * (o.to - o.from) * u * (o.head - o.sill);
    for (let k = 0; k < 3; k++) flux[k] += light.sunColor[k] * light.sunStrength * area;
  }
  const { pos, idx, col } = surf;
  let area = 0;
  const albedo = [0, 0, 0];
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]].map((i) => i * 3);
    const e = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]), f = [0, 1, 2].map((k) => pos[c + k] - pos[a + k]);
    const s = Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) / 2;
    area += s;
    for (let k = 0; k < 3; k++) albedo[k] += s * col[a + k];
  }
  const volume = room.w * room.d * room.unit * room.unit * room.ceiling;
  const att = light.bounceFalloff > 0 ? Math.pow(2, -(4 * volume) / area / light.bounceFalloff) : 1;
  return flux.map((v, k) => { const r = (att * albedo[k]) / area; return (v * r) / (Math.PI * area * (1 - Math.min(0.9, r * light.bounceGain))); });
}

// the water's local light per vertex: the ambient value plus the lights' direct light, unblocked; alpha = the sun reaches it
export function liveWater(room, solid, surf, light, samples, ambient) {
  const tracer = createSurfaceTracer(surf), exitOf = makeRoomExit(room);
  const sunSrc = room.sources.find((s) => s.type === 'sun');
  const L = sunSrc ? (() => { const l = Math.hypot(...sunSrc.dir); return sunSrc.dir.map((v) => -v / l); })() : null;
  return (plan) => {
    const n = plan.pos.length / 3, out = new Float32Array(n * 4);
    for (let j = 0; j < n; j++) {
      const p = [plan.pos[j * 3], plan.pos[j * 3 + 1] + 1e-3, plan.pos[j * 3 + 2]], e = lampIrradiance(p, [0, 1, 0], samples);
      for (let k = 0; k < 3; k++) out[j * 4 + k] = e[k] / Math.PI + ambient[k] + light.ambientFloor;
      if (L && !solid(...p)) { const ex = exitOf(p, L); out[j * 4 + 3] = ex.sky && tracer.trace(p, L, ex.t) === null ? 1 : 0; }
    }
    return out;
  };
}
