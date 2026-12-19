// Four-zone journey world generator (?journey=<seed>). Pure Functional Core: no DOM, no three.js.
// Produces a deterministic, port-joined, multi-elevation world (1F -> 1.5F -> 2F -> B1 -> Exit) with
// seed-driven macro turns, interior traversal archetypes, and explorable side branches.
// Compatible with world-stream.js (placed, window, roomAt) and join-rooms.js (Format 2 rooms).
import { rng } from './rng.js';
import { parseRoom, portsMatch } from './room.js';
import { joinRooms } from './join-rooms.js';

export const JOURNEY_UNIT = 1;
export const JOURNEY_CEILING = 9.5;
export const JOURNEY_FLOOR_STEP = 0.75;
export const JOURNEY_WATER_LEVEL = 3.7;
export const JOURNEY_SUN = [0.32, -1, 0.28];
export const JOURNEY_PORT_WIDTH = 3;
export const JOURNEY_PORT_HEIGHT = 2.6;
export const JOURNEY_DEFAULT_REACH = 2;
export const JOURNEY_MAX_REACH = 2;
export const JOURNEY_PACES = Object.freeze(['short', 'normal', 'long']);
export const JOURNEY_DEFAULT_PACE = 'normal';

export const JOURNEY_ZONES = Object.freeze([
  { id: 'z1', order: 1, floorLabel: '1F', name: '暖白淺水大廳', minY: 3.1, maxY: 4.5 },
  { id: 'z2', order: 2, floorLabel: '1F–1.5F', name: '陽光天井階梯高低池', minY: 3.0, maxY: 6.9 },
  { id: 'z3', order: 3, floorLabel: '2F', name: '冷色狹窄管道走廊', minY: 6.25, maxY: 7.4 },
  { id: 'z4', order: 4, floorLabel: 'B1', name: '深水黑池', minY: 0.9, maxY: 2.25 },
]);

export const JOURNEY_EXIT_ZONE = Object.freeze({
  id: 'exit',
  floorLabel: 'B1',
  name: '發光出口',
  minY: 1.95,
  maxY: 3.2,
});

const OPP = { N: 'S', S: 'N', E: 'W', W: 'E' };
const PORT_NAME = { N: 'north', S: 'south', E: 'east', W: 'west' };
const ROOM_ID_RE = /^journey-s([1-9]\d*)(?:-p(short|normal|long))?-r(\d+)$/;

export function tryParseJourneySeed(raw) {
  if (typeof raw === 'number') {
    if (!Number.isSafeInteger(raw) || raw < 1 || raw > 2147483647) {
      return { ok: false, error: `journey seed must be a positive integer (1..2147483647), got "${raw}"` };
    }
    return { ok: true, seed: raw };
  }
  const str = String(raw ?? '').trim();
  if (!/^[1-9]\d*$/.test(str)) {
    return { ok: false, error: `journey seed must be a positive integer, got "${raw}"` };
  }
  const n = Number(str);
  if (!Number.isSafeInteger(n) || n < 1 || n > 2147483647) {
    return { ok: false, error: `journey seed out of range (1..2147483647), got "${raw}"` };
  }
  return { ok: true, seed: n };
}

export function parseJourneySeed(raw) {
  const res = tryParseJourneySeed(raw);
  if (!res.ok) throw new Error(res.error);
  return res.seed;
}

export function parseJourneyReach(raw, fallback = JOURNEY_DEFAULT_REACH) {
  const value = raw === null || raw === undefined ? fallback : raw;
  if (typeof value === 'number') {
    if (Number.isInteger(value) && value >= 1 && value <= JOURNEY_MAX_REACH) return value;
    throw new Error(`journey reach must be 1..${JOURNEY_MAX_REACH}, got "${value}"`);
  }
  if (typeof value === 'string') {
    const str = value.trim();
    if (/^[1-9]\d*$/.test(str)) {
      const n = Number(str);
      if (n >= 1 && n <= JOURNEY_MAX_REACH) return n;
    }
  }
  throw new Error(`journey reach must be 1..${JOURNEY_MAX_REACH}, got "${value}"`);
}

export function parseJourneyPace(raw, fallback = JOURNEY_DEFAULT_PACE) {
  const value = raw === null || raw === undefined ? fallback : raw;
  if (typeof value === 'string') {
    const str = value.trim();
    if (JOURNEY_PACES.includes(str)) return str;
  }
  throw new Error(`journey pace must be one of "short", "normal", "long", got "${value}"`);
}

export function journeyBakeCacheKey(members, swapKey, pace = JOURNEY_DEFAULT_PACE) {
  if (!Array.isArray(members) || members.length === 0) {
    throw new Error('journey bake cache key requires a non-empty members array');
  }
  const resolvedPace = parseJourneyPace(pace);
  return `${resolvedPace}|${members.join(',')}|${swapKey}`;
}

export function isJourneyRoomId(id) {
  return ROOM_ID_RE.test(String(id ?? ''));
}

export function parseJourneyRoomId(id) {
  const m = ROOM_ID_RE.exec(String(id ?? ''));
  if (!m) return null;
  return { seed: Number(m[1]), pace: m[2] ?? JOURNEY_DEFAULT_PACE, index: Number(m[3]) };
}

const overlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;

