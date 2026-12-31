// STAGE 1, the terrain
// The six landmark hall archetypes: their terrain shapes (hollow core, central pool, enlarged skylights, etc.) are worked out
// here once and written onto the terrain (F.h, F.pool, F.columns, m.hall), so that mesh, light and collision all read one source.
import { SIZE, HALF, STEP, ringOf } from './field-size.js';
import { markOf } from './field-areas.js';

const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const R = 0.3;
const r1 = (v) => Math.round(v * 10) / 10;
const cm = (v) => Math.round(v * 100) / 100;

export const hallKindOf = (F, m) => m.kind ?? markOf(m.n, F.halls)?.kind ?? null;

// tiles whose square touches a disc of radius r at (x, z)
function discTiles(x, z, r) {
  const out = [];
  for (let c = Math.floor(z - r); c < z + r; c++) for (let a = Math.floor(x - r); a < x + r; a++) {
    if (Math.hypot(Math.max(a - x, 0, x - a - 1), Math.max(c - z, 0, z - c - 1)) < r) out.push([a, c]);
  }
  return out;
}

// largest flat skylight radius <= want at (x, z) on ceiling height y
function fitSkylight(F, x, z, y, want, min = 2.4) {
  for (let r = want; r >= min; r -= 0.2) {
    const ok = discTiles(x, z, r + 0.04).every(([a, c]) => F.inside(a, c) && F.column(a, c).some((s) => Math.abs(s.hi - y) < 0.05));
    if (ok) return cm(r);
  }
  return min;
}

// Called in plan() right after sinkPools(F) and before join(F) / pourWater(F).
// Cuts any ground-level water basin that belongs to a hall archetype.
export function sinkHallPools(F) {
  for (const m of F.marks) {
    const kind = hallKindOf(F, m);
    if (kind === 'skylight') {
      // A clean 10 x 10 m shallow wading pool right under the giant skylight, surrounded by dry deck
      const half = 5, list = [];
      for (let dz = -half; dz < half; dz++) for (let dx = -half; dx < half; dx++) {
        const x = m.x + dx, z = m.z + dz;
        if (!F.inside(x, z)) continue;
        const i = F.at(x, z);
        if (F.mass[i] || F.keep[i] || F.foreign[i] || F.vista?.[i] || F.cap[i] === F.cap[i]) continue;
        if (Math.abs(F.h[i] - m.y) > 0.05) continue;
        // do not touch an unrelated pool of another rim height
        const clash = D4.some(([a, c]) => {
          if (!F.inside(x + a, z + c)) return false;
          const o = F.at(x + a, z + c);
          return F.pool[o] && Math.abs(F.rim[o] - m.y) > 0.05;
        });
        if (!clash) list.push(i);
      }
      if (list.length >= 40) {
        for (const i of list) { F.rim[i] = m.y; F.pool[i] = 1; F.h[i] = r1(m.y - STEP); }
      }
    } else if (kind === 'abyss') {
      // Deep dark-green basin occupying most of the 26 x 26 hall (up to 16 x 16 central pool), leaving 4-5 m dry perimeter walkways along all walls.
      // Depth is anchored below the lowest dry rim around the basin so pourWater() always fills the entire pool to >= 4.6 m water depth,
      // even when settle() stepped one approaching corridor lower than m.y.
      const half = 8, deep = 4.8, cand = new Set();
      for (let dz = -half; dz < half; dz++) for (let dx = -half; dx < half; dx++) {
        const x = m.x + dx, z = m.z + dz;
        if (!F.inside(x, z)) continue;
        const i = F.at(x, z);
        if (F.mass[i] || F.keep[i] || F.foreign[i] || F.vista?.[i] || F.cap[i] === F.cap[i]) continue;
        const clash = D4.some(([a, c]) => {
          if (!F.inside(x + a, z + c)) return false;
          const o = F.at(x + a, z + c);
          return F.pool[o];
        });
        if (!clash) cand.add(i);
      }
      // Keep only the connected component containing (m.x, m.z)
      const root = F.inside(m.x, m.z) ? F.at(m.x, m.z) : -1;
      const list = [];
      if (cand.has(root)) {
        const seen = new Set([root]);
        list.push(root);
        for (const cur of list) {
          const x = (cur % SIZE) - HALF, z = Math.floor(cur / SIZE) - HALF;
          for (const [a, c] of D4) {
            if (!F.inside(x + a, z + c)) continue;
            const o = F.at(x + a, z + c);
            if (cand.has(o) && !seen.has(o)) { seen.add(o); list.push(o); }
          }
        }
      }
      if (list.length >= 100) {
        const inList = new Set(list);
        let lowRim = Infinity;
        for (const i of list) {
          const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF;
          for (const [a, c] of D4) {
            if (!F.inside(x + a, z + c)) continue;
            const o = F.at(x + a, z + c);
            if (!inList.has(o) && !F.mass[o]) lowRim = Math.min(lowRim, F.h[o]);
          }
        }
        const rimY = Number.isFinite(lowRim) ? r1(lowRim) : r1(m.y);
        for (const i of list) { F.rim[i] = rimY; F.pool[i] = 1; F.h[i] = r1(rimY - deep); }
      }
    }
  }
}

