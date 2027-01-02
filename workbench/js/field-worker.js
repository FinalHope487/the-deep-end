// STAGE 5, putting together
// Three of these run beside the page. One keeps the areas of the world of js/field.js that are there and works out the light boxes
// (js/field-light.js) asked of it; one makes areas ahead of time, as bytes; one reads those and hands each to the page and, by a port, to the first.
// in: { seed, area, keep } an area to make (area: null for the one closed world; keep: it is this one's own to light),
//       (key: a name to give its bytes back under once it is made: { key, bytes };
//       frozen: the bytes of that area made before, field-make.js: then it is not made again),
//       (ahead: it is only made and its bytes given back, with the key or without: nobody is near it yet, field-stock.js)
//     { port } where areas come from or go to, { drop: [i, j] } an area let go, { box, n, ny },
//     { mesh: [cx, cz], areas } a chunk to mesh once so many areas have ever come
// out: { from, to } how far on an area is, { data, net, ways, dress, seconds, anew: made and not read } per area, { box } or { mesh, made } each time; { error } if anything fails
import { Field } from '/v1js/field.js';
import { World } from '/v1js/field-world.js';
import { lightBox } from '/v1js/field-light.js';
import { dressing, thawArea, freezeMade } from './field-make.js';
import { onSteps, DRESSED } from '/v1js/field-grow.js';
import { meshChunk, indexAdd, indexDrop } from './field-mesh.js';
import { network } from '/v1js/field-ways.js';
import { SIDES, ROUTE, sideTo } from '/v1js/field-areas.js';
import { wayTo } from '/v1js/field-ways.js';
import { gridOf } from '/v1js/field-eye.js';
import { roomOf } from '/v1js/field-room.js';
import { makeSpace } from '/v1js/spaces/index.js';

onSteps((from, to) => postMessage({ from, to }));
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
// (bytes that cannot be read are no loss: the area is made)
const thawed = (bytes) => { try { return thawArea(new Uint8Array(bytes)); } catch (err) { console.warn('field:', err); return null; } };
onmessage = ({ data }) => {
  try {
    if (data.seed !== undefined) {
      const t = performance.now(), kept = data.frozen ? thawed(data.frozen) : null;
      if (data.ahead) {
        const F = new Field(data.seed, data.area, 0, data.styles, data.halls);
        postMessage({ from: DRESSED, to: 1 });
        const bytes = freezeMade(F.pack(), dressing(F));
        postMessage({ key: data.key, at: [data.area.i, data.area.j], bytes }, [bytes.buffer]);
        return;
      }
      const F = kept ? Field.from({ ...kept.data }) : data.space ? roomOf(data.space, makeSpace(data.space, data.vary), data.seed) : new Field(data.seed, data.area, 0, data.styles, data.halls);
      if (!kept) postMessage({ from: DRESSED, to: 1 });
      const net = network(F), packed = kept?.data ?? F.pack();
      if (data.keep) take(F);
      // the way to each landmark by its number, and to the borders one leaves by for the others
      const ways = {}, thin = { tile: Int32Array.from(net.tile), first: net.first, next: net.next, lo: net.lo };
      F.marks.forEach((m, k) => { ways[m.n] = wayTo(F, net, k); });
      (F.vias ?? []).forEach((_, k) => { ways[`v${k}`] = wayTo(F, net, `v${k}`); });
      if (data.area) for (const side of SIDES) if (ROUTE.some(({ n }) => String(sideTo(data.area.i, data.area.j, n)) === String(side))) ways[side] = wayTo(F, net, side);
      const dress = data.space ? null : kept?.dress ?? dressing(F);
      if (!data.keep) port?.postMessage({ add: packed });   // (last, when nothing can go wrong any more: never twice)
      postMessage({ data: packed, net: thin, ways, dress, anew: !kept, seconds: (performance.now() - t) / 1000 });
      if (data.key && !kept) { const bytes = freezeMade(packed, dress); postMessage({ key: data.key, at: [data.area.i, data.area.j], bytes }, [bytes.buffer]); }
    } else if (data.port) { port = data.port; port.onmessage = (e) => { take(Field.from(e.data.add)); }; } else if (data.drop) { const A = W.get(...data.drop); if (A) { W.drop(A); indexDrop(W, A); } } else if (data.mesh) mesh(data);
    else {
      const { id: _id, ...box } = lightBox(W, data.box, data.n, data.ny);
      postMessage({ box }, [box.data.buffer, box.haze.buffer, box.wet.buffer]);
    }
  } catch (err) { postMessage({ error: String(err?.stack ?? err) }); }
};
