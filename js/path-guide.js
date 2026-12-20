// Pure path-following overhead guide bead generator (no three.js, runs in node for unit tests).
// Shared by js/main.js and workbench/js/v1-render.js so both follow walkable corridors, turn cleanly at corners,
// route stairs across floors, keep safe headroom under low arches/ceilings, and stay anchored in world space.
import { CHUNK, FLOOR, SHALLOW, RAMP, SPIRAL, STEP_UP, STEP_DOWN, walkable } from './tiles.js';

export const GUIDE_START_DIST = 3.0;   // first bead ahead of start/refresh point (m)
export const GUIDE_SPACING = 4.5;      // wider spacing along walkable path (m)
export const GUIDE_MAX_REACH = 28.0;   // reach ahead when baking a static trail (m)
export const GUIDE_EYE_OFFSET = 0.6;   // metres above eye height
export const GUIDE_CEIL_MARGIN = 0.35; // metres below ceiling/arch soffit
export const GUIDE_MAX_BEADS = 7;      // pool size for sprites
export const GUIDE_REFRESH_SEC = 3.0;  // refresh interval for regenerating the bead trail

const SEARCH_MAX_NODES = 420;
const LOCAL_GOAL_R = 26;
const PG_DX4 = [1, -1, 0, 0];
const PG_DZ4 = [0, 0, 1, -1];
const pgKey = (x, z) => `${x},${z}`;

function pgCellInfo(world, tx, tz) {
  const cx = Math.floor(tx / CHUNK), cz = Math.floor(tz / CHUNK);
  const L = world.layout(cx, cz);
  const lx = tx - L.ox, lz = tz - L.oz;
  const i = lz * CHUNK + lx;
  const t = L.tiles[i];
  const h = L.h[i];
  const ceil = L.baseY + (L.ceilT ? L.ceilT[i] : (L.ceilFixed || 5));
  const ok = walkable(t) || t === RAMP || t === SPIRAL;
  return { L, t, h, ceil, ok, water: t === SHALLOW ? (L.baseY - 0.02) : NaN };
}

function pgCanMove(a, b) {
  if (!b.ok) return false;
  if (a.t === RAMP || b.t === RAMP || a.t === SPIRAL || b.t === SPIRAL) {
    return Math.abs(b.h - a.h) <= 1.2;
  }
  return b.h - a.h <= STEP_UP + 0.05 && a.h - b.h <= STEP_DOWN + 0.25;
}

function pgNearestWalkable(world, tx, tz, maxR = 3) {
  const base = pgCellInfo(world, tx, tz);
  if (base.ok) return [tx, tz];
  for (let r = 1; r <= maxR; r++) {
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      if (pgCellInfo(world, tx + dx, tz + dz).ok) return [tx + dx, tz + dz];
    }
  }
  return null;
}

function pgHasLOS(world, ax, az, bx, bz) {
  const dist = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(2, Math.ceil(dist * 2));
  let prev = pgCellInfo(world, Math.floor(ax), Math.floor(az));
  for (let s = 1; s <= steps; s++) {
    const f = s / steps;
    const x = ax + (bx - ax) * f, z = az + (bz - az) * f;
    const cur = pgCellInfo(world, Math.floor(x), Math.floor(z));
    if (!cur.ok || !pgCanMove(prev, cur)) return false;
    prev = cur;
  }
  return true;
}

// Compute a smoothed walkable polyline from (px, pz) toward target (tgt.x, tgt.z), capped to LOCAL_GOAL_R.
export function buildGuidePath(world, px, pz, tgt) {
  if (!world || !tgt) return [];
  const startRaw = [Math.floor(px), Math.floor(pz)];
  const start = pgNearestWalkable(world, startRaw[0], startRaw[1], 3) || startRaw;
  const dx = tgt.x - px, dz = tgt.z - pz;
  const fullDist = Math.hypot(dx, dz);
  if (fullDist < 0.8) return [];

  const scale = fullDist > LOCAL_GOAL_R ? LOCAL_GOAL_R / fullDist : 1;
  const gtx = Math.floor(px + dx * scale), gtz = Math.floor(pz + dz * scale);
  const goal = pgNearestWalkable(world, gtx, gtz, 4) || [gtx, gtz];

  const startKey = pgKey(start[0], start[1]);
  const goalKey = pgKey(goal[0], goal[1]);
  if (startKey === goalKey) return [[px, pz], [tgt.x, tgt.z]];

  // Lightweight A* bounded by SEARCH_MAX_NODES so frame cost stays tiny even in mazes.
  const open = [{ x: start[0], z: start[1], k: startKey, g: 0, f: Math.hypot(goal[0] - start[0], goal[1] - start[1]) }];
  const gScore = new Map([[startKey, 0]]);
  const came = new Map();
  const closed = new Set();
  const infoCache = new Map([[startKey, pgCellInfo(world, start[0], start[1])]]);
  const getInfo = (x, z) => {
    const k = pgKey(x, z);
    let v = infoCache.get(k);
    if (!v) { v = pgCellInfo(world, x, z); infoCache.set(k, v); }
    return v;
  };

  let bestNode = open[0];
  let bestH = open[0].f;
  let reached = null;
  let expanded = 0;

  while (open.length && expanded < SEARCH_MAX_NODES) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (closed.has(cur.k)) continue;
    closed.add(cur.k);
    expanded++;
    if (cur.k === goalKey) { reached = cur; break; }
    const hNow = Math.hypot(goal[0] - cur.x, goal[1] - cur.z);
    if (hNow < bestH) { bestH = hNow; bestNode = cur; }
    const curInfo = getInfo(cur.x, cur.z);
    for (let d = 0; d < 4; d++) {
      const nx = cur.x + PG_DX4[d], nz = cur.z + PG_DZ4[d];
      if (Math.hypot(nx - start[0], nz - start[1]) > LOCAL_GOAL_R + 6) continue;
      const nk = pgKey(nx, nz);
      if (closed.has(nk)) continue;
      const ni = getInfo(nx, nz);
      if (!pgCanMove(curInfo, ni)) continue;
      const ng = cur.g + 1;
      const prevG = gScore.get(nk);
      if (prevG !== undefined && ng >= prevG) continue;
      gScore.set(nk, ng);
      came.set(nk, cur.k);
      open.push({ x: nx, z: nz, k: nk, g: ng, f: ng + Math.hypot(goal[0] - nx, goal[1] - nz) });
    }
  }

  const endNode = reached || bestNode;
  const rawPts = [];
  let ck = endNode.k;
  while (ck) {
    const [sx, sz] = ck.split(',').map(Number);
    rawPts.push([sx + 0.5, sz + 0.5]);
    ck = came.get(ck);
  }
  rawPts.reverse();
  if (rawPts.length < 2) {
    // Direct fallback when completely walled off at extreme distance.
    return [[px, pz], [px + (dx / fullDist) * Math.min(fullDist, 14), pz + (dz / fullDist) * Math.min(fullDist, 14)]];
  }
  // Keep exact start position and exact final target if reached within LOCAL_GOAL_R.
  rawPts[0] = [px, pz];
  if (fullDist <= LOCAL_GOAL_R && reached) rawPts[rawPts.length - 1] = [tgt.x, tgt.z];

  // Greedy line-of-sight smoothing so straight halls become straight strings of beads without cutting corners.
  const smooth = [rawPts[0]];
  let i = 0;
  while (i < rawPts.length - 1) {
    let j = rawPts.length - 1;
    while (j > i + 1 && !pgHasLOS(world, rawPts[i][0], rawPts[i][1], rawPts[j][0], rawPts[j][1])) j--;
    smooth.push(rawPts[j]);
    i = j;
  }
  return smooth;
}