// Helper to build one valid Format 2 room on a (w x d) cell grid.
function createRoomCanvas(id, w, d, baseFloorDigit, waterDefs = []) {
  const plan = Array.from({ length: d }, () => Array(w).fill('#'));
  const floor = Array.from({ length: d }, () => Array(w).fill(baseFloorDigit));
  const water = Array.from({ length: d }, () => Array(w).fill('.'));
  const objects = [{ type: 'sun', dir: JOURNEY_SUN }];
  for (const wd of waterDefs) objects.push({ type: 'water', id: wd.id, level: wd.level });

  const inInner = (x, z) => x >= 1 && x <= w - 2 && z >= 1 && z <= d - 2;
  const rect = (x0, z0, x1, z1, grid, ch) => {
    const ax = Math.max(1, Math.round(x0)), bx = Math.min(w - 2, Math.round(x1));
    const az = Math.max(1, Math.round(z0)), bz = Math.min(d - 2, Math.round(z1));
    for (let z = az; z <= bz; z++) for (let x = ax; x <= bx; x++) grid[z][x] = ch;
  };
  const carve = (x0, z0, x1, z1, fl = baseFloorDigit, wt = '.') => {
    rect(x0, z0, x1, z1, plan, '.');
    rect(x0, z0, x1, z1, floor, fl);
    rect(x0, z0, x1, z1, water, wt);
  };
  const wallBox = (x0, z0, x1, z1) => {
    const ax = Math.max(1, Math.round(x0)), bx = Math.min(w - 2, Math.round(x1));
    const az = Math.max(1, Math.round(z0)), bz = Math.min(d - 2, Math.round(z1));
    for (let z = az; z <= bz; z++) {
      for (let x = ax; x <= bx; x++) {
        if (aprons.has(z * w + x) || usedHeights.has(z * w + x)) continue;
        plan[z][x] = '#';
        water[z][x] = '.';
      }
    }
  };

  // Protected apron cells around ports so no platform, stairs, column, or wall encroaches.
  const aprons = new Set();
  const portSpecs = [];
  function addPort(wall, from, floorDigit) {
    const to = from + JOURNEY_PORT_WIDTH;
    for (let c = from; c < to; c++) {
      const cells = wall === 'W' ? [[0, c], [1, c], [2, c]]
        : wall === 'E' ? [[w - 1, c], [w - 2, c], [w - 3, c]]
          : wall === 'N' ? [[c, 0], [c, 1], [c, 2]]
            : [[c, d - 1], [c, d - 2], [c, d - 3]];
      for (let i = 0; i < cells.length; i++) {
        const [cx, cz] = cells[i];
        floor[cz][cx] = floorDigit;
        water[cz][cx] = '.';
        if (i > 0) plan[cz][cx] = '.';
        aprons.add(cz * w + cx);
      }
      // Keep 1-cell margin beside port inner cells free of platforms/stairs/walls
      for (const delta of [-1, JOURNEY_PORT_WIDTH]) {
        const s = from + delta;
        if (wall === 'W' || wall === 'E') {
          if (s >= 1 && s <= d - 2) aprons.add(s * w + (wall === 'W' ? 1 : w - 2));
        } else if (s >= 1 && s <= w - 2) {
          aprons.add((wall === 'N' ? 1 : d - 2) * w + s);
        }
      }
    }
    const name = PORT_NAME[wall];
    const spec = { type: 'port', name, wall, from, to, height: JOURNEY_PORT_HEIGHT };
    objects.push(spec);
    portSpecs.push({ ...spec, floorDigit });
    return spec;
  }

  // Dry anchor point 2 cells inside a port
  function portInside(p) {
    const mid = (p.from + p.to) / 2;
    if (p.wall === 'W') return [2.5, mid];
    if (p.wall === 'E') return [w - 2.5, mid];
    if (p.wall === 'N') return [mid, 2.5];
    return [mid, d - 2.5];
  }

  const usedHeights = new Set();
  const skylights = [];
  const floorHoles = [];
  const columns = [];
  const railings = [];
  const boxOver = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1e-4 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 1e-4;

  function canLift(x0, z0, x1, z1) {
    if (x0 < 1 || z0 < 1 || x1 > w - 2 || z1 > d - 2 || x0 > x1 || z0 > z1) return false;
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const k = z * w + x;
        if (plan[z][x] !== '.' || aprons.has(k) || usedHeights.has(k)) return false;
      }
    }
    return true;
  }

  function addPlatform(x0, z0, x1, z1, top, rawDigit = '0', wt = null) {
    if (!canLift(x0, z0, x1, z1)) return false;
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        floor[z][x] = rawDigit;
        if (wt !== null) water[z][x] = wt;
        usedHeights.add(z * w + x);
      }
    }
    objects.push({ type: 'platform', x: [x0, x1], z: [z0, z1], top });
    return true;
  }

  function addStairs(x0, z0, x1, z1, dir, from, to, steps, wt = '.') {
    if (!canLift(x0, z0, x1, z1)) return false;
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        floor[z][x] = '0';
        water[z][x] = wt;
        usedHeights.add(z * w + x);
      }
    }
    objects.push({ type: 'stairs', x: [x0, x1], z: [z0, z1], dir, from, to, steps });
    return true;
  }

  function addSkylight(x0, z0, x1, z1, { round = false } = {}) {
    const ax = Math.max(2, Math.round(x0)), bx = Math.min(w - 3, Math.round(x1));
    const az = Math.max(2, Math.round(z0)), bz = Math.min(d - 3, Math.round(z1));
    if (ax > bx || az > bz) return false;
    const wantRound = Boolean(round);
    if (wantRound && (bx - ax < 2 || bz - az < 2)) return false;
    for (let z = az; z <= bz; z++) for (let x = ax; x <= bx; x++) if (plan[z][x] !== '.') return false;
    const bounds = { x0: ax, x1: bx + 1, z0: az, z1: bz + 1 };
    for (const s of skylights) {
      if (ax - 1 <= s.x[1] && s.x[0] - 1 <= bx && az - 1 <= s.z[1] && s.z[0] - 1 <= bz) return false;
    }
    for (const c of columns) if (boxOver(bounds, c)) return false;
    const obj = wantRound
      ? { type: 'surfaceOpening', surface: 'ceiling', x: [ax, bx], z: [az, bz], round: true }
      : { type: 'surfaceOpening', surface: 'ceiling', x: [ax, bx], z: [az, bz], depth: 1 };
    skylights.push(obj);
    objects.push(obj);
    return true;
  }

  function addFloorShaft(x0, z0, x1, z1, depth, expectedDigit) {
    if (x0 < 2 || z0 < 2 || x1 > w - 3 || z1 > d - 3 || x0 > x1 || z0 > z1) return false;
    for (let z = z0 - 1; z <= z1 + 1; z++) {
      for (let x = x0 - 1; x <= x1 + 1; x++) {
        const k = z * w + x;
        if (plan[z][x] !== '.' || floor[z][x] !== expectedDigit || usedHeights.has(k) || aprons.has(k)) return false;
      }
    }
    const bounds = { x0, x1: x1 + 1, z0, z1: z1 + 1 };
    for (const h of floorHoles) {
      if (x0 - 1 <= h.x[1] && h.x[0] - 1 <= x1 && z0 - 1 <= h.z[1] && h.z[0] - 1 <= z1) return false;
    }
    for (const c of columns) if (boxOver(bounds, c)) return false;
    for (const r of railings) if (boxOver(bounds, r)) return false;
    const obj = { type: 'surfaceOpening', surface: 'floor', x: [x0, x1], z: [z0, z1], depth };
    floorHoles.push(obj);
    objects.push(obj);
    return true;
  }

  function addColumn(cx, cz, shape, baseSize, topSize, height, { flare = null } = {}) {
    const half = Math.max(baseSize, topSize) / 2;
    const bounds = { x0: cx - half, x1: cx + half, z0: cz - half, z1: cz + half };
    const x0 = Math.floor(bounds.x0 - 0.05), x1 = Math.floor(bounds.x1 + 0.05);
    const z0 = Math.floor(bounds.z0 - 0.05), z1 = Math.floor(bounds.z1 + 0.05);
    let fl = null;
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const k = z * w + x;
        if (!inInner(x, z) || plan[z][x] !== '.' || aprons.has(k) || usedHeights.has(k)) return false;
        if (fl === null) fl = floor[z][x];
        else if (floor[z][x] !== fl) return false;
      }
    }
    const baseY = Number(fl) * JOURNEY_FLOOR_STEP;
    const clampedH = Math.min(height, JOURNEY_CEILING - baseY);
    if (!(clampedH >= 0.5)) return false;
    for (const s of skylights) if (boxOver(bounds, { x0: s.x[0], x1: s.x[1] + 1, z0: s.z[0], z1: s.z[1] + 1 })) return false;
    for (const h of floorHoles) if (boxOver(bounds, { x0: h.x[0], x1: h.x[1] + 1, z0: h.z[0], z1: h.z[1] + 1 })) return false;
    for (const c of columns) if (boxOver(bounds, c)) return false;
    for (const r of railings) if (boxOver(bounds, r)) return false;
    const hasFlare = shape === 'funnel' && Number.isFinite(flare) && flare >= 1;
    columns.push(bounds);
    objects.push({ type: 'column', center: [cx, cz], shape, baseSize, topSize, height: clampedH, ...(hasFlare ? { flare } : null) });
    return true;
  }

  function addRailing(from, to, height = 0.95) {
    const t = 0.08, h = t / 2;
    const bounds = {
      x0: Math.min(from[0], to[0]) - (from[0] === to[0] ? h : 0),
      x1: Math.max(from[0], to[0]) + (from[0] === to[0] ? h : 0),
      z0: Math.min(from[1], to[1]) - (from[1] === to[1] ? h : 0),
      z1: Math.max(from[1], to[1]) + (from[1] === to[1] ? h : 0),
    };
    const x0 = Math.floor(bounds.x0), x1 = Math.floor(bounds.x1);
    const z0 = Math.floor(bounds.z0), z1 = Math.floor(bounds.z1);
    let fl = null;
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const k = z * w + x;
        if (!inInner(x, z) || plan[z][x] !== '.' || aprons.has(k) || usedHeights.has(k)) return false;
        if (fl === null) fl = floor[z][x];
        else if (floor[z][x] !== fl) return false;
      }
    }
    for (const c of columns) if (boxOver(bounds, c)) return false;
    for (const r of railings) if (boxOver(bounds, r)) return false;
    for (const fh of floorHoles) if (boxOver(bounds, { x0: fh.x[0], x1: fh.x[1] + 1, z0: fh.z[0], z1: fh.z[1] + 1 })) return false;
    railings.push(bounds);
    objects.push({ type: 'railing', from, to, height, thickness: t, postSpacing: 1.1 });
    return true;
  }

  function addWallPipe(cx, cz, side, y, radius = 0.12, length = 0.5) {
    const dir = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] }[side];
    if (!inInner(cx, cz) || plan[cz][cx] !== '.' || aprons.has(cz * w + cx)) return false;
    const wx = cx + dir[0], wz = cz + dir[1];
    if (wx < 0 || wz < 0 || wx >= w || wz >= d || plan[wz][wx] !== '#') return false;
    // Check adjacent port wall cells
    for (const p of portSpecs) {
      const onP = (p.wall === 'W' && wx === 0 && wz >= p.from && wz < p.to)
        || (p.wall === 'E' && wx === w - 1 && wz >= p.from && wz < p.to)
        || (p.wall === 'N' && wz === 0 && wx >= p.from && wx < p.to)
        || (p.wall === 'S' && wz === d - 1 && wx >= p.from && wx < p.to);
      if (onP) return false;
    }
    objects.push({ type: 'wallPipe', side, cell: [cx, cz], y, radius, length, fall: false });
    return true;
  }

  function addLamp(kind, pos, colour, strength, range, extra = {}) {
    objects.push({ type: 'lamp', kind, pos, colour, strength, range, glow: extra.glow ?? 2.8, ...(extra.dir ? { dir: extra.dir } : null), ...(extra.size ? { size: extra.size } : null) });
  }

  function addFinish(name, classes) {
    objects.push({ type: 'finish', x: [0, w - 1], z: [0, d - 1], classes, name });
  }

  function addCamera(name, pos, look) {
    objects.push({ type: 'camera', name, pos, look });
  }

  function toJSON() {
    return JSON.stringify({
      id,
      format: 2,
      unit: JOURNEY_UNIT,
      ceiling: JOURNEY_CEILING,
      waterLevel: JOURNEY_WATER_LEVEL,
      floorStep: JOURNEY_FLOOR_STEP,
      grids: {
        plan: plan.map((r) => r.join('')),
        floor: floor.map((r) => r.join('')),
        water: water.map((r) => r.join('')),
      },
      objects,
    });
  }

  return {
    w, d, plan, floor, water, objects, portSpecs, skylights, columns, railings, aprons, usedHeights,
    carve, wallBox, addPort, portInside, canLift, addPlatform, addStairs,
    addSkylight, addFloorShaft, addColumn, addRailing, addWallPipe,
    addLamp, addFinish, addCamera, toJSON,
  };
}

// Find the closest open floor cell center inside [2..w-3] x [2..d-3] so lamps are never buried inside '#'.
function findOpenLampCell(rc, targetX, targetZ) {
  const tx = Math.max(2, Math.min(rc.w - 3, Math.round(targetX)));
  const tz = Math.max(2, Math.min(rc.d - 3, Math.round(targetZ)));
  let best = null, bestDist = Infinity;
  for (let z = 2; z <= rc.d - 3; z++) {
    for (let x = 2; x <= rc.w - 3; x++) {
      if (rc.plan[z][x] !== '.') continue;
      const dist = Math.hypot(x - tx, z - tz);
      if (dist < bestDist) { bestDist = dist; best = [x + 0.5, z + 0.5]; }
    }
  }
  return best ?? rc.portInside(rc.portSpecs[0]);
}

// Guarantee every port inside cell is connected across open floor cells (carves a 2-cell dry corridor only if isolated).
function ensurePortsConnected(rc, ports, digit) {
  if (ports.length < 2) return;
  const targets = ports.map((p) => portTargetCell(rc.w, rc.d, p.wall, p.from));
  const [sx, sz] = targets[0];
  const seen = new Set([sz * rc.w + sx]);
  const queue = [[sx, sz]];
  for (let i = 0; i < queue.length; i++) {
    const [x, z] = queue[i];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (nx < 1 || nz < 1 || nx > rc.w - 2 || nz > rc.d - 2) continue;
      const k = nz * rc.w + nx;
      if (seen.has(k) || rc.plan[nz][nx] !== '.') continue;
      seen.add(k);
      queue.push([nx, nz]);
    }
  }
  for (let i = 1; i < targets.length; i++) {
    const [tx, tz] = targets[i];
    if (!seen.has(tz * rc.w + tx)) {
      const x0 = Math.min(sx, tx), x1 = Math.max(sx, tx);
      const z0 = Math.min(sz, tz), z1 = Math.max(sz, tz);
      rc.carve(x0, sz, x1, Math.min(rc.d - 2, sz + 1), digit, '.');
      rc.carve(tx, z0, Math.min(rc.w - 2, tx + 1), z1, digit, '.');
    }
  }
}

// Helper to guarantee at least one ceiling skylight in a sunlit zone.
function ensureSkylight(rc, preferredBoxes) {
  if (rc.skylights.length > 0) return;
  for (const [x0, z0, x1, z1, opts] of preferredBoxes) {
    if (rc.addSkylight(x0, z0, x1, z1, opts)) return;
  }
  for (let z = 2; z <= rc.d - 4; z++) {
    for (let x = 2; x <= rc.w - 4; x++) {
      if (rc.addSkylight(x, z, x + 1, z + 1)) return;
    }
  }
}

// Helper: carve a 3-cell-wide dry walkway connecting port (x, z) to target (tx, tz) via L-bend.
function carveDryLink(rc, ax, az, bx, bz, digit) {
  const x0 = Math.min(ax, bx), x1 = Math.max(ax, bx);
  const z0 = Math.min(az, bz), z1 = Math.max(az, bz);
  rc.carve(x0 - 1, az - 1, x1 + 1, az + 1, digit, '.');
  rc.carve(bx - 1, z0 - 1, bx + 1, z1 + 1, digit, '.');
}

function portTargetCell(w, d, wall, from) {
  const mid = from + 1;
  if (wall === 'W') return [2, mid];
  if (wall === 'E') return [w - 3, mid];
  if (wall === 'N') return [mid, 2];
  return [mid, d - 3];
}

