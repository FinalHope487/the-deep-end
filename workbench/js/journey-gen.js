// Four-zone journey world generator (?journey=<seed>). Pure Functional Core: no DOM, no three.js.
// Produces a deterministic, port-joined, multi-elevation world (1F -> 1.5F -> 2F -> B1 -> Exit) with
// seed-driven macro turns, interior traversal archetypes, and explorable side branches.
// Compatible with world-stream.js (placed, window, roomAt) and join-rooms.js (Format 2 rooms).
import { rng } from './rng.js';
import { parseRoom, portsMatch } from './room.js';
import { joinRoomsCore, attachDecks } from './join-rooms.js';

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
  const platformTops = new Map();
  const stairCells = new Set();
  const skylights = [];
  const floorHoles = [];
  const columns = [];
  const railings = [];
  const decks = [];
  const ladders = [];
  const spirals = [];
  const props = [];
  const roundProps = [];
  const pipes = [];
  const windowCells = new Set();
  const boxOver = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1e-4 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 1e-4;
  const floorHeightAt = (x, z) => {
    const k = z * w + x;
    return platformTops.has(k) ? platformTops.get(k) : Number(floor[z][x]) * JOURNEY_FLOOR_STEP;
  };
  const insideAnyDeck = (x, y, z, pad = 0) => decks.some((b) => (
    x >= b.x0 - pad && x <= b.x1 + pad
    && z >= b.z0 - pad && z <= b.z1 + pad
    && y >= b.y0 - pad && y <= b.y1 + pad
  ));
  const overlapsAnyObstacle = (bounds) => (
    columns.some((o) => boxOver(bounds, o))
    || railings.some((o) => boxOver(bounds, o))
    || ladders.some((o) => boxOver(bounds, o))
    || spirals.some((o) => boxOver(bounds, o))
    || props.some((o) => boxOver(bounds, o))
    || roundProps.some((o) => boxOver(bounds, o))
    || pipes.some((o) => boxOver(bounds, o))
    || floorHoles.some((o) => boxOver(bounds, { x0: o.x[0], x1: o.x[1] + 1, z0: o.z[0], z1: o.z[1] + 1 }))
  );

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
        const k = z * w + x;
        floor[z][x] = rawDigit;
        if (wt !== null) water[z][x] = wt;
        usedHeights.add(k);
        platformTops.set(k, top);
      }
    }
    objects.push({ type: 'platform', x: [x0, x1], z: [z0, z1], top });
    return true;
  }

  function addStairs(x0, z0, x1, z1, dir, from, to, steps, wt = '.') {
    if (!canLift(x0, z0, x1, z1)) return false;
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const k = z * w + x;
        floor[z][x] = '0';
        water[z][x] = wt;
        usedHeights.add(k);
        stairCells.add(k);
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
    for (const rp of roundProps) if (boxOver(bounds, rp)) return false;
    for (const dk of decks) if (dk.y1 >= JOURNEY_CEILING - 1e-3 && boxOver(bounds, dk)) return false;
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
    if (overlapsAnyObstacle(bounds)) return false;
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
    if (overlapsAnyObstacle(bounds)) return false;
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
    if (overlapsAnyObstacle(bounds)) return false;
    railings.push(bounds);
    objects.push({ type: 'railing', from, to, height, thickness: t, postSpacing: 1.1 });
    return true;
  }

  function addWallPipe(cx, cz, side, y, radius = 0.12, length = 0.5) {
    const dir = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] }[side];
    if (!inInner(cx, cz) || plan[cz][cx] !== '.' || aprons.has(cz * w + cx) || usedHeights.has(cz * w + cx)) return false;
    const wx = cx + dir[0], wz = cz + dir[1];
    if (wx < 0 || wz < 0 || wx >= w || wz >= d || plan[wz][wx] !== '#') return false;
    for (const p of portSpecs) {
      const onP = (p.wall === 'W' && wx === 0 && wz >= p.from && wz < p.to)
        || (p.wall === 'E' && wx === w - 1 && wz >= p.from && wz < p.to)
        || (p.wall === 'N' && wz === 0 && wx >= p.from && wx < p.to)
        || (p.wall === 'S' && wz === d - 1 && wx >= p.from && wx < p.to);
      if (onP) return false;
    }
    const wallX = dir[0] === 1 ? cx + 1 : dir[0] === -1 ? cx : cx + 0.5;
    const wallZ = dir[1] === 1 ? cz + 1 : dir[1] === -1 ? cz : cz + 0.5;
    const ix = -dir[0], iz = -dir[1], ax = Math.abs(iz), az = Math.abs(ix);
    const tipX = wallX + ix * length, tipZ = wallZ + iz * length;
    const bounds = {
      x0: Math.min(wallX, tipX) - ax * radius,
      x1: Math.max(wallX, tipX) + ax * radius,
      z0: Math.min(wallZ, tipZ) - az * radius,
      z1: Math.max(wallZ, tipZ) + az * radius,
    };
    const baseY = floorHeightAt(cx, cz);
    if (!(y - radius - baseY >= 0.01 && y + radius <= JOURNEY_CEILING - 0.01)) return false;
    if (overlapsAnyObstacle(bounds)) return false;
    pipes.push(bounds);
    objects.push({ type: 'wallPipe', side, cell: [cx, cz], y, radius, length, fall: false });
    return true;
  }

  function addDeck(x0, z0, x1, z1, y0, y1, walk = false, extra = null) {
    if (![x0, z0, x1, z1, y0, y1].every(Number.isFinite)) return false;
    if (!(x0 >= 1 && x1 <= w - 1 && z0 >= 1 && z1 <= d - 1 && x0 < x1 && z0 < z1 && y0 > 0 && y0 < y1 && y1 <= JOURNEY_CEILING)) return false;
    decks.push({ x0, z0, x1, z1, y0, y1, walk, ...(extra ?? {}) });
    return true;
  }

  function addDropCeiling(x0, z0, x1, z1, y0) {
    const bounds = { x0, x1, z0, z1 };
    for (const s of skylights) {
      if (boxOver(bounds, { x0: s.x[0], x1: s.x[1] + 1, z0: s.z[0], z1: s.z[1] + 1 })) return false;
    }
    return addDeck(x0, z0, x1, z1, y0, JOURNEY_CEILING, false);
  }

  function addDeckFlight(x, z, width, dir, baseY, steps) {
    if ((dir !== 1 && dir !== -1) || !Number.isInteger(steps) || steps < 1 || !(width > 0)) return false;
    const zEnd = z + dir * steps * 0.5;
    const zMin = Math.min(z, zEnd), zMax = Math.max(z, zEnd);
    const topY = baseY + steps * 0.25;
    if (!(x >= 1 && x + width <= w - 1 && zMin >= 1 && zMax <= d - 1 && baseY > 0 && topY < JOURNEY_CEILING - 1.6)) return false;
    for (let i = 0; i < steps; i++) {
      const a = z + dir * i * 0.5, b = a + dir * 0.5;
      addDeck(x, Math.min(a, b), x + width, Math.max(a, b), baseY, baseY + (i + 1) * 0.25, true, {
        riseDir: dir,
        ...(i === steps - 1 ? { lastTread: true } : null),
      });
    }
    return true;
  }

  function addEntryThreshold(port, baseY, clearH, depth = 2) {
    if (!port) return false;
    const y0 = baseY + clearH;
    if (!(y0 > baseY + 1.8 && y0 < JOURNEY_CEILING)) return false;
    const f = port.from, t = port.from + JOURNEY_PORT_WIDTH;
    if (port.wall === 'W') return addDropCeiling(1, f, 1 + depth, t, y0);
    if (port.wall === 'E') return addDropCeiling(w - 1 - depth, f, w - 1, t, y0);
    if (port.wall === 'N') return addDropCeiling(f, 1, t, 1 + depth, y0);
    return addDropCeiling(f, d - 1 - depth, t, d - 1, y0);
  }

  function addWindowRow({ cell, side, mode = 'through', count, width = 1, gap = 1, sill, head, depth = null }) {
    const WIN = { N: [0, 1, 1, 0], S: [0, -1, 1, 0], E: [-1, 0, 0, 1], W: [1, 0, 0, 1] };
    const vec = WIN[side];
    if (!vec || !Array.isArray(cell) || !Number.isInteger(count) || count < 1 || !Number.isInteger(width) || width < 1) return false;
    if (count > 1 && (!Number.isInteger(gap) || gap < 1)) return false;
    if (!(sill >= 0 && head - sill >= 0.05 && head <= JOURNEY_CEILING)) return false;
    if (mode === 'through' && depth !== null) return false;
    if (mode === 'niche' && !(depth >= 0.05)) return false;
    const [ix, iz, ax, az] = vec;
    const gc = count > 1 ? gap : 0;
    const claimed = [];
    for (let j = 0; j < count; j++) {
      const k = j * (width + gc);
      let firstRun = -1;
      for (let a = 0; a < width; a++) {
        const ex = cell[0] + ax * (k + a), ez = cell[1] + az * (k + a);
        if (!inInner(ex, ez) || plan[ez][ex] !== '#' || windowCells.has(ez * w + ex)) return false;
        const fx = ex - ix, fz = ez - iz;
        if (!inInner(fx, fz) || plan[fz][fx] !== '.' || stairCells.has(fz * w + fx)) return false;
        if (floorHeightAt(fx, fz) > sill + 1e-6) return false;
        let x = ex, z = ez, run = 0;
        while (inInner(x, z) && plan[z][x] === '#') {
          if (windowCells.has(z * w + x)) return false;
          claimed.push(z * w + x);
          x += ix; z += iz; run++;
        }
        if (run < 1 || !inInner(x, z) || plan[z][x] !== '.' || stairCells.has(z * w + x)) return false;
        if (mode === 'through' && floorHeightAt(x, z) > sill + 1e-6) return false;
        if (mode === 'niche' && depth > run - 0.001) return false;
        if (firstRun < 0) firstRun = run;
        else if (run !== firstRun) return false;
      }
      const e0x = cell[0] + ax * k, e0z = cell[1] + az * k;
      for (let r = 0; r < firstRun; r++) {
        for (const s of [-1, width]) {
          const px = e0x + ax * s + ix * r, pz = e0z + az * s + iz * r;
          if (!inInner(px, pz) || plan[pz][px] !== '#' || windowCells.has(pz * w + px)) return false;
        }
      }
    }
    for (const c of claimed) windowCells.add(c);
    objects.push({
      type: 'windowRow',
      cell,
      side,
      mode,
      count,
      width,
      gap: count > 1 ? gap : 0,
      sill,
      head,
      ...(mode === 'niche' ? { depth } : null),
    });
    return true;
  }

  function addSpiralStair({ center, radius = 1.05, coreRadius = 0.24, stepsPerTurn = 10, steps = 12, rise = 0.23, thickness = 0.06, startAngle = 0, direction = 'CW', finish = null }) {
    const [cx, cz] = center;
    const bounds = { x0: cx - radius, x1: cx + radius, z0: cz - radius, z1: cz + radius };
    if (!(bounds.x0 >= 1 && bounds.x1 <= w - 1 && bounds.z0 >= 1 && bounds.z1 <= d - 1)) return false;
    const x0 = Math.floor(bounds.x0 + 1e-6), x1 = Math.floor(bounds.x1 - 1e-6);
    const z0 = Math.floor(bounds.z0 + 1e-6), z1 = Math.floor(bounds.z1 - 1e-6);
    let fl = null;
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const k = z * w + x;
        if (!inInner(x, z) || plan[z][x] !== '.' || aprons.has(k) || stairCells.has(k)) return false;
        if (floorHoles.some((h) => x >= h.x[0] && x <= h.x[1] && z >= h.z[0] && z <= h.z[1])) return false;
        const fy = floorHeightAt(x, z);
        if (fl === null) fl = fy;
        else if (Math.abs(fy - fl) > 1e-6) return false;
      }
    }
    if (fl === null || fl + steps * rise > JOURNEY_CEILING - 0.1) return false;
    if (overlapsAnyObstacle(bounds)) return false;
    spirals.push(bounds);
    objects.push({
      type: 'spiralStair',
      center,
      radius,
      coreRadius,
      stepsPerTurn,
      steps,
      rise,
      thickness,
      startAngle,
      direction,
      ...(finish ? { finish } : null),
    });
    return true;
  }

  function addRoundProp({ kind, center, radius, tube = null, height = null, lift = 0, finish = null }) {
    const [cx, cz] = center;
    const usedTube = kind === 'ring' ? (tube ?? 0.25 * radius) : 0;
    if (kind === 'ring' && !(usedTube >= 0.001 && usedTube <= 0.45 * radius)) return false;
    const tall = kind === 'ball' ? 2 * radius : kind === 'pot' ? (height ?? 1.2 * radius) : 2 * usedTube;
    const bounds = { x0: cx - radius, x1: cx + radius, z0: cz - radius, z1: cz + radius };
    if (!(bounds.x0 >= 1 && bounds.x1 <= w - 1 && bounds.z0 >= 1 && bounds.z1 <= d - 1)) return false;
    const x0 = Math.floor(bounds.x0 + 1e-6), x1 = Math.floor(bounds.x1 - 1e-6);
    const z0 = Math.floor(bounds.z0 + 1e-6), z1 = Math.floor(bounds.z1 - 1e-6);
    let fl = null;
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const k = z * w + x;
        if (!inInner(x, z) || plan[z][x] !== '.' || aprons.has(k) || usedHeights.has(k)) return false;
        if (skylights.some((s) => x >= s.x[0] && x <= s.x[1] && z >= s.z[0] && z <= s.z[1])) return false;
        if (floorHoles.some((h) => x >= h.x[0] && x <= h.x[1] && z >= h.z[0] && z <= h.z[1])) return false;
        const fy = Number(floor[z][x]) * JOURNEY_FLOOR_STEP;
        if (fl === null) fl = fy;
        else if (Math.abs(fy - fl) > 1e-6) return false;
      }
    }
    if (fl === null || lift < 0 || fl + lift + tall > JOURNEY_CEILING - 0.05) return false;
    if (overlapsAnyObstacle(bounds)) return false;
    roundProps.push(bounds);
    objects.push({
      type: 'roundProp',
      kind,
      center,
      radius,
      ...(kind === 'ring' ? { tube: usedTube } : null),
      ...(kind === 'pot' && height !== null ? { height } : null),
      ...(lift > 0 ? { lift } : null),
      ...(finish ? { finish } : null),
    });
    return true;
  }

  function addLadder({ edge, side, width = 0.55, thickness = 0.04, standOff = 0.12, handHeight = 0.65, grab = 0.36, rungs = 3, finish = null }) {
    const ns = side === 'N' || side === 'S', sg = side === 'S' || side === 'E' ? 1 : -1;
    const c = ns ? edge[0] : edge[1], nc = ns ? edge[1] : edge[0];
    const kBound = Math.round(nc);
    const maxC = ns ? d : w;
    if (!(kBound >= 1 && kBound <= maxC - 1 && Math.abs(nc - kBound) < 1e-6)) return false;
    const box = (s0, s1, d0, d1) => {
      const sa = c + s0, sb = c + s1, da = nc + sg * d0, db = nc + sg * d1;
      const dl = Math.min(da, db), dh = Math.max(da, db);
      return ns ? { x0: sa, x1: sb, z0: dl, z1: dh } : { x0: dl, x1: dh, z0: sa, z1: sb };
    };
    const lowEnv = box(-width / 2, width / 2, 0, standOff + thickness);
    const highEnv = box(-width / 2, width / 2, -1, 0);
    const checkSide = (env) => {
      if (!(env.x0 >= 1 && env.x1 <= w - 1 && env.z0 >= 1 && env.z1 <= d - 1)) return null;
      const x0 = Math.floor(env.x0 + 1e-6), x1 = Math.floor(env.x1 - 1e-6);
      const z0 = Math.floor(env.z0 + 1e-6), z1 = Math.floor(env.z1 - 1e-6);
      let fy = null;
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          const k = z * w + x;
          if (!inInner(x, z) || plan[z][x] !== '.' || aprons.has(k) || stairCells.has(k)) return null;
          if (floorHoles.some((h) => x >= h.x[0] && x <= h.x[1] && z >= h.z[0] && z <= h.z[1])) return null;
          const hVal = floorHeightAt(x, z);
          if (fy === null) fy = hVal;
          else if (Math.abs(hVal - fy) > 1e-6) return null;
        }
      }
      return fy;
    };
    const highY = checkSide(highEnv), lowY = checkSide(lowEnv);
    if (highY === null || lowY === null) return false;
    const drop = highY - lowY;
    if (!(drop >= 0.2 && drop / (rungs + 1) - thickness >= 0.02)) return false;
    const legMin = grab ? Math.min(0, standOff + thickness / 2 - grab - thickness / 2) : 0;
    const fullBounds = box(-width / 2, width / 2, legMin, standOff + thickness);
    const topY = highY + handHeight + (grab ? grab / 2 + thickness / 2 : 0);
    if (topY > JOURNEY_CEILING - 0.05) return false;
    if (overlapsAnyObstacle(fullBounds)) return false;
    ladders.push(fullBounds);
    objects.push({
      type: 'ladder',
      edge,
      side,
      width,
      thickness,
      standOff,
      handHeight,
      rungs,
      ...(grab ? { grab } : null),
      ...(finish ? { finish } : null),
    });
    return true;
  }

  function addGrille({ center, side, width = 1.0, depth = 0.08, height = 0.6, lift = 0.25, slats = 6, thickness = 0.04, finish = null }) {
    const ns = side === 'N' || side === 'S', sgn = side === 'S' || side === 'E' ? 1 : -1;
    const nc = ns ? center[1] : center[0], ac = ns ? center[0] : center[1];
    const cells = ns ? d : w, kPlane = Math.round(nc);
    if (!(kPlane >= 1 && kPlane <= cells - 1 && Math.abs(nc - kPlane) < 1e-6)) return false;
    const n0 = sgn > 0 ? kPlane : kPlane - depth, n1 = sgn > 0 ? kPlane + depth : kPlane;
    const bb = ns ? { x0: ac - width / 2, x1: ac + width / 2, z0: n0, z1: n1 } : { x0: n0, x1: n1, z0: ac - width / 2, z1: ac + width / 2 };
    if (!(bb.x0 >= 1 && bb.x1 <= w - 1 && bb.z0 >= 1 && bb.z1 <= d - 1)) return false;
    const wn = sgn > 0 ? kPlane - 1 : kPlane, rn = sgn > 0 ? kPlane : kPlane - 1;
    const a0 = Math.floor((ns ? bb.x0 : bb.z0) + 1e-4), a1 = Math.floor((ns ? bb.x1 : bb.z1) - 1e-4);
    let fl = null;
    for (let a = a0; a <= a1; a++) {
      const wx = ns ? a : wn, wz = ns ? wn : a;
      const rx = ns ? a : rn, rz = ns ? rn : a;
      if (!inInner(rx, rz) || plan[wz]?.[wx] !== '#' || plan[rz]?.[rx] !== '.' || windowCells.has(wz * w + wx) || stairCells.has(rz * w + rx) || aprons.has(rz * w + rx)) return false;
      if (floorHoles.some((h) => rx >= h.x[0] && rx <= h.x[1] && rz >= h.z[0] && rz <= h.z[1])) return false;
      if (portSpecs.some((p) => (p.wall === 'W' && wx === 0 && wz >= p.from && wz < p.to) || (p.wall === 'E' && wx === w - 1 && wz >= p.from && wz < p.to) || (p.wall === 'N' && wz === 0 && wx >= p.from && wx < p.to) || (p.wall === 'S' && wz === d - 1 && wx >= p.from && wx < p.to))) return false;
      const hVal = floorHeightAt(rx, rz);
      if (fl === null) fl = hVal;
      else if (Math.abs(hVal - fl) > 1e-6) return false;
    }
    const sup = ns
      ? { x0: bb.x0 - 0.002, x1: bb.x1 + 0.002, z0: sgn > 0 ? bb.z0 : bb.z0 - 0.002, z1: sgn > 0 ? bb.z1 + 0.002 : bb.z1 }
      : { x0: sgn > 0 ? bb.x0 : bb.x0 - 0.002, x1: sgn > 0 ? bb.x1 + 0.002 : bb.x1, z0: bb.z0 - 0.002, z1: bb.z1 + 0.002 };
    const sx0 = Math.floor(sup.x0 + 1e-6), sx1 = Math.floor(sup.x1 - 1e-6);
    const sz0 = Math.floor(sup.z0 + 1e-6), sz1 = Math.floor(sup.z1 - 1e-6);
    for (let z = sz0; z <= sz1; z++) {
      for (let x = sx0; x <= sx1; x++) {
        if (!inInner(x, z) || plan[z]?.[x] !== '.' || stairCells.has(z * w + x) || aprons.has(z * w + x)) return false;
        if (floorHoles.some((h) => x >= h.x[0] && x <= h.x[1] && z >= h.z[0] && z <= h.z[1])) return false;
        if (fl === null) fl = floorHeightAt(x, z);
        else if (Math.abs(floorHeightAt(x, z) - fl) > 1e-6) return false;
      }
    }
    if (fl === null || fl + lift + height > JOURNEY_CEILING - 0.05) return false;
    if (overlapsAnyObstacle(sup)) return false;
    props.push(bb);
    objects.push({ type: 'prop', kind: 'grille', side, center, width, depth, height, lift, slats, thickness, ...(finish ? { finish } : null) });
    return true;
  }

  function addLamp(kind, pos, colour, strength, range, extra = {}) {
    let [lx, ly, lz] = pos;
    for (const dk of decks) {
      if (lx >= dk.x0 - 0.05 && lx <= dk.x1 + 0.05 && lz >= dk.z0 - 0.05 && lz <= dk.z1 + 0.05 && ly >= dk.y0 - 0.1 && ly <= dk.y1 + 0.1) {
        if (dk.y0 - 0.25 > 0.5) ly = dk.y0 - 0.25;
      }
    }
    objects.push({ type: 'lamp', kind, pos: [lx, ly, lz], colour, strength, range, glow: extra.glow ?? 2.8, ...(extra.dir ? { dir: extra.dir } : null), ...(extra.size ? { size: extra.size } : null) });
  }

  function addFinish(name, classes, xRange = [0, w - 1], zRange = [0, d - 1]) {
    objects.push({ type: 'finish', x: xRange, z: zRange, classes, name });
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
    decks, ladders, spirals, props, roundProps, pipes, windowCells,
    floorHeightAt, insideAnyDeck, overlapsAnyObstacle,
    carve, wallBox, addPort, portInside, canLift, addPlatform, addStairs,
    addSkylight, addFloorShaft, addColumn, addRailing, addWallPipe,
    addDeck, addDropCeiling, addDeckFlight, addEntryThreshold, addWindowRow,
    addSpiralStair, addRoundProp, addLadder, addGrille,
    addLamp, addFinish, addCamera, toJSON, toData: () => ({ text: toJSON(), decks }),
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

  // Compressed low entry threshold (v1 narrow entry motif) placed before skylights so they never collide.
  rc.addEntryThreshold(ports[0], 3.75, 2.4, 2);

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
      // Interior viewing windowRow across the central divider wall
      if (!rc.addWindowRow({ cell: [sx, wetZ1 + 2], side: 'W', mode: 'through', count: 2, width: 1, gap: 1, sill: 4.55, head: 6.35 })) {
        rc.addWindowRow({ cell: [sx, wetZ1 + 2], side: 'W', mode: 'through', count: 1, width: 1, gap: 0, sill: 4.55, head: 6.35 });
      }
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
      if (!rc.addWindowRow({ cell: [wetX1 + 2, sz], side: 'N', mode: 'through', count: 2, width: 1, gap: 1, sill: 4.55, head: 6.35 })) {
        rc.addWindowRow({ cell: [wetX1 + 2, sz], side: 'N', mode: 'through', count: 1, width: 1, gap: 0, sill: 4.55, head: 6.35 });
      }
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
    // Interior viewing windows through the staggered divider walls
    rc.addWindowRow({ cell: [b1x, flip ? 5 : 6], side: 'W', mode: 'through', count: 2, width: 1, gap: 1, sill: 4.55, head: 6.35 });
    rc.addWindowRow({ cell: [b2x, flip ? 6 : 5], side: 'E', mode: 'through', count: 2, width: 1, gap: 1, sill: 4.55, head: 6.35 });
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

  // Iron rail along a dry promenade edge beside shallow water (best-effort)
  if (archetype === 2) {
    rc.addRailing([4.2, mz + 0.5], [Math.min(mx - 2, 7.2), mz + 0.5], 0.92);
  } else {
    rc.addRailing([4.2, d - 3.3], [Math.min(w - 5, 7.2), d - 3.3], 0.92);
  }

  // Poolside toy (alternate life ring & beach ball across archetypes) placed cleanly on flat dry '5' promenade cells
  const tryPlaceToy = (kind, opts) => {
    const spots = [
      [3.5, 3.5], [w - 3.5, 3.5], [3.5, d - 3.5], [w - 3.5, d - 3.5],
      [mx + 0.5, 3.5], [mx + 0.5, d - 3.5], [3.5, mz + 0.5], [w - 3.5, mz + 0.5],
    ];
    for (const [tx, tz] of spots) {
      if (rc.addRoundProp({ kind, center: [tx, tz], ...opts })) return true;
    }
    for (let z = 2; z <= d - 3; z++) {
      for (let x = 2; x <= w - 3; x++) {
        if (rc.addRoundProp({ kind, center: [x + 0.5, z + 0.5], ...opts })) return true;
      }
    }
    return false;
  };
  if (archetype === 1) tryPlaceToy('ball', { radius: 0.28, lift: 0, finish: 'border' });
  else tryPlaceToy('ring', { radius: 0.42, tube: 0.12, lift: 0, finish: 'border' });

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
  return rc.toData();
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
  rc.addRoundProp({ kind: 'ring', center: [3.5, d - 3.5], radius: 0.4, tube: 0.11, lift: 0, finish: 'border' });
  const [ix, iz] = rc.portInside(rc.portSpecs[0]);
  const [lx, lz] = findOpenLampCell(rc, mx, mz);
  rc.addLamp('point', [lx, 6.5, lz], [1.0, 0.92, 0.72], 14, 18, { glow: 2.6 });
  rc.addCamera('main', [ix, 3.75 + 1.6, iz], [mx + 0.5, 3.75 + 1.4, mz + 0.5]);
  return rc.toData();
}

