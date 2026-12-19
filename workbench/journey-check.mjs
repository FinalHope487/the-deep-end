// Automated local verification for the four-zone journey (?journey=<seed>).
//   node workbench/journey-check.mjs [--seeds=28,29,48] [--no-bake]
// Verifies determinism, multi-seed layout & route diversity, Format 2 + joinRooms validity,
// real mover (step/resolve/ledgeStop) continuous traversal from Start -> Z1 -> Z2 -> 2F Z3 -> B1 Z4 -> Exit,
// side-branch exploration, full backtracking, early-exit rejection, post-completion walking, and m2-low bake timing.
// Writes replayable route manifest to work/agy/four-journey/evidence/replay-routes.json for Codex browser acceptance.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createJourneyGen, JOURNEY_ZONES, JOURNEY_DEFAULT_REACH } from './js/journey-gen.js';
import { createJourneyState } from './js/journey-state.js';
import { loadSheetRoom } from './js/join-rooms.js';
import { decide, shiftOf, toWorld, cameraIn, windowSheet } from './js/world-stream.js';
import { createWorld } from './js/move/world.js';
import { step, initialState, FIXED_DT } from './js/move/mover.js';
import { fillDefaults } from './js/params.js';
import { mergeLamps, lampSamples, effectiveLamps } from './js/kit/lamp-math.js';
import { bake } from './js/bake-worker.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const { values: opt } = parseArgs({
  options: {
    seeds: { type: 'string', default: '1,2,34,28,29,48' },
    corpus: { type: 'string', default: '1024' },
    'no-bake': { type: 'boolean', default: false },
  },
});

const SEEDS = opt.seeds.split(',').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n >= 1);
const CORPUS_MAX = Number(opt.corpus);
const roomFileCache = new Map();
const readRoom = async (id) => {
  if (!roomFileCache.has(id)) roomFileCache.set(id, fs.readFileSync(path.join(here, 'rooms', `${id}.room.json`), 'utf8'));
  return roomFileCache.get(id);
};
const feel = fillDefaults('feel', JSON.parse(fs.readFileSync(path.join(here, 'looks', 'feel', 'mid.json'), 'utf8')));
const journeySheet = JSON.parse(fs.readFileSync(path.join(here, 'sheets', 'journey.json'), 'utf8'));
const lightPreset = fillDefaults('light', JSON.parse(fs.readFileSync(path.join(here, 'looks', 'light', `${journeySheet.light}.json`), 'utf8')));
const materialPreset = fillDefaults('material', JSON.parse(fs.readFileSync(path.join(here, 'looks', 'material', `${journeySheet.material}.json`), 'utf8')));

let total = 0, fails = 0;
function report(label, ok, detail = '') {
  total++;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
}

// 0.5 m grid A* pathfinder strictly respecting real move/world.js collision, stepHeight, eyeHeight, and ledgeStop.
function findLocalPath(world, room, startX, startZ, startY, goalX, goalZ, goalRadius = 0.75) {
  const stepM = 0.5;
  const cols = Math.ceil(room.w / stepM);
  const rows = Math.ceil(room.d / stepM);
  const toKey = (ix, iz) => iz * cols + ix;
  const toWorldPt = (ix, iz) => [(ix + 0.5) * stepM, (iz + 0.5) * stepM];
  const sx = Math.max(0, Math.min(cols - 1, Math.floor(startX / stepM)));
  const sz = Math.max(0, Math.min(rows - 1, Math.floor(startZ / stepM)));
  const gx = Math.max(0, Math.min(cols - 1, Math.floor(goalX / stepM)));
  const gz = Math.max(0, Math.min(rows - 1, Math.floor(goalZ / stepM)));

  const startKey = toKey(sx, sz);
  const gScore = new Map([[startKey, 0]]);
  const cameFrom = new Map();
  const yAt = new Map([[startKey, startY]]);
  const closed = new Set();

  // Simple binary heap priority queue
  const heap = [[0, startKey, sx, sz]];
  const push = (item) => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[i], heap[m]] = [heap[m], heap[i]];
        i = m;
      }
    }
    return top;
  };

  const dirs = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1]];
  let reached = null;
  while (heap.length) {
    const [, key, ix, iz] = pop();
    if (closed.has(key)) continue;
    closed.add(key);
    const [px, pz] = toWorldPt(ix, iz);
    if (Math.hypot(px - goalX, pz - goalZ) <= goalRadius || (ix === gx && iz === gz)) {
      reached = key;
      break;
    }
    const curY = yAt.get(key);
    const curG = gScore.get(key);
    for (const [dx, dz, cost] of dirs) {
      const nx = ix + dx, nz = iz + dz;
      if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
      const nKey = toKey(nx, nz);
      if (closed.has(nKey)) continue;
      const [wx, wz] = toWorldPt(nx, nz);
      const ny = world.groundHeight(wx, wz, curY + feel.stepHeight);
      if (!Number.isFinite(ny)) continue;
      if (Math.abs(ny - curY) > feel.stepHeight + 1e-6) continue;
      if (world.blocked(wx, wz, curY, feel.radius, feel.stepHeight, feel.eyeHeight)) continue;
      if (world.blocked(wx, wz, ny, feel.radius, feel.stepHeight, feel.eyeHeight)) continue;
      // Avoid deep water (> 0.6 m) so navigation prefers safe shore / shallow wade paths
      const wd = world.waterDepth(wx, wz, ny + feel.stepHeight);
      if (wd > 0.6) continue;
      const stepPenalty = wd > 0.05 ? cost * 1.15 : cost;
      const tent = curG + stepPenalty;
      if (tent < (gScore.get(nKey) ?? Infinity)) {
        gScore.set(nKey, tent);
        cameFrom.set(nKey, key);
        yAt.set(nKey, ny);
        const h = Math.hypot(nx - gx, nz - gz);
        push([tent + h, nKey, nx, nz]);
      }
    }
  }
  if (reached === null) return null;
  const pts = [];
  let cur = reached;
  while (cur !== undefined) {
    const iz = Math.floor(cur / cols), ix = cur % cols;
    pts.push(toWorldPt(ix, iz));
    cur = cameFrom.get(cur);
  }
  pts.reverse();
  pts.push([goalX, goalZ]);
  return pts;
}