// ============================================================================
// Zone 1: 暖白淺水大廳 — 池庭 (court) 風格 (1F y=3.75 m, 淺池 3.50 m, 水位 3.70 m)
// ============================================================================
function buildZone1Room({ id, w, d, ports, archetype, rand }) {
  const rc = createRoomCanvas(id, w, d, '5');
  rc.carve(1, 1, w - 2, d - 2, '5', '.');
  for (const p of ports) rc.addPort(p.wall, p.from, '5');

  const mx = Math.floor(w / 2), mz = Math.floor(d / 2);
  const usedWalls = new Set(ports.map((p) => p.wall));
  // Helper: recede a short segment of a port-free outer edge (court.js outer edge recede motif).
  const recedeCorner = (side, depth, x0, x1, z0, z1) => {
    if (usedWalls.has(side)) return;
    rc.wallBox(x0, z0, x1, z1);
  };
  if (rand() < 0.75) {
    const pick = rand();
    if (pick < 0.5) recedeCorner('N', 1, 2, Math.min(mx - 2, 6), 1, 1 + (rand() < 0.4 ? 1 : 0));
    else recedeCorner('S', 1, Math.max(mx + 2, w - 7), w - 3, d - 2 - (rand() < 0.4 ? 1 : 0), d - 2);
  }

  // Shallow water pool floor at 3.50 m (platform over '4' = 3.00 m), water at 3.70 m -> 0.20 m ankle-deep.
  // Step up to 3.75 m dry deck is 0.25 m <= stepHeight (0.35 m), so impossible to get stuck.
  const px0 = 3, px1 = w - 4, pz0 = 3, pz1 = d - 4;

  if (archetype === 0) {
    // 雙庭貫水池庭 (Two connected shallow courts with one wet crossing and one dry bridge + round skylight)
    const splitVert = rand() < 0.65;
    if (splitVert) {
      const sx = mx + (rand() < 0.5 ? -1 : 0);
      const wetZ0 = 4, wetZ1 = 6;
      const dryZ0 = d - 7, dryZ1 = d - 5;
      // Partial central divider wall with wet north channel & dry south crossing
      rc.wallBox(sx, 1, sx, wetZ0 - 1);
      rc.wallBox(sx, wetZ1 + 1, sx, dryZ0 - 1);
      rc.wallBox(sx, dryZ1 + 1, sx, d - 2);
      // Two shallow water basins linked through the wet channel
      const leftPad = px0 + 1, rightPad = px1 - 1;
      rc.addPlatform(leftPad, pz0 + 1, sx - 2, pz1 - 1, 3.5, '4', 'a');
      rc.addPlatform(sx + 2, pz0 + 1, rightPad, pz1 - 1, 3.5, '4', 'a');
      rc.addPlatform(sx - 1, wetZ0, sx + 1, wetZ1, 3.5, '4', 'a');
      // Round colonnade along the larger bay edge
      const colBayX = sx - 1 >= w - 2 - sx ? sx - 1.5 : sx + 2.5;
      rc.addColumn(colBayX, dryZ0 - 0.5, 'round', 0.9, 0.9, 5.75);
      rc.addColumn(sx - (sx - leftPad >= rightPad - sx ? 3.5 : -4.5), pz0 + 0.5, 'round', 0.9, 0.9, 5.75);
      // Round skylight in primary bay, rectangular skylight in secondary bay (keep >=1 cell gap)
      if (sx - 2 - leftPad >= 2 && pz1 - 1 - (pz0 + 1) >= 2) {
        rc.addSkylight(leftPad + 1, pz0 + 1, Math.min(sx - 2, leftPad + 5), Math.min(pz1 - 1, pz0 + 5), { round: true });
      }
      rc.addSkylight(sx + 2, pz0 + 2, rightPad - 1, pz1 - 2);
    } else {
      const sz = mz;
      const wetX0 = 5, wetX1 = 7;
      const dryX0 = w - 8, dryX1 = w - 6;
      rc.wallBox(1, sz, wetX0 - 1, sz);
      rc.wallBox(wetX1 + 1, sz, dryX0 - 1, sz);
      rc.wallBox(dryX1 + 1, sz, w - 2, sz);
      rc.addPlatform(px0 + 1, pz0 + 1, px1 - 1, sz - 2, 3.5, '4', 'a');
      rc.addPlatform(px0 + 1, sz + 2, px1 - 1, pz1 - 1, 3.5, '4', 'a');
      rc.addPlatform(wetX0, sz - 1, wetX1, sz + 1, 3.5, '4', 'a');
      rc.addColumn(mx + 0.5, sz - 1.5, 'round', 0.9, 0.9, 5.75);
      rc.addColumn(mx + 0.5, sz + 2.5, 'round', 0.9, 0.9, 5.75);
      rc.addSkylight(px0 + 2, pz0 + 1, Math.min(px1 - 2, px0 + 6), Math.min(sz - 2, pz0 + 4), { round: true });
      rc.addSkylight(mx + 1, sz + 2, px1 - 2, pz1 - 1);
    }
  } else if (archetype === 1) {
    // 交錯三灣折返池庭 (Three staggered court bays forcing S-turn sightlines & wet/dry margin choices)
    const b1x = Math.max(6, Math.floor(w * 0.35));
    const b2x = Math.min(w - 7, Math.floor(w * 0.65));
    const flip = rand() < 0.5;
    if (flip) {
      rc.wallBox(b1x, 1, b1x, d - 6);
      rc.wallBox(b2x, 5, b2x, d - 2);
    } else {
      rc.wallBox(b1x, 5, b1x, d - 2);
      rc.wallBox(b2x, 1, b2x, d - 6);
    }
    // Shallow water basins inside the three bays with dry bank margins
    rc.addPlatform(4, 4, b1x - 1, d - 5, 3.5, '4', 'a');
    rc.addPlatform(b1x + 1, 4, b2x - 1, d - 5, 3.5, '4', 'a');
    rc.addPlatform(b2x + 1, 4, w - 5, d - 5, 3.5, '4', 'a');
    // Subtle corner column markers framing the central bay
    rc.addColumn(b1x - 0.5, flip ? d - 3.5 : 3.5, 'round', 0.85, 0.85, 5.75);
    rc.addColumn(b2x + 1.5, flip ? 3.5 : d - 3.5, 'round', 0.85, 0.85, 5.75);
    // Round skylight in central bay when wide enough, plus secondary rect skylight
    if (!rc.addSkylight(b1x + 1, mz - 2, b2x - 1, mz + 2, { round: true })) {
      rc.addSkylight(b1x + 1, 5, b2x - 1, d - 6);
    }
    rc.addSkylight(4, flip ? d - 8 : 5, b1x - 2, flip ? d - 5 : 8);
  } else {
    // 列柱多池中庭 (Open courtyard with asymmetric shallow basins, dry stone causeways & colonnade)
    const offset = rand() < 0.5 ? -1 : 1;
    const cx = mx + offset;
    const cz = mz;
    // Four asymmetric shallow basins separated by a crisp cross dry-stone causeway
    rc.addPlatform(4, 4, cx - 1, cz - 1, 3.5, '4', 'a');
    rc.addPlatform(cx + 1, 4, w - 5, cz - 1, 3.5, '4', 'a');
    rc.addPlatform(4, cz + 1, cx - 1, d - 5, 3.5, '4', 'a');
    rc.addPlatform(cx + 1, cz + 1, w - 5, d - 5, 3.5, '4', 'a');
    // Court-style round colonnade along guaranteed clear dry promenade strips (never overlapping shallow-pool usedHeights).
    const usedSet = new Set(ports.map((p) => p.wall));
    const colStrips = [];
    if (!usedSet.has('N')) colStrips.push(() => { for (let x = 5.5; x <= w - 5.5; x += 4.5) rc.addColumn(x, 2.5, 'round', 0.9, 0.9, 5.75); });
    if (!usedSet.has('S')) colStrips.push(() => { for (let x = 5.5; x <= w - 5.5; x += 4.5) rc.addColumn(x, d - 2.5, 'round', 0.9, 0.9, 5.75); });
    if (!usedSet.has('W')) colStrips.push(() => { for (let z = 4.5; z <= d - 4.5; z += 4.5) rc.addColumn(2.5, z, 'round', 0.9, 0.9, 5.75); });
    if (!usedSet.has('E')) colStrips.push(() => { for (let z = 4.5; z <= d - 4.5; z += 4.5) rc.addColumn(w - 2.5, z, 'round', 0.9, 0.9, 5.75); });
    for (const run of colStrips) {
      run();
      if (rc.columns.length >= 2) break;
    }
    if (rc.columns.length < 2) {
      for (const [px, pz] of [[2.5, 2.5], [w - 2.5, 2.5], [2.5, d - 2.5], [w - 2.5, d - 2.5], [3.5, 3.5], [w - 3.5, 3.5], [3.5, d - 3.5], [w - 3.5, d - 3.5]]) {
        if (rc.addColumn(px, pz, 'round', 0.9, 0.9, 5.75) && rc.columns.length >= 2) break;
      }
    }
    // Feature round skylight over the central intersection / larger half
    if (!rc.addSkylight(cx - 2, cz - 2, cx + 2, cz + 2, { round: true })) {
      rc.addSkylight(4, 4, cx - 1, cz - 1);
    }
    rc.addSkylight(cx + 2, cz + 1, w - 6, d - 6);
  }

  ensurePortsConnected(rc, ports, '5');
  if (rc.columns.length < 2) {
    for (const [px, pz] of [[2.5, 2.5], [w - 2.5, 2.5], [2.5, d - 2.5], [w - 2.5, d - 2.5], [3.5, 3.5], [w - 3.5, 3.5], [3.5, d - 3.5], [w - 3.5, d - 3.5]]) {
      if (rc.addColumn(px, pz, 'round', 0.9, 0.9, 5.75) && rc.columns.length >= 2) break;
    }
  }
  ensureSkylight(rc, [[mx - 2, mz - 2, mx + 2, mz + 2, { round: true }], [px0 + 1, pz0 + 1, px1 - 1, pz1 - 1]]);

  // Warm guiding lamps guaranteed on open floor cells (never buried inside '#')
  const outP = rc.portSpecs.find((p) => p.wall === ports[1]?.wall) ?? rc.portSpecs[0];
  const inP = rc.portSpecs[0];
  const [ox, oz] = rc.portInside(outP);
  const [ix, iz] = rc.portInside(inP);
  const [lx1, lz1] = findOpenLampCell(rc, ox, oz);
  const [lx2, lz2] = findOpenLampCell(rc, mx, archetype === 0 ? mz - 2 : mz);
  rc.addLamp('point', [lx1, 6.4, lz1], [1.0, 0.9, 0.7], 15, 20, { glow: 2.8 });
  rc.addLamp('point', [lx2, 6.8, lz2], [1.0, 0.94, 0.8], 12, 18, { glow: 2.4 });
  rc.addCamera('main', [ix, 3.75 + 1.6, iz], [ox, 3.75 + 1.4, oz]);
  return rc.toJSON();
}

// Zone 1 side branch: sunlit court-style shallow-pool gallery with round colonnade & skylight
function buildZone1Branch({ id, w, d, ports, rand }) {
  const rc = createRoomCanvas(id, w, d, '5');
  rc.carve(1, 1, w - 2, d - 2, '5', '.');
  for (const p of ports) rc.addPort(p.wall, p.from, '5');
  const mx = Math.floor(w / 2), mz = Math.floor(d / 2);
  const inWall = ports[0].wall;
  // Subtle recessed alcove on a wall opposite the entrance
  const opp = OPP[inWall];
  if (opp === 'N') rc.wallBox(3, 1, 5, 2);
  else if (opp === 'S') rc.wallBox(w - 6, d - 3, w - 4, d - 2);
  else if (opp === 'E') rc.wallBox(w - 3, 3, w - 2, 5);
  else rc.wallBox(1, d - 6, 2, d - 4);
  // Asymmetric shallow water court basin (3.50 m, water 'a' 3.70 m -> 0.20 m deep)
  rc.addPlatform(4, 4, w - 5, d - 5, 3.5, '4', 'a');
  rc.addColumn(3.5, 3.5, 'round', 0.8, 0.8, 5.75);
  rc.addColumn(w - 3.5, d - 3.5, 'round', 0.8, 0.8, 5.75);
  if (rand() < 0.5) rc.addColumn(w - 3.5, 3.5, 'round', 0.8, 0.8, 5.75);
  ensureSkylight(rc, [[4, 4, w - 5, d - 5, { round: true }], [5, 5, w - 6, d - 6]]);
  const [ix, iz] = rc.portInside(rc.portSpecs[0]);
  const [lx, lz] = findOpenLampCell(rc, mx, mz);
  rc.addLamp('point', [lx, 6.5, lz], [1.0, 0.92, 0.72], 14, 18, { glow: 2.6 });
  rc.addCamera('main', [ix, 3.75 + 1.6, iz], [mx + 0.5, 3.75 + 1.4, mz + 0.5]);
  return rc.toJSON();
}

