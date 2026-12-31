// Does the way the signs show lead on, or back over ground one knows? From the start past all landmarks to the way out, through
// all main-line areas, as one goes who follows them: how much of it lies within 5 m of where he came by before (20 m round the landmark he
// has just reached do not count). node workbench/field-again-check.mjs [seeds, default 28]; PASS / FAIL lines, exit 1 on a FAIL
import { Field, HALF, SIZE } from '../js/field.js';
import { areaPlan, ROUTE, MARK_COUNT, EXIT_MARK, sideTo } from '../js/field-areas.js';
import { network } from '../js/field-ways.js';
import { reached, spanId, wayTo } from '../js/field-ways.js';

const MOST = 8, WORSE = new Map([[1, 16]]);   // percent. (Seed 1: from its first landmark the only other way is more than twice as long)
const AREAS = [...new Set(ROUTE.map((r) => r.area.join()))].map((s) => s.split(',').map(Number));
let failed = 0;
for (const seed of process.argv.length > 2 ? process.argv.slice(2).map(Number) : [28]) {
  const parts = AREAS.map(([i, j]) => { const A = new Field(seed, areaPlan(i, j)); return { A, net: network(A) }; }), been = [], legs = [];
  const place = ({ A, net }, a) => ({ x: (net.tile[a] % SIZE) - HALF + A.ox, z: Math.floor(net.tile[a] / SIZE) - HALF + A.oz, y: net.lo[a] });
  let n = 0, P = parts[0], [p] = P.A.line, a = spanId(P.A, P.net, p.x, p.z, p.y), from = p, lost = '';
  for (let goal = 0; goal < MARK_COUNT && !lost; goal++) {
    const leg = [];
    for (let there = false; !there && !lost;) {
      const k = P.A.marks.findIndex((m) => m.n === goal), m = P.A.marks[k], side = sideTo(P.A.area.i, P.A.area.j, goal), way = wayTo(P.A, P.net, m ? k : side);
      for (; ; a = P.net.next[a * 4 + way.to[a]]) {
        leg.push(p = place(P, a));
        if (m && goal < EXIT_MARK && reached(m, p.x - P.A.ox, p.z - P.A.oz)) { there = true; break; }
        if (way.to[a] < 0) break;
      }
      if (there || (m && way.left[a] === 0)) break;
      // over the border
      const next = side && parts.find((q) => q.A.area.i === P.A.area.i + side[0] && q.A.area.j === P.A.area.j + side[1]);
      P = next ?? P; a = m || !next ? -1 : spanId(P.A, P.net, p.x - P.A.ox, p.z - P.A.oz, p.y);
      if (a < 0) lost = `no way on to landmark ${goal + 1} at ${JSON.stringify(p)}`;
    }
    const again = leg.filter((q) => Math.hypot(q.x - from.x, q.z - from.z) > 20 && been.some((o) => Math.abs(o.x - q.x) < 5 && Math.hypot(o.x - q.x, o.z - q.z) < 5 && Math.abs(o.y - q.y) < 3)).length;
    legs.push(`${leg.length} m, ${again} again`); n += again; been.push(...leg); from = p;
  }
  const share = (100 * n) / been.length, most = WORSE.get(seed) ?? MOST, ok = !lost && share <= most;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} [${seed}] ${lost || `${share.toFixed(1)}% of ${been.length} m over ground known already (<=${most}%)`}: ${legs.join(' | ')}`);
}
process.exitCode = failed ? 1 : 0;
