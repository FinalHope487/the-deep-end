// Broad 0.5 m sampling. Use route-check for actual mover integration.
import assert from 'node:assert/strict';
import { buildWeave, weave } from './js/trials/weave.js';
import { OPENNESS_LABELS, FLOOR_LABELS } from './js/trials/weave-v2.js';
import { measureSightlines } from './js/trials/weave-metrics.js';
import { createWorld } from './js/move/world.js';
import { makeSolid } from './js/geometry.js';
import { initialState, dryStart, createSim, advance } from './js/move/mover.js';
import fs from 'node:fs';

const feel = JSON.parse(fs.readFileSync(new URL('./looks/feel/mid.json', import.meta.url)));
const signatures = new Set(), areas = [], v2Summary = [], v2Groups = new Map();

for (let seed = 1; seed <= 256; seed++) {
  const plan = weave(seed), room = buildWeave(seed), world = createWorld(room), solid = makeSolid(room);
  assert.deepEqual(plan, weave(seed));
  signatures.add(JSON.stringify(plan.decks) + '|' + JSON.stringify(plan.source.grids));
  const width = room.w * 2, points = new Map(), queue = [];
  const at = (x, z) => Math.floor(z * 2) * width + Math.floor(x * 2);
  for (let j = 2; j < 2 * room.d - 2; j++) for (let i = 2; i < width - 2; i++) {
    const x = i / 2 + 0.25, z = j / 2 + 0.25;
    const levels = new Set([world.groundHeight(x, z)]);
    for (const b of room.deckCells.get(Math.floor(z) * room.w + Math.floor(x)) ?? []) {
      if (b.walk) levels.add(world.groundHeight(x, z, b.y1));
    }
    const nodes = [];
    for (const y of levels) {
      if (!Number.isFinite(y) || world.blocked(x, z, y, feel.radius, feel.stepHeight, feel.eyeHeight)) continue;
      assert(!solid(x, y + feel.eyeHeight, z), 'head inside solid ' + seed);
      if (y > 0.25) assert(solid(x, y - 0.01, z), 'missing slab ' + seed);
      nodes.push({ key: at(x, z), y });
    }
    points.set(at(x, z), nodes);
  }
  // Walk through both landings in both directions. A different staircase
  // can make all cameras reachable even when this exit is walled off.
  for (const b of room.decks.filter(box => box.lastTread)) {
    const z = b.riseDir === 1 ? b.z1 : b.z0;
    const landing = points.get(at(b.x0 + 1.5, z + b.riseDir * 0.25));
    assert(landing.some(n => n.y === b.y1), 'blocked stair exit ' + seed);
    const run = 2 * (b.y1 - b.y0);
    const foot = z - b.riseDir * (run + 0.5), top = z + b.riseDir * 0.5;
    for (const [from, to, y, target] of [[foot, top, b.y0, b.y1], [top, foot, b.y1, b.y0]]) {
      const sim = createSim(initialState(world, b.x0 + 1.5, from, y + feel.eyeHeight, to > from ? Math.PI : 0, 0));
      const intent = { moveX: 0, moveZ: 1, lookDX: 0, lookDY: 0, run: false };
      for (let t = 0; t < (run + 2) / feel.walkSpeed && Math.abs(sim.state.z - to) > 0.05; t += 0.02)
        advance(sim, intent, feel, world, 0.02);
      assert(Math.abs(sim.state.z - to) <= 0.05 && sim.state.y === target,
        'stair traversal seed ' + seed + ' from ' + from + ' to ' + to + ' stopped at ' + sim.state.z);
    }
  }
  const targets = Object.values(room.cameras).map(({ pos: [x, eye, z] }) => {
    const s = initialState(world, x, z, eye, 0, 0);
    assert(Math.abs(s.y + feel.eyeHeight - eye) < 1e-6 && s.waterDepth === 0, 'camera floor ' + seed);
    assert.equal(dryStart(world, room.w, room.d, x, z, feel, eye), null);
    const node = points.get(at(x, z)).find(n => n.y === s.y);
    assert(node, 'camera clearance ' + seed);
    return node;
  });
  // Verify forward walk from main camera moves freely (matches trial-shots.mjs).
  {
    const { pos: [mx, meye, mz], look: [lx, , lz] } = room.cameras.main;
    const yaw = Math.atan2(-(lx - mx), -(lz - mz));
    const sim = createSim(initialState(world, mx, mz, meye, yaw, 0));
    for (let t = 0; t < 1.2; t += 0.02) advance(sim, { moveX: 0, moveZ: 1, lookDX: 0, lookDY: 0, run: false }, feel, world, 0.02);
    assert(Math.hypot(sim.state.x - mx, sim.state.z - mz) > 0.4, 'main camera forward walk blocked ' + seed);
  }
  targets[0].seen = true;
  queue.push(targets[0]);
  for (const p of queue) for (const delta of [-1, 1, width, -width]) {
    for (const next of points.get(p.key + delta) ?? []) {
      if (next.seen || Math.abs(next.y - p.y) > feel.stepHeight) continue;
      next.seen = true;
      queue.push(next);
    }
  }
  assert(targets.every(t => t.seen), 'unreachable camera ' + seed);

  // Actual reachable floor levels vs expected floor count.
  const expectedFloors = room.expectedFloors;
  const hasWalkDeck = room.decks.some(b => b.walk);
  const slabLevels = new Set(room.decks.filter(b => b.walk && !b.riseDir).map(b => b.y1));
  const reachedNodes = [...points.values()].flat().filter(n => n.seen);
  const hasGround = reachedNodes.some(n => n.y <= room.floorStep + 1e-6);
  const reachedSlabs = new Set(reachedNodes.filter(n => slabLevels.has(n.y)).map(n => n.y));
  const actualFloors = (hasGround ? 1 : 0) + reachedSlabs.size;
  assert.equal(actualFloors, expectedFloors, `expected ${expectedFloors} floors, got ${actualFloors} for seed ${seed}`);

  const stacked = [...points.values()].map(list => list.filter(n => n.seen));
  const overlapArea = stacked.filter(list => list.length > 1).length / 4;
  if (expectedFloors === 1) {
    // Single-level exempts multi-level overlap ONLY when there truly is no walkable upper deck.
    assert(!hasWalkDeck, 'single-level seed has walkable deck ' + seed);
    assert.equal(overlapArea, 0, 'single-level seed has stacked overlap ' + seed);
  } else {
    assert(hasWalkDeck, 'multi-level seed missing walkable deck ' + seed);
    assert(stacked.some(list => list.length > 1 && list[0].y === 0), 'no water under route ' + seed);
    if (expectedFloors === 3) assert(stacked.some(list => list.length >= 3), 'missing triple crossing ' + seed);
    areas.push(overlapArea);
  }

  // Sightline measurement using real solid geometry (makeSolid) for all v2 seeds (13..256).
  if (seed >= 13) {
    const sight = measureSightlines(room, solid, points, width, feel.eyeHeight, targets);
    const key = `${plan.openness}:${plan.floors}`;
    if (!v2Groups.has(key)) v2Groups.set(key, []);
    v2Groups.get(key).push({ seed, overlapArea, ...sight });
    if (seed <= 21) {
      v2Summary.push({
        seed,
        open: OPENNESS_LABELS[plan.openness],
        floor: FLOOR_LABELS[plan.floors],
        dim: `${room.w}x${room.d}x${room.ceiling}`,
        overlap: overlapArea,
        ...sight,
      });
    }
  }
}

