// STAGE 5, putting together
// One area of the world of js/field.js with all that belongs to it, as it is handed to the page. Used by field-worker.js, and by
// workbench/field-worlds.mjs, which makes the areas where a new game begins once and for all when the game is built.
import { Field } from '/v1js/field.js';
import { layMurals } from '/v1js/field-murals.js';
import { layFloats } from '/v1js/field-floats.js';
import { layProps } from '/v1js/field-props.js';
import { howFar, between } from '/v1js/field-size.js';
import { freeze, thaw } from './field-pack.js';
import { ART } from './field-art.js';

// what hangs on the walls of an area, what stands about in it and what floats on its water. The further out, the more of it is not as it should be
export function dressing(F) {
  const moved = (x, z, y) => F.shape().shift(x, z, y).moved, murals = layMurals(F, { art: ART, odd: F.area ? between(0.06, 0.8, howFar(F.ox, F.oz)) : 0.06, moved });
  return { murals, props: layProps(F, { moved, murals }), floats: layFloats(F) };
}

// an area as bytes, and back: { data: Field.pack(), dress }. (its spans are rows of seven, js/field.js pack())
export const freezeMade = (data, dress) => freeze({ data, dress }, new Map([[data.flat.all, 7]]));
export const freezeArea = (F) => freezeMade(F.pack(), dressing(F));
export const thawArea = (bytes) => thaw(bytes);
