// Builds areas of the world of js/field.js beside the page (some seconds each), hands them over as plain data, then keeps them
// and works out the light boxes (js/field-light.js) asked of it. A second one of these may build the next area meanwhile and
// give it to this one through a port.
// in: { seed, area, port } an area to build (area: null for the one closed world; port: give it to that worker too), { port }
//     where areas come from, { box, n, ny }. out: { data, net, ways } per area, { box } each time; { error } if anything fails
import { Field } from '/v1js/field.js';
import { World } from '/v1js/field-world.js';
import { lightBox } from '/v1js/field-light.js';
import { network } from '/v1js/field-line.js';
import { wayTo } from '/v1js/field-signs.js';

const W = new World();
onmessage = ({ data }) => {
  try {
    if (data.seed !== undefined) {
      const F = new Field(data.seed, data.area), net = network(F), packed = F.pack();
      W.add(F);
      // the way to each landmark by its number, and to the borders
      const ways = {}, thin = { tile: Int32Array.from(net.tile), first: net.first, next: net.next };
      F.marks.forEach((m, k) => { ways[m.n] = wayTo(F, net, k); });
      if (F.gates.length) ways.gate = wayTo(F, net, 'gate');
      data.port?.postMessage({ add: packed });
      postMessage({ data: packed, net: thin, ways });
    } else if (data.port) data.port.onmessage = (e) => { W.add(Field.from(e.data.add)); };
    else {
      const { id: _id, ...box } = lightBox(W, data.box, data.n, data.ny);
      postMessage({ box }, [box.data.buffer, box.haze.buffer]);
    }
  } catch (err) { postMessage({ error: String(err?.stack ?? err) }); }
};