// Drive the REAL game physics mover (step() in mover.js) along a sequence of local waypoints.
// Returns { ok, steps, maxDelta, maxWaterDepth, maxWallResidual, trace }.
function walkWaypointsPhysically(sim, world, waypoints, onStep) {
  let totalSteps = 0;
  let maxDelta = 0;
  let maxWaterDepth = 0;
  let maxWallResidual = 0;
  const trace = [];
  // Continuous step bound: physical move + legal world.resolve() push-out on stair risers (strictly catches any teleport)
  const maxStepDelta = feel.radius + feel.walkSpeed * 1.8 * FIXED_DT * 2;

  for (let wi = 0; wi < waypoints.length; wi++) {
    const [tx, tz] = waypoints[wi];
    const tol = wi === waypoints.length - 1 ? 0.45 : 0.4;
    let budget = 3600; // 30 seconds at 120 Hz per waypoint segment
    while (budget-- > 0) {
      const s = sim.state;
      const dx = tx - s.x, dz = tz - s.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= tol) break;

      // Orient yaw toward target and push forward (moveZ = +1) with Shift run for fast deterministic check
      const targetYaw = Math.atan2(-dx, -dz);
      const prevX = s.x, prevZ = s.z;
      const next = step({ ...s, yaw: targetYaw }, { moveX: 0, moveZ: 1, lookDX: 0, lookDY: 0, run: true }, feel, world, FIXED_DT);
      const delta = Math.hypot(next.x - prevX, next.z - prevZ);
      if (delta > maxDelta) maxDelta = delta;
      if (delta > maxStepDelta) {
        return { ok: false, reason: `discontinuous step delta ${delta.toFixed(4)} m > ${maxStepDelta.toFixed(4)} m`, steps: totalSteps, maxDelta, maxWaterDepth, maxWallResidual, trace };
      }
      // Verify body never penetrates solid geometry (resolved at the step's active feetY, and centre stays on floor!)
      const chk = world.resolve(next.x, next.z, s.y, feel.radius, feel.stepHeight, feel.eyeHeight);
      const residual = Math.hypot(chk.x - next.x, chk.z - next.z);
      if (residual > maxWallResidual) maxWallResidual = residual;
      const cx = Math.floor(next.x / world.unit), cz = Math.floor(next.z / world.unit);
      if (residual > 0.02 || !world.isFloor(cx, cz) || !Number.isFinite(next.y)) {
        return { ok: false, reason: `wall penetration residual ${residual.toFixed(4)} m (onFloor=${world.isFloor(cx, cz)}) at (${next.x.toFixed(2)}, ${next.y.toFixed(2)}, ${next.z.toFixed(2)})`, steps: totalSteps, maxDelta, maxWaterDepth, maxWallResidual, trace };
      }
      if (next.waterDepth > maxWaterDepth) maxWaterDepth = next.waterDepth;
      sim.state = next;
      totalSteps++;
      if (totalSteps % 60 === 0) trace.push([Number(next.x.toFixed(2)), Number(next.y.toFixed(2)), Number(next.z.toFixed(2))]);
      if (onStep) {
        const stop = onStep(next);
        if (stop) return { ok: true, steps: totalSteps, maxDelta, maxWaterDepth, maxWallResidual, trace, stoppedEarly: true };
      }
    }
    const finalDist = Math.hypot(tx - sim.state.x, tz - sim.state.z);
    if (finalDist > tol + 0.35) {
      return { ok: false, reason: `failed to reach waypoint [${tx.toFixed(2)}, ${tz.toFixed(2)}], stopped at [${sim.state.x.toFixed(2)}, ${sim.state.z.toFixed(2)}] (y=${sim.state.y.toFixed(2)}, dist=${finalDist.toFixed(2)})`, steps: totalSteps, maxDelta, maxWaterDepth, maxWallResidual, trace };
    }
  }
  return { ok: true, steps: totalSteps, maxDelta, maxWaterDepth, maxWallResidual, trace };
}