// ============================================================================
// Zone 2: 陽光天井階梯高低池 — 池岸 (shore) 風格 (1F 3.75 m <-> 1.5F 4.50 m, 雙水位 b=3.60 / c=4.42)
// ============================================================================
function buildZone2Room({ id, w, d, ports, archetype, rand }) {
  // Two distinct water levels: lower central pool b (3.60 m) and upper shore pool c (4.42 m)
  const rc = createRoomCanvas(id, w, d, '5', [
    { id: 'b', level: 3.6 },
    { id: 'c', level: 4.42 },
  ]);
  rc.carve(1, 1, w - 2, d - 2, '5', '.');
  for (const p of ports) rc.addPort(p.wall, p.from, '5');

  const mx = Math.floor(w / 2), mz = Math.floor(d / 2);
  // Shore-style 4 corner landings [NW, NE, SE, SW] inside the safe dry outer promenade (margin 4 on W/E/N/S
  // keeps every port apron on '5' = 3.75 m untouched and guarantees seamless room joining).
  const x0 = 4, x1 = w - 5, z0 = 4, z1 = d - 5;
  const lw = 5, rw = 5;
  const nd = 3, sd = 4; // South landings are 5x4 (plenty of room for a 3x2 upper pool c with 1-cell rim)
  const lEnd = x0 + lw - 1, rStart = x1 - rw + 1;
  const nEnd = z0 + nd - 1, sStart = z1 - sd + 1;
  // Middle basin between the 4 corner landings
  const bx0 = lEnd + 1, bx1 = rStart - 1; // width 3..6
  const bz0 = nEnd + 1, bz1 = sStart - 1; // depth 3..6

  // Draw shore mask (1..14, never all-low or all-high) ensuring at least one roomy south corner is high for pool c
  let mask = 1 + Math.floor(rand() * 14);
  if (archetype === 0) mask |= 0b0100; // ensure SE high
  else if (archetype === 1) mask |= 0b1000; // ensure SW high
  else mask |= 0b1100; // ensure both south corners high
  if (mask === 15) mask = 0b1101; // keep at least one low corner (NE low)
  const high = [0, 1, 2, 3].map((i) => Boolean(mask & (1 << i)));

  // Corner landing rectangles: 0=NW, 1=NE, 2=SE, 3=SW
  const corners = [
    { x0, z0, x1: lEnd, z1: nEnd },
    { x0: rStart, z0, x1, z1: nEnd },
    { x0: rStart, z0: sStart, x1, z1 },
    { x0, z0: sStart, x1: lEnd, z1 },
  ];
  for (let i = 0; i < 4; i++) {
    const c = corners[i];
    rc.carve(c.x0, c.z0, c.x1, c.z1, high[i] ? '6' : '5', '.');
  }

  // Edge transitions between adjacent landings (clockwise: 0:N, 1:E, 2:S, 3:W)
  const changes = [0, 1, 2, 3].filter((i) => high[i] !== high[(i + 1) % 4]);
  const cut = rand() < 0.65 && changes.length > 0 ? changes[Math.floor(rand() * changes.length)] : -1;

  for (let i = 0; i < 4; i++) {
    const next = high[(i + 1) % 4];
    const horizontal = i % 2 === 0;
    const isHighPair = high[i] && next;

    if (i === cut) {
      // Visual screening wing wall (shore.js cut motif): hides the opposite bridge while keeping the central basin & outer '5' walkway clear
      if (i === 0) rc.wallBox(mx, z0, mx, nEnd);
      else if (i === 2) rc.wallBox(mx, sStart, mx, z1);
      else if (i === 1) rc.wallBox(rStart, mz, x1, mz);
      else rc.wallBox(x0, mz, lEnd, mz);
    } else if (isHighPair) {
      // Dry high bridge connecting two high landings + railing on the basin-facing edge
      if (i === 0) {
        rc.carve(bx0, z0, bx1, nEnd, '6', '.');
        rc.addRailing([bx0 + 0.2, nEnd + 0.65], [bx1 + 0.8, nEnd + 0.65], 0.95);
      } else if (i === 2) {
        rc.carve(bx0, sStart, bx1, z1, '6', '.');
        rc.addRailing([bx0 + 0.2, sStart + 0.35], [bx1 + 0.8, sStart + 0.35], 0.95);
      } else if (i === 1) {
        rc.carve(rStart, bz0, x1, bz1, '6', '.');
        rc.addRailing([rStart + 0.35, bz0 + 0.2], [rStart + 0.35, bz1 + 0.8], 0.95);
      } else {
        rc.carve(x0, bz0, lEnd, bz1, '6', '.');
        rc.addRailing([lEnd + 0.65, bz0 + 0.2], [lEnd + 0.65, bz1 + 0.8], 0.95);
      }
    } else if (high[i] !== next) {
      // 3-step straight stairs between low '5' (3.75 m) and high '6' (4.50 m), 0.25 m/step
      const dir = (next ? 'ESWN' : 'WNES')[i];
      if (horizontal) {
        const zs = i === 0 ? z0 : sStart, ze = i === 0 ? nEnd : z1;
        // For i=0 (N), corner i (NW) is on the left (bx0); for i=2 (S), corner i (SE) is on the right (bx1)
        const highAtMin = i === 0 ? high[i] : next;
        if (bx1 - bx0 > 2) {
          if (highAtMin) rc.carve(bx0 + 3, zs, bx1, ze, '5', '.');
          else rc.carve(bx0, zs, bx1 - 3, ze, '5', '.');
        }
        const stX0 = highAtMin ? bx0 : bx1 - 2;
        rc.addStairs(stX0, zs, stX0 + 2, ze, dir, 3.75, 4.5, 3);
      } else {
        const xs = i === 1 ? rStart : x0, xe = i === 1 ? x1 : lEnd;
        // For i=1 (E), corner i (NE) is on the top (bz0); for i=3 (W), corner i (SW) is on the bottom (bz1)
        const highAtMin = i === 1 ? high[i] : next;
        if (bz1 - bz0 > 2) {
          if (highAtMin) rc.carve(xs, bz0 + 3, xe, bz1, '5', '.');
          else rc.carve(xs, bz0, xe, bz1 - 3, '5', '.');
        }
        const stZ0 = highAtMin ? bz0 : bz1 - 2;
        rc.addStairs(xs, stZ0, xe, stZ0 + 2, dir, 3.75, 4.5, 3);
      }
    }
  }

  // Ensure every high corner is reachable from the outer '5' perimeter via stairs (even if cut broke a corner bridge).
  const southPoolCorner = high[2] ? corners[2] : corners[3];
  const highPoolX0 = southPoolCorner.x0 + 1, highPoolX1 = southPoolCorner.x1 - 1;
  const highPoolZ0 = southPoolCorner.z0 + 1, highPoolZ1 = southPoolCorner.z1 - 1;
  rc.addPlatform(highPoolX0, highPoolZ0, highPoolX1, highPoolZ1, 4.2, '0', 'c');

  // If a high corner has NO stair attached directly from low perimeter (rare all-3-high corner case), carve a clean 3-step access from its outer side.
  if (high[2] && high[1] && high[3] && !high[0]) {
    // SW/SE/NE all high: NE (1) connects to NW (0) by stair, SW (3) connects to NW (0) by stair — already connected!
  }

  // Central lower reflection pool b (floor 3.25 m, water 3.60 m -> 0.35 m deep) with 2-step stairs to any clear '5' edge
  if (bx1 - bx0 >= 2 && bz1 - bz0 >= 2 && rc.canLift(bx0, bz0, bx1, bz1)) {
    const clearRow5 = (xA, zA, xB, zB) => {
      for (let z = zA; z <= zB; z++) for (let x = xA; x <= xB; x++) {
        if (rc.plan[z][x] !== '.' || rc.floor[z][x] !== '5' || rc.usedHeights.has(z * rc.w + x)) return false;
      }
      return true;
    };
    if (bz1 - bz0 >= 2 && clearRow5(bx0, nEnd, bx1, nEnd)) {
      rc.addStairs(bx0, bz0, bx1, bz0 + 1, 'N', 3.25, 3.75, 2, 'b');
      if (bz1 >= bz0 + 2) rc.addPlatform(bx0, bz0 + 2, bx1, bz1, 3.25, '0', 'b');
    } else if (bz1 - bz0 >= 2 && clearRow5(bx0, sStart, bx1, sStart)) {
      rc.addStairs(bx0, bz1 - 1, bx1, bz1, 'S', 3.25, 3.75, 2, 'b');
      if (bz1 - 2 >= bz0) rc.addPlatform(bx0, bz0, bx1, bz1 - 2, 3.25, '0', 'b');
    } else if (bx1 - bx0 >= 2 && clearRow5(lEnd, bz0, lEnd, bz1)) {
      rc.addStairs(bx0, bz0, bx0 + 1, bz1, 'W', 3.25, 3.75, 2, 'b');
      if (bx1 >= bx0 + 2) rc.addPlatform(bx0 + 2, bz0, bx1, bz1, 3.25, '0', 'b');
    } else if (bx1 - bx0 >= 2 && clearRow5(rStart, bz0, rStart, bz1)) {
      rc.addStairs(bx1 - 1, bz0, bx1, bz1, 'E', 3.25, 3.75, 2, 'b');
      if (bx1 - 2 >= bx0) rc.addPlatform(bx0, bz0, bx1 - 2, bz1, 3.25, '0', 'b');
    } else {
      rc.addPlatform(bx0, bz0, bx1, bz1, 3.25, '0', 'b');
    }
  }

  // Optional side reflection pools on the outer north/south '5' strips if room allows (adds depth on wider rooms)
  if (!ports.some((p) => p.wall === 'N') && z0 >= 4 && !high[0] && !high[1]) {
    if (rc.canLift(bx0, 1, bx1, 2) && bx1 - bx0 >= 4) {
      rc.addPlatform(bx0 + 2, 1, bx1, 2, 3.25, '0', 'b');
      rc.addStairs(bx0, 1, bx0 + 1, 2, 'W', 3.25, 3.75, 2, 'b');
    }
  }

  // Signature shore.js elements: central round skylight over the basin + K4 flared funnel columns
  ensureSkylight(rc, [[bx0, bz0, bx1, bz1, { round: true }], [bx0, bz0, bx1, bz1]]);
  const funnelCandidates = [
    [lEnd - 0.5, z0 - 1.5],
    [rStart + 1.5, z0 - 1.5],
    [lEnd - 0.5, z1 + 2.5],
    [rStart + 1.5, z1 + 2.5],
    [x0 - 1.5, mz + 0.5],
    [x1 + 2.5, mz + 0.5],
  ];
  let funnels = 0;
  for (const [fx, fz] of funnelCandidates) {
    if (funnels >= 2) break;
    if (rc.addColumn(fx, fz, 'funnel', 0.9, 1.8, 5.75, { flare: 2 })) funnels++;
  }
  if (funnels === 0) {
    for (const [fx, fz] of [[2.5, 2.5], [w - 2.5, 2.5], [2.5, d - 2.5], [w - 2.5, d - 2.5]]) {
      if (rc.addColumn(fx, fz, 'funnel', 0.85, 1.65, 5.75, { flare: 2 })) break;
    }
  }

  ensurePortsConnected(rc, ports, '5');

  const outP = rc.portSpecs.find((p) => p.wall === ports[1]?.wall) ?? rc.portSpecs[0];
  const inP = rc.portSpecs[0];
  const [ox, oz] = rc.portInside(outP);
  const [ix, iz] = rc.portInside(inP);
  const [lx, lz] = findOpenLampCell(rc, ox, oz);
  rc.addLamp('point', [lx, 6.5, lz], [1.0, 0.95, 0.82], 12, 18, { glow: 2.5 });
  rc.addCamera('main', [ix, 3.75 + 1.6, iz], [mx + 0.5, 4.5 + 1.4, mz + 0.5]);
  return rc.toJSON();
}

