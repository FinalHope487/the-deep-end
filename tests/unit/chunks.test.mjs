import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../../js/world.js';
import { loadChunkManager, loadMesher, quadsOf } from './mesh-helper.mjs';
import { ABYSS_WATER, DIRS } from '../../js/tiles.js';

test('clean abyss boards have open ends, supported decks and intact perimeter rails', async () => {
  const { buildChunkGeometry, SURF_BOARD } = await loadMesher();
  for (const cleanTerrain of [false, true]) {
    const world = new World(28, { cleanTerrain });
    const variants = new Set();
    for (const m of world.megasNear(8, 8, 12)) {
      const key = [m.round, m.water].join('/');
      if (m.type !== 'abyss' || variants.has(key)) continue;
      variants.add(key);
      const grid = world.megaGrid(m);
      assert.ok(grid.rails.length > 4);
      for (const board of grid.mega.boards) for (const [u, v, d] of board.end) {
        const x = m.cx0 * 16 + u + 0.5, z = m.cz0 * 16 + v + 0.5;
        const [dx, dz] = DIRS[d];
        assert.equal(world.railHit(x + dx / 2, z + dz / 2, 0.2, board.h, x, z), !cleanTerrain);
        assert.ok(world.surfaceAt(x, z, board.h));
        assert.equal(world.surfaceAt(x + dx, z + dz, board.h), null);
        if (!cleanTerrain) continue;
        const [L] = world.cellOf(Math.floor(x), Math.floor(z));
        const geo = buildChunkGeometry(world, L, { ceil: L.ceilFixed, T: 0, rich: true });
        assert.ok(geo.static.attributes.surfaceClass.array.includes(SURF_BOARD));
      }
    }
    assert.equal(variants.size, 4);
  }
});

test('diving boards leave the entire abyss bottom, rim and optional water intact', async () => {
  const { buildChunkGeometry } = await loadMesher();
  const world = new World(28);
  const variants = new Set();
  for (const m of world.megasNear(8, 8, 12)) {
    const key = [m.round, m.water].join('/');
    if (m.type !== 'abyss' || variants.has(key)) continue;
    variants.add(key);
    const bottom = new Set(), water = new Set(), rim = new Set(), supports = new Set();
    for (let j = 0; j < 4; j++) {
      const L = world.layout(m.cx0 + j % 2, m.cz0 + (j >> 1));
      const geo = buildChunkGeometry(world, L, { ceil: L.ceilFixed, T: 0 });
      for (const q of quadsOf(geo.static)) {
        const ys = q.map(p => p[1] - L.baseY);
        if (Math.min(...ys) !== 0 || Math.max(...ys) <= 0) continue;
        const xs = q.map(p => p[0]), zs = q.map(p => p[2]);
        supports.add([Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)].join());
      }
      for (const q of [...quadsOf(geo.abyss), ...quadsOf(geo.water)]) {
        const xs = q.map(p => p[0]), ys = q.map(p => p[1] - L.baseY), zs = q.map(p => p[2]);
        const x0 = Math.min(...xs), z0 = Math.min(...zs);
        if (Math.min(...ys) !== Math.max(...ys)) {
          if (Math.max(...ys) === 0) rim.add([x0, z0, Math.max(...xs), Math.max(...zs)].join());
          continue;
        }
        if (ys[0] >= 0) continue;
        const surface = ys[0] === ABYSS_WATER ? water : bottom;
        for (let x = x0; x < Math.max(...xs); x++) for (let z = z0; z < Math.max(...zs); z++) surface.add([x, z].join());
      }
    }
    const { cx, cz, poolR, rect } = world.layout(m.cx0, m.cz0).mega;
    const expected = new Set();
    for (let x = rect[0]; x < rect[2]; x++) for (let z = rect[1]; z < rect[3]; z++) {
      if (!m.round || Math.hypot(x + 0.5 - cx, z + 0.5 - cz) <= poolR) expected.add([x, z].join());
    }
    assert.deepEqual(bottom, expected, key + ' bottom');
    assert.deepEqual(water, m.water ? expected : new Set(), key + ' water');
    const edges = new Set();
    for (const tile of expected) {
      const [x, z] = tile.split(',').map(Number);
      for (const [dx, dz] of DIRS) {
        if (expected.has([x + dx, z + dz].join())) continue;
        const edge = [x + Math.max(dx, 0), z + Math.max(dz, 0), x + 1 + Math.min(dx, 0), z + 1 + Math.min(dz, 0)].join();
        edges.add(edge);
        if (world.hAt(x + dx, z + dz) > 0) assert.ok(supports.has(edge), 'open platform at ' + edge);
      }
    }
    assert.deepEqual(rim, edges, key + ' perimeter');
  }
  assert.equal(variants.size, 4);
});

// Layer: fast unit.
// N06/N23: bounded incremental loading completes.

const CTX = { ceil: 4.5, T: 0, guide: null };

const sceneStub = () => ({
  n: 0,
  add() { this.n++; },
  remove() { this.n--; },
});

const mats = {
  static: {},
  lamp: {},
  abyss: {},
  water: {},
  sun: {},
  prop: {},
};

function plainSpot(w) {
  for (let r = 0; r < 30; r++) {
    for (let cz = -r; cz <= r; cz++) {
      for (let cx = -r; cx <= r; cx++) {
        if (Math.max(Math.abs(cx), Math.abs(cz)) !== r) {
          continue;
        }

        let ok = true;

        for (let dz = -1; dz <= 1 && ok; dz++) {
          for (let dx = -1; dx <= 1 && ok; dx++) {
            ok = w.layout(cx + dx, cz + dz)
              .floaters.length === 0;
          }
        }

        if (ok) {
          return {
            x: cx * 16 + 8,
            z: cz * 16 + 8,
          };
        }
      }
    }
  }

  throw new Error('no plain loading location');
}

test('N06/N23: queued chunks finish under a tiny frame budget', async () => {
  const ChunkManager = await loadChunkManager();

  const world = new World(42);
  const at = plainSpot(world);

  const manager = new ChunkManager(
    sceneStub(),
    mats,
    () => ({ ...CTX })
  );

  manager.setWorld(world);

  let frames = 0;
  const limit = 5000;

  while (
    (manager.pending() || manager.job || !frames) &&
    frames < limit
  ) {
    // Force incremental construction.
    manager.update(at.x, at.z, 1, 1e-6);
    frames++;
  }

  assert.ok(frames > 0 && frames < limit);
  assert.equal(
    manager.count,
    9,
    'not all required nearby chunks loaded'
  );
  assert.equal(
    manager.pending(),
    0,
    'chunk loading never completed'
  );
  assert.equal(manager.job, null);
});