// Plan the abyss hall metadata in prepareHalls() (before layLine / laySlides):
// Only records the deep pool & walkway bounds; the white diving board is laid in finishHalls() AFTER laySlides() so slides are never altered.
function prepareAbyssHall(F, m, top) {
  const center = F.column(m.x, m.z)[0];
  if (!center) return { kind: 'abyss', top, y0: cm(m.y), wl: cm(m.y - 0.12), bed: cm(m.y - 4.8), poolHalf: 8, bounds: [m.x - 13, m.z - 13, m.x + 13, m.z + 13], board: null, arches: [] };
  const bed = cm(center.lo), wl = center.wl === center.wl ? cm(center.wl) : cm(m.y - 0.12);
  let y0 = center.wl === center.wl ? r1(center.wl + 0.12) : cm(m.y);
  for (const [dx, dz] of D4) {
    const c = F.column(m.x + dx * 10, m.z + dz * 10).find((q) => q.k === 0 && !(q.wl > q.lo + 0.02) && Math.abs(q.lo - y0) < 0.2);
    if (c) { y0 = cm(c.lo); break; }
  }
  return { kind: 'abyss', top, y0, wl, bed, poolHalf: 8, bounds: [m.x - 13, m.z - 13, m.x + 13, m.z + 13], board: null, arches: [] };
}