// Walk across a sequence of room indices using REAL world-stream window swaps and REAL mover physics!
async function simulateJourneyWalk(gen, roomSequence, jState, reach = JOURNEY_DEFAULT_REACH) {
  let curRoomIdx = roomSequence[0];
  let win = gen.window(curRoomIdx, reach);
  let room = await loadSheetRoom(windowSheet(win, gen.sun), readRoom);
  let world = createWorld(room);
  const startCam = cameraIn(room, gen, curRoomIdx, win.origin);
  const sim = { state: initialState(world, startCam.pos[0], startCam.pos[2], startCam.pos[1], 0, 0) };

  const eventsAll = [];
  let swaps = 0;
  let maxSwapDrift = 0;
  let maxDelta = 0;
  let maxWaterDepth = 0;
  let maxWallResidual = 0;
  let totalPhysicsSteps = 0;
  const worldWaypoints = [];
  const zoneSnapshots = new Map();

  const recordStep = (s) => {
    const [wx, wz] = toWorld(s.x, s.z, win.origin, room.unit);
    const evs = jState.update(wx, s.y, wz);
    for (const ev of evs) {
      eventsAll.push(ev);
      if (ev.type === 'zone-arrived' && !zoneSnapshots.has(ev.zone.id)) {
        zoneSnapshots.set(ev.zone.id, {
          zone: ev.zone.id,
          name: ev.zone.name,
          floorLabel: ev.zone.floorLabel,
          roomIndex: gen.roomAt(wx, wz),
          worldPos: [Number(wx.toFixed(2)), Number(s.y.toFixed(2)), Number(wz.toFixed(2))],
        });
      }
    }
  };
  recordStep(sim.state);

  async function doSwapIfNeeded() {
    const d = decide({ gen, reach, origin: win.origin, unit: room.unit, current: curRoomIdx, members: win.members, pendingMembers: null }, sim.state.x, sim.state.z);
    curRoomIdx = d.room;
    if (d.act !== 'swap') return;
    const beforeW = toWorld(sim.state.x, sim.state.z, win.origin, room.unit);
    const nextWin = d.win;
    const nextRoom = await loadSheetRoom(windowSheet(nextWin, gen.sun), readRoom);
    const nextWorld = createWorld(nextRoom);
    const [dx, dz] = shiftOf(win.origin, nextWin.origin, room.unit);
    sim.state = { ...sim.state, x: sim.state.x + dx, z: sim.state.z + dz };
    win = nextWin;
    room = nextRoom;
    world = nextWorld;
    swaps++;
    const afterW = toWorld(sim.state.x, sim.state.z, win.origin, room.unit);
    const drift = Math.hypot(afterW[0] - beforeW[0], afterW[1] - beforeW[1]);
    if (drift > maxSwapDrift) maxSwapDrift = drift;
  }

  for (let stepIdx = 1; stepIdx < roomSequence.length; stepIdx++) {
    const targetRoomIdx = roomSequence[stepIdx];
    const camKey = `n${targetRoomIdx}-main`;
    const cam = room.cameras[camKey];
    if (!cam) {
      return { ok: false, reason: `target room ${targetRoomIdx} not in current window [${win.members.join(',')}]` };
    }
    const targetLocal = targetRoomIdx === gen.exitIndex
      ? [(gen.exitTrigger.x0 + gen.exitTrigger.x1) / 2 - win.origin[0] * room.unit, (gen.exitTrigger.z0 + gen.exitTrigger.z1) / 2 - win.origin[1] * room.unit]
      : [cam.pos[0], cam.pos[2]];

    const pathPts = findLocalPath(world, room, sim.state.x, sim.state.z, sim.state.y, targetLocal[0], targetLocal[1]);
    if (!pathPts) {
      return { ok: false, reason: `no walkable path in window [${win.members.join(',')}] from (${sim.state.x.toFixed(1)},${sim.state.z.toFixed(1)},y=${sim.state.y.toFixed(2)}) to room ${targetRoomIdx} (${targetLocal[0].toFixed(1)},${targetLocal[1].toFixed(1)})` };
    }
    const res = walkWaypointsPhysically(sim, world, pathPts, recordStep);
    if (!res.ok) return { ok: false, reason: `towards room ${targetRoomIdx}: ${res.reason}` };
    totalPhysicsSteps += res.steps;
    maxDelta = Math.max(maxDelta, res.maxDelta);
    maxWaterDepth = Math.max(maxWaterDepth, res.maxWaterDepth);
    maxWallResidual = Math.max(maxWallResidual, res.maxWallResidual);

    const [wx, wz] = toWorld(sim.state.x, sim.state.z, win.origin, room.unit);
    worldWaypoints.push({ roomIndex: targetRoomIdx, zone: gen.placed[targetRoomIdx].zone, pos: [Number(wx.toFixed(2)), Number(sim.state.y.toFixed(2)), Number(wz.toFixed(2))] });
    await doSwapIfNeeded();
  }

  return {
    ok: true,
    swaps,
    maxSwapDrift,
    maxDelta,
    maxWaterDepth,
    maxWallResidual,
    totalPhysicsSteps,
    events: eventsAll,
    worldWaypoints,
    zoneSnapshots: Object.fromEntries(zoneSnapshots),
    finalWindow: { win, room, world, sim },
  };
}

