import test from 'node:test';
import assert from 'node:assert/strict';
import { World, SPAWN } from '../../js/world.js';
import { CHUNK, WALL, FORM_CYL } from '../../js/tiles.js';

const OPTS = { cleanTerrain: true, noScatterPillars: true, noShortWalls: true, poolFreq: 0.6, poolShare: 0.65 };
const R = 4;
const STUB = 8;   // wall runs of this many tiles or fewer are stubs
// Not stubs: a single tile (a square column, or a filled pocket) and the walls World puts on a
// chunk edge that faces a stair or a zone chunk.

function survey(seed, extra) {
  const w = new World(seed, { ...OPTS, ...extra });
  const walls = new Set(), sealed = new Set(), seam = new Set(), core = [];
  for (let cz = -R - 1; cz <= R + 1; cz++) for (let cx = -R - 1; cx <= R + 1; cx++) {
    const L = w.layout(cx, cz);
    for (const S of L.sealed || []) for (let z = 0; z < S.d; z++) for (let x = 0; x < S.w; x++) sealed.add(`${S.x + x},${S.z + z}`);
    for (let i = 0; i < 256; i++) {
      if (L.tiles[i] !== WALL || (L.form[i] & FORM_CYL)) continue;
      const k = `${L.ox + i % CHUNK},${L.oz + (i >> 4)}`;
      walls.add(k);
      const x = i % CHUNK, z = i >> 4;
      const faces = [[x === 0, -1, 0], [x === 15, 1, 0], [z === 0, 0, -1], [z === 15, 0, 1]];
      if (faces.some(([on, dx, dz]) => on && !(w.isRegion(cx, cz) && w.isRegion(cx + dx, cz + dz)))) seam.add(k);
      if (L.kind === 'region' && Math.abs(cx) <= R && Math.abs(cz) <= R) core.push(k);
    }
  }
  let stubs = 0;
  const seen = new Set();
  for (const k of core) {
    if (seen.has(k)) continue;
    const q = [k];
    seen.add(k);
    for (let n = 0; n < q.length; n++) {
      const [x, z] = q[n].split(',').map(Number);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const m = `${x + dx},${z + dz}`;
        if (walls.has(m) && !seen.has(m)) { seen.add(m); q.push(m); }
      }
    }
    if (q.length > 1 && q.length <= STUB && !q.some(m => sealed.has(m) || seam.has(m))) stubs++;
  }
  return { w, walls, core, stubs };
}

test('noWallStubs removes short boundary wall runs without closing any way', () => {
  for (const seed of [28, 42, 71]) {
    const before = survey(seed, {}), after = survey(seed, { noWallStubs: true });
    assert.ok(before.stubs > 0, `seed ${seed} has stubs to remove`);
    assert.equal(after.stubs, 0, `seed ${seed}`);
    assert.ok(after.core.every(k => before.walls.has(k)), `seed ${seed} only removes walls`);
    const span = R * CHUNK;
    const reach = s => s.w.reachFrom([[Math.floor(SPAWN.x), Math.floor(SPAWN.z), 0]], -span, -span, span, span);
    const a = reach(before), b = reach(after);
    let lost = 0;
    for (let z = -span + CHUNK; z < span - CHUNK; z++) for (let x = -span + CHUNK; x < span - CHUNK; x++) if (a(x, z, 0) && !b(x, z, 0)) {
      // a tower or slide may move into the freed space; the tiles it stands on are not a closed way
      const [L, i] = after.w.cellOf(x, z);
      if (!L.block[i]) lost++;
    }
    assert.equal(lost, 0, `seed ${seed} keeps every reachable tile`);
  }
});

test('noWallStubs gives the same chunks in any order, and is off by default', () => {
  const make = () => new World(42, { ...OPTS, noWallStubs: true });
  const a = make(), b = make(), list = [];
  for (let cz = -2; cz <= 2; cz++) for (let cx = -2; cx <= 2; cx++) list.push([cx, cz]);
  for (const [cx, cz] of list) a.layout(cx, cz);
  for (const [cx, cz] of [...list].reverse()) b.layout(cx, cz);
  for (const [cx, cz] of list) assert.deepEqual(a.layout(cx, cz).tiles, b.layout(cx, cz).tiles, `${cx},${cz}`);
  assert.deepEqual(new World(42, OPTS).layout(1, 1).tiles, new World(42, { ...OPTS, noWallStubs: false }).layout(1, 1).tiles);
});
