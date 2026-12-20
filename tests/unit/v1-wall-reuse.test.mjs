import test from 'node:test';
import assert from 'node:assert/strict';
import { World, SPAWN } from '../../js/world.js';
import { CHUNK, WALL } from '../../js/tiles.js';

const OPTS = { cleanTerrain: true, noScatterPillars: true, noShortWalls: true, noWallStubs: true, poolFreq: 0.6, poolShare: 0.65 };
const R = 5, SPAN = R * CHUNK;

const build = (seed, extra) => {
  const w = new World(seed, { ...OPTS, ...extra });
  for (let cz = -R; cz <= R; cz++) for (let cx = -R; cx <= R; cx++) w.layout(cx, cz);
  return w;
};
const wet = (w, x, z) => Number.isFinite(w.waterAt(x, z));

test('reuseWallSpace widens straight pool banks into freed floor and closes no way', () => {
  for (const seed of [28, 42, 71]) {
    const base = build(seed, {}), w = build(seed, { reuseWallSpace: true });
    const added = new Set();
    for (let z = -SPAN; z < SPAN; z++) for (let x = -SPAN; x < SPAN; x++) {
      assert.ok(!(wet(base, x, z) && !wet(w, x, z)), `seed ${seed} keeps water at ${x},${z}`);
      assert.equal(w.typeAt(x, z) === WALL, base.typeAt(x, z) === WALL, `seed ${seed} keeps the walls at ${x},${z}`);
      if (!wet(base, x, z) && wet(w, x, z)) added.add(`${x},${z}`);
    }
    assert.ok(added.size > 0, `seed ${seed} widens some pool`);
    for (const k of added) {
      const [x, z] = k.split(',').map(Number);
      if (Math.max(Math.abs(x), Math.abs(z)) > SPAN - 8) continue;
      const run = (dx, dz) => { let n = 1; for (const s of [1, -1]) for (let i = 1; added.has(`${x + dx * i * s},${z + dz * i * s}`); i++) n++; return n; };
      assert.ok(Math.max(run(1, 0), run(0, 1)) >= 4, `seed ${seed}: ${k} is part of a bank of 4 m or more`);
      // the pool on one side, two metres or more of dry floor on the other
      const bank = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => wet(base, x - dx, z - dz) && !wet(w, x + dx, z + dz) && !wet(w, x + 2 * dx, z + 2 * dz));
      assert.ok(bank, `seed ${seed}: ${k} leaves a dry way behind it`);
    }
    const reach = (world) => world.reachFrom([[Math.floor(SPAWN.x), Math.floor(SPAWN.z), 0]], -SPAN, -SPAN, SPAN, SPAN);
    const a = reach(base), b = reach(w);
    let lost = 0;
    for (let z = -SPAN + CHUNK; z < SPAN - CHUNK; z++) for (let x = -SPAN + CHUNK; x < SPAN - CHUNK; x++) if (a(x, z, 0) && !b(x, z, 0)) {
      const [L, i] = w.cellOf(x, z);
      if (!L.block[i]) lost++;
    }
    assert.equal(lost, 0, `seed ${seed} keeps every reachable tile`);
  }
});

test('reuseWallSpace needs stub removal and pools, and gives the same chunks in any order', () => {
  const chunks = (opts, list) => { const w = new World(42, opts); for (const [cx, cz] of list) w.layout(cx, cz); return w; };
  const list = [];
  for (let cz = -2; cz <= 2; cz++) for (let cx = -2; cx <= 2; cx++) list.push([cx, cz]);
  const same = (p, q, why) => {
    const a = chunks(p, list), b = chunks(q, [...list].reverse());
    for (const [cx, cz] of list) for (const key of ['tiles', 'h', 'form', 'wet']) assert.deepEqual(a.layout(cx, cz)[key], b.layout(cx, cz)[key], `${why}: ${key} of ${cx},${cz}`);
  };
  same({ ...OPTS, reuseWallSpace: true }, { ...OPTS, reuseWallSpace: true }, 'any order');
  same({ ...OPTS, noWallStubs: false }, { ...OPTS, noWallStubs: false, reuseWallSpace: true }, 'stubs kept');
  for (const none of [{ poolFreq: 0 }, { poolShare: 0 }]) same({ ...OPTS, ...none }, { ...OPTS, ...none, reuseWallSpace: true }, 'no pools');
});
