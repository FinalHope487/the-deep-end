import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World, SPAWN, layoutHash } from '../../js/world.js';
import { FLOOR, SHALLOW, WALL, FORM_CYL, FORM_ARCH, FORM_ARCH_Z, DIRS, groundWater } from '../../js/tiles.js';

// Opt-in cleanTerrain + noScatterPillars contract for v1 continuous regions.
// Verifies: default v1 is unchanged, opt-in mode removes fragmented pool/raised terrain
// and scatter pillars while preserving grid/rows/pillarpool and full reachability.

test('default World(seed) matches explicit default opts bit-for-bit', () => {
  const cells = [[0, 0], [1, 0], [0, -1], [-2, 3], [4, -3]];
  const plain = new World(28);
  const explicitOff = new World(28, { cleanTerrain: false, noScatterPillars: false });
  for (const [cx, cz] of cells) {
    assert.equal(layoutHash(plain.layout(cx, cz)), layoutHash(explicitOff.layout(cx, cz)));
  }
});

test('shallow hall vaults have two jambs and keep all eight passages open', () => {
  for (const seed of [28, 17, 81]) {
    const world = new World(seed, { cleanTerrain: true, noScatterPillars: true });
    const { cx0, cz0 } = world.zones[0];
    for (const [dx, dz] of DIRS) for (const p of [7, 23]) {
      let vaulted = false;
      for (let depth = 0; depth < 4; depth++) {
        const at = (d) => world.cellOf(cx0 * 16 + (dx ? (dx > 0 ? 31 - depth : depth) : p + d),
          cz0 * 16 + (dz ? (dz > 0 ? 31 - depth : depth) : p + d));
        const row = [-1, 0, 1, 2].map(at);
        const passage = row.slice(1, 3);
        assert.ok(passage.every(([l, i]) => l.tiles[i] === FLOOR));
        if (!passage.some(([l, i]) => l.form[i] & FORM_ARCH)) continue;
        vaulted = true;
        assert.ok(passage.every(([l, i]) => l.low[i] && (l.form[i] & FORM_ARCH) && Boolean(l.form[i] & FORM_ARCH_Z) === Boolean(dz)));
        assert.ok([row[0], row[3]].every(([l, i]) => l.tiles[i] === WALL), `unsupported vault seed=${seed} dir=${dx},${dz} lane=${p} depth=${depth}`);
      }
      assert.ok(vaulted);
    }
  }
});

test('cleanTerrain + noScatterPillars is deterministic and independent of query order', () => {
  const cells = [[0, 0], [2, -1], [-3, 4], [5, 2], [-1, -2]];
  const opts = { cleanTerrain: true, noScatterPillars: true };
  const a = new World(28, opts);
  const b = new World(28, opts);
  const fwd = cells.map(([cx, cz]) => layoutHash(a.layout(cx, cz)));
  const rev = [...cells].reverse().map(([cx, cz]) => layoutHash(b.layout(cx, cz))).reverse();
  assert.deepEqual(fwd, rev);
});

test('cleanTerrain + noScatterPillars removes scatter pillars and fragmented terrain across 1F and B1', () => {
  const world = new World(28, { cleanTerrain: true, noScatterPillars: true });
  // Sample a wide 11x11 chunk neighborhood so dozens of regions (1F and B1) are inspected.
  for (let cz = -5; cz <= 5; cz++) for (let cx = -5; cx <= 5; cx++) {
    world.layout(cx, cz);
    world.basement.chunk(cx, cz);
  }
  const all1F = [...world.regions.params.values()];
  const allB1 = [...world.basement.params.values()];
  assert.ok(all1F.length >= 15, `expected >= 15 1F regions, got ${all1F.length}`);
  assert.ok(allB1.length >= 15, `expected >= 15 B1 regions, got ${allB1.length}`);

  let hasRegularPillar = false;
  let hasPillarPool = false;
  let hasCleanPool = false;

  for (const P of all1F) {
    assert.equal(P.up, null, `1F region ${P.id} unexpectedly kept fragmented raised floor P.up`);
    if (P.pillars) {
      assert.notEqual(P.pillars.algo, 'scatter', `1F region ${P.id} unexpectedly used scatter pillars`);
      if (P.pillars.algo === 'grid' || P.pillars.algo === 'rows') hasRegularPillar = true;
    }
    if (P.arche === 'pillarpool') hasPillarPool = true;
    if (P.water === 'pools') {
      assert.ok(
        ['rects', 'disc', 'ring'].includes(P.pool.algo),
        `1F region ${P.id} used fragmented pool algo "${P.pool.algo}"`
      );
      hasCleanPool = true;
    }
  }

  for (const P of allB1) {
    assert.equal(P.up, null, `B1 region ${P.id} unexpectedly kept P.up`);
    assert.equal(P.pillars, null, `B1 region ${P.id} unexpectedly kept scatter pillars`);
    assert.ok(
      ['dry', 'ankle', 'pools'].includes(P.water),
      `B1 region ${P.id} used noisy contour water "${P.water}"`
    );
    if (P.water === 'pools') assert.equal(P.pool.algo, 'rects');
  }

  assert.ok(hasRegularPillar, 'expected regular grid or rows pillars to remain present');
  assert.ok(hasPillarPool, 'expected regular pillarpool archetype to remain present');
  assert.ok(hasCleanPool, 'expected clean geometric pools to remain present');
});