// Lay the walkable white-tiled diving platform AFTER laySlides() in finishHalls() so slides stay untouched and the board cleanly avoids every slide.
function buildAbyssBoard(F, m, H) {
  const { top, wl, bed } = H;
  let y0 = H.y0;
  // Choose the best cardinal direction `dir` (pointing from walkway INTO the pool center) for the 3 m wide white diving board, avoiding slides
  let best = null;
  for (let d = 0; d < 4; d++) {
    const [dx, dz] = D4[d], px = -dz, pz = dx;
    let rimDist = -1, sideY = y0;
    for (let dist = 4; dist <= 10; dist++) {
      const X = m.x - dx * dist, Z = m.z - dz * dist;
      if (!F.inside(X, Z)) break;
      const sp = F.column(X, Z).find((q) => q.k === 0 && !(q.wl > q.lo + 0.02) && q.lo >= wl + 0.05 && q.hi - q.lo >= 3.2);
      if (sp) { rimDist = dist; sideY = cm(sp.lo); break; }
    }
    if (rimDist < 5) continue;
    const poolStart = rimDist - 1;
    let ok = true, score = 0;
    for (let back = 0; back < 2 && ok; back++) for (let v = -1; v <= 1 && ok; v++) {
      const X = m.x - dx * (rimDist + back) + px * v, Z = m.z - dz * (rimDist + back) + pz * v;
      if (!F.inside(X, Z)) { ok = false; break; }
      const col = F.column(X, Z);
      const sp = col.find((q) => Math.abs(q.lo - sideY) < 0.05 && !(q.wl > q.lo + 0.02) && q.hi - q.lo >= 3.2);
      if (!sp || col.some((q) => q.k === 3 && q.lo < sideY + 4.0) || F.blockedBy(X + 0.5, Z + 0.5, sideY)) { ok = false; break; }
      score += 2;
    }
    if (!ok) continue;
    const len = poolStart + 2;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let k = 0; k < len && ok; k++) for (let v = -1; v <= 1 && ok; v++) {
      const X = m.x - dx * (poolStart - k) + px * v, Z = m.z - dz * (poolStart - k) + pz * v;
      if (!F.inside(X, Z)) { ok = false; break; }
      const col = F.column(X, Z);
      const sp = col[0];
      if (!sp || sp.lo > wl - 3.0 || !(sp.wl > sp.lo + 2.5) || sp.hi < sideY + 4.5) { ok = false; break; }
      if (col.some((q) => q.k === 3 && q.lo < sideY + 4.5)) { ok = false; break; }
      minX = Math.min(minX, X); maxX = Math.max(maxX, X + 1);
      minZ = Math.min(minZ, Z); maxZ = Math.max(maxZ, Z + 1);
    }
    if (!ok) continue;
    // Do not overlap or pass under any slide tube or post; keep slides completely unchanged
    const slideHit = hitsSlide(F, minX - 1.5, maxX + 1.5, sideY - 1.0, Math.min(top, sideY + 14), minZ - 1.5, maxZ + 1.5, 1.6);
    if (slideHit) score -= 500;
    score += len * 2 - Math.abs(sideY - (wl + 0.12)) * 2;
    for (let v = -4; v <= 4; v++) {
      const X = m.x - dx * (rimDist + 1) + px * v, Z = m.z - dz * (rimDist + 1) + pz * v;
      if (F.inside(X, Z) && F.column(X, Z).some((q) => Math.abs(q.lo - sideY) < 0.05 && !(q.wl > q.lo + 0.02))) score++;
    }
    if (!best || score > best.score) best = { d, dx, dz, px, pz, rimDist, poolStart, len, sideY, score };
  }
  let board = null;
  if (best) {
    const { d, dx, dz, px, pz, rimDist, poolStart, len, sideY } = best;
    y0 = sideY;
    const deckY = r1(sideY + STEP * 4);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let k = 0; k < len; k++) {
      const y = k < 4 ? r1(sideY + STEP * (k + 1)) : deckY;
      for (let v = -1; v <= 1; v++) {
        const X = m.x - dx * (poolStart - k) + px * v, Z = m.z - dz * (poolStart - k) + pz * v;
        const i = F.at(X, Z);
        F.floor(i, { y, head: r1(Math.max(3.2, top - y)), k: 4, wl: NaN });
        minX = Math.min(minX, X); maxX = Math.max(maxX, X + 1);
        minZ = Math.min(minZ, Z); maxZ = Math.max(maxZ, Z + 1);
      }
    }
    const entryX = m.x - dx * rimDist, entryZ = m.z - dz * rimDist;
    const tipX = m.x - dx * (poolStart - (len - 1)), tipZ = m.z - dz * (poolStart - (len - 1));
    board = { dir: d, dx, dz, x0: minX, x1: maxX, z0: minZ, z1: maxZ, deckY, entryX, entryZ, tipX, tipZ, len };
  }
  // Submerged arcade colonnade resting on the deep pool bed, clearly arrayed directly ahead of & flanking the diving board tip
  // so peering straight down from the railed tip reveals sunken stone arches and a slow underwater exit-precursor glow
  const arches = [];
  const axis = board ? (board.dx ? 0 : 1) : 0;   // 0: board runs along x, 1: along z
  const fwd = board ? (board.dx || board.dz) : 1;
  const archTop = cm(wl - 0.42);
  if (archTop - bed >= 2.8) {
    // Two flanking rows of sunken arches visible along both sides of the tip's downward field of view
    for (const side of [-3.4, 3.4]) {
      for (const along of [-1.2, 2.2, 5.4]) {
        const ax = axis === 0 ? m.x + fwd * along : m.x + side;
        const az = axis === 0 ? m.z + side : m.z + fwd * along;
        arches.push({ x: cm(ax), z: cm(az), axis, half: 1.25, thick: 0.36, y: bed, top: archTop, glow: Math.abs(along - 2.2) < 1.5 });
      }
    }
    // Two consecutive submerged portal arches directly ahead of the diving board tip, framing the underwater exit precursor glow
    for (const [ahead, isMain] of [[2.8, true], [5.8, false]]) {
      const px = axis === 0 ? m.x + fwd * ahead : m.x;
      const pz = axis === 0 ? m.z : m.z + fwd * ahead;
      arches.push({ x: cm(px), z: cm(pz), axis: 1 - axis, half: 1.75, thick: 0.42, y: bed, top: cm(wl - 0.38), portal: isMain, glow: true });
    }
  }
  H.y0 = y0;
  H.board = board;
  H.arches = arches;
}

// Fit the largest clear ceiling rectangle centered at (m.x, m.z) for an inverted pool, keeping clear of upper gallery stairs
function fitInvertedPool(F, m, y0, top) {
  const bedY = cm(top - 0.08), deckY = cm(bedY - 2.1), waterY = cm(deckY + 0.24);
  const clear = (hx, hz) => {
    for (let dz = Math.floor(-hz); dz < hz; dz++) for (let dx = Math.floor(-hx); dx < hx; dx++) {
      const X = m.x + dx, Z = m.z + dz;
      if (!F.inside(X, Z)) return false;
      const col = F.column(X, Z);
      if (!col.some((s) => Math.abs(s.hi - top) < 0.05 && s.lo < deckY - 3.5)) return false;
      if (col.some((s) => s.k === 3 && s.lo > deckY - 5.5)) return false;
    }
    return true;
  };
  let best = { hx: 6.4, hz: 5.2, axis: 0 };
  for (const [wantX, wantZ, axis] of [[8.8, 7.2, 0], [7.2, 8.8, 1], [8.2, 6.8, 0], [6.8, 8.2, 1], [7.4, 6.0, 0], [6.4, 5.2, 0]]) {
    if (clear(wantX + 0.35, wantZ + 0.35)) { best = { hx: wantX, hz: wantZ, axis }; break; }
  }
  const deckHx = cm(best.hx), deckHz = cm(best.hz);
  const poolHx = cm(deckHx - 1.1), poolHz = cm(deckHz - 1.1);
  const longHalf = best.axis === 0 ? poolHx : poolHz, shortHalf = best.axis === 0 ? poolHz : poolHx;
  const lanes = Math.max(3, Math.min(4, Math.floor((shortHalf * 2) / 2.6)));
  const ladderAt = [cm(-longHalf + 2.0), cm(longHalf - 2.0)];
  return { kind: 'inverted', axis: best.axis, deckHx, deckHz, poolHx, poolHz, top, y0, bedY, deckY, waterY, diveSign: -1, hasDive: true, lanes, ladderAt };
}

