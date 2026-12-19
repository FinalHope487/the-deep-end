// The light computations of the viewer, on a thread of their own (user, 2026-12-12: the settings and the picture must run apart).
// One request, one answer, then the page ends this worker; a newer change ends it earlier. Nothing here touches three or the page: the
// modules below are the same ones feel-check runs in node.
// request: { method, indirect, quality, light, matLin, lamps, baked, shade, water: false | { deep }, fallback? }
// answer:  { lightmap | local | ind, water: { [level]: Float32Array }, surf, surfRefs, stats }; surf: the room surfaces it lit (main.js
//          builds the mesh from them instead of computing them again on the page's thread, after rebindMarks)
import { loadSheetRoom } from './join-rooms.js';
import { buildSurfaces, buildWaterPlan, waterLevels, makeSolid } from './geometry.js';
import { buildLightmap, LIGHTMAP_FORMS } from './kit/lightmap.js';
import { buildLocalIndirect, computeIndirect } from './kit/indirect.js';

// The light texture of method 2 at `quality`. fallback (the endless world, whose windows of rooms differ in size): a window whose texture
// at "full" is over a size limit of lightmap.js gets "low" (0.5 m texels, 1 bounce), and if "low" still exceeds a limit, "fast" (0.85 m, 16 rays).
export function lightmapFor(room, solid, surf, light, lamps, quality, shade, fallback) {
  try { return buildLightmap(room, solid, surf, light, lamps, LIGHTMAP_FORMS[quality], shade); } catch (err) {
    if (!fallback || quality === 'fast' || !String(err.message).startsWith('lightmap: ')) throw err;
    const next = quality === 'full' ? 'low' : 'fast';
    return lightmapFor(room, solid, surf, light, lamps, next, shade, fallback);
  }
}

// surf.marks hold the room objects the surfaces were built for (the sun mask tells its boxes' objects by identity). They reach the page as
// copies, so they also go as [key of the room, index]: rebindMarks puts the page's own objects back. null where an object is in no list.
export function markRefs(room, surf) {
  const where = new Map();
  for (const [k, v] of Object.entries(room)) if (Array.isArray(v)) v.forEach((o, n) => { if (o && typeof o === 'object' && !where.has(o)) where.set(o, [k, n]); });
  return surf.marks.map((m) => where.get(m[1]) ?? null);
}
// the worker's surf with the objects of `room` (the page's parse of the same room) in its marks; null when one cannot be found
export function rebindMarks(surf, refs, room) {
  if (!refs || refs.length !== surf.marks.length) return null;
  const marks = [];
  for (const [k, m] of surf.marks.entries()) {
    const o = refs[k] && room[refs[k][0]]?.[refs[k][1]];
    if (!o) return null;
    marks.push([m[0], o, m[2]]);
  }
  return { ...surf, marks };
}

// the same choices as build() in main.js: method 2 gives the light texture; otherwise a local gather when bounceFalloff > 0, else the old one
export function bake(room, req) {
  const { light, matLin } = req, surf = buildSurfaces(room, matLin), solid = makeSolid(room), out = { water: {}, surf, surfRefs: markRefs(room, surf) };
  let sampleWater = null;
  if (!req.indirect) return out;
  if (req.method === 'm2') {
    const lm = lightmapFor(room, solid, surf, light, req.lamps, req.quality, req.shade, req.fallback === true);
    out.lightmap = { width: lm.width, height: lm.height, data: lm.data, direct: lm.direct, uv: lm.uv, stats: lm.stats };
    sampleWater = lm.sampleWater;
  } else if (light.bounceFalloff > 0) {
    const li = buildLocalIndirect(room, solid, surf, light, matLin, req.lamps, req.baked);
    out.local = { indirect: li.indirect, lampDirect: li.lampDirect };
    sampleWater = li.sampleWater;
  } else out.ind = computeIndirect(room, solid, surf, light, matLin);
  if (sampleWater && req.water) for (const level of waterLevels(room)) { const plan = buildWaterPlan(room, req.water.deep, level); out.water[plan.pos[1]] = sampleWater(plan); }
  return out;
}

const buffers = (out) => [out.lightmap?.data, out.lightmap?.direct, out.lightmap?.uv, out.local?.indirect, out.local?.lampDirect, out.ind, ...Object.values(out.water)].filter(Boolean).map((a) => a.buffer);

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = async ({ data: { sheet, request } }) => {
    try {
      const t0 = performance.now();
      const room = await loadSheetRoom(sheet, async (id) => (await fetch(`/rooms/${encodeURIComponent(id)}.room.json`)).text());
      const t1 = performance.now();
      const out = bake(room, request);
      out.ms = { room: Math.round(t1 - t0), bake: Math.round(performance.now() - t1) };
      self.postMessage({ out }, buffers(out));
    } catch (err) { self.postMessage({ error: String(err.message || err) }); }
  };
}
