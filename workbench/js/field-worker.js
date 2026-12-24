// Two of these run beside the page. One keeps the areas of the world of js/field.js that are there and works out the light boxes
// (js/field-light.js) asked of it; the other makes one area after another and hands each to the page and, by a port, to the first.
// in: { seed, area, keep } an area to make (area: null for the one closed world; keep: it is this one's own to light),
//     { port } where areas come from or go to, { drop: [i, j] } an area let go, { box, n, ny },
//     { mesh: [cx, cz], areas } a chunk to mesh once so many areas have ever come
// out: { data, net, ways, dress, seconds } per area, { box } or { mesh, made } each time; { error } if anything fails
import { Field } from '/v1js/field.js';
import { World } from '/v1js/field-world.js';
import { lightBox } from '/v1js/field-light.js';
import { meshChunk, indexAdd, indexDrop, outlines } from './field-mesh.js';
import { network } from '/v1js/field-line.js';
import { SIDES, sideTo } from '/v1js/field-areas.js';
import { wayTo } from '/v1js/field-signs.js';
import { gridOf } from '/v1js/field-eye.js';
import { roomOf } from '/v1js/field-patch.js';
import { makeSpace } from '/v1js/spaces/index.js';
import { layMurals } from '/v1js/field-murals.js';
import { layFloats } from '/v1js/field-floats.js';
import { layProps } from '/v1js/field-props.js';
import { howFar, between } from '/v1js/field-size.js';
import { ART } from './field-art.js';

// what hangs on the walls of an area, what stands about in it and what floats on its water. The further out, the more of it is not as it should be
function dressing(F) {
  const O = outlines(F, F.windows);
  const moved = (x, z, y) => O.shift(x, z, y).moved, murals = layMurals(F, { art: ART, odd: F.area ? between(0.06, 0.8, howFar(F.ox, F.oz)) : 0.06, moved });
  return { murals, props: layProps(F, { moved, murals }), floats: layFloats(F) };
}

const W = new World();
let port = null, come = 0, waiting = [];
const take = (F) => { W.add(F); indexAdd(W, F); come++; const list = waiting; waiting = []; list.forEach(mesh); };
function mesh(job) {
  if (job.areas > come) { waiting.push(job); return; }
  const made = meshChunk(W, ...job.mesh), parts = [made.solid, made.glow, made.water];
  const { first, list, ...at } = gridOf(made.solid.pos, made.solid.idx);
  made.near = { ...at, first, list };
  postMessage({ mesh: job.mesh, areas: job.areas, made }, [...parts.flatMap((B) => Object.values(B).map((v) => v.buffer)), first.buffer, list.buffer]);
}
onmessage = ({ data }) => {
  try {
    if (data.seed !== undefined) {
      const t = performance.now(), F = data.space ? roomOf(data.space, makeSpace(data.space, data.vary), data.seed) : new Field(data.seed, data.area, 0, data.styles), net = network(F), packed = F.pack();
      if (data.keep) take(F); else port?.postMessage({ add: packed });
      // the way to each landmark by its number, and to the borders one leaves by for the others
      const ways = {}, thin = { tile: Int32Array.from(net.tile), first: net.first, next: net.next, lo: net.lo };
      F.marks.forEach((m, k) => { ways[m.n] = wayTo(F, net, k); });
      if (data.area) for (const side of SIDES) if ([0, 1, 2, 3].some((n) => String(sideTo(data.area.i, data.area.j, n)) === String(side))) ways[side] = wayTo(F, net, side);
      postMessage({ data: packed, net: thin, ways, dress: data.space ? null : dressing(F), seconds: (performance.now() - t) / 1000 });
    } else if (data.port) { port = data.port; port.onmessage = (e) => { take(Field.from(e.data.add)); }; } else if (data.drop) { const A = W.get(...data.drop); if (A) { W.drop(A); indexDrop(W, A); } } else if (data.mesh) mesh(data);
    else {
      const { id: _id, ...box } = lightBox(W, data.box, data.n, data.ny);
      postMessage({ box }, [box.data.buffer, box.haze.buffer, box.wet.buffer]);
    }
  } catch (err) { postMessage({ error: String(err?.stack ?? err) }); }
};