// Called in grow() after mend(F) & growForms(F), before layLine(F).
// Computes and records finalized hall dimensions (skylight radii, core dimensions, inverted pool extents) on m.hall.
export function prepareHalls(F) {
  for (const m of F.marks) {
    const kind = hallKindOf(F, m);
    const col = F.column(m.x, m.z), s = col[0], topSpan = col.at(-1);
    if (!s || !topSpan) continue;
    const y0 = cm(s.lo), top = cm(topSpan.hi);
    if (kind === 'core') {
      const skyR = fitSkylight(F, m.x, m.z, top, 5.6, 4.0);
      m.hall = { kind: 'core', rIn: 1.8, rOut: 2.6, doorH: 3.2, doorHalf: 0.65, doorVis: 0.54, doorDir: 0, doorAngle: 0, skyR, y0, y1: top };
    } else if (kind === 'skylight') {
      const skyR = fitSkylight(F, m.x, m.z, top, 10.2, 5.0);
      m.hall = { kind: 'skylight', skyR, top, poolHalf: 5, y0, wl: s.wl === s.wl ? cm(s.wl) : y0 };
    } else if (kind === 'inverted') {
      m.hall = fitInvertedPool(F, m, y0, top);
    } else if (kind === 'broken') {
      m.hall = { kind: 'broken', top, y0, stairs: [], balconies: [], voids: [] };
    } else if (kind === 'ring') {
      // Fit the largest clean circular black-pool shaft at the center of the ring on dry level ground
      let poolR = 2.2;
      for (let r = 3.15; r >= 2.2; r -= 0.15) {
        const ok = discTiles(m.x, m.z, r + 0.55).every(([a, c]) => {
          if (!F.inside(a, c)) return false;
          const cl = F.column(a, c);
          return cl.length > 0 && Math.abs(cl[0].lo - y0) < 0.05 && !(cl[0].wl > cl[0].lo + 0.02) && !cl.some((q) => q.k === 3 && q.lo < y0 + 4.5);
        });
        if (ok) { poolR = cm(r); break; }
      }
      const poolLow = r1(y0 - 9.6), poolWl = r1(y0 - 0.14);
      const ringR = cm(poolR + 0.95), colR = 0.34, ringH = cm(Math.min(top, y0 + 18));
      const skyR = fitSkylight(F, m.x, m.z, top, Math.min(3.35, poolR + 0.15), 2.2);
      F.addPit({ x: m.x, z: m.z, r: poolR, y: y0, low: poolLow, wl: poolWl, open: false });
      m.hall = { kind: 'ring', ringR, colR, poolR, poolLow, poolWl, ringH, skyR, top, y0 };
    } else if (kind === 'abyss') {
      m.hall = prepareAbyssHall(F, m, top);
    }
  }
}

// Does any slide tube pass within pad metres of axis-aligned box [x0,x1] x [y0,y1] x [z0,z1]?
function hitsSlide(F, x0, x1, y0, y1, z0, z1, pad = 1.4) {
  for (const s of F.slides ?? []) for (const [px, py, pz] of s.pts) {
    const d = Math.hypot(Math.max(x0 - px, 0, px - x1), Math.max(y0 - py, 0, py - y1), Math.max(z0 - pz, 0, pz - z1));
    if (d < (s.r ?? 0.78) + pad) return true;
  }
  return false;
}

