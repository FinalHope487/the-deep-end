// Broad 0.5 m sampling. Use route-check for actual mover integration.
import assert from 'node:assert/strict';
import { buildWeave, weave } from './js/trials/weave.js';
import { createWorld } from './js/move/world.js';
import { makeSolid } from './js/geometry.js';
import { initialState, dryStart, createSim, advance } from './js/move/mover.js';
import fs from 'node:fs';

const feel = JSON.parse(fs.readFileSync(new URL('./looks/feel/mid.json', import.meta.url)));
const signatures = new Set(), areas = [];
for (let seed = 1; seed <= 256; seed++) {
  const plan = weave(seed), room = buildWeave(seed), world = createWorld(room), solid = makeSolid(room);
  assert.deepEqual(plan, weave(seed));
  signatures.add(JSON.stringify(plan.decks));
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
  const stacked = [...points.values()].map(list => list.filter(n => n.seen));
  assert(stacked.some(list => list.length > 1 && list[0].y === 0), 'no water under route ' + seed);
  if (plan.tier === 2) assert(stacked.some(list => list.length === 3), 'missing triple crossing ' + seed);
  areas.push(stacked.filter(list => list.length > 1).length / 4);
}
console.log('256 seeds OK, unique structures', signatures.size, 'overlap m²', Math.min(...areas), Math.max(...areas));
