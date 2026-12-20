import test from 'node:test';
import assert from 'node:assert/strict';
import { planRegionPool, hallsOfCell, compositionTile, COMPOSITIONS, PLAN_CELL } from '../../js/pool-plan.js';

const open = () => false;
const square = (n) => Array.from({ length: n * n }, (_, i) => [i % n, Math.floor(i / n)]);
const DRAW = { freq: 0.6, share: 0.65, roll: 0.1, shift: 0.5 };

test('a pool is one whole rectangle, at least 4 m wide, 1 m clear inside the walls', () => {
  const { rect } = planRegionPool(square(5), 4, open, DRAW);
  const [x0, z0, x1, z1] = rect;
  assert.ok(x1 - x0 >= 4 && z1 - z0 >= 4 && (x1 - x0) * (z1 - z0) >= 48);
  assert.ok(x0 >= 2 && z0 >= 2 && x1 <= 18 && z1 <= 18, String(rect));
});

test('no pool: small room, no share, lost draw, or reserved ground in it', () => {
  assert.equal(planRegionPool(square(2), 4, open, DRAW).rect, null);
  assert.equal(planRegionPool(square(5), 4, open, { ...DRAW, share: 0 }).rect, null);
  assert.equal(planRegionPool(square(5), 4, open, { ...DRAW, roll: 0.9 }).rect, null);
  assert.equal(planRegionPool(square(5), 4, (x, z) => x === 10 && z === 10, DRAW).rect, null);
});

test('every composition door leads through the wall ring, and only the doors', () => {
  for (const [name, C] of Object.entries(COMPOSITIONS)) {
    for (const [side, a, b] of C.doors) for (let t = a; t < b; t++) {
      const [u, v] = side === 'N' ? [t, -1] : side === 'S' ? [t, C.d] : side === 'W' ? [-1, t] : [C.w, t];
      assert.equal(compositionTile(C, u, v), 'floor', `${name} ${side} ${t}`);
    }
    assert.equal(compositionTile(C, -1, -1), 'wall', name);
  }
});

test('halls stay inside their cell, off taken ground and off each other, the same every time', () => {
  const rooms = [{ id: 'long-room', w: 20, d: 60 }, { id: 'small-room', w: 10, d: 12 }];
  for (let i = -6; i < 6; i++) for (let j = -6; j < 6; j++) {
    const list = hallsOfCell(28, i, j, rooms, open);
    assert.deepEqual(hallsOfCell(28, i, j, rooms, open), list);
    assert.ok(list.length >= 2, `${i},${j}: ${list.length}`);
    for (const h of list) {
      assert.ok(h.x >= i * PLAN_CELL && h.x + h.W <= (i + 1) * PLAN_CELL && h.z >= j * PLAN_CELL && h.z + h.D <= (j + 1) * PLAN_CELL);
      assert.ok(list.every((o) => o === h || o.x >= h.x + h.W || o.x + o.W <= h.x || o.z >= h.z + h.D || o.z + o.D <= h.z));
    }
    assert.deepEqual(hallsOfCell(28, i, j, rooms, () => true), []);
  }
});
