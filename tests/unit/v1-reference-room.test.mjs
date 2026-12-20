import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, SPAWN } from '../../js/world.js';
import { referenceLight } from '../../js/reference-room.js';
import { doorwayAxis } from '../../js/shapes.js';
import { CHUNK, WALL, SHALLOW } from '../../js/tiles.js';

// The authored pool15 room placed into the continuous v1 world (opt-in referenceRoom).
const room = JSON.parse(fs.readFileSync(new URL('../../workbench/rooms/pool15.room.json', import.meta.url), 'utf8'));
const opts = { cleanTerrain: true, noScatterPillars: true, noShortWalls: true, referenceRoom: room };

function tileAt(world, x, z) {
  const [L, i] = world.cellOf(x, z);
  return L.tiles[i];
}

for (const seed of [28, 42, 71]) {
  test(`pool15 keeps its plan and stays connected to every objective (seed ${seed})`, () => {
    const world = new World(seed, opts);
    const site = world.reference;
    assert.ok(site, 'no site found for the reference room');
    const { x1, z1, side } = site;
    // local (u, v) maps to world tile (x1 - u - 1, z1 - v - 1)
    const at = (u, v) => [x1 - u - 1, z1 - v - 1];
    room.grids.plan.forEach((row, v) => [...row].forEach((cell, u) => {
      const port = v === 0 && (u === side || u === side + 1);
      assert.equal(tileAt(world, ...at(u, v)), cell === '#' && !port ? WALL : SHALLOW, `tile u=${u} v=${v}`);
    }));

    for (const dx of [0, 1]) {
      const L = world.layout(site.cx + dx, site.cz);
      for (let z = 1; z < 15; z++) for (let x = 1; x < 15; x++) assert.equal(doorwayAxis(L, (i, j) => [L, j * 16 + i], x, z), -1, 'arch added to the authored plan');
    }

    const pts = [SPAWN, ...world.zones, world.exit, ...world.items, { x: x1, z: z1 }];
    const xs = pts.map(p => p.x), zs = pts.map(p => p.z);
    const ok = world.reachFrom([[Math.floor(SPAWN.x), Math.floor(SPAWN.z), 0]],
      Math.floor(Math.min(...xs)) - 64, Math.floor(Math.min(...zs)) - 64,
      Math.ceil(Math.max(...xs)) + 64, Math.ceil(Math.max(...zs)) + 64);
    const reach = (x, z) => ok(Math.floor(x), Math.floor(z), 0) || ok(Math.floor(x), Math.floor(z), 1);

    for (const [u, v, name] of [[2, 6, 'main view'], [27, 6, 'far end'], [2, 2, 'north bay'], [2, 13, 'south bay'], [side, 0, 'side door'], [-2, 7, 'sky court']]) {
      assert.ok(ok(...at(u, v), 0), `${name} unreachable from spawn`);
    }
    for (const item of world.items) assert.ok(reach(item.x, item.z), `item ${item.id} unreachable`);
    for (const zone of world.zones) {
      let entered = false;
      for (let dz = -CHUNK; dz < CHUNK && !entered; dz++) for (let dx = -CHUNK; dx < CHUNK && !entered; dx++) entered = reach(zone.x + dx, zone.z + dz);
      assert.ok(entered, `zone ${zone.index} unreachable`);
    }
    assert.ok(reach(world.exit.x, world.exit.z), 'exit unreachable');
  });
}

test('the room sun applies only inside the room and its court, mirrored with the plan', () => {
  const site = { room, opening: room.objects.find(o => o.type === 'opening'), x1: 48, z1: -16 };
  const inside = referenceLight(site, 45.5, -22.5);
  assert.deepEqual(inside.dir, [-0.8, -0.25, -0.35]);
  assert.equal(inside.portal.directOnly, true);
  assert.ok(inside.portal.outside.min[0] > site.x1, 'shadow cut must stay outside the opening');
  assert.ok(referenceLight(site, 50, -22.5), 'sky court keeps the room sun');
  for (const [x, z] of [[53, -22.5], [15, -22.5], [45, -15], [45, -33]]) assert.equal(referenceLight(site, x, z), null);
});
