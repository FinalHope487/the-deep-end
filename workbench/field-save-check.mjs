// node workbench/field-save-check.mjs : what js/field-save.js makes of saves, whole and broken
import assert from 'node:assert/strict';
import { parseSave, newSeed, SEEDS } from '../js/field-save.js';
import { EXIT_MARK } from '../js/field-areas.js';

const good = { v: 1, seed: 67, at: { x: 12.5, y: -2.4, z: 300, yaw: 1 }, goal: 2, seconds: 61, distance: 900, slides: 1 };
const of = (o) => parseSave(JSON.stringify(o));
assert.deepEqual(of(good), { seed: 67, at: { x: 12.5, y: -2.4, z: 300, yaw: 1, pitch: 0 }, goal: 2, seconds: 61, distance: 900, slides: 1 });
for (const bad of [null, '', '{', '[]', '7', 'null']) assert.equal(parseSave(bad), null);
assert.equal(of({ ...good, v: 2 }), null);
assert.equal(of({ ...good, seed: 'x' }), null);
assert.equal(of({ ...good, seed: -1 }), null);
assert.equal(of({ ...good, at: { x: 1, y: 2 } }).at, null);          // a broken place: the start, the rest is kept
assert.equal(of({ ...good, at: { ...good.at, x: 1e9 } }).at, null);
assert.equal(of({ ...good, goal: EXIT_MARK }).goal, EXIT_MARK);
assert.equal(of({ ...good, goal: 99 }).goal, EXIT_MARK);
assert.equal(of({ ...good, seconds: -5, distance: 'far' }).seconds, 0);
for (const v of [0, 0.5, 0.999]) { const s = newSeed(() => v); assert.ok(Number.isInteger(s) && s >= 0 && s < 2 ** 32); }
assert.ok(!SEEDS.includes(newSeed(() => 0.5)));   // (any world, not only the checked ones)
console.log('PASS field-save');
