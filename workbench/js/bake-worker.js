// The light computations of the viewer, on a thread of their own (user, 2026-12-12: the settings and the picture must run apart).
// One request, one answer, then the page ends this worker; a newer change ends it earlier. Nothing here touches three or the page: the
// modules below are the same ones feel-check runs in node.
// request: { method, indirect, quality, light, matLin, lamps, baked, shade, water: false | { deep } }
// answer:  { lightmap | local | ind, water: { [level]: Float32Array }, stats }
import { loadSheetRoom } from './join-rooms.js';
import { buildSurfaces, buildWaterPlan, waterLevels, makeSolid } from './geometry.js';
import { buildLightmap, LIGHTMAP_FORMS } from './kit/lightmap.js';
import { buildLocalIndirect, computeIndirect } from './kit/indirect.js';

// the same choices as build() in main.js: method 2 gives the light texture; otherwise a local gather when bounceFalloff > 0, else the old one
export function bake(room, req) {
  const { light, matLin } = req, surf = buildSurfaces(room, matLin), solid = makeSolid(room), out = { water: {} };
  let sampleWater = null;
  if (!req.indirect) return out;
  if (req.method === 'm2') {
    const lm = buildLightmap(room, solid, surf, light, req.lamps, LIGHTMAP_FORMS[req.quality], req.shade);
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