// Plan staggered broken white-tiled stairs, doorless balconies and giant dark upper wall openings for a broken hall.
// Every element is anchored to a verified solid wall, stays well above player reach and cleanly separated from the winding gallery and slides.
function planBrokenHall(F, m, H) {
  const { y0, top } = H, spanH = top - y0;
  if (spanH < 14) return;
  const stairs = [], balconies = [], voids = [], boxes = [];

  // Map wall-frame (d, wallOff, u, inDist) -> world [x, z]
  // d: 0:+x, 1:+z, 2:-x, 3:-z (outward toward wall); inward normal is [-dx, -dz]; tangent along wall is [ux, uz] = [-dz, dx]
  // wallOff is signed relative to m.x or m.z (+r for d=0,1; -(r-1) for d=2,3); moving inward subtracts dx*inDist / dz*inDist
  const toWorld = (d, wallOff, u, inDist) => {
    const [dx, dz] = D4[d], ux = -dz, uz = dx;
    return [m.x + (dx ? wallOff - dx * inDist : ux * u), m.z + (dz ? wallOff - dz * inDist : uz * u)];
  };
  const aabbOf = (d, wallOff, u0, u1, proj, ya, yb) => {
    const p = [toWorld(d, wallOff, u0, 0), toWorld(d, wallOff, u1, 0), toWorld(d, wallOff, u0, proj), toWorld(d, wallOff, u1, proj)];
    return [
      Math.min(...p.map((q) => q[0])), Math.max(...p.map((q) => q[0])),
      ya, yb,
      Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[1])),
    ];
  };

  // Find a flat continuous solid wall plane on side d for u in [u0, u1], y in [ya, yb], with open air `airIn` metres inward
  const findWall = (d, u0, u1, ya, yb, airIn) => {
    const [dx, dz] = D4[d];
    const ua = Math.floor(Math.min(u0, u1)), ub = Math.ceil(Math.max(u0, u1)) - 1;
    for (let r = 10; r <= 16; r++) {
      const wallOff = dx + dz > 0 ? r : -(r - 1);
      let ok = true;
      for (let u = ua; u <= ub && ok; u++) {
        // Tile directly behind the wall face (inDist = -0.5) must be solid across [ya, yb]
        const [swx, swz] = toWorld(d, wallOff, u + 0.5, -0.5);
        const sx = Math.floor(swx), sz = Math.floor(swz);
        if (!F.inside(sx, sz) || F.column(sx, sz).some((s) => s.lo < yb - 0.1 && s.hi > ya + 0.1)) { ok = false; break; }
        // Open shaft air inward from the wall face (inDist = 0.5 .. airIn - 0.5)
        for (let k = 0; k < airIn && ok; k++) {
          const [awx, awz] = toWorld(d, wallOff, u + 0.5, k + 0.5);
          const ax = Math.floor(awx), az = Math.floor(awz);
          if (!F.inside(ax, az) || !F.column(ax, az).some((s) => s.lo <= ya - 0.2 && s.hi >= yb + 0.2)) ok = false;
        }
      }
      if (ok) return wallOff;
    }
    return null;
  };

  const overlaps = (box, pad = 1.0) => boxes.some((o) => box[0] < o[1] + pad && box[1] > o[0] - pad && box[2] < o[3] + pad && box[3] > o[2] - pad && box[4] < o[5] + pad && box[5] > o[4] - pad);

  // Ensure a cantilevered box cannot be reached from ground, upper lands or winding gallery (k===3), clears slides, and avoids other features
  const canPlace = (box, padH = 2.2, padV = 2.6, minGroundGap = 3.4) => {
    const [x0, x1, ya, yb, z0, z1] = box;
    if (ya < y0 + minGroundGap || yb > top - 1.2) return false;
    if (hitsSlide(F, x0, x1, ya, yb, z0, z1, 1.5)) return false;
    if (overlaps(box, 1.3)) return false;
    for (let Z = Math.floor(z0 - padH); Z <= Math.floor(z1 + padH); Z++) {
      for (let X = Math.floor(x0 - padH); X <= Math.floor(x1 + padH); X++) {
        if (!F.inside(X, Z)) continue;
        for (const s of F.column(X, Z)) {
          if (s.lo >= ya - padV && s.lo <= yb + padV) return false;
        }
      }
    }
    return true;
  };

  const salt = Math.abs((m.x * 73 + m.z * 137) | 0);
  const shiftD = salt & 3;
  const sides = [0, 1, 2, 3].map((k) => (k + shiftD) & 3);

  // 1. Giant dark upper openings (voids, >= 4 m wide & tall) across different upper shaft walls
  const voidTargets = [
    { w: 4.6, h: 5.4, hFracs: [0.62, 0.54, 0.68, 0.46] },
    { w: 4.8, h: 5.6, hFracs: [0.56, 0.66, 0.48, 0.70] },
    { w: 4.4, h: 5.0, hFracs: [0.66, 0.58, 0.50, 0.44] },
    { w: 4.4, h: 5.2, hFracs: [0.52, 0.62, 0.70, 0.45] },
    { w: 4.2, h: 4.6, hFracs: [0.68, 0.58, 0.48, 0.42] },
  ];
  for (let i = 0; i < voidTargets.length && voids.length < 5; i++) {
    const sp = voidTargets[i];
    const trySides = [sides[i % 4], sides[(i + 1) % 4], sides[(i + 2) % 4], sides[(i + 3) % 4]];
    let placed = false;
    for (const d of trySides) {
      if (voids.filter((v) => v.d === d).length >= 2) continue;
      for (const frac of sp.hFracs) {
        const ya = cm(Math.min(top - sp.h - 1.2, Math.max(y0 + spanH * 0.42, y0 + spanH * frac)));
        const yb = cm(ya + sp.h);
        if (yb > top - 0.8 || ya < y0 + 7.0) continue;
        for (const uMid of [0, -3.5, 3.5, -5.5, 5.5, -2, 2]) {
          const u0 = cm(uMid - sp.w / 2), u1 = cm(uMid + sp.w / 2);
          const wallOff = findWall(d, u0, u1, ya, yb, 3);
          if (wallOff === null) continue;
          const box = aabbOf(d, wallOff, u0, u1, 2.2, ya, yb);
          if (hitsSlide(F, ...box, 1.2) || overlaps(box, 1.8)) continue;
          let k3Hit = false;
          for (let Z = Math.floor(box[4] - 1); Z <= Math.floor(box[5] + 1) && !k3Hit; Z++) {
            for (let X = Math.floor(box[0] - 1); X <= Math.floor(box[1] + 1) && !k3Hit; X++) {
              if (F.inside(X, Z) && F.column(X, Z).some((s) => s.k === 3 && s.lo >= ya - 2.2 && s.lo <= yb + 0.8)) k3Hit = true;
            }
          }
          if (k3Hit) continue;
          voids.push({ d, wallOff, u0, u1, y0: ya, y1: yb, depth: 4.8 });
          boxes.push(box);
          placed = true;
          break;
        }
        if (placed) break;
      }
      if (placed) break;
    }
  }

  // 2. Staggered cantilevered white-tiled broken stairs across different walls & heights (target 5–6 flights, mostly along-wall + bold jutting)
  const stairPlans = [
    { mode: 'along', hFracs: [0.30, 0.44, 0.20, 0.54, 0.62], w: 5.8, proj: 2.3, steps: 12, dir: 1 },
    { mode: 'along', hFracs: [0.22, 0.36, 0.50, 0.60, 0.18], w: 5.6, proj: 2.3, steps: 12, dir: -1 },
    { mode: 'jut', hFracs: [0.38, 0.50, 0.24, 0.58, 0.18], w: 2.3, proj: 4.3, steps: 10, dir: 1 },
    { mode: 'along', hFracs: [0.46, 0.26, 0.58, 0.34, 0.18], w: 5.2, proj: 2.3, steps: 11, dir: 1 },
    { mode: 'jut', hFracs: [0.26, 0.42, 0.54, 0.20, 0.62], w: 2.3, proj: 4.2, steps: 10, dir: -1 },
    { mode: 'along', hFracs: [0.54, 0.32, 0.44, 0.22, 0.64], w: 5.0, proj: 2.2, steps: 11, dir: -1 },
  ];
  for (let i = 0; i < stairPlans.length && stairs.length < 6; i++) {
    const sp = stairPlans[i];
    const trySides = [sides[(i + 1) % 4], sides[(i + 2) % 4], sides[(i + 3) % 4], sides[i % 4]];
    const rise = cm(sp.steps * 0.28);
    let done = false;
    for (const d of trySides) {
      if (stairs.filter((st) => st.d === d).length >= 2) continue;
      for (const frac of sp.hFracs) {
        const ya = cm(Math.max(y0 + 3.6, y0 + spanH * frac)), yb = cm(ya + rise);
        if (yb > top - 2.0) continue;
        for (const uMid of [0, -3.5, 3.5, -5.5, 5.5, -2, 2, -6.5, 6.5]) {
          const u0 = cm(uMid - sp.w / 2), u1 = cm(uMid + sp.w / 2);
          const wallOff = findWall(d, u0, u1, ya - 0.5, yb + 0.5, Math.ceil(sp.proj));
          if (wallOff === null) continue;
          const box = aabbOf(d, wallOff, u0, u1, sp.proj, ya - 0.5, yb + 1.2);
          if (!canPlace(box, 2.2, 2.5, 3.5)) continue;
          stairs.push({ d, mode: sp.mode, wallOff, u0, u1, proj: sp.proj, y0: ya, y1: yb, dir: sp.dir, steps: sp.steps });
          boxes.push(box);
          done = true;
          break;
        }
        if (done) break;
      }
      if (done) break;
    }
  }

  // 3. Isolated doorless white-tiled balconies on blank wall patches across different walls & heights (target 4–5)
  const balcPlans = [
    { hFracs: [0.28, 0.44, 0.20, 0.56, 0.66], w: 4.4, proj: 2.3 },
    { hFracs: [0.48, 0.34, 0.62, 0.24, 0.70], w: 4.2, proj: 2.2 },
    { hFracs: [0.22, 0.38, 0.52, 0.66, 0.30], w: 3.8, proj: 2.1 },
    { hFracs: [0.58, 0.42, 0.28, 0.50, 0.68], w: 4.0, proj: 2.2 },
    { hFracs: [0.36, 0.52, 0.24, 0.64, 0.44], w: 3.6, proj: 2.0 },
  ];
  for (let i = 0; i < balcPlans.length && balconies.length < 5; i++) {
    const bp = balcPlans[i];
    const trySides = [sides[(i + 2) % 4], sides[(i + 3) % 4], sides[i % 4], sides[(i + 1) % 4]];
    let done = false;
    for (const d of trySides) {
      if (balconies.filter((b) => b.d === d).length >= 2) continue;
      for (const frac of bp.hFracs) {
        const y = cm(Math.max(y0 + 3.6, y0 + spanH * frac));
        if (y > top - 2.6) continue;
        for (const uMid of [3, -3, 0, 5.5, -5.5, 1.5, -1.5, 6.5, -6.5]) {
          const u0 = cm(uMid - bp.w / 2), u1 = cm(uMid + bp.w / 2);
          const wallOff = findWall(d, u0, u1, y - 0.8, y + 2.4, Math.ceil(bp.proj));
          if (wallOff === null) continue;
          // Must be a completely blank wall behind it (no void opening behind a doorless balcony)
          if (voids.some((v) => v.d === d && v.u0 < u1 + 0.8 && v.u1 > u0 - 0.8 && v.y0 < y + 2.6 && v.y1 > y - 1.0)) continue;
          const box = aabbOf(d, wallOff, u0, u1, bp.proj, y - 0.75, y + 1.0);
          if (!canPlace(box, 2.0, 2.1, 3.4)) continue;
          balconies.push({ d, wallOff, u0, u1, proj: bp.proj, y });
          boxes.push(box);
          done = true;
          break;
        }
        if (done) break;
      }
      if (done) break;
    }
  }

  // Record high perimeter linear ceiling strip positions (no central skylight!) closer to the 4 tall walls so light washes down the walls & ledges evenly
  const strips = [];
  const stripSpecs = [
    [[0, -8.0], [0, -7.0], [0, -6.0], 4.2, 0.20, 0.92],
    [[0, 8.0], [0, 7.0], [0, 6.0], 4.2, 0.20, 0.56],
    [[-8.0, 0], [-7.0, 0], [-6.0, 0], 0.20, 4.2, 0.88],
    [[8.0, 0], [7.0, 0], [6.0, 0], 0.20, 4.2, 0.54],
  ];
  for (const [p1, p2, p3, hx, hz, power] of stripSpecs) {
    for (const [ox, oz] of [p1, p2, p3]) {
      let ok = true;
      for (let dz = Math.floor(oz - hz - 0.5); dz <= Math.floor(oz + hz + 0.5) && ok; dz++) {
        for (let dx = Math.floor(ox - hx - 0.5); dx <= Math.floor(ox + hx + 0.5) && ok; dx++) {
          const X = m.x + dx, Z = m.z + dz;
          if (!F.inside(X, Z) || !F.column(X, Z).some((s) => Math.abs(s.hi - top) < 0.05)) ok = false;
        }
      }
      if (ok) { strips.push({ ox, oz, hx, hz, power }); break; }
    }
  }

  H.stairs = stairs;
  H.balconies = balconies;
  H.voids = voids;
  H.strips = strips;
}

