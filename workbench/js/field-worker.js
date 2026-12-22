// Builds the world of js/field.js beside the page (some seconds), hands it over as plain data, then keeps it and
// works out the light boxes (js/field-light.js) asked of it.
// in: { seed } once, then { box, n, ny }. out: { data } once, then { net } once, { goal, way } for each { goal } asked, { box } each time; { error } if anything fails
import { Field } from '/v1js/field.js';
import { lightBox } from '/v1js/field-light.js';
import { network } from '/v1js/field-line.js';
import { wayTo } from '/v1js/field-signs.js';

let F = null, net = null;
onmessage = ({ data }) => {
  try {
    if (data.seed !== undefined) {
      F = new Field(data.seed);
      postMessage({ data: F.pack() });
      net = network(F);
      postMessage({ net: { tile: Int32Array.from(net.tile), first: net.first, next: net.next } });
      return;
    }
    if (data.goal !== undefined) { const way = wayTo(F, net, data.goal); postMessage({ goal: data.goal, way }, [way.to.buffer, way.left.buffer]); return; }
    const { id: _id, ...box } = lightBox(F, data.box, data.n, data.ny);
    postMessage({ box }, [box.data.buffer, box.haze.buffer]);
  } catch (err) { postMessage({ error: String(err?.stack ?? err) }); }
};