// Zone 2 side branch: shore-style elevated sunlit terrace overlook with pool c, railing, funnel column & round skylight
function buildZone2Branch({ id, w, d, ports }) {
  const rc = createRoomCanvas(id, w, d, '5', [{ id: 'c', level: 4.42 }]);
  rc.carve(1, 1, w - 2, d - 2, '5', '.');
  for (const p of ports) rc.addPort(p.wall, p.from, '5');
  const mx = Math.floor(w / 2), mz = Math.floor(d / 2);
  // Keep 3-cell perimeter clear of any port wall; raised sunlit pool terrace in the center
  rc.carve(6, 4, w - 4, d - 4, '6', '.');
  rc.addStairs(3, mz - 1, 5, mz + 1, 'E', 3.75, 4.5, 3);
  if (w >= 13 && d >= 13) {
    rc.addPlatform(7, 5, w - 5, d - 5, 4.2, '0', 'c');
    // Shore-style railing along north rim of the elevated terrace (row z=4 is plain '6', clear of pool & stairs)
    rc.addRailing([6.4, 4.3], [w - 3.6, 4.3], 0.95);
  }
  // Funnel column at an open dry corner on '5' away from port aprons
  for (const [fx, fz] of [[4.5, 2.5], [4.5, d - 2.5], [w - 2.5, 2.5], [w - 2.5, d - 2.5]]) {
    if (rc.addColumn(fx, fz, 'funnel', 0.75, 1.5, 5.75, { flare: 2 })) break;
  }
  ensureSkylight(rc, [[5, 4, w - 4, d - 4, { round: true }], [5, 4, w - 4, d - 4]]);
  const [ix, iz] = rc.portInside(rc.portSpecs[0]);
  const [lx, lz] = findOpenLampCell(rc, mx + 1, mz);
  rc.addLamp('point', [lx, 7.2, lz], [1.0, 0.95, 0.8], 12, 18, { glow: 2.5 });
  rc.addCamera('main', [ix, 3.75 + 1.6, iz], [mx + 1, 4.5 + 1.4, mz + 0.5]);
  return rc.toJSON();
}

// ============================================================================
// Zone 2 -> Zone 3 Ascent Stairwell (1F y=3.75 m -> Mid y=5.25 m -> 2F y=6.75 m)
// ============================================================================
function buildAscentRoom({ id, inWall, outWall, inFrom, outFrom }) {
  // Always 24 x 19 so two 6-step flights + spacious landings fit cleanly for any inWall/outWall.
  const w = 24, d = 19;
  const rc = createRoomCanvas(id, w, d, '5', [{ id: 'b', level: 3.6 }]);
  // Start with solid walls, then carve clean dry stairwell halls!
  // Entry level ('5' = 3.75 m) on west/south/north side; Flight 1 rises East x=5..10 to Mid Landing ('7' = 5.25 m);
  // Flight 2 rises East x=14..19 to 2F Landing ('9' = 6.75 m)!
  // Let's lay out cleanly:
  // West apron [1..4, 1..d-2] at '5' (3.75 m)
  rc.carve(1, 1, 4, d - 2, '5', '.');
  // Flight 1 corridor: x=5..10, z=4..6 (rising E: 3.75 -> 5.25, 6 steps of 0.25 m!)
  rc.carve(5, 4, 10, 6, '0', '.');
  // Mid landing: x=11..13, z=4..14 at '7' (5.25 m) — U-turn gallery overlooking sunlit pool!
  rc.carve(11, 4, 13, 14, '7', '.');
  // Flight 2 corridor: x=14..19, z=12..14 (rising E: 5.25 -> 6.75, 6 steps of 0.25 m!)
  rc.carve(14, 12, 19, 14, '0', '.');
  // 2F Landing: x=20..22, z=1..d-2 at '9' (6.75 m) — connects seamlessly to East, North, or South 2F outPort!
  rc.carve(20, 1, 22, d - 2, '9', '.');

  // If inWall is N or S, extend 1F entry corridor along x=1..4 to reach inPort!
  // (x=1..4, z=1..d-2 is ALREADY carved at '5'!)
  // Wait: if inWall is N or S, inFrom must be in [1..2] if on west, or we only allow inWall='W' for Ascent!
  // Even better: our macro planner enforces inWall='W' and outWall='E' for Ascent and Descent rooms!
  rc.addPort(inWall, inFrom, '5');
  rc.addPort(outWall, outFrom, '9');

  // Decorative sunlit reflection pool on 1F south-west beside the stair (visual payoff!)
  rc.carve(5, 9, 9, 16, '5', '.');
  rc.addPlatform(6, 10, 8, 15, 3.25, '0', 'b');

  // Real walkable flights
  rc.addStairs(5, 4, 10, 6, 'E', 3.75, 5.25, 6);
  rc.addStairs(14, 12, 19, 14, 'E', 5.25, 6.75, 6);

  // Sunlit skylight over the 1F pool + Flight 1, transitioning to cool 2F light at top of Flight 2!
  rc.addSkylight(5, 4, 10, 6);
  rc.addLamp('point', [12.5, 7.6, 9.5], [0.85, 0.92, 1.0], 12, 16, { glow: 2.5 });
  rc.addLamp('point', [21.0, 9.1, outFrom + 1.5], [0.35, 0.76, 1.0], 11, 14, { glow: 3.0 });

  const [ix, iz] = rc.portInside(rc.portSpecs[0]);
  rc.addCamera('main', [ix, 3.75 + 1.6, iz], [12.0, 5.8, 5.5]);
  return rc.toJSON();
}

// ============================================================================
// Zone 3: 2F 冷色狹窄管道走廊 (True 2F y=6.75 m Cool Narrow Pipe Corridor)
// ============================================================================
function buildZone3Room({ id, w, d, ports, archetype, rand }) {
  const rc = createRoomCanvas(id, w, d, '9');
  for (const p of ports) rc.addPort(p.wall, p.from, '9');

  const mx = Math.floor(w / 2), mz = Math.floor(d / 2);
  // Carve narrow (2..3 m wide) enclosed twisting pipe corridors at y=6.75 m!
  const inPt = portTargetCell(w, d, ports[0].wall, ports[0].from);
  const outPt = portTargetCell(w, d, ports[1].wall, ports[1].from);

  if (archetype === 0) {
    // Twin parallel narrow pipe ducts forming a real loop around a solid central mechanical block
    const topZ = 3, botZ = d - 4;
    const leftX = 3, rightX = w - 4;
    // Outer ring corridor (2..3 m wide)
    rc.carve(leftX, topZ, rightX, topZ + 1, '9', '.');
    rc.carve(leftX, botZ - 1, rightX, botZ, '9', '.');
    rc.carve(leftX, topZ, leftX + 1, botZ, '9', '.');
    rc.carve(rightX - 1, topZ, rightX, botZ, '9', '.');
    // Central cross-valve chamber
    rc.carve(mx - 1, topZ, mx + 1, botZ, '9', '.');
    for (const p of ports) {
      const [px, pz] = portTargetCell(w, d, p.wall, p.from);
      const tx = p.wall === 'W' ? leftX + 1 : p.wall === 'E' ? rightX - 1 : mx;
      const tz = p.wall === 'N' ? topZ + 1 : p.wall === 'S' ? botZ - 1 : mz;
      carveDryLink(rc, px, pz, tx, tz, '9');
    }
  } else if (archetype === 1) {
    // Tight serpentine S-bend pipe corridor (3 forced turns, narrow 2 m passage)
    const c1 = Math.max(4, Math.floor(w * 0.32));
    const c2 = Math.min(w - 5, Math.floor(w * 0.68));
    const flip = rand() < 0.5;
    const zA = flip ? 3 : d - 5, zB = flip ? d - 5 : 3;
    rc.carve(2, mz - 1, c1 + 1, mz + 1, '9', '.');
    rc.carve(c1, Math.min(mz, zA), c1 + 1, Math.max(mz, zA) + 1, '9', '.');
    rc.carve(c1, zA, c2 + 1, zA + 1, '9', '.');
    rc.carve(c2, Math.min(zA, zB), c2 + 1, Math.max(zA, zB) + 1, '9', '.');
    rc.carve(c2, zB, w - 3, zB + 1, '9', '.');
    rc.carve(w - 4, Math.min(zB, mz), w - 3, Math.max(zB, mz) + 1, '9', '.');
    const northHubX = zA === 3 ? c1 : c2;
    const southHubX = zA === 3 ? c2 : c1;
    for (const p of ports) {
      const [px, pz] = portTargetCell(w, d, p.wall, p.from);
      if (p.wall === 'W') carveDryLink(rc, px, pz, c1, mz, '9');
      else if (p.wall === 'E') carveDryLink(rc, px, pz, w - 4, mz, '9');
      else if (p.wall === 'N') carveDryLink(rc, px, pz, northHubX, 3, '9');
      else carveDryLink(rc, px, pz, southHubX, d - 5, '9');
    }
  } else {
    // Offset pipe-gallery corridor with twin inspection bays & bypass duct
    const zTop = 3, zBot = d - 5;
    rc.carve(2, zTop, w - 3, zTop + 2, '9', '.');
    rc.carve(2, zBot, w - 3, zBot + 2, '9', '.');
    rc.carve(4, zTop, 6, zBot + 2, '9', '.');
    rc.carve(w - 7, zTop, w - 5, zBot + 2, '9', '.');
    for (const p of ports) {
      const [px, pz] = portTargetCell(w, d, p.wall, p.from);
      const tx = p.wall === 'W' ? 5 : p.wall === 'E' ? w - 6 : mx;
      const tz = p.wall === 'N' ? zTop + 1 : p.wall === 'S' ? zBot + 1 : mz;
      carveDryLink(rc, px, pz, tx, tz, '9');
    }
  }

  // Add overhead industrial wallPipes (y=8.60 m -> 1.85 m above 2F floor 6.75 m, clear of 1.6 m eyeHeight!)
  let pipesAdded = 0;
  for (let z = 3; z < d - 3 && pipesAdded < 10; z += 3) {
    for (let x = 3; x < w - 3 && pipesAdded < 10; x += 4) {
      if (rc.plan[z][x] !== '.') continue;
      for (const side of ['N', 'S', 'W', 'E']) {
        if (rc.addWallPipe(x, z, side, 8.6, 0.13, 0.45)) { pipesAdded++; break; }
      }
    }
  }

  // Cool slate-teal walls/ceiling + darker cool slate floor! NO skylights!
  rc.addFinish('accent', ['wall', 'ceiling', 'soffit', 'lintel', 'reveal']);
  rc.addFinish('base', ['floor', 'riser']);

  // Cool cyan-blue industrial lamps (at most 2 per room!)
  const outP = rc.portSpecs.find((p) => p.wall === ports[1]?.wall) ?? rc.portSpecs[0];
  const inP = rc.portSpecs[0];
  const [ox, oz] = rc.portInside(outP);
  const [ix, iz] = rc.portInside(inP);
  let lx = ix, lz = iz;
  for (let r = 0; r < Math.max(w, d); r++) {
    let found = false;
    for (let z = Math.max(2, mz - r); z <= Math.min(d - 3, mz + r) && !found; z++) {
      for (let x = Math.max(2, mx - r); x <= Math.min(w - 3, mx + r) && !found; x++) {
        if (rc.plan[z][x] === '.') { lx = x + 0.5; lz = z + 0.5; found = true; }
      }
    }
    if (found) break;
  }
  rc.addLamp('rect', [lx, 9.35, lz], [0.32, 0.76, 1.0], 11, 16, { dir: [0, -1, 0], size: [1.4, 0.45], glow: 3.4 });
  rc.addLamp('point', [ox, 8.9, oz], [0.42, 0.82, 1.0], 10, 15, { glow: 3.0 });
  rc.addCamera('main', [ix, 6.75 + 1.6, iz], [outPt[0] + 0.5, 6.75 + 1.5, outPt[1] + 0.5]);
  return rc.toJSON();
}