// Called in grow() right after laySlides(F): adjusts hall features to cleanly clear any slides without altering slides.
export function finishHalls(F) {
  for (const m of F.marks) {
    const kind = hallKindOf(F, m), H = m.hall;
    if (!H) continue;
    if (kind === 'inverted') {
      // Choose diving-board end that clears any slide; disable diving tower if both ends conflict
      const endBox = (sign) => {
        if (H.axis === 0) {
          const edge = m.x + sign * H.poolHx;
          return [Math.min(edge, edge - sign * 4.5), Math.max(edge, edge + sign * 1.4), H.deckY - 3.6, H.deckY, m.z - 1.2, m.z + 1.2];
        }
        const edge = m.z + sign * H.poolHz;
        return [m.x - 1.2, m.x + 1.2, H.deckY - 3.6, H.deckY, Math.min(edge, edge - sign * 4.5), Math.max(edge, edge + sign * 1.4)];
      };
      if (!hitsSlide(F, ...endBox(-1))) { H.diveSign = -1; H.hasDive = true; }
      else if (!hitsSlide(F, ...endBox(1))) { H.diveSign = 1; H.hasDive = true; }
      else H.hasDive = false;
    } else if (kind === 'broken') {
      planBrokenHall(F, m, H);
    } else if (kind === 'ring') {
      // Keep the overhead ring beam cleanly clear of any slide tube without altering the slide
      while (H.ringH > H.y0 + 8 && hitsSlide(F, m.x - H.ringR - 0.6, m.x + H.ringR + 0.6, H.ringH - 0.9, H.ringH + 0.2, m.z - H.ringR - 0.6, m.z + H.ringR + 0.6, 0.8)) {
        H.ringH = cm(H.ringH - 1.2);
      }
    } else if (kind === 'abyss') {
      buildAbyssBoard(F, m, H);
    }
  }
}

