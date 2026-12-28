// STAGE 1, the terrain
// 深樑交成格，柱子頂在樑下 (pool21)
import { lower } from '../field-ground.js';
import { at, block, r1, SIZE, HALF } from './kit.js';

export const name = '格子天花', from = 'pool21', about = '深樑交成格，柱子頂在樑下';
export const level = true;

export function make(F, P, u) {
  // the beams hang down from the ceiling there is, so nothing above is touched
  if (P.tall < 4) return false;
  if (P.tall > 7) return false;
  const low = r1(Math.max(P.y + 2.9, P.hi - 1.2)), G = 8, a = Math.floor(u(1) * G), c = Math.floor(u(2) * G), rock = (i) => !F.spans[i].some((s) => s.lo < P.hi - 0.2 && s.hi > low + 0.2);
  // a beam goes from wall to wall or from beam to beam, never to an end in the air, and never close beside a wall
  const parts = [], ends = new Map();
  for (const [d, side] of [[1, SIZE], [SIZE, 1]]) for (const i of P.list) {
    const x = i % SIZE, z = (i - x) / SIZE, [line, along] = d === 1 ? [z % G === c, x % G === a] : [x % G === a, z % G === c];
    if (!line || !(along || rock(i - d))) continue;
    const run = [i];
    let o = i + d, cross = false;
    while (P.T[o] && !cross) { run.push(o); const X = o % SIZE, Z = (o - X) / SIZE; cross = d === 1 ? X % G === a : Z % G === c; o += d; }
    if ((!cross && !rock(o)) || run.length < 2 || run.some((v) => [1, 2].some((n) => rock(v + side * n) || rock(v - side * n)))) continue;
    const part = { run, from: along ? i : -1, to: cross ? run.at(-1) : -1 };
    parts.push(part);
    for (const e of [part.from, part.to]) if (e >= 0) (ends.get(e) ?? ends.set(e, new Set()).get(e)).add(part);
  }
  for (let again = true; again;) { again = false; for (const [e, set] of ends) if (set.size === 1) { const [part] = set; for (const q of [part.from, part.to]) ends.get(q)?.delete(part); part.gone = true; again = true; ends.delete(e); } }
  const kept = parts.filter((q) => !q.gone), cols = [];
  if (kept.length < 12) return false;
  for (const i of new Set(kept.flatMap((q) => q.run))) lower(F, i, low);
  for (const [e, set] of ends) {
    const x = e % SIZE, z = (e - x) / SIZE;
    if (set.size < 4 || F.near[e] <= 2 || !block(P, x - 1, z - 1, 3, 3) || (F.walk[e] > 1 && !F.pool[e])) continue;
    cols.push({ x: x - HALF + 0.5, z: z - HALF + 0.5, hx: 0.42, hz: 0.42, y0: F.spans[e][0].lo, y1: low, kind: 'square' });
  }
  return { cols, beams: kept.length, low, see: at(kept[kept.length >> 1].run[0]), tilt: 0.25, reach: { motif: 'coffers' } };
}