// Zone 3 side branch: 2F cool pipe-valve dead-end chamber
function buildZone3Branch({ id, w, d, ports }) {
  const rc = createRoomCanvas(id, w, d, '9');
  for (const p of ports) rc.addPort(p.wall, p.from, '9');
  const mx = Math.floor(w / 2), mz = Math.floor(d / 2);
  rc.carve(2, 2, w - 3, d - 3, '9', '.');
  // Central mechanical pillar dividing the pipe alcove
  if (w >= 11 && d >= 11) rc.wallBox(mx, mz, mx, mz);
  for (const p of ports) {
    const [px, pz] = portTargetCell(w, d, p.wall, p.from);
    carveDryLink(rc, px, pz, mx, mz, '9');
  }
  for (let x = 3; x <= w - 4; x += 3) rc.addWallPipe(x, 2, 'N', 8.6, 0.14, 0.55);
  for (let x = 3; x <= w - 4; x += 3) rc.addWallPipe(x, d - 3, 'S', 8.6, 0.14, 0.55);
  rc.addFinish('accent', ['wall', 'ceiling', 'soffit', 'lintel', 'reveal']);
  rc.addFinish('base', ['floor', 'riser']);
  const [ix, iz] = rc.portInside(rc.portSpecs[0]);
  rc.addLamp('rect', [mx + 0.5, 9.35, mz + 0.5], [0.28, 0.72, 1.0], 10, 14, { dir: [0, -1, 0], size: [1.2, 0.4], glow: 3.2 });
  rc.addCamera('main', [ix, 6.75 + 1.6, iz], [mx + 0.5, 6.75 + 1.5, mz + 0.5]);
  return rc.toJSON();
}

// ============================================================================
// Zone 3 -> Zone 4 Descent Stairwell (2F y=6.75 m -> 4.50 m -> 3.00 m -> B1 y=1.50 m)
// ============================================================================
function buildDescentRoom({ id, inWall, outWall, inFrom, outFrom }) {
  // 26 x 20 grand switchback descent stairwell, fully walkable down AND back up!
  const w = 26, d = 20;
  const rc = createRoomCanvas(id, w, d, '2', [{ id: 'd', level: 1.35 }]);
  // 2F entry hall ('9' = 6.75 m) on west: x=1..4, z=1..d-2
  rc.carve(1, 1, 4, d - 2, '9', '.');
  // Flight 1: x=5..13, z=3..5 (9 steps rising W from 4.50 to 6.75 -> descending East!)
  rc.carve(5, 3, 13, 5, '0', '.');
  // Mid landing 1 ('6' = 4.50 m): x=14..16, z=3..10
  rc.carve(14, 3, 16, 10, '6', '.');
  // Flight 2: x=8..13, z=8..10 (6 steps rising E from 3.00 to 4.50 -> descending West!)
  rc.carve(8, 8, 13, 10, '0', '.');
  // Mid landing 2 ('4' = 3.00 m): x=5..7, z=8..16
  rc.carve(5, 8, 7, 16, '4', '.');
  // Flight 3: x=8..13, z=14..16 (6 steps rising W from 1.50 to 3.00 -> descending East!)
  rc.carve(8, 14, 13, 16, '0', '.');
  // B1 Arrival Gallery ('2' = 1.50 m): x=14..24, z=1..d-2 (with safe dry path along z=13..17 and east apron x=21..24)
  rc.carve(14, 13, 24, 17, '2', '.');
  rc.carve(21, 1, 24, d - 2, '2', '.');
  // Atmospheric deep black water well beside the lower arrival landing (safe: 1.50 m drop stopped by ledgeStop + railing!)
  rc.carve(18, 3, 20, 11, '0', 'd');

  rc.addPort(inWall, inFrom, '9');
  rc.addPort(outWall, outFrom, '2');

  rc.addStairs(5, 3, 13, 5, 'W', 4.5, 6.75, 9);
  rc.addStairs(8, 8, 13, 10, 'E', 3.0, 4.5, 6);
  rc.addStairs(8, 14, 13, 16, 'W', 1.5, 3.0, 6);

  // Dark slate atmosphere transitioning into B1; lighter accent on risers/doorway reveals so stairs & exit door stay legible
  rc.addFinish('base', ['wall', 'ceiling', 'floor', 'soffit']);
  rc.addFinish('accent', ['riser', 'lintel', 'reveal']);
  // Cool blue lamp on descent landings + warm amber beacon high above B1 doorway eye level (>= 1.45 m above 3.10 m eye, clear of lintel)
  rc.addLamp('point', [15.5, 7.6, 6.5], [0.42, 0.78, 1.0], 22, 22, { glow: 3.2 });
  rc.addLamp('point', [22.0, 4.55, outFrom + 1.5], [1.0, 0.8, 0.44], 38, 26, { glow: 3.8 });

  const [ix, iz] = rc.portInside(rc.portSpecs[0]);
  rc.addCamera('main', [ix, 6.75 + 1.6, iz], [14.0, 5.2, 4.5]);
  return rc.toJSON();
}

// ============================================================================
// Zone 4: B1 深水黑池有安全岸路 (B1 Safe Dry Shore y=1.50 m, Deep Black Pool y=0.00 m, Water 1.35 m)
// ============================================================================
function buildZone4Room({ id, w, d, ports, archetype }) {
  const rc = createRoomCanvas(id, w, d, '0', [{ id: 'd', level: 1.35 }]);
  // Vast deep black pool filling the whole subterranean cavern ('0' = 0.00 m, water 'd' = 1.35 m -> 1.35 m deep!)
  rc.carve(1, 1, w - 2, d - 2, '0', 'd');

  // Continuous safe dry perimeter shore walkway ('2' = 1.50 m, width 3 m!) around the outer walls
  // Drop from 1.50 m shore to 0.00 m deep pool is 1.50 m > stepHeight (0.35 m), so ledgeStop keeps player safe!
  rc.carve(1, 1, w - 2, 3, '2', '.');
  rc.carve(1, d - 4, w - 2, d - 2, '2', '.');
  rc.carve(1, 1, 3, d - 2, '2', '.');
  rc.carve(w - 4, 1, w - 2, d - 2, '2', '.');

  for (const p of ports) rc.addPort(p.wall, p.from, '2');

  const mx = Math.floor(w / 2), mz = Math.floor(d / 2);

  if (archetype === 0) {
    // Twin-causeway split cistern: dry stone central bridge crossing the abyssal black pool + perimeter shore
    rc.carve(4, mz - 1, w - 5, mz + 1, '2', '.');
    // Deep abyssal shafts (depth 1.5 m -> 2.85 m deep water!) north and south of the bridge
    rc.addFloorShaft(6, 5, w - 7, mz - 3, 1.5, '0');
    rc.addFloorShaft(6, mz + 3, w - 7, d - 6, 1.5, '0');
    // Safety railings along bridge edges
    rc.addRailing([4.5, mz - 0.85], [w - 4.5, mz - 0.85], 0.95);
    rc.addRailing([4.5, mz + 1.85], [w - 4.5, mz + 1.85], 0.95);
    rc.addColumn(mx + 0.5, 4.5, 'square', 0.85, 0.85, 9.5);
    rc.addColumn(mx + 0.5, d - 4.5, 'square', 0.85, 0.85, 9.5);
  } else if (archetype === 1) {
    // Winding stone quay & central dark pier switchback (block north shore only when no north port exists)
    if (!ports.some((p) => p.wall === 'N')) rc.wallBox(mx, 1, mx, 3);
    // Dry stone pier jutting out into the black pool for dramatic reflection views
    rc.carve(mx - 1, mz - 1, mx + 1, d - 4, '2', '.');
    rc.addFloorShaft(5, 5, mx - 3, d - 6, 1.5, '0');
    rc.addFloorShaft(mx + 3, 5, w - 6, d - 6, 1.5, '0');
    rc.addColumn(mx - 3.5, mz + 0.5, 'square', 0.9, 0.9, 9.5);
    rc.addColumn(mx + 4.5, mz + 0.5, 'square', 0.9, 0.9, 9.5);
    rc.addRailing([4.5, d - 3.85], [mx - 1.5, d - 3.85], 0.95);
    rc.addRailing([mx + 2.5, d - 3.85], [w - 4.5, d - 3.85], 0.95);
  } else {
    // Archipelago dry-bridge chain + stepped shallow black-water cove (1.15 m platform + 2 steps back to 1.50 m!)
    rc.carve(mx - 2, mz - 2, mx + 2, mz + 2, '2', '.'); // Central stone sanctuary island
    rc.carve(4, mz - 1, mx - 3, mz + 1, '2', '.'); // West bridge
    rc.carve(mx + 3, mz - 1, w - 5, mz + 1, '2', '.'); // East bridge
    // Optional shallow wading cove along north shore (water depth 0.20 m, 2 steps right back up — zero trap!)
    if (mz - 3 >= 6 && rc.canLift(6, 4, 12, 5)) {
      rc.carve(13, 4, 14, 5, '2', '.');
      rc.addPlatform(6, 4, 10, 5, 1.15, '0', 'd');
      rc.addStairs(11, 4, 12, 5, 'E', 1.15, 1.5, 2, 'd');
    }
    rc.addFloorShaft(6, mz + 4, w - 7, d - 6, 1.5, '0');
    rc.addColumn(mx - 1.5, mz - 1.5, 'square', 0.75, 0.75, 8.0);
    rc.addColumn(mx + 2.5, mz + 2.5, 'square', 0.75, 0.75, 8.0);
  }

  // Deep dark charcoal-teal subterranean cavern finishes, ZERO skylights; accent trim on doorway reveals & risers for clear path reading
  rc.addFinish('base', ['wall', 'ceiling', 'floor', 'soffit', 'column']);
  rc.addFinish('accent', ['riser', 'lintel', 'reveal']);

  // Local warm amber shore & doorway beacons placed >= 1.45 m above B1 eye height (3.10 m) and clear of outer-wall doorway lintels (max 2 per main room so reach=2 stays <= 16 lamps).
  const outP = rc.portSpecs.find((p) => p.wall === ports[1]?.wall) ?? rc.portSpecs[0];
  const inP = rc.portSpecs[0];
  const [ox, oz] = rc.portInside(outP);
  const [ix, iz] = rc.portInside(inP);
  rc.addLamp('point', [ix, 4.6, iz], [1.0, 0.74, 0.38], 24, 24, { glow: 3.2 });
  rc.addLamp('point', [ox, 4.55, oz], [1.0, 0.84, 0.52], 32, 24, { glow: 3.6 });
  rc.addCamera('main', [ix, 1.5 + 1.6, iz], [mx + 0.5, 2.2, mz + 0.5]);
  return rc.toJSON();
}