// ---- 0. Zone label & 1..1024 corpus sweep ----
report(
  'zones: floorLabel is not duplicated at the start of zone name',
  JOURNEY_ZONES.every((z) => !z.name.startsWith(z.floorLabel)),
  JOURNEY_ZONES.map((z) => `${z.floorLabel} ${z.name}`).join(' | '),
);

// Check physical connectivity between every port of a single room using real move/world.js collision rules.
function roomWalkable(room, ports) {
  if (ports.length < 2) return true;
  const world = createWorld(room);
  const inside = (p) => {
    const mid = (p.from + p.to) / 2;
    if (p.wall === 'W') return [2.5, mid];
    if (p.wall === 'E') return [room.w - 2.5, mid];
    if (p.wall === 'N') return [mid, 2.5];
    return [mid, room.d - 2.5];
  };
  const targets = ports.map(inside);
  const stepM = 0.5;
  const cols = Math.ceil(room.w / stepM), rows = Math.ceil(room.d / stepM);
  const toKey = (ix, iz) => iz * cols + ix;
  const toPt = (ix, iz) => [(ix + 0.5) * stepM, (iz + 0.5) * stepM];
  const sx = Math.floor(targets[0][0] / stepM), sz = Math.floor(targets[0][1] / stepM);
  const sy = world.groundHeight(targets[0][0], targets[0][1], ports[0].floor + feel.stepHeight);
  if (!Number.isFinite(sy)) return false;
  const seen = new Map([[toKey(sx, sz), sy]]);
  const q = [[sx, sz, sy]];
  for (let i = 0; i < q.length; i++) {
    const [ix, iz, curY] = q[i];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = ix + dx, nz = iz + dz;
      if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
      const nk = toKey(nx, nz);
      if (seen.has(nk)) continue;
      const [wx, wz] = toPt(nx, nz);
      const ny = world.groundHeight(wx, wz, curY + feel.stepHeight);
      if (!Number.isFinite(ny) || Math.abs(ny - curY) > feel.stepHeight + 1e-6) continue;
      if (world.blocked(wx, wz, curY, feel.radius, feel.stepHeight, feel.eyeHeight)) continue;
      if (world.blocked(wx, wz, ny, feel.radius, feel.stepHeight, feel.eyeHeight)) continue;
      if (world.waterDepth(wx, wz, ny + feel.stepHeight) > 0.6) continue;
      seen.set(nk, ny);
      q.push([nx, nz, ny]);
    }
  }
  for (let i = 1; i < targets.length; i++) {
    const tx = Math.floor(targets[i][0] / stepM), tz = Math.floor(targets[i][1] / stepM);
    if (!seen.has(toKey(tx, tz))) return false;
  }
  return true;
}

if (Number.isInteger(CORPUS_MAX) && CORPUS_MAX > 0) {
  console.log(`\n=== Corpus Sweep (1..${CORPUS_MAX}) ===`);
  const tCorpus = performance.now();
  let corpusOk = 0, fallbackCount = 0, badBranches = 0, blockedCount = 0, maxCorpusLamps = 0, firstErr = '';
  const startText = await readRoom('journey-start');
  const exitText = await readRoom('journey-exit');
  for (let s = 1; s <= CORPUS_MAX; s++) {
    try {
      const g = createJourneyGen(s, { startText, exitText, fresh: true });
      if (g.layoutMode === 'east-fallback') fallbackCount++;
      const bz = new Set(g.branchNodes.map((b) => b.zone));
      if (!['z1', 'z2', 'z3', 'z4'].every((z) => bz.has(z))) {
        badBranches++;
        if (!firstErr) firstErr = `seed ${s}: missing branches (${[...bz].join(',')})`;
        continue;
      }
      const parsedMap = await g.validateAll(readRoom, { checkDoorways: true });
      let seedWalkOk = true;
      for (const n of g.mainlineNodes) {
        if (n.role === 'start' || n.role === 'exit') continue;
        const pr = parsedMap.get(n.i);
        if (!roomWalkable(pr, pr.ports)) {
          seedWalkOk = false;
          blockedCount++;
          if (!firstErr) firstErr = `seed ${s} room ${n.i} (${n.zone}:${n.role}) ports not physically connected`;
          break;
        }
      }
      if (!seedWalkOk) continue;
      if (s <= 64) {
        for (const n of g.placed) {
          const w = g.window(n.i, JOURNEY_DEFAULT_REACH);
          const count = w.assembly.rooms.reduce((sum, m) => {
            const idx = Number(m.id.slice(1));
            return sum + (parsedMap.get(idx)?.lamps.length ?? 0);
          }, 0);
          if (count > maxCorpusLamps) maxCorpusLamps = count;
          if (count > 16 && !firstErr) firstErr = `seed ${s} window ${n.i} (reach=${JOURNEY_DEFAULT_REACH}) has ${count} lamps > 16`;
        }
      }
      corpusOk++;
    } catch (e) {
      if (!firstErr) firstErr = `seed ${s}: ${e.message}`;
    }
  }
  const corpusMs = Math.round(performance.now() - tCorpus);
  report(
    `corpus 1..${CORPUS_MAX}: all seeds build, have 4-zone branches, pass validateAll, stay physically connected, and fit reach=${JOURNEY_DEFAULT_REACH} lamps (max ${maxCorpusLamps}/16)`,
    corpusOk === CORPUS_MAX && badBranches === 0 && blockedCount === 0 && maxCorpusLamps <= 16,
    firstErr || `${corpusOk}/${CORPUS_MAX} ok (${CORPUS_MAX - fallbackCount} normal, ${fallbackCount} east-fallback, maxLamps=${maxCorpusLamps}/16) in ${corpusMs} ms`,
  );
}