// Pick which cardinal side the hollow core doorway opens toward: walkable flat ground outside, preferring the side facing the main line.
function pickCoreDoor(F, m, H) {
  const { y0, doorH } = H;
  // Find where the main line approaches this hall on the ground
  const nearLine = F.line.filter((p) => {
    const d = Math.hypot(p.x + 0.5 - m.x, p.z + 0.5 - m.z);
    return d >= 4 && d <= 15 && Math.abs(p.y - y0) <= 1.2;
  });
  let bestDir = 0, bestScore = -Infinity;
  for (let d = 0; d < 4; d++) {
    const [dx, dz] = D4[d];
    let ok = true, openCount = 0;
    // Check 2-tile wide doorway corridor from r = 2..5 (both sides of the axis: offset 0 and -1 along perpendicular)
    for (let k = 1; k <= 5 && ok; k++) for (const off of [0, -1]) {
      const X = m.x + (dx > 0 ? k - 1 : dx < 0 ? -k : off);
      const Z = m.z + (dz > 0 ? k - 1 : dz < 0 ? -k : off);
      if (!F.inside(X, Z)) { ok = false; break; }
      const sp = F.column(X, Z).find((q) => Math.abs(q.lo - y0) <= 0.45 && q.hi - q.lo >= doorH + 0.2);
      if (!sp || (sp.wl === sp.wl && sp.wl - sp.lo > 0.6)) { ok = false; break; }
      openCount++;
    }
    if (!ok) continue;
    // Score by alignment toward main line points entering the hall
    let align = 0;
    for (const p of nearLine) {
      const vx = p.x + 0.5 - m.x, vz = p.z + 0.5 - m.z, l = Math.hypot(vx, vz) || 1;
      align += (vx * dx + vz * dz) / l;
    }
    const score = openCount * 10 + (nearLine.length ? align / nearLine.length * 20 : 0) - d * 0.01;
    if (score > bestScore) { bestScore = score; bestDir = d; }
  }
  return bestDir;
}

