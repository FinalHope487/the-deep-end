// STAGE 5, putting together
// One area of the world of js/field.js with all that belongs to it, as it is handed to the page. Used by field-worker.js, and by
// workbench/field-worlds.mjs, which makes the areas where a new game begins once and for all when the game is built.
import { Field } from '/v1js/field.js';
import { layMurals } from '/v1js/field-murals.js';
import { layGiants } from '/v1js/field-giants.js';
import { laySides } from '/v1js/field-sides.js';
import { layFloats } from '/v1js/field-floats.js';
import { layProps } from '/v1js/field-props.js';
import { howFar, between } from '/v1js/field-size.js';
import { freeze, thaw } from './field-pack.js';
import { ART } from './field-art.js';

// what hangs on the walls of an area, what stands about in it and what floats on its water. The further out, the more of it is not as it should be
export function dressing(F) {
  const moved = (x, z, y) => F.shape().shift(x, z, y).moved, murals = layMurals(F, { art: ART, odd: F.area ? between(0.06, 0.8, howFar(F.ox, F.oz)) : 0.06, moved });
  // (what is large goes first: nothing small hangs on it or beside it, and nothing stands before it)
  const giants = layGiants(F, { moved }); giants.push(...laySides(F, { giants }));
  const small = murals.filter((m) => !giants.some((g) => Math.abs(g.y - m.y) < g.h / 2 + 1 && Math.hypot(g.x - m.x, g.z - m.z) < g.w / 2 + 1.5));
  return { giants, murals: small, props: layProps(F, { moved, murals: [...small, ...giants.filter((g) => !g.n[1])] }), floats: layFloats(F) };
}

// an area as bytes, and back: { data: Field.pack(), dress }. (its spans are rows of seven, js/field.js pack())
export const freezeMade = (data, dress) => freeze({ data, dress }, new Map([[data.flat.all, 7]]));
export const freezeArea = (F) => freezeMade(F.pack(), dressing(F));
export const thawArea = (bytes) => thaw(bytes);