// ---- Main Focused Real-Movement Execution ----
const replayManifest = { generatedAt: new Date().toISOString(), seeds: {} };
const signatures = [];
const routeFingerprints = [];

for (const seed of SEEDS) {
  console.log(`\n=== Seed ${seed} ===`);
  const genA = createJourneyGen(seed, { fresh: true });
  const genB = createJourneyGen(seed, { fresh: true });
  const roomsIdentical = genA.placed.every((n) => (n.role === 'start' || n.role === 'exit' ? true : genA.buildRoomText(n.i) === genB.buildRoomText(n.i)));
  report(`seed ${seed}: fresh uncached generation reproduces identical layout and rooms (${genA.layoutMode})`, genA !== genB && genA.layoutSignature === genB.layoutSignature && roomsIdentical);
  signatures.push(genA.layoutSignature);

  // 1. Validate every room, port link, and joined doorway + B1 lamp/camera eye clearance
  let validRooms = false, validErr = '', b1Guided = true, b1Clear = true, b1ClearDetail = '';
  try {
    const parsedMap = await genA.validateAll(readRoom, { checkDoorways: true });
    validRooms = parsedMap.size === genA.placed.length;
    for (const n of genA.placed.filter((x) => x.zone === 'z4' || x.role === 'descent')) {
      const pr = parsedMap.get(n.i);
      const cam = pr.cameras.main;
      if (n.zone === 'z4' && n.main && (pr.lamps.length < 2 || Math.max(...pr.lamps.map((l) => l.strength)) < 24)) b1Guided = false;
      const b1EyeY = 1.5 + feel.eyeHeight; // 3.10 m on B1 dry shore
      for (const [li, l] of pr.lamps.entries()) {
        // Every B1 lamp (all lamps in z4 rooms, plus the B1-level lamp in descent) must stand >= 1.0 m above B1 eye (3.10 m)
        // and >= 1.0 m in 3D from the room's main camera, inside open interior floor cells (clear of outer-wall doorway lintels).
        const isB1Lamp = n.zone === 'z4' || l.pos[0] > 18;
        if (!isB1Lamp) continue;
        const dyEye = l.pos[1] - b1EyeY;
        const dCam = Math.hypot(l.pos[0] - cam.pos[0], l.pos[1] - cam.pos[1], l.pos[2] - cam.pos[2]);
        const cx = Math.floor(l.pos[0] / pr.unit), cz = Math.floor(l.pos[2] / pr.unit);
        const insideOpen = cx >= 2 && cx <= pr.w - 3 && cz >= 2 && cz <= pr.d - 3 && pr.plan[cz]?.[cx] === '.';
        if (dyEye < 1.0 - 1e-6 || dCam < 1.0 - 1e-6 || !insideOpen || l.pos[1] >= pr.ceiling) {
          b1Clear = false;
          if (!b1ClearDetail) b1ClearDetail = `room ${n.i} lamp ${li} at [${l.pos.join(',')}]: dyEye=${dyEye.toFixed(2)}m, dCam=${dCam.toFixed(2)}m, insideOpen=${insideOpen}`;
        }
      }
    }
  } catch (e) { validErr = e.message; }
  report(`seed ${seed}: all ${genA.placed.length} rooms parse cleanly, ports match, and joined doorways validate`, validRooms, validErr);
  report(`seed ${seed}: B1 cisterns have multi-point shore & doorway guiding lights`, b1Guided);
  report(`seed ${seed}: B1 lamps stay >= 1.0 m above eye/camera and clear of doorway lintels`, b1Clear, b1ClearDetail);

  // 2. Validate every reach=1 window joins cleanly & stays within MAX_LAMPS (16)
  let winOk = true, maxLampsSeen = 0, winErr = '';
  for (const node of genA.placed) {
    try {
      const w = genA.window(node.i, JOURNEY_DEFAULT_REACH);
      const r = await loadSheetRoom(windowSheet(w, genA.sun), readRoom);
      const merged = mergeLamps(undefined, r.lamps);
      if (merged.length > maxLampsSeen) maxLampsSeen = merged.length;
    } catch (e) { winOk = false; winErr = `room ${node.i}: ${e.message}`; break; }
  }
  report(`seed ${seed}: all ${genA.placed.length} sliding windows join cleanly (max lamps ${maxLampsSeen}/16)`, winOk && maxLampsSeen <= 16, winErr);

  // 3. Verify side branches exist in all 4 zones
  const branchZones = new Set(genA.branchNodes.map((b) => b.zone));
  report(`seed ${seed}: side branches present across all 4 zones (${genA.branchNodes.length} branches)`, ['z1', 'z2', 'z3', 'z4'].every((z) => branchZones.has(z)), `zones: ${[...branchZones].sort().join(',')}`);

  // 4. Early exit rejection check (must NOT complete if fewer than 4 zones visited!)
  const earlyState0 = createJourneyState(genA);
  const et = genA.exitTrigger;
  const exMid = (et.x0 + et.x1) / 2, ezMid = (et.z0 + et.z1) / 2;
  const ev0 = earlyState0.update(exMid, 2.25, ezMid, genA.exitIndex);
  const locked0 = ev0.find((e) => e.type === 'exit-locked');
  report(`seed ${seed}: early exit with 0 zones visited is rejected`, !earlyState0.completed && locked0 && locked0.missing.length === 4, locked0 ? `missing=${locked0.missing.length}` : 'no exit-locked event');

  const earlyState3 = createJourneyState(genA);
  // Credit only z1, z2, z4 (skip z3!) then step into exit
  const rZ1 = genA.placed.find((n) => n.zone === 'z1' && n.main);
  const rZ2 = genA.placed.find((n) => n.zone === 'z2' && n.main);
  const rZ4 = genA.placed.find((n) => n.zone === 'z4' && n.main);
  earlyState3.update(rZ1.off[0] + 3, 3.75, rZ1.off[1] + 3, rZ1.i);
  earlyState3.update(rZ2.off[0] + 3, 4.5, rZ2.off[1] + 3, rZ2.i);
  earlyState3.update(rZ4.off[0] + 2, 1.5, rZ4.off[1] + 2, rZ4.i);
  const ev3 = earlyState3.update(exMid, 2.25, ezMid, genA.exitIndex);
  const locked3 = ev3.find((e) => e.type === 'exit-locked');
  report(`seed ${seed}: early exit missing Z3 is rejected`, !earlyState3.completed && locked3 && locked3.missing.length === 1 && locked3.missing[0].id === 'z3', locked3 ? `missing=${locked3.missing.map((z) => z.id).join(',')}` : 'no exit-locked');

  // 5. Real physical walk: Start -> all mainline rooms -> visit a real side branch & return -> Exit!
  const mainOrder = genA.mainlineNodes.map((n) => n.i);
  // Insert a real side-branch excursion (host -> branch -> host) in Zone 1 so we verify branch entry + exit too!
  const z1Branch = genA.branchNodes.find((b) => b.zone === 'z1');
  const z1HostIdx = Object.values(z1Branch.links)[0].to;
  const routeWithBranch = [];
  for (const rId of mainOrder) {
    routeWithBranch.push(rId);
    if (rId === z1HostIdx) routeWithBranch.push(z1Branch.i, z1HostIdx);
  }

  const jState = createJourneyState(genA);
  const walkRes = await simulateJourneyWalk(genA, routeWithBranch, jState, JOURNEY_DEFAULT_REACH);
  const snap = jState.snapshot();
  report(
    `seed ${seed}: real mover walks Start -> Z1(w/ branch) -> Z2 -> 2F Z3 -> B1 Z4 -> Exit without clipping/teleport`,
    walkRes.ok && snap.completed && snap.visited.length === 4 && snap.visitedBranchCount >= 1 && walkRes.maxSwapDrift < 0.01 && walkRes.maxWaterDepth <= 0.6,
    walkRes.ok
      ? `dist=${snap.distanceWalked}m, swaps=${walkRes.swaps}, maxWater=${walkRes.maxWaterDepth.toFixed(2)}m, Z3_maxY=${snap.zoneElevations.z3?.maxY}m, Z4_minY=${snap.zoneElevations.z4?.minY}m`
      : walkRes.reason,
  );

  // Verify true vertical elevation separation (2F strictly above 1F, B1 strictly below 1F!)
  const elevOk = walkRes.ok
    && snap.zoneElevations.z1?.minY >= 3.4 && snap.zoneElevations.z1?.maxY <= 4.0
    && snap.zoneElevations.z3?.minY >= 6.25 && snap.zoneElevations.z3?.maxY >= 6.75
    && snap.zoneElevations.z4?.maxY <= 1.75 && snap.zoneElevations.z4?.minY >= 1.1;
  report(`seed ${seed}: genuine multi-floor elevation (1F=${snap.zoneElevations.z1?.maxY}m, 2F=${snap.zoneElevations.z3?.maxY}m, B1=${snap.zoneElevations.z4?.minY}m)`, elevOk);

  // 6. Post-completion continued movement & FULL BACKTRACKING (Exit -> Z4 -> stairs UP to 2F Z3 -> stairs DOWN to 1F Z2 -> Z1 -> Start)
  if (walkRes.ok) {
    const revOrder = [...mainOrder].reverse();
    const { win, room, world, sim } = walkRes.finalWindow;
    // First walk a short loop inside Exit and back to Z4, verifying continued movement after completion
    const distBeforeCont = jState.distanceWalked;
    const prevRoomIdx = revOrder[1];
    const prevCam = room.cameras[`n${prevRoomIdx}-main`];
    const contPath = findLocalPath(world, room, sim.state.x, sim.state.z, sim.state.y, prevCam.pos[0], prevCam.pos[2]);
    const contWalk = contPath ? walkWaypointsPhysically(sim, world, contPath, (s) => {
      const [wx, wz] = toWorld(s.x, s.z, win.origin, room.unit);
      jState.update(wx, s.y, wz);
    }) : { ok: false, reason: 'no path back out of exit' };
    report(`seed ${seed}: after completion, player keeps walking freely back into Z4 while completed stays true`, contWalk.ok && jState.completed && jState.distanceWalked > distBeforeCont + 5, contWalk.ok ? `+${(jState.distanceWalked - distBeforeCont).toFixed(1)}m` : contWalk.reason);

    // Full reverse journey from Exit all the way back to Start!
    const backState = createJourneyState(genA);
    const backRes = await simulateJourneyWalk(genA, revOrder, backState, JOURNEY_DEFAULT_REACH);
    report(`seed ${seed}: full backtracking Exit -> B1 -> 2F -> 1F -> Start succeeds`, backRes.ok && backState.snapshot().visited.length === 4, backRes.ok ? `backDist=${backState.snapshot().distanceWalked}m, swaps=${backRes.swaps}` : backRes.reason);

    routeFingerprints.push(JSON.stringify(walkRes.worldWaypoints.map((p) => p.pos)));

    // Build viewpoint manifest for Codex real-browser screenshot verification
    const viewpoints = [];
    for (const zDef of [{ id: 'start', name: '起點前廳', floorLabel: '1F' }, ...JOURNEY_ZONES, { id: 'exit', name: '發光出口', floorLabel: 'B1' }]) {
      const node = zDef.id === 'start'
        ? genA.placed[genA.startIndex]
        : zDef.id === 'exit'
          ? genA.placed[genA.exitIndex]
          : genA.mainlineNodes.find((n) => n.zone === zDef.id && n.role !== 'ascent' && n.role !== 'descent');
      const wObj = genA.window(node.i, JOURNEY_DEFAULT_REACH);
      const rObj = await loadSheetRoom(windowSheet(wObj, genA.sun), readRoom);
      const cam = rObj.cameras[`n${node.i}-main`];
      const wx = cam.pos[0] + wObj.origin[0], wz = cam.pos[2] + wObj.origin[1];
      const lx = cam.look[0] + wObj.origin[0], lz = cam.look[2] + wObj.origin[1];
      viewpoints.push({
        zone: zDef.id,
        name: zDef.name,
        floorLabel: zDef.floorLabel,
        roomIndex: node.i,
        roomFile: node.file,
        worldPos: [Number(wx.toFixed(2)), Number(cam.pos[1].toFixed(2)), Number(wz.toFixed(2))],
        worldLook: [Number(lx.toFixed(2)), Number(cam.look[1].toFixed(2)), Number(lz.toFixed(2))],
      });
    }
    replayManifest.seeds[seed] = {
      url: `/?journey=${seed}`,
      totalRooms: genA.placed.length,
      mainlineRooms: genA.mainlineNodes.length,
      branchRooms: genA.branchNodes.length,
      measuredWalkDistanceM: snap.distanceWalked,
      zoneElevations: snap.zoneElevations,
      viewpoints,
      routeWaypoints: walkRes.worldWaypoints,
    };
  }
}