// Called in standColumns(F) after layLine(F) and before laySlides(F).
// Places the solid collision elements of each hall into F.columns.
export function buildHalls(F) {
  for (const m of F.marks) {
    const kind = hallKindOf(F, m), s = F.column(m.x, m.z)[0];
    if (!s || !kind || kind === 'exit') continue;
    if (kind === 'core') {
      const H = m.hall ?? (m.hall = { kind: 'core', rIn: 1.8, rOut: 2.6, doorH: 3.2, doorHalf: 0.65, doorVis: 0.54, doorDir: 0, doorAngle: 0, skyR: 5.4, y0: cm(s.lo), y1: cm(s.hi) });
      H.y0 = cm(s.lo); H.y1 = cm(F.column(m.x, m.z).at(-1).hi);
      const dir = pickCoreDoor(F, m, H);
      H.doorDir = dir;
      H.doorAngle = (dir * Math.PI) / 2;
      // Hollow cylinder wall: 24 overlapping cylinders along rMid, leaving the doorway open below doorH
      const rMid = (H.rIn + H.rOut) / 2, segR = (H.rOut - H.rIn) / 2, segs = 24;
      for (let k = 0; k < segs; k++) {
        const a = ((k + 0.5) / segs) * Math.PI * 2;
        const da = Math.abs(Math.atan2(Math.sin(a - H.doorAngle), Math.cos(a - H.doorAngle)));
        const cx = m.x + Math.cos(a) * rMid, cz = m.z + Math.sin(a) * rMid;
        if (da < H.doorHalf) {
          // Lintel wall above the doorway
          F.add({ x: cx, z: cz, r: segR, y0: H.y0 + H.doorH, y1: H.y1, kind: 'core' });
        } else {
          F.add({ x: cx, z: cz, r: segR, y0: H.y0, y1: H.y1, kind: 'core' });
        }
      }
    } else if (kind === 'ring') {
      // Deep-teal tiled column ring surrounding the black central well; main line routes outside the ring
      const H = m.hall ?? { ringR: 4.1, colR: 0.34, ringH: cm(Math.min(F.column(m.x, m.z).at(-1).hi, s.lo + 18)), y0: cm(s.lo) };
      const scale = H.ringR / 3.4;
      const near = F.line.filter((p) => Math.hypot(p.x + 0.5 - m.x, p.z + 0.5 - m.z) < H.ringR + 2.5);
      const clear = ([a, c]) => near.every((p) => Math.hypot(p.x + 0.5 - m.x - a, p.z + 0.5 - m.z - c) >= H.colR + R + 0.1);
      const rings = [0, 0.25, -0.25, 0.5].map((turn) => ringOf(turn).map(([a, c]) => [cm(a * scale), cm(c * scale)]).filter(clear));
      m.ring = rings.reduce((a, b) => (b.length > a.length ? b : a));
      for (const [a, c] of m.ring) F.add({ x: m.x + a, z: m.z + c, r: H.colR, y0: H.y0, y1: H.ringH, kind: 'mark' });
    }
    // skylight: open air under the giant skylight (replaces the old white funnel)
    // inverted, broken, abyss: empty shafts in this batch (skeleton)
  }
}
