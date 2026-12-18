// Broad 0.5 m sampling. Use route-check for actual mover integration.
import assert from 'node:assert/strict';
import { buildWeave, weave } from './js/trials/weave.js';
import { OPENNESS_LABELS, FLOOR_LABELS } from './js/trials/weave-v2.js';
import { measureSightlines } from './js/trials/weave-metrics.js';
import { createWorld } from './js/move/world.js';
import { buildSurfaces, FACE, makeSolid } from './js/geometry.js';
import { initialState, dryStart, createSim, advance } from './js/move/mover.js';
import fs from 'node:fs';

const feel = JSON.parse(fs.readFileSync(new URL('./looks/feel/mid.json', import.meta.url)));
const MESH_MAT = { floor: [0.5, 0.5, 0.5], wall: [0.5, 0.5, 0.5], ceiling: [0.5, 0.5, 0.5], tileSize: 0.25 };
const SOFFIT_MESH_SEEDS = new Set([1, 3, 19, 20, 21, 60]);
const soffitStats = { exposed: 0, supported: 0 };
const signatures = new Set(), areas = [], v2Summary = [], v2Groups = new Map();
const closedRoutes = new Map([[1, []], [2, []], [3, []]]);

function pointInTriXZ(px, pz, ax, az, bx, bz, cx, cz) {
  const s1 = (bx - ax) * (pz - az) - (bz - az) * (px - ax);
  const s2 = (cx - bx) * (pz - bz) - (cz - bz) * (px - bx);
  const s3 = (ax - cx) * (pz - cz) - (az - cz) * (px - cx);
  const hasNeg = s1 < -1e-7 || s2 < -1e-7 || s3 < -1e-7;
  const hasPos = s1 > 1e-7 || s2 > 1e-7 || s3 > 1e-7;
  return !(hasNeg && hasPos);
}

// Verify actual generated mesh underside for stair treads:
// exposed undersides must have downward-facing soffit triangles; supported ones must not emit coplanar faces.
function checkStairSoffits(seed, room, world, stats) {
  const surf = buildSurfaces(room, MESH_MAT);
  const { pos, nor, idx, cls } = surf;
  const downTrisByY = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const ay = pos[3 * a + 1], by = pos[3 * b + 1], cy = pos[3 * c + 1];
    if (Math.abs(ay - by) > 1e-5 || Math.abs(ay - cy) > 1e-5) continue;
    const ny = (nor[3 * a + 1] + nor[3 * b + 1] + nor[3 * c + 1]) / 3;
    if (ny > -0.99) continue;
    const ax = pos[3 * a], az = pos[3 * a + 2];
    const bx = pos[3 * b], bz = pos[3 * b + 2];
    const cx = pos[3 * c], cz = pos[3 * c + 2];
    const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    assert(crossY < -1e-9, `downward triangle has inverted winding in seed ${seed} at y=${ay}`);
    const key = Math.round(ay * 1000);
    let bucket = downTrisByY.get(key);
    if (!bucket) { bucket = []; downTrisByY.set(key, bucket); }
    bucket.push({
      ax, az, bx, bz, cx, cz,
      minX: Math.min(ax, bx, cx), maxX: Math.max(ax, bx, cx),
      minZ: Math.min(az, bz, cz), maxZ: Math.max(az, bz, cz),
      cls: cls[a], ny, crossY,
    });
  }
  for (const st of room.decks.filter(d => d.riseDir)) {
    const bucket = downTrisByY.get(Math.round(st.y0 * 1000)) ?? [];
    const tris = bucket.filter(tr => tr.maxX > st.x0 + 1e-6 && tr.minX < st.x1 - 1e-6 && tr.maxZ > st.z0 + 1e-6 && tr.minZ < st.z1 - 1e-6);
    for (let x = st.x0 + 0.125; x < st.x1 - 1e-6; x += 0.25) {
      for (let z = st.z0 + 0.125; z < st.z1 - 1e-6; z += 0.25) {
        const onGround = world.groundHeight(x, z) >= st.y0 - 1e-6;
        const onDeck = room.decks.some(o =>
          o !== st && o.y0 < st.y0 - 1e-6 && o.y1 >= st.y0 - 1e-6 &&
          x > o.x0 + 1e-6 && x < o.x1 - 1e-6 && z > o.z0 + 1e-6 && z < o.z1 - 1e-6
        );
        const supported = onGround || onDeck;
        const hit = tris.find(tr =>
          x >= tr.minX - 1e-6 && x <= tr.maxX + 1e-6 && z >= tr.minZ - 1e-6 && z <= tr.maxZ + 1e-6 &&
          pointInTriXZ(x, z, tr.ax, tr.az, tr.bx, tr.bz, tr.cx, tr.cz)
        );
        if (supported) {
          stats.supported++;
          assert(!hit, `coplanar stair underside face on supported tread in seed ${seed} at (${x}, ${st.y0}, ${z})`);
        } else {
          stats.exposed++;
          assert(hit, `missing stair underside soffit in seed ${seed} at (${x}, ${st.y0}, ${z})`);
          assert.equal(hit.cls, FACE.soffit, `stair underside must use FACE.soffit in seed ${seed}`);
        }
      }
    }
  }
}