// Multi-seed diversity assertions across 28, 29, 48
report(`multi-seed: all ${SEEDS.length} seeds produce distinct macro layouts`, new Set(signatures).size === SEEDS.length, `${new Set(signatures).size}/${SEEDS.length} unique`);
report(`multi-seed: all ${SEEDS.length} seeds produce distinct walked routes`, new Set(routeFingerprints).size === SEEDS.length, `${new Set(routeFingerprints).size}/${SEEDS.length} unique`);

// Pace (short / normal / long) corpus sweep & real-movement distance scaling check on Seed 28
console.log('\n=== Pace Scaling Check (short / normal / long) ===');
const paceStartText = await readRoom('journey-start');
const paceExitText = await readRoom('journey-exit');
const paceDists = {};
for (const pace of ['short', 'long']) {
  let okCount = 0, fbCount = 0, pErr = '';
  for (let s = 1; s <= 64; s++) {
    try {
      const pg = createJourneyGen(s, { pace, startText: paceStartText, exitText: paceExitText, fresh: true });
      if (pg.layoutMode === 'east-fallback') fbCount++;
      const bz = new Set(pg.branchNodes.map((b) => b.zone));
      if (!['z1', 'z2', 'z3', 'z4'].every((z) => bz.has(z))) throw new Error(`seed ${s} pace ${pace}: missing branches`);
      await pg.validateAll(readRoom, { checkDoorways: true });
      okCount++;
    } catch (e) {
      if (!pErr) pErr = `seed ${s}: ${e.message}`;
    }
  }
  report(`pace ${pace}: corpus 1..64 builds with 4-zone branches and valid doorways`, okCount === 64, pErr || `${okCount}/64 ok (${64 - fbCount} normal, ${fbCount} east-fallback)`);

  const g28p = createJourneyGen(28, { pace, fresh: true });
  const mainOrder = g28p.mainlineNodes.map((n) => n.i);
  const st = createJourneyState(g28p);
  const res = await simulateJourneyWalk(g28p, mainOrder, st, JOURNEY_DEFAULT_REACH);
  const snap = st.snapshot();
  paceDists[pace] = snap.distanceWalked;
  report(
    `pace ${pace}: Seed 28 real mover walks Start -> 4 zones -> Exit`,
    res.ok && snap.completed && snap.visited.length === 4 && res.maxSwapDrift < 0.01 && res.maxWaterDepth <= 0.6,
    res.ok ? `rooms=${g28p.mainlineNodes.length}, dist=${snap.distanceWalked}m, swaps=${res.swaps}, maxWater=${res.maxWaterDepth.toFixed(2)}m` : res.reason,
  );
}
const normDist28 = replayManifest.seeds[28]?.measuredWalkDistanceM;
if (Number.isFinite(normDist28)) {
  report(
    'pace scaling: Seed 28 walk distance strictly increases short < normal < long',
    paceDists.short < normDist28 && normDist28 < paceDists.long,
    `short=${paceDists.short}m < normal(w/branch)=${normDist28}m < long=${paceDists.long}m`,
  );
}

