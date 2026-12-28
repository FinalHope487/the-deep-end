// Where two areas meet and a way storeys up ends at a window, some floor is taken away again (World.lookouts). The way-finding was
// worked out before that: does it still hold, near there, and does no way lead over what is gone?
// node workbench/field-lookout-check.mjs [seed] [i,j] [i,j]
import { Field, SIZE, HALF } from '../js/field.js';
import { World } from '../js/field-world.js';
import { areaPlan } from '../js/field-areas.js';
import { network } from '../js/field-ways.js';
import { Signs } from '../js/field-signs.js';
import { wayTo, ahead } from '../js/field-ways.js';

const seed = Number(process.argv[2] ?? 28), W = new World(), parts = [];
for (const at of [process.argv[3] ?? '0,0', process.argv[4] ?? '0,1']) {
  // as js/worker does it: worked out first, then packed for the page
  const A = new Field(seed, areaPlan(...at.split(',').map(Number))), net = network(A), goals = [...A.marks.keys(), ...A.gates.map((g) => g.dir)], ways = goals.map((g) => wayTo(A, net, g));
  const floors = net.spans.map((s) => s.lo), F = Field.from(A.pack());
  W.add(F); parts.push({ at, F, net: { tile: net.tile, first: net.first, next: net.next.slice(), lo: net.lo }, ways, floors });
}
let fails = 0, lost = 0, asked = 0;
const ok = (name, cond, extra = '') => { if (!cond && fails++ < 8) console.log('FAIL', name, extra); };
for (const { at, F, net, ways, floors } of parts) {
  const spot = (a) => [(net.tile[a] % SIZE) - HALF, Math.floor(net.tile[a] / SIZE) - HALF], gone = new Set();
  floors.forEach((y, a) => { if (!F.column(...spot(a)).some((s) => Math.abs(s.lo - y) < 0.05)) gone.add(a); });
  lost += gone.size;
  // every floor within some steps of what is gone
  const near = new Set();
  for (const g of gone) for (let c = -12; c <= 12; c += 3) for (let a = -12; a <= 12; a += 3) { const i = net.tile[g] + a + c * SIZE; for (let b = net.first[i]; b < net.first[i + 1]; b++) if (!gone.has(b)) near.add(b); }
  for (const { to, left } of ways) {
    const S = new Signs(F, net); S.goal = 0;
    for (const a of near) {
      const [x, z] = spot(a);
      asked++;
      try {
        S.update({ x: x + 0.5, z: z + 0.5, y: floors[a] }, 0, { to, left });
        for (let d = 0; d < 4; d++) S.turnBack(a, d, to, () => false);
        S.next(a, to);
        const p = S.at(a); ok('a place keeps its height', Math.abs(p.y - floors[a]) < 0.05, `${at}: ${x},${z} ${p.y} for ${floors[a]}`);
        for (let n = 1; n < 30; n++) { const b = ahead(net, to, a, n); if (b !== null) ok('no way leads over a floor that is gone', !gone.has(b), `${at}: from ${x},${z}`); }
      } catch (e) { ok('nothing breaks', false, `${at}: ${x},${z} ${e.message}`); }
    }
  }
}
if (process.argv.length < 3) ok('there was something to look at', lost > 0); else if (!lost) console.log('no floor is taken away between these two: nothing asked');
console.log(seed, 'floors taken away', lost, '| places asked', asked, '| FAILS', fails);
process.exit(fails ? 1 : 0);