// Verify openness separation across all 13..256 seeds.
const avg = (list, k) => +(list.reduce((s, r) => s + r[k], 0) / list.length).toFixed(2);
for (let f = 1; f <= 3; f++) {
  const closed = v2Groups.get(`0:${f}`);
  const mixed = v2Groups.get(`1:${f}`);
  const open = v2Groups.get(`2:${f}`);
  assert(closed.length && mixed.length && open.length, `missing openness samples for ${f}F`);
  assert(avg(open, 'entryFwd') > avg(closed, 'entryFwd') * 3.0, `${f}F open entryFwd should far exceed closed`);
  assert(avg(open, 'entryMean') > avg(closed, 'entryMean') * 2.0, `${f}F open entryMean should exceed closed`);
  assert(avg(open, 'entryMean') > avg(mixed, 'entryMean') * 2.0, `${f}F open entryMean should exceed mixed entry`);
  assert(avg(closed, 'routeMean') < avg(mixed, 'routeMean') && avg(mixed, 'routeMean') < avg(open, 'routeMean'),
    `${f}F routeMean should increase from closed to mixed to open`);
  assert(avg(mixed, 'routeSpan') > avg(closed, 'routeSpan') * 1.2 && avg(mixed, 'routeSpan') > avg(open, 'routeSpan') * 1.3,
    `${f}F mixed routeSpan should exceed both closed and open`);
}

console.log('256 seeds OK, unique structures', signatures.size, 'multi-level overlap m²', Math.min(...areas), Math.max(...areas));
console.log('\nSeed 13-21 sightline comparison (makeSolid, metres):');
console.log('seed | openness | floor | dim        | overlap | entryFwd | entryMean | routeMin | routeMax | span  | ratio');
for (const r of v2Summary) {
  console.log(
    `${String(r.seed).padStart(4)} | ${r.open.padEnd(6)} | ${r.floor.padEnd(3)} | ${r.dim.padEnd(10)} | ` +
    `${String(r.overlap).padStart(7)} | ${String(r.entryFwd).padStart(8)} | ${String(r.entryMean).padStart(9)} | ` +
    `${String(r.routeMin).padStart(8)} | ${String(r.routeMax).padStart(8)} | ${String(r.routeSpan).padStart(5)} | ${String(r.routeRatio).padStart(5)}`
  );
}
console.log('\nSeeds 13-256 group averages (makeSolid, metres):');
console.log('group           | n  | entryFwd | entryMean | routeMean | routeMin | routeMax | span  | ratio');
for (let f = 1; f <= 3; f++) {
  for (let o = 0; o <= 2; o++) {
    const list = v2Groups.get(`${o}:${f}`);
    const label = `${OPENNESS_LABELS[o]}·${FLOOR_LABELS[f]}`;
    console.log(
      `${label.padEnd(11)} | ${String(list.length).padStart(2)} | ` +
      `${String(avg(list, 'entryFwd')).padStart(8)} | ${String(avg(list, 'entryMean')).padStart(9)} | ` +
      `${String(avg(list, 'routeMean')).padStart(9)} | ${String(avg(list, 'routeMin')).padStart(8)} | ` +
      `${String(avg(list, 'routeMax')).padStart(8)} | ${String(avg(list, 'routeSpan')).padStart(5)} | ${String(avg(list, 'routeRatio')).padStart(5)}`
    );
  }
}
