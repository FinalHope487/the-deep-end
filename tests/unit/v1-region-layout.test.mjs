import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { World } from '../../js/world.js';
import { siteReferenceRoom, roomFits } from '../../js/reference-room.js';
import { planDoors, planPoolRoom, poolRoomTile, REUSE_DOOR_W, REUSE_LONG_WALL } from '../../js/region-layout.js';

const line = (text) => [...text].map((c) => c === '#');
const draw = (wall) => wall.map((w) => (w ? '#' : '.')).join('');
// planDoors answers which metres to open
const after = (text, pick) => { const wall = line(text), open = planDoors(wall, pick); return wall.map((w, i) => w && !open[i]); };

test('planDoors widens narrow gaps, drops slivers and cuts doorways into long walls', () => {
  assert.equal(draw(after('#####.#####')), '#####..####');
  assert.equal(draw(after('####..#..####')), '####.....####');
  const long = after('#'.repeat(24), 0.5);
  const gap = draw(long).match(/\.+/)[0];
  assert.equal(gap.length, REUSE_DOOR_W);
  assert.ok(long.slice(0, 2).every(Boolean) && long.slice(-2).every(Boolean));
  assert.ok(REUSE_LONG_WALL < 24);
});

test('planDoors only opens metres that are wall', () => {
  for (let n = 0; n < 2000; n++) {
    const wall = Array.from({ length: 4 + (n % 40) }, (_, i) => ((n * 2654435761 + i * 40503) >>> 3) % 5 !== 0);
    planDoors(wall, (n % 10) / 10).forEach((w, i) => assert.ok(!w || wall[i], `case ${n}`));
  }
});

test('a pool room needs a whole block of its region round it, and has two doorways round a pool', () => {
  const blocks = (w, d) => Array.from({ length: w * d }, (_, i) => [i % w, Math.floor(i / w)]);
  assert.equal(planPoolRoom(blocks(4, 6), 4, () => false), null);
  assert.equal(planPoolRoom(blocks(5, 6), 4, () => true), null);
  const R = planPoolRoom(blocks(5, 6), 4, () => false, 0);
  assert.deepEqual([R.x, R.z, R.w, R.d], [4, 4, 12, 16]);
  const count = { wall: 0, pool: 0, floor: 0 };
  for (let z = R.z; z < R.z + R.d; z++) for (let x = R.x; x < R.x + R.w; x++) count[poolRoomTile(R, x, z)]++;
  assert.equal(count.pool, 6 * 10);
  assert.equal(count.wall, 2 * 12 + 2 * 14 - 2 * REUSE_DOOR_W);
  assert.equal(poolRoomTile(R, R.x - 1, R.z), null);
});

test('two author-room sites keep apart and both have a side doorway', () => {
  const room = JSON.parse(readFileSync(new URL('../../workbench/rooms/pool15.room.json', import.meta.url)));
  for (const seed of [28, 42]) {
    const world = new World(seed, { cleanTerrain: true, noScatterPillars: true });
    const a = siteReferenceRoom(world, room), b = siteReferenceRoom(world, room, [a]);
    assert.ok(Math.abs(a.cx - b.cx) >= 3 || Math.abs(a.cz - b.cz) >= 2, `seed ${seed}: apart`);
    for (const s of [a, b]) assert.ok(roomFits(world, s.cx, s.cz) && s.side >= 1, `seed ${seed}: site ${s.cx},${s.cz}`);
  }
});
