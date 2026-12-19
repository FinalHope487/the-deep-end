// Four-zone journey progression & completion state machine. Pure Functional Core: no DOM, no three.js.
// Tracks real physical arrival in each zone (checking both room membership and true floor elevation),
// rejects early exit attempts until all 4 mainline zones are genuinely visited, and allows continuous
// exploration and backtracking even after completion.
import { JOURNEY_ZONES, JOURNEY_EXIT_ZONE } from './journey-gen.js';

const ZONE_BY_ID = new Map(JOURNEY_ZONES.map((z) => [z.id, z]));
const MAX_STEP_METRES = 2.0; // steps larger than this do not inflate walked distance

export function zoneMeta(zoneId) {
  if (zoneId === 'start') return { id: 'start', floorLabel: '1F', name: '起點前廳' };
  if (zoneId === 'exit') return JOURNEY_EXIT_ZONE;
  return ZONE_BY_ID.get(zoneId) ?? null;
}

export function createJourneyState(gen) {
  const visited = new Set(); // visited mainline zone ids ('z1'..'z4')
  const visitOrder = [];
  const visitedRooms = new Set();
  const visitedBranches = new Set();
  const zoneElevations = new Map(); // zoneId -> { minY, maxY } observed during real presence

  let currentZone = 'start';
  let currentRoom = gen.startIndex;
  let completed = false;
  let completedAtDistance = null;
  let distanceWalked = 0;
  let lastPos = null;
  let insideExitTrigger = false;
  let earlyExitAttempts = 0;

  function missingZones() {
    return JOURNEY_ZONES.filter((z) => !visited.has(z.id));
  }

  function inExitBox(wx, wy, wz) {
    const t = gen.exitTrigger;
    return wx >= t.x0 && wx <= t.x1 && wz >= t.z0 && wz <= t.z1 && wy >= t.minY;
  }

  // Update state from real player world coordinates (wx, wy, wz).
  // Returns list of discrete events emitted on this tick:
  //   { type: 'zone-arrived', zone }
  //   { type: 'zone-changed', zone }
  //   { type: 'branch-discovered', roomIndex, zone }
  //   { type: 'exit-locked', missing }
  //   { type: 'completed', distanceWalked, visitOrder }
  function update(wx, wy, wz, roomIndexHint = null) {
    const events = [];
    if (!Number.isFinite(wx) || !Number.isFinite(wy) || !Number.isFinite(wz)) return events;

    if (lastPos) {
      const step = Math.hypot(wx - lastPos[0], wz - lastPos[2]);
      if (step > 1e-4 && step <= MAX_STEP_METRES) distanceWalked += step;
    }
    lastPos = [wx, wy, wz];

    const rIdx = roomIndexHint !== null && roomIndexHint >= 0 ? roomIndexHint : gen.roomAt(wx, wz);
    if (rIdx < 0 || !gen.placed[rIdx]) return events;

    const node = gen.placed[rIdx];
    currentRoom = rIdx;
    visitedRooms.add(rIdx);

    if (!node.main && !visitedBranches.has(rIdx)) {
      visitedBranches.add(rIdx);
      events.push({ type: 'branch-discovered', roomIndex: rIdx, zone: zoneMeta(node.zone) });
    }

    // Determine effective zone with real elevation check for mainline zones.
    let nextZone = node.zone;
    const mainSpec = ZONE_BY_ID.get(node.zone);
    if (mainSpec) {
      // Elevation must genuinely match the zone (e.g., Z3 requires true 2F y >= 6.25; Z4 requires true B1 y <= 2.25).
      const elevOk = wy >= mainSpec.minY && wy <= mainSpec.maxY;
      // Note: ascent room (role='ascent') spans 1F->2F and belongs to z2; descent room (role='descent') spans 2F->B1 and belongs to z3.
      // Only mark Z3 arrived once physically on 2F (y >= 6.25), and Z4 once physically in B1 (y <= 2.25).
      if (elevOk) {
        const rec = zoneElevations.get(mainSpec.id) ?? { minY: wy, maxY: wy };
        rec.minY = Math.min(rec.minY, wy);
        rec.maxY = Math.max(rec.maxY, wy);
        zoneElevations.set(mainSpec.id, rec);

        if (!visited.has(mainSpec.id)) {
          visited.add(mainSpec.id);
          visitOrder.push(mainSpec.id);
          events.push({ type: 'zone-arrived', zone: mainSpec });
        }
      } else {
        // Still transitioning on a stairwell between floors: keep reporting the room's zone label without falsely crediting arrival.
        nextZone = currentZone;
      }
    }

    if (nextZone !== currentZone) {
      currentZone = nextZone;
      const meta = zoneMeta(currentZone);
      if (meta) events.push({ type: 'zone-changed', zone: meta });
    }

    // Exit sanctuary trigger check (only inside the glowing exit dais!)
    const nowInExit = rIdx === gen.exitIndex && inExitBox(wx, wy, wz);
    if (nowInExit && !insideExitTrigger) {
      insideExitTrigger = true;
      const missing = missingZones();
      if (missing.length === 0) {
        if (!completed) {
          completed = true;
          completedAtDistance = distanceWalked;
          events.push({ type: 'completed', distanceWalked, visitOrder: [...visitOrder] });
        }
      } else {
        earlyExitAttempts++;
        events.push({ type: 'exit-locked', missing });
      }
    } else if (!nowInExit) {
      insideExitTrigger = false;
    }

    return events;
  }

  function snapshot() {
    return {
      seed: gen.seed,
      pace: gen.pace,
      currentZone,
      currentZoneMeta: zoneMeta(currentZone),
      currentRoom,
      visited: [...visited],
      visitOrder: [...visitOrder],
      missing: missingZones().map((z) => z.id),
      visitedRoomCount: visitedRooms.size,
      visitedBranchCount: visitedBranches.size,
      totalMainlineRooms: gen.mainlineNodes.length,
      totalBranchRooms: gen.branchNodes.length,
      distanceWalked: Number(distanceWalked.toFixed(1)),
      completed,
      completedAtDistance: completedAtDistance === null ? null : Number(completedAtDistance.toFixed(1)),
      earlyExitAttempts,
      zoneElevations: Object.fromEntries([...zoneElevations.entries()].map(([k, v]) => [k, { minY: Number(v.minY.toFixed(2)), maxY: Number(v.maxY.toFixed(2)) }])),
    };
  }

  return {
    update,
    snapshot,
    get completed() { return completed; },
    get currentZone() { return currentZone; },
    get distanceWalked() { return distanceWalked; },
    get visited() { return visited; },
    missingZones,
  };
}