// ============================================================================
// Zone 2: 陽光天井階梯高低池 — 池岸 (shore) 風格 + 2F 樓板迴廊 / 螺旋梯 / 封閉觀景池室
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
  // Safe outer dry promenade (margin 4) keeps every port apron on '5' = 3.75 m untouched.
  const x0 = 4, x1 = w - 5, z0 = 4, z1 = d - 5;
  const lw = 5, rw = 5;
  const nd = 3, sd = 4;
  const lEnd = x0 + lw - 1, rStart = x1 - rw + 1;
  const nEnd = z0 + nd - 1, sStart = z1 - sd + 1;
  const bx0 = lEnd + 1, bx1 = rStart - 1; // width 3..6
  const bz0 = nEnd + 1, bz1 = sStart - 1; // depth 3..6

  // 1) NW corner stays flat '5' (3.75 m) for the walkable Z-axis 2F deck flight + spiral stair.
  // 2) NE corner (rStart..x1, 4..8): sealed sunlit viewing pool chamber with through windowRow on north wall.
  rc.wallBox(rStart, 4, x1, 8);
  rc.carve(rStart + 1, 5, x1 - 1, 7, '4', 'b');
  rc.addWindowRow({ cell: [rStart + 1, 4], side: 'N', mode: 'through', count: 2, width: 1, gap: 1, sill: 4.45, head: 6.15 });
  rc.addSkylight(rStart + 1, 5, x1 - 1, 7);

  // 3) South elevated shore terraces ('6' = 4.50 m) with 3-step stairs and upper pool c (4.20 m).
  const highSW = archetype === 1;
  const highSE = !highSW;
  if (highSE) {
    rc.carve(rStart, sStart, x1, z1, '6', '.');
    rc.addPlatform(rStart + 1, sStart + 1, x1 - 1, z1 - 1, 4.2, '0', 'c');
    rc.addStairs(bx1 - 2, sStart, bx1, z1, 'E', 3.75, 4.5, 3);
    if (bx0 < bx1 - 3 && archetype === 2) {
      rc.wallBox(bx0, sStart + 1, bx0, z1 - 1);
    }
    rc.addRailing([rStart + 0.35, sStart + 0.25], [x1 + 0.65, sStart + 0.25], 0.95);
  } else {
    rc.carve(x0, sStart, lEnd, z1, '6', '.');
    rc.addPlatform(x0 + 1, sStart + 1, lEnd - 1, z1 - 1, 4.2, '0', 'c');
    rc.addStairs(bx0, sStart, bx0 + 2, z1, 'W', 3.75, 4.5, 3);
    rc.addRailing([x0 + 0.35, sStart + 0.25], [lEnd + 0.65, sStart + 0.25], 0.95);
  }

  // Optional subtle screening wing wall in the south corner (shore.js cut motif), leaving a clear landing cell before the stairs
  if (rand() < 0.65 && highSE && bx0 < bx1 - 3) {
    rc.wallBox(bx0, sStart, bx0, sStart + 1);
  }

  // 4) Central sunken reflection pool b (floor 3.25 m, water 3.60 m -> 0.35 m deep) with 2-step stairs.
  if (bx1 - bx0 >= 2 && bz1 - bz0 >= 2 && rc.canLift(bx0, bz0, bx1, bz1)) {
    const clearRow5 = (xA, zA, xB, zB) => {
      for (let z = zA; z <= zB; z++) for (let x = xA; x <= xB; x++) {
        if (rc.plan[z][x] !== '.' || rc.floor[z][x] !== '5' || rc.usedHeights.has(z * rc.w + x)) return false;
      }
      return true;
    };
    if (clearRow5(bx0, nEnd, bx1, nEnd)) {
      rc.addStairs(bx0, bz0, bx1, bz0 + 1, 'N', 3.25, 3.75, 2, 'b');
      if (bz1 >= bz0 + 2) rc.addPlatform(bx0, bz0 + 2, bx1, bz1, 3.25, '0', 'b');
    } else if (clearRow5(lEnd, bz0, lEnd, bz1)) {
      rc.addStairs(bx0, bz0, bx0 + 1, bz1, 'W', 3.25, 3.75, 2, 'b');
      if (bx1 >= bx0 + 2) rc.addPlatform(bx0 + 2, bz0, bx1, bz1, 3.25, '0', 'b');
    } else {
      rc.addPlatform(bx0, bz0, bx1, bz1, 3.25, '0', 'b');
    }
  }

  // 5) Walkable 2F deck gallery (y = 6.75 m) via Z-axis flight along NW (x = 4..6, z = 4..10).
  const galX1 = Math.min(w - 5, rStart + 1);
  if (rc.addDeckFlight(4, 4, 2, 1, 3.75, 12)) {
    rc.addDeck(4, 10, galX1, 12, 6.25, 6.75, true);
    // Sleek 0.35 m architectural curb on south & east edges only; north overlook stays open (safe via ledgeStop).
    rc.addDeck(4, 11.8, galX1, 12, 6.75, 7.1, false);
    rc.addDeck(galX1 - 0.2, 10, galX1, 12, 6.75, 7.1, false);
  }

  // 6) Sculptural spiralStair on flat '5' pad beside the flight (guaranteed fallback scan).
  const spiralSpots = [[7.5, 5.5], [8.5, 5.5], [7.5, d - 5.5], [w - 4.5, d - 5.5]];
  let placedSpiral = false;
  for (const [sx, sz] of spiralSpots) {
    if (rc.addSpiralStair({ center: [sx, sz], radius: 1.05, coreRadius: 0.24, stepsPerTurn: 10, steps: 12, rise: 0.23, thickness: 0.06 })) {
      placedSpiral = true;
      break;
    }
  }
  if (!placedSpiral) {
    for (let z = 4; z <= d - 5 && !placedSpiral; z++) {
      for (let x = 6; x <= w - 5 && !placedSpiral; x++) {
        if (rc.addSpiralStair({ center: [x + 0.5, z + 0.5], radius: 1.0, coreRadius: 0.22, stepsPerTurn: 10, steps: 12, rise: 0.23, thickness: 0.06 })) {
          placedSpiral = true;
        }
      }
    }
  }

  // 7) Pool ladder on a straight non-stair edge of pool b against flat '5' deck.
  let placedLadder = false;
  const ladderTries = [
    // South edge of pool b facing N into pool (if z=bz1+1 is '5')
    ...Array.from({ length: Math.max(0, bx1 - bx0 + 1) }, (_, i) => ({ edge: [bx0 + i + 0.5, bz1 + 1], side: 'N' })),
    // West edge of pool b facing E into pool
    ...Array.from({ length: Math.max(0, bz1 - bz0 + 1) }, (_, i) => ({ edge: [bx0, bz0 + i + 0.5], side: 'E' })),
    // East edge of pool b facing W into pool
    ...Array.from({ length: Math.max(0, bz1 - bz0 + 1) }, (_, i) => ({ edge: [bx1 + 1, bz0 + i + 0.5], side: 'W' })),
  ];
  for (const cand of ladderTries) {
    if (rc.addLadder({ ...cand, width: 0.55, thickness: 0.04, standOff: 0.12, handHeight: 0.65, grab: 0.36, rungs: 2 })) {
      placedLadder = true;
      break;
    }
  }
  if (!placedLadder) {
    // Fallback scan over entire room for any 0.3..0.8 m pool drop
    for (let z = 2; z <= d - 3 && !placedLadder; z++) {
      for (let x = 2; x <= w - 3 && !placedLadder; x++) {
        if (rc.plan[z][x] !== '.') continue;
        const h0 = rc.floorHeightAt(x, z);
        for (const [side, dx, dz, ex, ez] of [['N', 0, -1, x + 0.5, z], ['S', 0, 1, x + 0.5, z + 1], ['W', -1, 0, x, z + 0.5], ['E', 1, 0, x + 1, z + 0.5]]) {
          const nx = x + dx, nz = z + dz;
          if (rc.plan[nz]?.[nx] !== '.') continue;
          const h1 = rc.floorHeightAt(nx, nz);
          if (h0 - h1 >= 0.25 && h0 - h1 <= 0.85) {
            if (rc.addLadder({ edge: [ex, ez], side, width: 0.55, thickness: 0.04, standOff: 0.12, handHeight: 0.65, grab: 0.36, rungs: 2 })) {
              placedLadder = true;
              break;
            }
          }
        }
      }
    }
  }

  // Signature shore.js elements: central round skylight over the basin + dedicated NW skylight over flight/spiral stair + K4 flared funnel columns
  ensureSkylight(rc, [[bx0, bz0, bx1, bz1, { round: true }], [bx0, bz0, bx1, bz1]]);
  rc.addSkylight(4, 4, 7, 8);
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
  rc.addLamp('point', [lx, 6.5, lz], [1.0, 0.95, 0.82], 16, 20, { glow: 2.5 });
  rc.addLamp('point', [6.5, 8.6, 7.5], [1.0, 0.96, 0.86], 22, 24, { glow: 2.6 });
  rc.addCamera('main', [ix, 3.75 + 1.6, iz], [mx + 0.5, 4.5 + 1.4, mz + 0.5]);
  return rc.toData();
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
  for (const [tx, tz] of [[3.5, 2.5], [3.5, d - 2.5], [w - 2.5, 2.5], [w - 2.5, d - 2.5]]) {
    if (rc.addRoundProp({ kind: 'ring', center: [tx, tz], radius: 0.38, tube: 0.11, lift: 0, finish: 'border' })) break;
  }
  const [ix, iz] = rc.portInside(rc.portSpecs[0]);
  const [lx, lz] = findOpenLampCell(rc, mx + 1, mz);
  rc.addLamp('point', [lx, 7.2, lz], [1.0, 0.95, 0.8], 12, 18, { glow: 2.5 });
  rc.addCamera('main', [ix, 3.75 + 1.6, iz], [mx + 1, 4.5 + 1.4, mz + 0.5]);
  return rc.toData();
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
// Zone 3: 2F 冷色狹窄管道走廊 + 低天花 / 封閉空池觀景室 / 管線與通風柵
// ============================================================================
function buildZone3Room({ id, w, d, ports, archetype }) {
  const rc = createRoomCanvas(id, w, d, '9', archetype === 2 ? [{ id: 'e', level: 6.65 }] : []);
  for (const p of ports) rc.addPort(p.wall, p.from, '9');

  const mx = Math.floor(w / 2), mz = Math.floor(d / 2);
  const outPt = portTargetCell(w, d, ports[1].wall, ports[1].from);

  // Central sealed empty-pool viewing chamber (7 x 5 outer shell -> 5 x 3 sunken dry basin at '8' = 6.00 m).
  const cx0 = mx - 3, cx1 = mx + 3;
  const cz0 = mz - 2, cz1 = mz + 2;
  // Narrow (2-cell) looping corridors strictly OUTSIDE the chamber shell [cx0..cx1, cz0..cz1].
  const ringL = cx0 - 2, ringR = cx1 + 2;
  const ringT = cz0 - 2, ringB = cz1 + 2;
  rc.carve(ringL, ringT, ringR, ringT + 1, '9', '.'); // North corridor
  rc.carve(ringL, ringB - 1, ringR, ringB, '9', '.'); // South corridor
  rc.carve(ringL, ringT, ringL + 1, ringB, '9', '.'); // West corridor
  rc.carve(ringR - 1, ringT, ringR, ringB, '9', '.'); // East corridor

  // Connect every port strictly into the ring corridor WITHOUT ever crossing the sealed chamber.
  for (const p of ports) {
    const [px, pz] = portTargetCell(w, d, p.wall, p.from);
    if (p.wall === 'W') {
      const zA = Math.min(pz - 1, ringT), zB = Math.max(pz + 1, ringB);
      rc.carve(ringL, zA, ringL + 1, zB, '9', '.');
      rc.carve(px, pz - 1, ringL + 1, pz + 1, '9', '.');
    } else if (p.wall === 'E') {
      const zA = Math.min(pz - 1, ringT), zB = Math.max(pz + 1, ringB);
      rc.carve(ringR - 1, zA, ringR, zB, '9', '.');
      rc.carve(ringR - 1, pz - 1, px, pz + 1, '9', '.');
    } else if (p.wall === 'N') {
      const xA = Math.min(px - 1, ringL), xB = Math.max(px + 1, ringR);
      rc.carve(xA, ringT, xB, ringT + 1, '9', '.');
      rc.carve(px - 1, pz, px + 1, ringT + 1, '9', '.');
    } else {
      const xA = Math.min(px - 1, ringL), xB = Math.max(px + 1, ringR);
      rc.carve(xA, ringB - 1, xB, ringB, '9', '.');
      rc.carve(px - 1, ringB - 1, px + 1, pz, '9', '.');
    }
  }

  // Archetype secondary alcove / baffle / shallow corridor puddle
  if (archetype === 1) {
    // Inspection side alcove branching north-west or south-east
    if (ringT >= 4) rc.carve(ringL, 2, ringL + 1, ringT, '9', '.');
    if (ringB <= d - 5) rc.carve(ringR - 1, ringB, ringR, d - 3, '9', '.');
  } else if (archetype === 2 && ringB - 1 >= cz1 + 1) {
    // Small shallow puddle in south corridor (0.15 m deep, platform 6.50 m, water 'e' 6.65 m)
    rc.addPlatform(cx0, ringB - 1, cx1 - 1, ringB, 6.5, '0', 'e');
  }

  // Carve the central sealed empty-pool basin AFTER corridor links so its 1-cell walls stay solid.
  rc.wallBox(cx0, cz0, cx1, cz1);
  rc.carve(cx0 + 1, cz0 + 1, cx1 - 1, cz1 - 1, '8', '.');
  // Through viewing windows on both north and south walls of the sealed chamber (solid posts at corners & between panes).
  rc.addWindowRow({ cell: [cx0 + 1, cz0], side: 'N', mode: 'through', count: 3, width: 1, gap: 1, sill: 7.45, head: 8.85 });
  rc.addWindowRow({ cell: [cx0 + 1, cz1], side: 'S', mode: 'through', count: 3, width: 1, gap: 1, sill: 7.45, head: 8.85 });

  // Low drop ceilings (y0 = 9.35 m -> 2.60 m clear height above 6.75 m floor) over corridors; chamber stays tall.
  rc.addDropCeiling(1, 1, w - 1, cz0, 9.35);
  rc.addDropCeiling(1, cz1 + 1, w - 1, d - 1, 9.35);
  rc.addDropCeiling(1, cz0, cx0, cz1 + 1, 9.35);
  rc.addDropCeiling(cx1 + 1, cz0, w - 1, cz1 + 1, 9.35);

  // Overhead industrial wallPipes (y=8.60 m -> 1.85 m above 2F floor 6.75 m, clear of 1.6 m eyeHeight!)
  let pipesAdded = 0;
  for (let z = 3; z < d - 3 && pipesAdded < 10; z += 3) {
    for (let x = 3; x < w - 3 && pipesAdded < 10; x += 4) {
      if (rc.plan[z][x] !== '.') continue;
      for (const side of ['N', 'S', 'W', 'E']) {
        if (rc.addWallPipe(x, z, side, 8.6, 0.13, 0.45)) { pipesAdded++; break; }
      }
    }
  }

  // Wall vent grilles along solid corridor walls (fallback scan guarantees >= 1 per room).
  let grillesAdded = 0;
  for (let z = 2; z <= d - 3 && grillesAdded < 2; z++) {
    for (let x = 2; x <= w - 3 && grillesAdded < 2; x++) {
      if (rc.plan[z][x] !== '.') continue;
      if (rc.plan[z - 1]?.[x] === '#' && rc.addGrille({ center: [x + 0.5, z], side: 'S', width: 0.9, depth: 0.08, height: 0.6, lift: 0.25, slats: 6, thickness: 0.04 })) {
        grillesAdded++;
      } else if (rc.plan[z + 1]?.[x] === '#' && rc.addGrille({ center: [x + 0.5, z + 1], side: 'N', width: 0.9, depth: 0.08, height: 0.6, lift: 0.25, slats: 6, thickness: 0.04 })) {
        grillesAdded++;
      } else if (rc.plan[z]?.[x - 1] === '#' && rc.addGrille({ center: [x, z + 0.5], side: 'E', width: 0.9, depth: 0.08, height: 0.6, lift: 0.25, slats: 6, thickness: 0.04 })) {
        grillesAdded++;
      } else if (rc.plan[z]?.[x + 1] === '#' && rc.addGrille({ center: [x + 1, z + 0.5], side: 'W', width: 0.9, depth: 0.08, height: 0.6, lift: 0.25, slats: 6, thickness: 0.04 })) {
        grillesAdded++;
      }
    }
  }

  // Cool slate-teal walls/ceiling + darker cool slate floor; pool finish inside the sealed empty basin (later rule wins!).
  rc.addFinish('accent', ['wall', 'ceiling', 'soffit', 'lintel', 'reveal']);
  rc.addFinish('base', ['floor', 'riser']);
  rc.addFinish('pool', ['floor', 'wall'], [cx0 + 1, cx1 - 1], [cz0 + 1, cz1 - 1]);

  // Lamp 1 inside the sealed empty-pool chamber shining through windowRows; Lamp 2 strictly below corridor drop ceiling (9.35 m).
  const outP = rc.portSpecs.find((p) => p.wall === ports[1]?.wall) ?? rc.portSpecs[0];
  const inP = rc.portSpecs[0];
  const [ox, oz] = rc.portInside(outP);
  const [ix, iz] = rc.portInside(inP);
  rc.addLamp('rect', [mx + 0.5, 9.25, mz + 0.5], [0.32, 0.78, 1.0], 18, 22, { dir: [0, -1, 0], size: [1.8, 0.6], glow: 3.6 });
  rc.addLamp('point', [ox, 8.95, oz], [0.42, 0.82, 1.0], 10, 15, { glow: 3.0 });
  rc.addCamera('main', [ix, 6.75 + 1.6, iz], [outPt[0] + 0.5, 6.75 + 1.5, outPt[1] + 0.5]);
  return rc.toData();
}