// Zone 4 side branch: dark black-water pier overlook
function buildZone4Branch({ id, w, d, ports }) {
  const rc = createRoomCanvas(id, w, d, '0', [{ id: 'd', level: 1.35 }]);
  rc.carve(1, 1, w - 2, d - 2, '0', 'd');
  const mx = Math.floor(w / 2), mz = Math.floor(d / 2);
  // Safe dry pier extending from port into the center of a quiet black-water grotto
  rc.carve(mx - 2, mz - 2, mx + 2, mz + 2, '2', '.');
  for (const p of ports) {
    rc.addPort(p.wall, p.from, '2');
    const [px, pz] = portTargetCell(w, d, p.wall, p.from);
    carveDryLink(rc, px, pz, mx, mz, '2');
  }
  rc.addColumn(3.5, 3.5, 'square', 0.85, 0.85, 9.5);
  rc.addColumn(w - 3.5, d - 3.5, 'square', 0.85, 0.85, 9.5);
  rc.addFinish('base', ['wall', 'ceiling', 'floor', 'riser', 'soffit', 'column']);
  rc.addFinish('accent', ['lintel', 'reveal']);
  const [ix, iz] = rc.portInside(rc.portSpecs[0]);
  rc.addLamp('point', [mx + 0.5, 4.7, mz + 0.5], [0.42, 0.82, 0.96], 28, 22, { glow: 3.6 });
  rc.addCamera('main', [ix, 1.5 + 1.6, iz], [mx + 0.5, 2.4, mz + 0.5]);
  return rc.toJSON();
}

// Shared room builder registry keyed by `${zone}:${role}`.
// Both the viewer and join-rooms.js (including bake-worker.js) resolve procedural rooms through this registry,
// so swapping a zone's room style replaces the corresponding entry here.
export const JOURNEY_ZONE_BUILDERS = {
  'z1:hall': buildZone1Room,
  'z1:branch': buildZone1Branch,
  'z2:courtyard': buildZone2Room,
  'z2:branch': buildZone2Branch,
  'z2:ascent': buildAscentRoom,
  'z3:pipe': buildZone3Room,
  'z3:branch': buildZone3Branch,
  'z3:descent': buildDescentRoom,
  'z4:cistern': buildZone4Room,
  'z4:branch': buildZone4Branch,
};

// ============================================================================
// Macro World Planner: Places Start -> Z1 -> Z2 -> Ascent -> Z3 -> Descent -> Z4 -> Exit + Side Branches
// ============================================================================
function portCentreLocal(w, d, wall, from) {
  const mid = (from + from + JOURNEY_PORT_WIDTH) / 2;
  if (wall === 'W') return [0, mid];
  if (wall === 'E') return [w, mid];
  if (wall === 'N') return [mid, 0];
  return [mid, d];
}

function alignOffset(prevOff, prevW, prevD, prevWall, prevFrom, nextW, nextD, nextWall, nextFrom) {
  const pc = portCentreLocal(prevW, prevD, prevWall, prevFrom);
  const nc = portCentreLocal(nextW, nextD, nextWall, nextFrom);
  return [Math.round(prevOff[0] + pc[0] - nc[0]), Math.round(prevOff[1] + pc[1] - nc[1])];
}

function choosePortFrom(span, r) {
  const lo = 4, hi = Math.max(lo, span - JOURNEY_PORT_WIDTH - 4);
  return lo + Math.floor(r * (hi - lo + 1));
}

// Build complete deterministic journey graph & room JSONs for `seed`.
// startText / exitText: optional raw JSON strings of journey-start / journey-exit rooms.
// fresh: bypass cache to guarantee an independent generation pass (used by determinism verification).
const genCache = new Map();
export function clearJourneyGenCache() { genCache.clear(); }

const PACE_COUNTS = Object.freeze({
  short: Object.freeze({ z1: 2, z2: 1, z3: 2, z4: 2 }),
  normal: Object.freeze({ z1: 3, z2: 2, z3: 3, z4: 3 }),
  long: Object.freeze({ z1: 5, z2: 4, z3: 5, z4: 5 }),
});

function buildMainlineSequence(pace) {
  const c = PACE_COUNTS[parseJourneyPace(pace)];
  const seq = [];
  const pushZone = (zone, role, level, elev, count) => {
    for (let i = 0; i < count; i++) {
      seq.push({ zone, role, level, elev, allowTurn: i < count - 1 });
    }
  };
  pushZone('z1', 'hall', '5', 3.75, c.z1);
  pushZone('z2', 'courtyard', '5', 3.75, c.z2);
  seq.push({ zone: 'z2', role: 'ascent', level: '5->9', elev: 5.25, allowTurn: false }); // W (1F) -> E (2F)
  pushZone('z3', 'pipe', '9', 6.75, c.z3);
  seq.push({ zone: 'z3', role: 'descent', level: '9->2', elev: 4.0, allowTurn: false }); // W (2F) -> E (B1)
  pushZone('z4', 'cistern', '2', 1.5, c.z4);
  return seq;
}

// Explicit geometric layout pass: returns { ok: true, ... } or { ok: false, reason } on geometric overlap only (never catches exceptions).
// eastOnly=false keeps the exact RNG sequence and layouts of previously succeeding seeds unchanged.
// eastOnly=true advances strictly east while preserving seeded dimensions, port offsets, archetypes, and 4-zone side branches.
function planWorldLayout(seed, { pace, eastOnly, startText, exitText }) {
  const mainlineSeq = buildMainlineSequence(pace);
  const rand = rng('journey-v1', seed);
  const pickInt = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));

  const placed = []; // { i, file, off, w, d, main, hop, zone, role, elevation, archetype, links }
  const rects = [];
  const specs = []; // build specs for procedural rooms (null for static start/exit)
  const roomTexts = new Map();

  const fits = (rect) => !rects.some((r) => overlap(rect, r));
  const rectOf = (off, w, d) => ({ x0: off[0], z0: off[1], x1: off[0] + w, z1: off[1] + d });

  function addNode(node, spec, text = null) {
    const i = placed.length;
    const entry = { i, ...node, links: {} };
    placed.push(entry);
    rects.push(rectOf(node.off, node.w, node.d));
    specs.push(spec);
    if (text !== null) roomTexts.set(node.file, text);
    return entry;
  }

  function linkNodes(a, portA, b, portB) {
    placed[a].links[portA] = { to: b, port: portB };
    placed[b].links[portB] = { to: a, port: portA };
  }

  // ---- 0. Start Room (13 x 13, 1F '5', exits East from=5..8) ----
  const startNode = addNode(
    { file: 'journey-start', off: [0, 0], w: 13, d: 13, main: true, hop: 0, zone: 'start', role: 'start', elevation: 3.75, archetype: -1 },
    null,
    startText,
  );
  let cur = startNode;
  let curOutWall = 'E';
  let curOutFrom = 5;

  const baseArch = seed % 3;
  let lastTurn = null;
  for (let idx = 0; idx < mainlineSeq.length; idx++) {
    const step = mainlineSeq[idx];
    const inWall = OPP[curOutWall];
    const arch = (baseArch + idx + Math.floor(rand() * 2)) % 3;

    let w, d, inFrom, outWall, outFrom;
    if (step.role === 'ascent') {
      w = 24; d = 19;
      inFrom = 4;
      outWall = 'E';
      outFrom = 12;
    } else if (step.role === 'descent') {
      w = 26; d = 20;
      inFrom = 3;
      outWall = 'E';
      outFrom = 14;
    } else {
      w = step.zone === 'z4' ? pickInt(20, 23) : step.zone === 'z2' ? pickInt(21, 24) : pickInt(19, 22);
      d = step.zone === 'z2' ? pickInt(18, 21) : pickInt(16, 19);
      const inSpan = inWall === 'W' || inWall === 'E' ? d : w;
      inFrom = choosePortFrom(inSpan, rand());

      if (eastOnly || !step.allowTurn) {
        outWall = 'E';
      } else if (inWall === 'N' || inWall === 'S') {
        outWall = 'E';
      } else {
        const choices = lastTurn === 'N' ? ['S', 'E', 'S'] : lastTurn === 'S' ? ['N', 'E', 'N'] : ['N', 'S', 'E'];
        outWall = choices[Math.floor(rand() * choices.length)];
      }
      const outSpan = outWall === 'W' || outWall === 'E' ? d : w;
      outFrom = choosePortFrom(outSpan, rand());
    }

    let off = alignOffset(cur.off, cur.w, cur.d, curOutWall, curOutFrom, w, d, inWall, inFrom);
    if (!fits(rectOf(off, w, d))) {
      let placedOk = false;
      const inSpan = inWall === 'W' || inWall === 'E' ? d : w;
      for (let cand = 4; cand <= inSpan - JOURNEY_PORT_WIDTH - 4; cand++) {
        const tryOff = alignOffset(cur.off, cur.w, cur.d, curOutWall, curOutFrom, w, d, inWall, cand);
        if (fits(rectOf(tryOff, w, d))) { inFrom = cand; off = tryOff; placedOk = true; break; }
      }
      if (!placedOk) return { ok: false, reason: `journey seed ${seed}: failed to place mainline room ${idx} (${step.zone})` };
    }
    if (outWall === 'N' || outWall === 'S') lastTurn = outWall;

    const roomIdx = placed.length;
    const file = `journey-s${seed}-p${pace}-r${roomIdx}`;
    const ports = [
      { wall: inWall, from: inFrom },
      { wall: outWall, from: outFrom },
    ];
    const spec = { id: file, zone: step.zone, role: step.role, w, d, ports, archetype: arch, seed: seed * 1009 + roomIdx * 97, inWall, outWall, inFrom, outFrom };
    const node = addNode(
      { file, off, w, d, main: true, hop: cur.hop + 1, zone: step.zone, role: step.role, elevation: step.elev, archetype: arch, roomSeed: spec.seed },
      spec,
    );
    linkNodes(cur.i, PORT_NAME[curOutWall], node.i, PORT_NAME[inWall]);
    cur = node;
    curOutWall = outWall;
    curOutFrom = outFrom;
  }

  // ---- Exit Sanctuary Room (16 x 15, enters W at from=6..9, B1 '2') ----
  const exitW = 16, exitD = 15;
  const exitOff = alignOffset(cur.off, cur.w, cur.d, curOutWall, curOutFrom, exitW, exitD, 'W', 6);
  if (!fits(rectOf(exitOff, exitW, exitD))) {
    return { ok: false, reason: `journey seed ${seed}: exit room overlaps existing layout` };
  }
  const exitNode = addNode(
    { file: 'journey-exit', off: exitOff, w: exitW, d: exitD, main: true, hop: cur.hop + 1, zone: 'exit', role: 'exit', elevation: 2.25, archetype: -1 },
    null,
    exitText,
  );
  linkNodes(cur.i, PORT_NAME[curOutWall], exitNode.i, 'west');

  // ---- Side Branches (at least 1 real walkable branch per zone Z1..Z4, seed-selected host & wall!) ----
  for (const zoneId of ['z1', 'z2', 'z3', 'z4']) {
    const hosts = placed.filter((n) => n.main && n.zone === zoneId && n.role !== 'ascent' && n.role !== 'descent');
    const order = hosts.map((h) => [rand(), h]).sort((a, b) => a[0] - b[0]).map(([, h]) => h);
    let added = 0;
    const targetBranches = rand() < 0.4 ? 2 : 1;
    for (const host of order) {
      if (added >= targetBranches) break;
      const hostSpec = specs[host.i];
      const usedWalls = new Set(hostSpec.ports.map((p) => p.wall));
      const freeWalls = ['N', 'S', 'E', 'W'].filter((wName) => !usedWalls.has(wName));
      const shuffledWalls = freeWalls.map((wName) => [rand(), wName]).sort((a, b) => a[0] - b[0]).map(([, wName]) => wName);

      for (const bWall of shuffledWalls) {
        const bw = pickInt(13, 16), bd = pickInt(13, 16);
        const hostSpan = bWall === 'N' || bWall === 'S' ? host.w : host.d;
        const hostFrom = choosePortFrom(hostSpan, rand());
        const bInWall = OPP[bWall];
        const bSpan = bInWall === 'N' || bInWall === 'S' ? bw : bd;
        const bInFrom = choosePortFrom(bSpan, rand());
        const bOff = alignOffset(host.off, host.w, host.d, bWall, hostFrom, bw, bd, bInWall, bInFrom);
        if (!fits(rectOf(bOff, bw, bd))) continue;

        hostSpec.ports.push({ wall: bWall, from: hostFrom });
        const bIdx = placed.length;
        const bFile = `journey-s${seed}-p${pace}-r${bIdx}`;
        const bSpec = { id: bFile, zone: zoneId, role: 'branch', w: bw, d: bd, ports: [{ wall: bInWall, from: bInFrom }], archetype: -1, seed: seed * 1009 + bIdx * 97 };
        const bNode = addNode(
          { file: bFile, off: bOff, w: bw, d: bd, main: false, hop: host.hop + 1, zone: zoneId, role: 'branch', elevation: host.elevation, archetype: -1, roomSeed: bSpec.seed },
          bSpec,
        );
        linkNodes(host.i, PORT_NAME[bWall], bNode.i, PORT_NAME[bInWall]);
        added++;
        break;
      }
    }

    // Deterministic branch placement rescue ONLY when primary random pick failed to attach any branch for this zone
    if (added === 0) {
      outerRescue: for (const host of order) {
        const hostSpec = specs[host.i];
        const usedWalls = new Set(hostSpec.ports.map((p) => p.wall));
        for (const bWall of ['N', 'S', 'E', 'W']) {
          if (usedWalls.has(bWall)) continue;
          const bInWall = OPP[bWall];
          const hostSpan = bWall === 'N' || bWall === 'S' ? host.w : host.d;
          for (const sz of [13, 12]) {
            for (let hostFrom = 4; hostFrom <= hostSpan - JOURNEY_PORT_WIDTH - 4; hostFrom++) {
              for (let bInFrom = 4; bInFrom <= sz - JOURNEY_PORT_WIDTH - 4; bInFrom++) {
                const bOff = alignOffset(host.off, host.w, host.d, bWall, hostFrom, sz, sz, bInWall, bInFrom);
                if (!fits(rectOf(bOff, sz, sz))) continue;
                hostSpec.ports.push({ wall: bWall, from: hostFrom });
                const bIdx = placed.length;
                const bFile = `journey-s${seed}-p${pace}-r${bIdx}`;
                const bSpec = { id: bFile, zone: zoneId, role: 'branch', w: sz, d: sz, ports: [{ wall: bInWall, from: bInFrom }], archetype: -1, seed: seed * 1009 + bIdx * 97 };
                const bNode = addNode(
                  { file: bFile, off: bOff, w: sz, d: sz, main: false, hop: host.hop + 1, zone: zoneId, role: 'branch', elevation: host.elevation, archetype: -1, roomSeed: bSpec.seed },
                  bSpec,
                );
                linkNodes(host.i, PORT_NAME[bWall], bNode.i, PORT_NAME[bInWall]);
                added++;
                break outerRescue;
              }
            }
          }
        }
      }
    }

    if (added === 0) return { ok: false, reason: `journey seed ${seed}: no room to place side branch in zone ${zoneId}` };
  }

  return { ok: true, placed, specs, roomTexts, startNode, exitNode, layoutMode: eastOnly ? 'east-fallback' : 'normal' };
}

