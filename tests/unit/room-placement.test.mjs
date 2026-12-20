import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadPack, walkRoom, planWorld, waterStats } from '../../workbench/room-acceptance.mjs';
import { MAIN_ROOMS } from '../../workbench/js/v1-room-adapter.js';

const pack = loadPack();

test('the committed room index lists exactly the main rooms, each with an entrance', () => {
  const index = JSON.parse(readFileSync(new URL('../../workbench/room-index.json', import.meta.url), 'utf8'));
  assert.deepEqual(index.map((r) => r.key), MAIN_ROOMS);
  assert.deepEqual(index.filter((r) => r.error), []);
});

test('the player walks into every main room and back out', () => {
  const failed = MAIN_ROOMS.map((k) => [k, walkRoom(pack, 28, k)]).filter(([, r]) => !r.ok);
  assert.deepEqual(failed, []);
});

test('ordinary pools are whole rectangles, and share 0 leaves none', () => {
  assert.deepEqual(waterStats(planWorld(pack, 28)).bad, []);
  assert.equal(waterStats(planWorld(pack, 28, { share: 0 })).bodies, 0);
});