// Zone 3 side branch: 2F cool pipe-valve dead-end chamber with low ceiling & grille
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
  rc.addDropCeiling(1, 1, w - 1, d - 1, 9.35);
  for (let x = 3; x <= w - 4; x += 3) rc.addWallPipe(x, 2, 'N', 8.6, 0.14, 0.55);
  for (let x = 3; x <= w - 4; x += 3) rc.addWallPipe(x, d - 3, 'S', 8.6, 0.14, 0.55);
  for (let x = 3; x <= w - 4; x++) {
    if (rc.plan[2][x] === '.' && rc.plan[1][x] === '#' && rc.addGrille({ center: [x + 0.5, 2], side: 'S', width: 0.9, depth: 0.08, height: 0.6, lift: 0.25, slats: 6, thickness: 0.04 })) break;
  }
  rc.addFinish('accent', ['wall', 'ceiling', 'soffit', 'lintel', 'reveal']);
  rc.addFinish('base', ['floor', 'riser']);
  const [ix, iz] = rc.portInside(rc.portSpecs[0]);
  rc.addLamp('rect', [mx + 0.5, 9.05, mz + 0.5], [0.28, 0.72, 1.0], 10, 14, { dir: [0, -1, 0], size: [1.2, 0.4], glow: 3.2 });
  rc.addCamera('main', [ix, 6.75 + 1.6, iz], [mx + 0.5, 6.75 + 1.5, mz + 0.5]);
  return rc.toData();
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

  // Compressed dark entry threshold (v1 moody reveal into tall black cistern)
  rc.addEntryThreshold(ports[0], 1.5, 2.7, 2);

  // Floating aged life rings on deep black water '0' cells (clear of floorShafts, piers, platforms).
  let ringsPlaced = 0;
  for (let z = 4; z <= d - 5 && ringsPlaced < 2; z += 2) {
    for (let x = 4; x <= w - 5 && ringsPlaced < 2; x += 3) {
      if (rc.floor[z][x] !== '0' || rc.water[z][x] !== 'd') continue;
      if (rc.addRoundProp({ kind: 'ring', center: [x + 0.5, z + 0.5], radius: 0.45, tube: 0.12, lift: 1.24, finish: 'base' })) {
        ringsPlaced++;
      }
    }
  }
  if (ringsPlaced === 0) {
    for (let z = 4; z <= d - 5 && ringsPlaced < 1; z++) {
      for (let x = 4; x <= w - 5 && ringsPlaced < 1; x++) {
        if (rc.floor[z][x] !== '0' || rc.water[z][x] !== 'd') continue;
        if (rc.addRoundProp({ kind: 'ring', center: [x + 0.5, z + 0.5], radius: 0.42, tube: 0.11, lift: 1.24, finish: 'base' })) {
          ringsPlaced++;
        }
      }
    }
  }

  // Pool ladder descending from 1.50 m dry shore/pier into 0.00 m deep black water.
  let z4Ladder = false;
  for (let z = 3; z <= d - 4 && !z4Ladder; z++) {
    for (let x = 3; x <= w - 4 && !z4Ladder; x++) {
      if (rc.plan[z][x] !== '.' || rc.floor[z][x] !== '2') continue;
      for (const [side, dx, dz, ex, ez] of [['N', 0, -1, x + 0.5, z], ['S', 0, 1, x + 0.5, z + 1], ['W', -1, 0, x, z + 0.5], ['E', 1, 0, x + 1, z + 0.5]]) {
        const nx = x + dx, nz = z + dz;
        if (rc.plan[nz]?.[nx] !== '.' || rc.floor[nz]?.[nx] !== '0') continue;
        if (rc.addLadder({ edge: [ex, ez], side, width: 0.55, thickness: 0.04, standOff: 0.12, handHeight: 0.65, grab: 0.36, rungs: 5 })) {
          z4Ladder = true;
          break;
        }
      }
    }
  }

  // Deep dark charcoal-teal subterranean cavern finishes, ZERO skylights; accent trim on doorway reveals & risers for clear path reading
  rc.addFinish('base', ['wall', 'ceiling', 'floor', 'soffit', 'column']);
  rc.addFinish('accent', ['riser', 'lintel', 'reveal']);

  // Moody amber shore & doorway beacons placed >= 1.45 m above B1 eye height (3.10 m), clear of outer lintels & entry threshold.
  const outP = rc.portSpecs.find((p) => p.wall === ports[1]?.wall) ?? rc.portSpecs[0];
  const inP = rc.portSpecs[0];
  const [ox, oz] = rc.portInside(outP);
  const [ix, iz] = rc.portInside(inP);
  const mid = Math.floor((inP.from + inP.to) / 2);
  const tx = inP.wall === 'W' ? 3 : inP.wall === 'E' ? w - 4 : mid;
  const tz = inP.wall === 'N' ? 3 : inP.wall === 'S' ? d - 4 : mid;
  const [lx1, lz1] = rc.plan[tz]?.[tx] === '.' && !rc.insideAnyDeck(tx + 0.5, 4.6, tz + 0.5, 0.15)
    ? [tx + 0.5, tz + 0.5]
    : findOpenLampCell(rc, tx, tz);
  rc.addLamp('point', [lx1, 4.6, lz1], [1.0, 0.74, 0.38], 18, 20, { glow: 3.2 });
  rc.addLamp('point', [ox, 4.55, oz], [1.0, 0.84, 0.52], 24, 22, { glow: 3.6 });
  rc.addCamera('main', [ix, 1.5 + 1.6, iz], [mx + 0.5, 2.2, mz + 0.5]);
  return rc.toData();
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
  for (let z = 3; z <= d - 4; z++) {
    let placed = false;
    for (let x = 3; x <= w - 4; x++) {
      if (rc.floor[z][x] !== '0' || rc.water[z][x] !== 'd') continue;
      if (rc.addRoundProp({ kind: 'ring', center: [x + 0.5, z + 0.5], radius: 0.42, tube: 0.11, lift: 1.24, finish: 'base' })) {
        placed = true;
        break;
      }
    }
    if (placed) break;
  }
  rc.addFinish('base', ['wall', 'ceiling', 'floor', 'riser', 'soffit', 'column']);
  rc.addFinish('accent', ['lintel', 'reveal']);
  const [ix, iz] = rc.portInside(rc.portSpecs[0]);
  rc.addLamp('point', [mx + 0.5, 4.7, mz + 0.5], [0.42, 0.82, 0.96], 22, 20, { glow: 3.4 });
  rc.addCamera('main', [ix, 1.5 + 1.6, iz], [mx + 0.5, 2.4, mz + 0.5]);
  return rc.toData();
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

  // Materialize procedural room { text, decks } lazily (or on demand) via the shared JOURNEY_ZONE_BUILDERS registry
  const roomData = new Map();
  const normRoomOut = (out) => (typeof out === 'string' ? { text: out, decks: [] } : { text: out.text, decks: out.decks ?? [] });

  function buildRoomData(i) {
    const node = placed[i];
    if (!node) throw new Error(`journey seed ${seed}: unknown room index ${i}`);
    if (roomData.has(node.file)) return roomData.get(node.file);
    if (roomTexts.has(node.file)) {
      const data = { text: roomTexts.get(node.file), decks: [] };
      roomData.set(node.file, data);
      return data;
    }
    const s = specs[i];
    if (!s) throw new Error(`journey seed ${seed}: static room "${node.file}" must be loaded via readRoom`);
    const key = `${s.zone}:${s.role}`;
    const fn = JOURNEY_ZONE_BUILDERS[key];
    if (typeof fn !== 'function') throw new Error(`journey seed ${seed}: unsupported room builder "${key}"`);
    const data = normRoomOut(fn({ ...s, rand: rng('journey-room', s.seed) }));
    roomData.set(node.file, data);
    roomTexts.set(node.file, data.text);
    return data;
  }

  function buildRoomText(i) {
    return buildRoomData(i).text;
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

  // Validate every room via parseRoom + attachDecks, verify port matching, AND verify joined doorways + deck merging via joinRoomsCore.
  async function validateAll(fallbackReadRoom, { checkDoorways = true } = {}) {
    const rr = makeReadRoom(fallbackReadRoom);
    const dataMap = new Map();
    const parsedMap = new Map();
    for (const n of placed) {
      const data = n.role === 'start' || n.role === 'exit'
        ? { text: await rr(n.file), decks: [] }
        : buildRoomData(n.i);
      dataMap.set(n.i, data);
      parsedMap.set(n.i, attachDecks(parseRoom(data.text), data.decks));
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
          const dA = dataMap.get(n.i), dB = dataMap.get(link.to);
          const { text: joinedText, decks: joinedDecks } = joinRoomsCore(
            `v-${seed}-${n.i}-${link.to}`,
            [{ id: `n${n.i}`, text: dA.text, decks: dA.decks }, { id: `n${link.to}`, text: dB.text, decks: dB.decks }],
            [[`n${n.i}.${pName}`, `n${link.to}.${link.port}`]],
            { loose: true, sun: JOURNEY_SUN },
          );
          const joined = attachDecks(parseRoom(joinedText), joinedDecks);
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
    buildRoomData,
    buildRoomText,
    makeReadRoom,
    validateAll,
  };
  if (useCache) genCache.set(cacheKey, gen);
  return gen;
}
