// STAGE 1, the terrain
// Five rows of five chrome showers stand in ankle-deep warm water like a wood of steel. All drip; the one in the middle is running
import { SIZE, HALF, levelBy, r1, room, drain, ground, rod } from './kit.js';
import { numberOf } from '../field-looks.js';

export const name = '千柱淋浴林', from = '', about = '二十五根亮晃晃的淋浴柱排成方陣站在淺水裡，只有正中央那根開著';
export const zones = [1];
const GAP = 3;

export function make(F, P) {
  const B = room(F, P, 14, 14, [17, 17]);
  if (P.strays || !B) return false;
  drain(F, P);
  for (const i of B.tiles) ground(F, i, { lo: r1(P.y - 0.4), hi: P.hi, wl: levelBy(P.y), k: 0 });
  const at = []; for (let c = -2; c <= 2; c++) for (let a = -2; a <= 2; a++) at.push([r1(B.cx + a * GAP), r1(B.cz + c * GAP), !a && !c]);
  return { slabs: at.map(([x, z]) => ({ x, z, hx: 0.07, hz: 0.07, y0: r1(P.y - 0.4), y1: r1(P.y + 2.2) })), lamps: [[-4.5, -4.5], [4.5, -4.5], [-4.5, 4.5], [4.5, 4.5]].map(([a, c]) => ({ kind: 'panel', shape: 'round', x: B.cx + a, z: B.cz + c, y: P.hi, r: 0.45, power: 0.9 })), under: B.tiles, sound: 'shower',
    draw: { at, y: r1(P.y - 0.4), wl: levelBy(P.y), turn: B.long }, see: [B.cx, B.cz], off: 9, tilt: -0.03, reach: { look: numberOf('shower-woods' + P.mood), motif: 'bare', water: 'none', sun: null, lamps: 'none' } };
}

export function dress(put, { draw: D, slabs }, KIND) {
  const has = (x, z) => !slabs || slabs.some((q) => Math.abs(q.x - x) < 0.01 && Math.abs(q.z - z) < 0.01);
  for (const [x, z, on] of D.at) {
    if (!has(x, z)) continue;
    const p = (f, y, v = 0) => (D.turn ? [x + v, y, z + f] : [x + f, y, z + v]), bar = (a, b, r) => rod(put, a, b, r, KIND.trim), h = D.y + 2.55;
    bar(p(0, D.y), p(0, h), 0.032); bar(p(0, D.y), p(0, D.y + 0.05), 0.12);
    bar(p(0, h), p(0.34, h + 0.06), 0.02); bar(p(0.34, h + 0.06), p(0.36, h - 0.05), 0.02); bar(p(0.36, h - 0.05), p(0.37, h - 0.08), 0.13);
    bar(p(-0.03, D.y + 1.45, -0.09), p(-0.03, D.y + 1.45, 0.09), 0.035); for (const v of [-0.13, 0.13]) bar(p(0, D.y + 1.45, v), p(0.05, D.y + 1.45, v), 0.04);
    if (on) for (const [r, spread] of [[0.11, 0.2], [0.09, 0.34], [0.07, 0.46]]) for (let k = 0; k < 7; k++) { const a = (k / 7) * Math.PI * 2 + spread * 9, q = (t) => p(0.37 + Math.cos(a) * (0.05 + spread * t), h - 0.1 - (h - 0.1 - D.wl) * t, Math.sin(a) * (0.05 + spread * t)); rod(put, q(0), q(1), r * 0.42, KIND.slide, [0.86, 0.93, 0.95, 0.3], 7); }
    else rod(put, p(0.37, h - 0.1), p(0.37, D.wl), 0.006, KIND.slide, [0.86, 0.93, 0.95, 0.35], 5);   // (a drop now and then)
  }
}