// Lighting/Bake sanity & speed check on Seed 28 across all key zones (using journey.json quality)
if (!opt['no-bake']) {
  const bakeQ = journeySheet.quality || 'fast';
  console.log(`\n=== Lighting Bake Check (Seed 28, m2 ${bakeQ}, reach=${JOURNEY_DEFAULT_REACH}) ===`);
  const gen28 = createJourneyGen(28);
  const sampleNodes = [
    gen28.placed[gen28.startIndex],
    gen28.mainlineNodes.find((n) => n.zone === 'z1' && n.role === 'hall'),
    gen28.mainlineNodes.find((n) => n.zone === 'z2' && n.role === 'courtyard'),
    gen28.mainlineNodes.find((n) => n.zone === 'z3' && n.role === 'pipe'),
    gen28.mainlineNodes.find((n) => n.zone === 'z4' && n.role === 'cistern'),
    gen28.placed[gen28.exitIndex],
  ];
  const lin = (c) => c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const matLin = {
    tileSize: materialPreset.tileSize,
    wall: lin(materialPreset.wall),
    ceiling: lin(materialPreset.ceiling),
    floor: lin(materialPreset.floor),
    groutWidth: materialPreset.groutWidth,
    groutColor: lin(materialPreset.groutColor),
    componentFinish: materialPreset.componentFinish,
    gloss: materialPreset.gloss,
    glossRoughness: materialPreset.glossRoughness,
    finishes: Object.fromEntries(Object.entries(materialPreset.finishes || {}).map(([n, f]) => [n, { ...f, colour: lin(f.colour), ...(f.groutColour ? { groutColour: lin(f.groutColour) } : null) }])),
  };
  for (const node of sampleNodes) {
    const t0 = performance.now();
    const w = gen28.window(node.i, JOURNEY_DEFAULT_REACH);
    const r = await loadSheetRoom(windowSheet(w, gen28.sun), readRoom);
    const lit = effectiveLamps(mergeLamps(undefined, r.lamps).filter((l) => l.lights), lightPreset.lampGain);
    const out = bake(r, { method: 'm2', indirect: true, quality: bakeQ, light: lightPreset, matLin, lamps: lampSamples(lit), baked: [], shade: false, water: { deep: true }, fallback: true });
    const ms = Math.round(performance.now() - t0);
    report(`bake m2-${bakeQ} window ${node.zone} (room ${node.i}, ${w.members.length} rooms)`, Boolean(out.lightmap) && ms < 5000, `${ms} ms, atlas ${out.lightmap.width}x${out.lightmap.height}`);
  }
}

// Write replayable route manifest for Codex real-browser screenshot verification
const evidenceDir = path.join(repo, 'work', 'agy', 'four-journey', 'evidence');
fs.mkdirSync(evidenceDir, { recursive: true });
const manifestPath = path.join(evidenceDir, 'replay-routes.json');
fs.writeFileSync(manifestPath, JSON.stringify(replayManifest, null, 2) + '\n');
console.log(`\nWrote replay route manifest: ${manifestPath}`);

console.log(`\n${total - fails}/${total} PASS${fails ? `, ${fails} FAIL` : ''}`);
if (fails) process.exitCode = 1;
