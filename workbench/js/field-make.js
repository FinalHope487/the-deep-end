// One area of the world of js/field.js with all that belongs to it, as it is handed to the page. Used by field-worker.js, and by
// workbench/field-worlds.mjs, which makes the areas where a new game begins once and for all when the game is built.
import { Field } from '/v1js/field.js';
import { outlines } from './field-mesh.js';
import { layMurals } from '/v1js/field-murals.js';
import { layFloats } from '/v1js/field-floats.js';
import { layProps } from '/v1js/field-props.js';
import { howFar, between } from '/v1js/field-size.js';
import { freeze, thaw } from './field-pack.js';
import { ART } from './field-art.js';

// what hangs on the walls of an area, what stands about in it and what floats on its water. The further out, the more of it is not as it should be
export function dressing(F) {
  const O = outlines(F, F.windows);
  const moved = (x, z, y) => O.shift(x, z, y).moved, murals = layMurals(F, { art: ART, odd: F.area ? between(0.06, 0.8, howFar(F.ox, F.oz)) : 0.06, moved });
  return { murals, props: layProps(F, { moved, murals }), floats: layFloats(F) };
}

// an area as bytes, and back: { data: Field.pack(), dress }. (its spans are rows of seven, js/field.js pack())
export const freezeMade = (data, dress) => freeze({ data, dress }, new Map([[data.flat.all, 7]]));
export const freezeArea = (F) => freezeMade(F.pack(), dressing(F));
export const thawArea = (bytes) => thaw(bytes);

// How far on the making of an area is. The generator is settled and knows nothing of this: some of its steps, in the order they
// come, and the share of the whole time that is gone when each begins (measured; the same to a few hundredths from seed to seed)
const STEPS = [['layMarks', 0], ['sinkPools', 0.045], ['raiseCeiling', 0.085], ['prune', 0.28], ['levelCeilings', 0.3], ['levelCeilings', 0.35], ['evenWalls', 0.4], ['evenWalls', 0.48], ['evenWalls', 0.62], ['standColumns', 0.86], ['light', 0.91]];
export const DRESSED = 0.94;   // from here on: the ways and what it is dressed with
// say(from, to): the step that begins runs from this share to that one
export function onSteps(say) {
  let n = 0;
  for (const name of new Set(STEPS.map(([s]) => s))) {
    const step = Field.prototype[name];
    Field.prototype[name] = function (...a) {
      if (name === STEPS[0][0]) n = 0;   // (it begins again where a hall did not fit)
      if (STEPS[n]?.[0] === name) { say(STEPS[n][1], STEPS[n + 1]?.[1] ?? DRESSED); n++; }
      return step.apply(this, a);
    };
  }
}
