// Item 2 (light test): local lamps declared by a sheet ("lamps"), shared by the three light methods. A lamp is
// { type: "point", pos, colour, strength, range, size? } or { type: "rect", pos, dir, size: [w, h], colour, strength, range }; colour is linear.
// A rect lamp is approximated by 2 x 2 one-sided samples (one at its centre in the low form), each with a share of the strength.
// Method 1 gives the strongest lamps a live shadow, splitLamps below. Pure functions (also run by feel-check); the three.js objects are in lamps.js.

export const MAX_LAMPS = 16;
export const CONE = (85 * Math.PI) / 180;
const CONE_COS = Math.cos(CONE);

export function checkLamps(lamps) {
  const fail = (m) => { throw new Error(`sheet: "lamps" ${m}`); };
  if (!Array.isArray(lamps) || lamps.length < 1 || lamps.length > MAX_LAMPS) fail(`must be a list of 1 to ${MAX_LAMPS} lamps`);
  lamps.forEach((l, i) => { const bad = lampProblem(l); if (bad) fail(`[${i}]${bad}`); });
  return lamps;
}

const vec = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
// the checks of one lamp, shared by the sheet list and the room object (item 25): what is wrong, or null
export function lampProblem(l) {
  if (l?.type !== 'point' && l?.type !== 'rect') return '.type must be "point" or "rect"';
  if (!vec(l.pos, 3)) return '.pos must be [x, y, z]';
  if (!(vec(l.colour, 3) && l.colour.every((c) => c >= 0 && c <= 1))) return '.colour must be three numbers from 0 to 1';
  if (!(l.strength > 0 && l.strength <= 1000)) return '.strength must be above 0, at most 1000';
  if (!(l.range > 0 && l.range <= 100)) return '.range must be above 0, at most 100 m';
  if (l.type === 'rect' && !(vec(l.dir, 3) && Math.hypot(...l.dir) > 1e-6 && vec(l.size, 2) && l.size.every((s) => s > 0 && s <= 20))) return ': a rect lamp needs "dir" [x, y, z] and "size" [w, h]';
  return null;
}

// item 25: the room object "lamp". The lamp it stands for (a point without a size is 0.1 m across), and its own rules.
export const roomLamp = ({ kind, dir, size, ...rest }) => ({ ...rest, type: kind, size: size ?? [0.1], ...(dir ? { dir } : null) });
export function roomLampProblem(v) {
  if (!(v.glow >= 0 && v.glow <= 20)) return 'field "glow" must be 0 to 20';
  if (v.kind === 'rect' && !(v.dir && v.size?.length === 2)) return 'a rect lamp needs "dir" [x, y, z] and "size" [w, h]';
  if (v.kind === 'point' && v.dir) return 'a point lamp has no "dir"';
  if (v.kind === 'point' && v.size && v.size.length !== 1) return 'a point lamp has "size" [diameter]';
  if (v.size && !v.size.every((s) => s > 0 && s <= 20)) return 'field "size" must be above 0, at most 20 m';
  const bad = lampProblem(roomLamp(v));
  return bad && `lamp${bad}`;
}

// the lamps of the sheet and of the room, as one list
export function mergeLamps(sheetLamps, roomLamps = []) {
  const own = sheetLamps === undefined ? [] : checkLamps(sheetLamps);
  const all = [...own.map((l) => ({ ...l, glow: 2.5, lights: true })), ...roomLamps];
  if (all.length > MAX_LAMPS) throw new Error(`lamps: ${own.length} in the sheet and ${roomLamps.length} in the room, at most ${MAX_LAMPS} together`);
  return all;
}

export const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// the two tangents of a rect lamp: along its width and its height
export function tangents(dir) {
  const a = unit(cross(Math.abs(dir[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0], dir));
  return [a, cross(dir, a)];
}

export function lampSamples(lamps, quality = 'full') {
  const out = [];
  for (const l of lamps) {
    if (l.type === 'point') { out.push({ pos: l.pos, dir: null, colour: l.colour, strength: l.strength, range: l.range }); continue; }
    const dir = unit(l.dir), [a, b] = tangents(dir);
    const offs = quality === 'low' ? [[0, 0]] : [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    for (const [i, j] of offs) out.push({ pos: l.pos.map((p, k) => p + (a[k] * i * l.size[0]) / 4 + (b[k] * j * l.size[1]) / 4), dir, colour: l.colour, strength: l.strength / offs.length, range: l.range });
  }
  return out;
}

// item 25 (second part): the preset's lamp gain on the lighting lamps. A new list from the unchanged base every time (never scaled twice);
// gain 0 leaves no lighting lamp. The strengths may exceed the raw limit of 1000, so they do not go back through the validator.
export const effectiveLamps = (lighting, gain) => lighting.map((l) => ({ ...l, strength: l.strength * gain })).filter((l) => l.strength > 0);

// Which lamps of method 1 cast shadows. `max` lamp objects at most, the strongest first (ties keep the list order); one is taken only if all its
// samples fit the free texture units and the atlas limits, otherwise it goes whole to the per-vertex list and the next one is tried.
export const LAMP_SHADOWS = { full: 4, low: 1 };
export const MAX_SHADOW_PIXELS = 16 * 1024 * 1024; // all lamp shadow maps together (a limit of the design, not measured)
export function splitLamps(lamps, { quality = 'full', freeUnits, maxTextureSize, shadowSize }) {
  const chosen = new Set();
  let units = 0, pixels = 0;
  for (const l of [...lamps].sort((a, b) => b.strength - a.strength)) {
    if (chosen.size >= LAMP_SHADOWS[quality]) break;
    const n = l.type === 'point' ? 1 : lampSamples([l], quality).length;
    const side = l.type === 'point' ? 4 * shadowSize : shadowSize; // a point lamp: a 4 x 2 atlas of six views
    const area = n * (l.type === 'point' ? 8 : 1) * shadowSize * shadowSize;
    if (units + n > freeUnits || side > maxTextureSize || pixels + area > MAX_SHADOW_PIXELS) continue;
    chosen.add(l); units += n; pixels += area;
  }
  return { shadowed: lamps.filter((l) => chosen.has(l)), perVertex: lamps.filter((l) => !chosen.has(l)), units, pixels };
}

// What three.js gives a surface at p with normal n from these samples (decay 2, range window, spot cone with penumbra 1), as RGB irradiance.
// visible(p, towardLamp, distance) may block a sample.
export function lampIrradiance(p, n, samples, visible = null) {
  const e = [0, 0, 0];
  for (const s of samples) {
    const d = [s.pos[0] - p[0], s.pos[1] - p[1], s.pos[2] - p[2]], r = Math.hypot(...d);
    if (r < 1e-6 || r >= s.range) continue;
    const L = [d[0] / r, d[1] / r, d[2] / r], nl = n[0] * L[0] + n[1] * L[1] + n[2] * L[2];
    if (nl <= 0) continue;
    let k = (nl * s.strength * Math.max(0, 1 - (r / s.range) ** 4) ** 2) / Math.max(r * r, 0.01);
    if (s.dir) {
      const c = -(L[0] * s.dir[0] + L[1] * s.dir[1] + L[2] * s.dir[2]), t = Math.min(1, Math.max(0, (c - CONE_COS) / (1 - CONE_COS)));
      k *= t * t * (3 - 2 * t);
    }
    if (k <= 0 || (visible && !visible(p, L, r))) continue;
    for (let q = 0; q < 3; q++) e[q] += s.colour[q] * k;
  }
  return e;
}
