// Does anything change the ground once it is finished? node workbench/field-seal-check.mjs seed,i,j ...
// The terrain of an area is frozen where it is finished, and all that comes after is done with it: lamps, murals, things, floats, light,
// walking, signs, the drawing of every bit of it. Who writes to what is frozen throws there and then, with the line it stands in; arrays of
// numbers cannot be frozen and are compared. The words of the code are looked at by field-bounds.mjs; this sees what they do
import { serialize } from 'node:v8';
import { registerHooks } from 'node:module';

registerHooks({ resolve: (spec, at, next) => next(spec.startsWith('/v1js/') ? new URL(`../js/${spec.slice(6)}`, import.meta.url).href : spec, at) });
const { Field, HALF, SIZE } = await import('../js/field.js'), { areaPlan } = await import('../js/field-areas.js'), { network } = await import('../js/field-ways.js'), { lightUp } = await import('../js/field-lamps.js');
const { lightBox, boxAt } = await import('../js/field-light.js'), { Signs } = await import('../js/field-signs.js'), { wayTo } = await import('../js/field-ways.js');
const { dressing } = await import('./js/field-make.js'), { meshChunk, CHUNK } = await import('./js/field-mesh.js'), { groundOf } = await import('./js/field-walk.js');

const seen = new Set();
function freeze(v, name) {
  if (!v || typeof v !== 'object' || ArrayBuffer.isView(v) || seen.has(v)) return;
  seen.add(v);
  if (v instanceof Map || v instanceof Set) { for (const q of v.values()) freeze(q, name); for (const k of ['set', 'add', 'delete', 'clear']) if (k in v) Object.defineProperty(v, k, { value: () => { throw new TypeError(`F.${name} is terrain, and finished`); } }); }
  for (const q of Object.values(v)) freeze(q, name);
  Object.freeze(v);
}
let fails = 0;
for (const job of process.argv.slice(2).length ? process.argv.slice(2) : ['28,0,0']) {
  const [seed, i = 0, j = 0] = job.split(',').map(Number), F = new Field(seed, areaPlan(i, j)), bad = [];
  const own = new Set(['lamps', 'weak']);   // of lightUp(), which is done again below. All else there is by now is terrain
  F.shape(); for (let n = 0; n < SIZE * SIZE; n++) F.column((n % SIZE) - HALF, Math.floor(n / SIZE) - HALF);   // (what is worked out when first asked for)
  const ground = Object.keys(F).filter((k) => !own.has(k)), is = new Map(ground.map((k) => [k, F[k]])), arrays = ground.filter((k) => ArrayBuffer.isView(F[k])), before = new Map(arrays.map((k) => [k, serialize(F[k])]));
  for (const k of ground) freeze(F[k], k);
  let net = null;
  const doing = [
    ['lamps', () => lightUp(F)], ['murals, things and floats', () => dressing(F)], ['ways', () => { net = network(F); F.marks.forEach((m, k) => wayTo(F, net, k)); }],
    ['signs', () => { const signs = new Signs(F, net), to = wayTo(F, net, F.marks.length - 1); for (const p of F.line.filter((_, n) => n % 4 === 0)) signs.update({ x: p.x + 0.5, z: p.z + 0.5, y: p.y }, F.marks.length - 1, to); }],
    ['walking', () => { const G = groundOf(F); for (const p of F.line) { G.surfaceNear(p.x + 0.5, p.z + 0.5, p.y); } }],
    ['light', () => { const at = F.line[0]; lightBox(F, boxAt(at.x, at.y, at.z, 32, 24), 32, 24); }],
    ['drawing', () => { for (let z = -HALF / CHUNK; z < HALF / CHUNK; z++) for (let x = -HALF / CHUNK; x < HALF / CHUNK; x++) meshChunk(F, x, z); }],
  ];
  for (const [what, go] of doing) {
    try { go(); } catch (err) { bad.push(`${what}: ${err.message}\n      ${String(err.stack).split('\n').slice(1, 4).map((s) => s.trim().replace(/file:\/\/\S*\/(js|workbench)\//, '$1/')).join('\n      ')}`); }
    for (const k of ground) if (F[k] !== is.get(k)) { bad.push(`${what}: puts something else in F.${k}`); F[k] = is.get(k); }
    for (const k of arrays) if (!serialize(F[k]).equals(before.get(k))) { bad.push(`${what}: changes the numbers of F.${k}`); before.set(k, serialize(F[k])); }
  }
  if (bad.length) fails++;
  console.log(`${bad.length ? 'FAIL' : 'PASS'} [${job}] ${doing.length} things done with a finished ground of ${ground.length} parts, ${bad.length} change it${bad.map((b) => `\n    ${b}`).join('')}`);
}
process.exitCode = fails ? 1 : 0;