function canonicalGraphSignature(n, edges, root) {
  if (n === 0) return 'empty';
  const adj = Array.from({ length: n }, () => new Set());
  for (const [u, v] of edges) {
    adj[u].add(v);
    adj[v].add(u);
  }
  if (n > 8) {
    const degs = adj.map(s => s.size).sort((a, b) => a - b);
    return `V${n}:E${edges.length}:R${adj[root]?.size ?? -1}:D${degs.join(',')}`;
  }
  const others = [];
  for (let i = 0; i < n; i++) if (i !== root) others.push(i);
  const perm = new Array(n);
  perm[0] = root;
  const used = new Array(others.length).fill(false);
  let best = null;
  function encode() {
    let code = '';
    for (let a = 0; a < n; a++) {
      for (let b = a + 1; b < n; b++) code += adj[perm[a]].has(perm[b]) ? '1' : '0';
    }
    return code;
  }
  function search(idx) {
    if (idx === n) {
      const code = encode();
      if (best === null || code < best) best = code;
      return;
    }
    for (let k = 0; k < others.length; k++) {
      if (used[k]) continue;
      used[k] = true;
      perm[idx] = others[k];
      search(idx + 1);
      used[k] = false;
    }
  }
  search(1);
  return `V${n}:E${edges.length}:${best}`;
}

