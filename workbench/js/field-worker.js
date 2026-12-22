// Builds the world of js/field.js beside the page (some seconds), hands it over as plain data, then keeps it and
// works out the light boxes (js/field-light.js) asked of it.
// in: { seed } once, then { box, n, ny }. out: { data } once, then { box } each time; { error } if anything fails
import { Field } from '/v1js/field.js';
import { lightBox } from '/v1js/field-light.js';

let F = null;
onmessage = ({ data }) => {
  try {
    if (data.seed !== undefined) {
      F = new Field(data.seed);
      postMessage({ data: F.pack() });
      return;
    }
    const { id: _id, ...box } = lightBox(F, data.box, data.n, data.ny, data.lit);
    box.lit = data.lit;
    postMessage({ box }, [box.data.buffer, box.haze.buffer]);
  } catch (err) { postMessage({ error: String(err?.stack ?? err) }); }
};
