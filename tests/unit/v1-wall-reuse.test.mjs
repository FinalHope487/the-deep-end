import test from 'node:test';
import assert from 'node:assert/strict';
import { World, SPAWN } from '../../js/world.js';
import { CHUNK, WALL, FLOOR } from '../../js/tiles.js';
import { poolRoomTile } from '../../js/region-layout.js';

const OPTS = { cleanTerrain: true, noScatterPillars: true, noShortWalls: true, noWallStubs: true, poolFreq: 0.6, poolShare: 0.65 };
const R = 6, SPAN = R * CHUNK;

const build = (seed, extra) => {
  const w = new World(seed, { ...OPTS, ...extra });
  for (let cz = -R; cz < R; cz++) for (let cx = -R; cx < R; cx++) w.layout(cx, cz);
  return w;
};
const wet = (w, x, z) => Number.isFinite(w.waterAt(x, z));
const rooms = (w) => [...w.regions.params.values()].map((P) => P.room).filter(Boolean);
const roomAt = (w, x, z) => rooms(w).map((r) => poolRoomTile(r, x, z)).find(Boolean);
const reach = (w) => w.reachFrom([[Math.floor(SPAWN.x), Math.floor(SPAWN.z), 0]], -SPAN, -SPAN, SPAN, SPAN);
const goes = (w, [ax, az], [bx, bz]) => w.reachFrom([[ax, az, 0]], Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx) + 1, Math.max(az, bz) + 1)(bx, bz, 0);

test('reuseWallSpace keeps the dry way through a doorway a pool used to cut', () => {
  const base = build(42, {}), w = build(42, { reuseWallSpace: true });
  for (let z = -36; z <= -33; z++) {
    const a = [-72, z], b = [-73, z];
    assert.ok(!goes(base, b, a), `row ${z} was one-way or shut before`);
    assert.ok(goes(w, a, b) && goes(w, b, a), `row ${z} is walked both ways`);
  }
});

test('reuseWallSpace adds walls as pool rooms (and a few shut-in pockets) and loses no reachable tile', () => {
  let seen = 0;
  for (const seed of [28, 42, 71]) {
    const base = build(seed, {}), w = build(seed, { reuseWallSpace: true });
    const a = reach(base), b = reach(w);
    let lost = 0, pockets = 0;
    for (let z = -SPAN; z < SPAN; z++) for (let x = -SPAN; x < SPAN; x++) {
      if (w.typeAt(x, z) === WALL && base.typeAt(x, z) !== WALL) {
        // the room's frame, or floor a pool now shuts in, which the generator fills
        if (roomAt(w, x, z) !== 'wall') pockets++;
        continue;
      }
      if (Math.max(Math.abs(x), Math.abs(z)) < SPAN - CHUNK && a(x, z, 0) && !b(x, z, 0)) { const [L, i] = w.cellOf(x, z); if (!L.block[i]) lost++; }
    }
    assert.equal(lost, 0, `seed ${seed} keeps every reachable tile`);
    assert.ok(pockets <= 10, `seed ${seed}: ${pockets} tiles filled in`);
    for (const r of rooms(w)) {
      if (Math.max(Math.abs(r.x), Math.abs(r.z)) > SPAN - 24) continue;
      seen++;
      const out = [r.x - 2, r.z - 2], inside = [r.x + 1, r.z + 1];
      assert.equal(w.typeAt(...inside), FLOOR);
      assert.ok(goes2(w, out, inside, r) && goes2(w, inside, out, r), `seed ${seed}: room ${r.x},${r.z} is walked in and out`);
      assert.ok(wet(w, r.x + (r.w >> 1), r.z + (r.d >> 1)), 'it holds a pool');
    }
  }
  assert.ok(seen > 0, 'some seed has a room');
});

function goes2(w, [ax, az], [bx, bz], r) {
  return w.reachFrom([[ax, az, 0]], r.x - 4, r.z - 4, r.x + r.w + 4, r.z + r.d + 4)(bx, bz, 0);
}

test('reuseWallSpace widens some straight banks', () => {
  let widened = 0;
  for (const seed of [28, 42, 71]) {
    const w = build(seed, { reuseWallSpace: true });
    const cells = [...w.regions.reused].map((k) => k.split(',').map(Number)).filter(([x, z]) => Math.max(Math.abs(x), Math.abs(z)) < SPAN - CHUNK);
    // a pool the doorways left too small is dried again, its moved bank with it
    widened += cells.filter(([x, z]) => wet(w, x, z)).length;
  }
  assert.ok(widened > 0, 'some pool is widened');
});

test('reuseWallSpace needs stub removal, adds no water at share 0, and gives the same chunks in any order', () => {
  const list = [];
  for (let cz = -2; cz <= 2; cz++) for (let cx = -2; cx <= 2; cx++) list.push([cx, cz]);
  const chunks = (opts, order) => { const w = new World(42, opts); for (const [cx, cz] of order) w.layout(cx, cz); return w; };
  const same = (p, q, why) => {
    const a = chunks(p, list), b = chunks(q, [...list].reverse());
    for (const [cx, cz] of list) for (const key of ['tiles', 'h', 'form', 'wet']) assert.deepEqual(a.layout(cx, cz)[key], b.layout(cx, cz)[key], `${why}: ${key} of ${cx},${cz}`);
  };
  same({ ...OPTS, reuseWallSpace: true }, { ...OPTS, reuseWallSpace: true }, 'any order');
  same({ ...OPTS, noWallStubs: false }, { ...OPTS, noWallStubs: false, reuseWallSpace: true }, 'stubs kept');
  const none = chunks({ ...OPTS, poolShare: 0, reuseWallSpace: true }, list), was = chunks({ ...OPTS, poolShare: 0 }, list);
  for (let z = -32; z < 48; z++) for (let x = -32; x < 48; x++) assert.ok(!wet(none, x, z) || wet(was, x, z) || was.typeAt(x, z) === WALL, `no new water at ${x},${z}`);   // an opened wall in a flooded hall is under water
});