export function createJourneyGen(seedInput, { pace = JOURNEY_DEFAULT_PACE, startText = null, exitText = null, fresh = false } = {}) {
  const seed = parseJourneySeed(seedInput);
  const resolvedPace = parseJourneyPace(pace);
  const useCache = !fresh;
  const cacheKey = `${seed}|${resolvedPace}|${startText ? startText.length : 0}|${exitText ? exitText.length : 0}`;
  if (useCache && genCache.has(cacheKey)) return genCache.get(cacheKey);

  // Explicit geometric result fallback (never catches general exceptions):
  // Try normal seeded turns first (preserving all existing successful seeds), then deterministic east-only fallback if geometry overlaps.
  let plan = planWorldLayout(seed, { pace: resolvedPace, eastOnly: false, startText, exitText });
  if (!plan.ok) {
    plan = planWorldLayout(seed, { pace: resolvedPace, eastOnly: true, startText, exitText });
  }
  if (!plan.ok) throw new Error(plan.reason);

  const { placed, specs, roomTexts, startNode, exitNode, layoutMode } = plan;

  // Materialize procedural room JSONs lazily (or on demand) via the shared JOURNEY_ZONE_BUILDERS registry
  function buildRoomText(i) {
    const node = placed[i];
    if (!node) throw new Error(`journey seed ${seed}: unknown room index ${i}`);
    if (roomTexts.has(node.file)) return roomTexts.get(node.file);
    const s = specs[i];
    if (!s) throw new Error(`journey seed ${seed}: static room "${node.file}" must be loaded via readRoom`);
    const key = `${s.zone}:${s.role}`;
    const fn = JOURNEY_ZONE_BUILDERS[key];
    if (typeof fn !== 'function') throw new Error(`journey seed ${seed}: unsupported room builder "${key}"`);
    const text = fn({ ...s, rand: rng('journey-room', s.seed) });
    roomTexts.set(node.file, text);
    return text;
  }

  // ---- world-stream compatible window(i, reach) ----
  function window(i, reach = JOURNEY_DEFAULT_REACH) {
    if (!placed[i]) throw new Error(`journey: no room ${i}`);
    const hops = parseJourneyReach(reach);
    const members = [i], dist = new Map([[i, 0]]);
    for (let n = 0; n < members.length; n++) {
      const a = members[n];
      if (dist.get(a) >= hops) continue;
      for (const l of Object.values(placed[a].links)) {
        if (!l || dist.has(l.to)) continue;
        dist.set(l.to, dist.get(a) + 1);
        members.push(l.to);
      }
    }
    const inside = new Set(members), connections = [];
    for (const a of members) {
      for (const [pa, l] of Object.entries(placed[a].links)) {
        if (l && inside.has(l.to) && a < l.to) connections.push([`n${a}.${pa}`, `n${l.to}.${l.port}`]);
      }
    }
    const origin = [
      Math.min(...members.map((m) => placed[m].off[0])),
      Math.min(...members.map((m) => placed[m].off[1])),
    ];
    return {
      members,
      assembly: {
        id: `journey-${seed}-${resolvedPace}-w${i}`,
        rooms: members.map((m) => ({ id: `n${m}`, room: placed[m].file })),
        connections,
        loose: true,
        sun: JOURNEY_SUN,
      },
      origin,
    };
  }

  function roomAt(wx, wz) {
    const cx = Math.floor(wx / JOURNEY_UNIT), cz = Math.floor(wz / JOURNEY_UNIT);
    for (const n of placed) {
      if (cx >= n.off[0] && cx < n.off[0] + n.w && cz >= n.off[1] && cz < n.off[1] + n.d) return n.i;
    }
    return -1;
  }

  // Trigger box inside the glowing exit sanctuary dais (world metres)
  const exitTrigger = {
    roomIndex: exitNode.i,
    x0: (exitNode.off[0] + 8) * JOURNEY_UNIT,
    x1: (exitNode.off[0] + 14.5) * JOURNEY_UNIT,
    z0: (exitNode.off[1] + 4) * JOURNEY_UNIT,
    z1: (exitNode.off[1] + 11) * JOURNEY_UNIT,
    minY: JOURNEY_EXIT_ZONE.minY,
  };

  // Layout fingerprint for multi-seed difference assertions
  const layoutSignature = JSON.stringify(placed.map((n) => [n.zone, n.role, n.off, n.w, n.d, n.archetype]));

  // Estimated straight-centerline mainline span (real walkable distance is measured via simulation)
  const mainlineNodes = placed.filter((n) => n.main).sort((a, b) => a.hop - b.hop);
  const branchNodes = placed.filter((n) => !n.main);

  // Verify room reader combining procedural rooms + static start/exit
  function makeReadRoom(fallbackReadRoom) {
    return async (fileId) => {
      const parsed = parseJourneyRoomId(fileId);
      if (parsed) {
        if (parsed.seed !== seed || parsed.pace !== resolvedPace) throw new Error(`journey room "${fileId}" belongs to seed ${parsed.seed} (${parsed.pace}), expected ${seed} (${resolvedPace})`);
        return buildRoomText(parsed.index);
      }
      if (roomTexts.has(fileId)) return roomTexts.get(fileId);
      const txt = await fallbackReadRoom(fileId);
      roomTexts.set(fileId, txt);
      return txt;
    };
  }

  // Validate every room via parseRoom, verify port matching, AND verify joined doorways via joinRooms + parseRoom.
  async function validateAll(fallbackReadRoom, { checkDoorways = true } = {}) {
    const rr = makeReadRoom(fallbackReadRoom);
    const textMap = new Map();
    const parsedMap = new Map();
    for (const n of placed) {
      const text = await rr(n.file);
      textMap.set(n.i, text);
      parsedMap.set(n.i, parseRoom(text));
    }
    for (const n of placed) {
      const rA = parsedMap.get(n.i);
      for (const [pName, link] of Object.entries(n.links)) {
        const rB = parsedMap.get(link.to);
        const pA = rA.ports.find((p) => p.name === pName);
        const pB = rB.ports.find((p) => p.name === link.port);
        if (!pA || !pB) throw new Error(`missing port on link ${n.i}.${pName} <-> ${link.to}.${link.port}`);
        const m = portsMatch(pA, pB);
        if (!m.ok) throw new Error(`port mismatch ${n.i}.${pName} <-> ${link.to}.${link.port}: ${m.reasons.join('; ')}`);
        if (checkDoorways && n.i < link.to) {
          const joinedText = joinRooms(
            `v-${seed}-${n.i}-${link.to}`,
            [{ id: `n${n.i}`, text: textMap.get(n.i) }, { id: `n${link.to}`, text: textMap.get(link.to) }],
            [[`n${n.i}.${pName}`, `n${link.to}.${link.port}`]],
            { loose: true, sun: JOURNEY_SUN },
          );
          const joined = parseRoom(joinedText);
          if (joined.doorways.length < 1 || joined.doorHeights.size < JOURNEY_PORT_WIDTH * 2) {
            throw new Error(`joined doorway missing on link ${n.i}.${pName} <-> ${link.to}.${link.port}`);
          }
        }
      }
    }
    return parsedMap;
  }

  const gen = {
    seed,
    pace: resolvedPace,
    layoutMode,
    unit: JOURNEY_UNIT,
    sun: JOURNEY_SUN,
    placed,
    mainlineNodes,
    branchNodes,
    startIndex: startNode.i,
    exitIndex: exitNode.i,
    exitTrigger,
    zones: JOURNEY_ZONES,
    layoutSignature,
    window,
    roomAt,
    buildRoomText,
    makeReadRoom,
    validateAll,
  };
  if (useCache) genCache.set(cacheKey, gen);
  return gen;
}