// Measure real walkable route topology, forced wading, and detour on the 0.5 m walk graph
// (no variant labels, no room dimensions, invariant to X-mirroring).
function measureClosedRoute(room, points, width, camNodes) {
  const height = room.d * 2;
  const ground = new Uint8Array(width * height);
  for (const [key, nodes] of points) {
    if (nodes.some(n => n.seen && n.y <= room.floorStep + 1e-6)) ground[key] = 1;
  }

  const colWall = new Uint8Array(width);
  for (let i = 4; i < width - 4; i++) {
    let blocked = 0;
    for (let j = 2; j < height - 2; j++) if (!ground[j * width + i]) blocked++;
    if (blocked / (height - 4) >= 0.55) colWall[i] = 1;
  }
  const rowWall = new Uint8Array(height);
  for (let j = 4; j < height - 4; j++) {
    let blocked = 0;
    for (let i = 2; i < width - 2; i++) if (!ground[j * width + i]) blocked++;
    if (blocked / (width - 4) >= 0.55) rowWall[j] = 1;
  }

  const chamberOf = new Int32Array(width * height).fill(-1);
  const chamberSizes = [];
  for (let j = 2; j < height - 2; j++) {
    if (rowWall[j]) continue;
    for (let i = 2; i < width - 2; i++) {
      if (colWall[i]) continue;
      const k = j * width + i;
      if (!ground[k] || chamberOf[k] !== -1) continue;
      const cid = chamberSizes.length;
      const q = [k];
      chamberOf[k] = cid;
      for (let qi = 0; qi < q.length; qi++) {
        const cur = q[qi], ci = cur % width, cj = Math.floor(cur / width);
        for (const [di, dj] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const ni = ci + di, nj = cj + dj;
          if (ni < 2 || ni >= width - 2 || nj < 2 || nj >= height - 2) continue;
          if (colWall[ni] || rowWall[nj]) continue;
          const nk = nj * width + ni;
          if (!ground[nk] || chamberOf[nk] !== -1) continue;
          chamberOf[nk] = cid;
          q.push(nk);
        }
      }
      chamberSizes.push(q.length);
    }
  }

  const remap = new Map();
  let numChambers = 0;
  for (let c = 0; c < chamberSizes.length; c++) {
    if (chamberSizes[c] >= 8) remap.set(c, numChambers++);
  }
  for (let k = 0; k < chamberOf.length; k++) {
    chamberOf[k] = remap.has(chamberOf[k]) ? remap.get(chamberOf[k]) : -1;
  }

  const doorVisited = new Uint8Array(width * height);
  const edgeSet = new Set();
  const edges = [];
  for (let j = 2; j < height - 2; j++) {
    for (let i = 2; i < width - 2; i++) {
      const k = j * width + i;
      if (!ground[k] || chamberOf[k] !== -1 || doorVisited[k]) continue;
      const q = [k];
      doorVisited[k] = 1;
      const touched = new Set();
      for (let qi = 0; qi < q.length; qi++) {
        const cur = q[qi], ci = cur % width, cj = Math.floor(cur / width);
        for (const [di, dj] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const ni = ci + di, nj = cj + dj;
          if (ni < 2 || ni >= width - 2 || nj < 2 || nj >= height - 2) continue;
          const nk = nj * width + ni;
          if (!ground[nk]) continue;
          if (chamberOf[nk] !== -1) {
            touched.add(chamberOf[nk]);
          } else if (!doorVisited[nk]) {
            doorVisited[nk] = 1;
            q.push(nk);
          }
        }
      }
      const list = [...touched].sort((a, b) => a - b);
      for (let a = 0; a < list.length; a++) {
        for (let b = a + 1; b < list.length; b++) {
          const ek = `${list[a]}-${list[b]}`;
          if (!edgeSet.has(ek)) {
            edgeSet.add(ek);
            edges.push([list[a], list[b]]);
          }
        }
      }
    }
  }

  let rootChamber = chamberOf[camNodes.main.key];
  if (rootChamber === -1) {
    const seen = new Set([camNodes.main.key]);
    const q = [camNodes.main.key];
    for (let qi = 0; qi < q.length && rootChamber === -1; qi++) {
      const cur = q[qi];
      for (const delta of [-1, 1, width, -width]) {
        const nk = cur + delta;
        if (!ground[nk] || seen.has(nk)) continue;
        if (chamberOf[nk] !== -1) { rootChamber = chamberOf[nk]; break; }
        seen.add(nk);
        q.push(nk);
      }
    }
  }

  const cycleRank = edges.length - numChambers + 1;
  const topoSig = canonicalGraphSignature(numChambers, edges, rootChamber);

  // Shortest walkable path distance (metres) on full 3D walk graph.
  const dist = new Map([[camNodes.main, 0]]);
  const bq = [camNodes.main];
  for (let qi = 0; qi < bq.length; qi++) {
    const p = bq[qi], pd = dist.get(p);
    for (const delta of [-1, 1, width, -width]) {
      for (const next of points.get(p.key + delta) ?? []) {
        if (!next.seen || dist.has(next) || Math.abs(next.y - p.y) > feel.stepHeight) continue;
        dist.set(next, pd + 0.5);
        bq.push(next);
      }
    }
  }

  // O(V+E) 0-1 BFS for minimum water wading metres from main to every reachable 3D node.
  const minWater = new Map([[camNodes.main, 0]]);
  const dryQ = [camNodes.main];
  const wetQ = [];
  let wHead = 0;
  while (dryQ.length || wHead < wetQ.length) {
    const p = dryQ.length ? dryQ.pop() : wetQ[wHead++];
    const pw = minWater.get(p);
    for (const delta of [-1, 1, width, -width]) {
      for (const next of points.get(p.key + delta) ?? []) {
        if (!next.seen || Math.abs(next.y - p.y) > feel.stepHeight) continue;
        const stepW = next.y < 0.1 ? 0.5 : 0;
        const nw = pw + stepW;
        if (nw < (minWater.get(next) ?? Infinity)) {
          minWater.set(next, nw);
          if (stepW === 0) dryQ.push(next);
          else wetQ.push(next);
        }
      }
    }
  }

  const coord = node => [(node.key % width) / 2 + 0.25, Math.floor(node.key / width) / 2 + 0.25];
  const [mx, mz] = coord(camNodes.main);
  const metricFor = node => {
    const [tx, tz] = coord(node);
    const walk = dist.get(node);
    const euclid = Math.hypot(tx - mx, tz - mz);
    return {
      walk: +walk.toFixed(1),
      detour: +(walk / Math.max(1, euclid)).toFixed(2),
      minWater: +(minWater.get(node) ?? -1).toFixed(1),
    };
  };
  const deep = metricFor(camNodes.deep);
  const back = metricFor(camNodes.back);
  return {
    chambers: numChambers,
    doors: edges.length,
    cycleRank,
    topoSig,
    deep,
    back,
    minWaterMax: Math.max(deep.minWater, back.minWater),
    detourMax: Math.max(deep.detour, back.detour),
  };
}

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
  const camNodes = {};
  const targets = Object.entries(room.cameras).map(([name, { pos: [x, eye, z] }]) => {
    const s = initialState(world, x, z, eye, 0, 0);
    assert(Math.abs(s.y + feel.eyeHeight - eye) < 1e-6 && s.waterDepth === 0, 'camera floor ' + seed);
    assert.equal(dryStart(world, room.w, room.d, x, z, feel, eye), null);
    const node = points.get(at(x, z)).find(n => n.y === s.y);
    assert(node, 'camera clearance ' + seed);
    camNodes[name] = node;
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

  if (SOFFIT_MESH_SEEDS.has(seed)) checkStairSoffits(seed, room, world, soffitStats);

  // Sightline measurement using real solid geometry (makeSolid) for all v2 seeds (13..256).
  if (seed >= 13) {
    const sight = measureSightlines(room, solid, points, width, feel.eyeHeight, targets);
    const key = `${plan.openness}:${plan.floors}`;
    if (!v2Groups.has(key)) v2Groups.set(key, []);
    v2Groups.get(key).push({ seed, overlapArea, ...sight });
    if (seed >= 22 && plan.openness === 0) {
      closedRoutes.get(plan.floors).push({ seed, ...measureClosedRoute(room, points, width, camNodes) });
    }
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

assert(soffitStats.exposed > 0 && soffitStats.supported > 0, 'stair soffit check must cover both exposed and supported treads');

// Verify closed-room walkable route diversity for seeds 22..256 per floor.
// Uses real walkable chamber connectivity (mirror-invariant), cycle rank, forced wading, and detour.
for (let f = 1; f <= 3; f++) {
  const list = closedRoutes.get(f);
  const topoSigs = new Set(list.map(r => r.topoSig));
  const multiLoop = list.filter(r => r.cycleRank >= 2 && r.minWaterMax <= 0.5);
  const switchback = list.filter(r => r.cycleRank === 0 && r.detourMax >= 3.0 && r.minWaterMax <= 0.5);
  const forcedWade = list.filter(r => r.minWaterMax >= 8.0);
  assert(topoSigs.size >= 3,
    `closed ${f}F (seeds 22-256) has only ${topoSigs.size} distinct walkable chamber topologies (need >= 3): ${[...topoSigs].join(', ')}`);
  assert(multiLoop.length >= 1,
    `closed ${f}F (seeds 22-256) missing dry branching multi-loop route (cycleRank >= 2)`);
  assert(switchback.length >= 1,
    `closed ${f}F (seeds 22-256) missing dry forced switchback route (cycleRank === 0, detour >= 3.0)`);
  assert(forcedWade.length >= 1,
    `closed ${f}F (seeds 22-256) missing mandatory winding wading route (minWater >= 8 m)`);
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
console.log('\nClosed seeds 22-256 walkable route diversity (0.5 m walk graph):');
console.log('floor | n  | topologies | multiLoop(cyc>=2) | switchback(cyc=0) | forcedWade(>=8m)');
for (let f = 1; f <= 3; f++) {
  const list = closedRoutes.get(f);
  const topos = new Set(list.map(r => r.topoSig)).size;
  const loops = list.filter(r => r.cycleRank >= 2 && r.minWaterMax <= 0.5).length;
  const back = list.filter(r => r.cycleRank === 0 && r.detourMax >= 3.0 && r.minWaterMax <= 0.5).length;
  const wade = list.filter(r => r.minWaterMax >= 8.0).length;
  console.log(
    `${FLOOR_LABELS[f].padEnd(3)}   | ${String(list.length).padStart(2)} | ${String(topos).padStart(10)} | ` +
    `${String(loops).padStart(17)} | ${String(back).padStart(17)} | ${String(wade).padStart(16)}`
  );
}
