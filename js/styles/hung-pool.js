// STAGE 1, the terrain
// A dry dark hall with a whole swimming pool hung upside down under its ceiling: the only light there is comes down through the water
// (drawn by workbench/js/field-mesh.js meshMarks, as a hall of that kind is)
import { HALF, r1, room, raise, drain } from './kit.js';
import { numberOf } from '../field-looks.js';

export const name = '倒懸藍光池', from = '', about = '乾的黑房間，發光的泳池整座倒掛在頭頂，水波的影子鋪滿地板';
export const zones = [2, 4];

export function make(F, P) {
  const B = room(F, P, 14, 15, [20, 22]);
  if (P.strays || !B) return false;
  const top = r1(P.y + 11), axis = B.w >= B.d ? 0 : 1, cx = B.x - HALF + (B.w >> 1), cz = B.z - HALF + (B.d >> 1), deckHx = r1(Math.min(8.8, B.w / 2 - 1.5)), deckHz = r1(Math.min(8.8, B.d / 2 - 1.5));
  drain(F, P);   // (first: it puts every ceiling back to where it was)
  if (!raise(F, B.tiles, top)) return false;
  const bedY = r1(top - 0.1), deckY = r1(bedY - 2.1), waterY = r1(deckY + 0.24), poolHx = r1(deckHx - 1.1), poolHz = r1(deckHz - 1.1), long = axis ? poolHz : poolHx, short = axis ? poolHx : poolHz;
  return { hung: { kind: 'inverted', x: cx, z: cz, y: P.y, hall: { kind: 'inverted', black: Boolean(P.mood), axis, deckHx, deckHz, poolHx, poolHz, top, y0: P.y, bedY, deckY, waterY, diveSign: -1, hasDive: true, lanes: Math.max(3, Math.min(5, Math.floor((short * 2) / 2.6))), ladderAt: [r1(2 - long), r1(long - 2)] } },
    lamps: [{ kind: 'pool', x: cx, z: cz, r: Math.max(poolHx, poolHz), hx: poolHx, hz: poolHz, y: waterY, bedY, power: 1.15, hall: 'inverted', noMesh: true }], under: B.tiles, see: [cx, cz], off: 9, tilt: 0.5, reach: { look: numberOf('hung-pool' + P.mood), motif: 'bare', water: 'none', sun: null, lamps: 'none' } };
}