function pgPointOnPath(pts, arc, dist) {
  if (!pts.length) return null;
  if (dist <= 0) return pts[0];
  const last = arc.length - 1;
  if (dist >= arc[last]) return pts[last];
  for (let i = 0; i < last; i++) {
    if (dist <= arc[i + 1]) {
      const seg = arc[i + 1] - arc[i] || 1;
      const t = (dist - arc[i]) / seg;
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
    }
  }
  return pts[last];
}

// Compute overhead bead positions & opacities anchored to path arc-length measured from the goal end,
// so walking forward leaves passed beads behind to fade out while new beads appear ahead.
export function sampleGuideBeads(world, pts, px, pz, eyeY, tgt, maxBeads = GUIDE_MAX_BEADS) {
  if (!pts || pts.length < 2 || !tgt) return [];
  const arc = [0];
  for (let i = 1; i < pts.length; i++) {
    arc.push(arc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  const totalLen = arc[arc.length - 1];
  if (totalLen < 0.8) return [];

  // Project player onto the start of the path so arc spacing stays fixed in world space as the player walks.
  const fullGoalDist = Math.hypot(tgt.x - pts[pts.length - 1][0], tgt.z - pts[pts.length - 1][1]) + totalLen;
  // Nearest distance from player along the polyline (usually near 0 when cached cleanly).
  let pArc = 0, bestD = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
    const qx = ax + dx * t, qz = az + dz * t;
    const d = Math.hypot(px - qx, pz - qz);
    if (d < bestD) { bestD = d; pArc = arc[i] + Math.sqrt(l2) * t; }
  }
  const goalRemain = fullGoalDist - pArc;
  const maxD = Math.min(totalLen - pArc, GUIDE_MAX_REACH);
  if (maxD < 0.6) return [];

  // Anchor bead positions to integer multiples of GUIDE_SPACING back from the goal.
  const phase = goalRemain % GUIDE_SPACING;
  let first = pArc + phase;
  while (first < pArc + GUIDE_START_DIST - 0.5) first += GUIDE_SPACING;

  const beads = [];
  for (let d = first; d <= pArc + maxD + 0.01 && beads.length < maxBeads; d += GUIDE_SPACING) {
    const pt = pgPointOnPath(pts, arc, d);
    if (!pt) continue;
    const ahead = d - pArc;
    const info = pgCellInfo(world, Math.floor(pt[0]), Math.floor(pt[1]));
    const floorRef = info.t === FLOOR || info.t === RAMP ? info.h : (Number.isFinite(info.water) ? info.water : info.h);
    const maxY = info.ceil - GUIDE_CEIL_MARGIN;
    const minY = Math.min(maxY, floorRef + 1.65);
    const y = Math.min(maxY, Math.max(minY, eyeY + GUIDE_EYE_OFFSET));
    // Soft fade near player (< 1.2 m) and toward tail (> 9.5 m) so points never pop abruptly.
    const fadeNear = Math.min(1, Math.max(0, (ahead - 1.2) / 1.8));
    const fadeFar = Math.min(1, Math.max(0.28, 1 - Math.max(0, ahead - 18.0) / 12.0));
    const fadeGoal = Math.min(1, Math.max(0, (fullGoalDist - d) / 1.8));
    const opacity = 0.56 * fadeNear * fadeFar * (fullGoalDist < GUIDE_MAX_REACH ? Math.max(0.35, fadeGoal) : 1);
    const scale = 0.24 - 0.08 * Math.min(1, ahead / GUIDE_MAX_REACH);
    if (opacity <= 0.04) continue;
    beads.push({ x: pt[0], y, z: pt[1], opacity, scale, ahead });
  }
  return beads;
}