test('cleanTerrain + noScatterPillars preserves reachability to all 4 landmarks, exit, and 12 items (seed 28)', () => {
  const world = new World(28, { cleanTerrain: true, noScatterPillars: true });
  assert.equal(world.zones.length, 4);
  assert.equal(world.items.length, 12);

  const pts = [SPAWN, ...world.zones, world.exit, ...world.items];
  const x0 = Math.floor(Math.min(...pts.map((p) => p.x)) - 64);
  const x1 = Math.ceil(Math.max(...pts.map((p) => p.x)) + 64);
  const z0 = Math.floor(Math.min(...pts.map((p) => p.z)) - 64);
  const z1 = Math.ceil(Math.max(...pts.map((p) => p.z)) + 64);
  const ok = world.reachFrom([[Math.floor(SPAWN.x), Math.floor(SPAWN.z), 0]], x0, z0, x1, z1);
  const reachable = (x, z, lv) => {
    const tx = Math.floor(x), tz = Math.floor(z);
    if (lv !== undefined) return ok(tx, tz, lv);
    return ok(tx, tz, 0) || ok(tx, tz, 1);
  };

  for (const item of world.items) {
    const tx = Math.floor(item.x), tz = Math.floor(item.z);
    const tile = item.up ? world.upTypeAt(tx, tz) : world.typeAt(tx, tz);
    assert.equal(tile, FLOOR, `item ${item.id} not on dry floor`);
    assert.ok(reachable(item.x, item.z), `item ${item.id} unreachable from spawn`);
  }

  for (const zone of world.zones) {
    let entered = false;
    for (let dz = -16; dz < 16 && !entered; dz++) {
      for (let dx = -16; dx < 16 && !entered; dx++) {
        entered = reachable(zone.x + dx, zone.z + dz);
      }
    }
    assert.ok(entered, `zone ${zone.index} unreachable from spawn`);
  }

  assert.ok(reachable(world.exit.x, world.exit.z, 0) || reachable(world.exit.x, world.exit.z, 1), 'exit unreachable from spawn');

  // Verify at least one clean shallow pool exists near spawn (within 4 chunks)
  let poolTiles = 0;
  for (let cz = -3; cz <= 3; cz++) for (let cx = -3; cx <= 3; cx++) {
    const L = world.layout(cx, cz);
    if (L.kind !== 'region') continue;
    for (let i = 0; i < 256; i++) if (L.tiles[i] === SHALLOW) poolTiles++;
  }
  assert.ok(poolTiles >= 20, `expected clean shallow pools near spawn, got ${poolTiles} tiles`);
});

test('cleanTerrain Plan B keeps rectangular pools, order-independent layout, and exact column shoreline state', () => {
  const opts = { cleanTerrain: true, noScatterPillars: true };
  const a = new World(28, opts);
  const b = new World(28, opts);
  const coords = [];
  for (let cz = -4; cz <= 4; cz++) for (let cx = -4; cx <= 4; cx++) coords.push([cx, cz]);
  const fwd = coords.map(([cx, cz]) => layoutHash(a.layout(cx, cz)));
  const rev = [...coords].reverse().map(([cx, cz]) => layoutHash(b.layout(cx, cz))).reverse();
  assert.deepEqual(fwd, rev, 'cleanTerrain Plan B layout must be independent of chunk load order');

  for (const P of a.regions.params.values()) {
    if (P.water === 'pools') assert.equal(P.pool.algo, 'rects', `1F region ${P.id} pool must be rects`);
  }

  let dryCount = 0, wetCount = 0, nonBoundaryTouch = 0;
  for (let cz = -3; cz <= 3; cz++) for (let cx = -3; cx <= 3; cx++) {
    const L = a.layout(cx, cz);
    if (L.kind !== 'region') continue;
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const i = z * 16 + x, wx = L.ox + x, wz = L.oz + z;
      if (L.tiles[i] !== WALL || !(L.form[i] & FORM_CYL)) continue;
      const gw = groundWater(L, i);
      const isWet = gw === gw;
      assert.equal(isWet, L.wet[i] === 1, `column (${wx},${wz}) groundWater must match recorded wet flag`);
      if (isWet) wetCount++; else dryCount++;

      // Ignore region boundary intersections; independent columns must keep clear of square walls.
      const rid = a.regions.tileId(wx, wz);
      let isBoundary = false;
      for (const [dx, dz] of DIRS) if (a.regions.tileId(wx + dx, wz + dz) !== rid) isBoundary = true;
      if (!isBoundary) {
        for (const [dx, dz] of DIRS) {
          const [M, j] = a.cellOf(wx + dx, wz + dz);
          if (M.tiles[j] === WALL && !(M.form[j] & FORM_CYL)) nonBoundaryTouch++;
        }
      }
    }
  }
  assert.ok(dryCount > 0 && wetCount > 0, `expected both dry and wet columns, got dry=${dryCount}, wet=${wetCount}`);
  assert.equal(nonBoundaryTouch, 0, `expected 0 non-boundary round columns touching square walls, got ${nonBoundaryTouch}`);
});
