// Layer 1 (pure): height, solid and water queries built once from a parsed room. No three.js, no DOM.
// Floor height: digit * room.floorStep from the `floor` grid (0 when there is no grid), overridden by `platform` blocks (exact metres) and `ramp` cells (a platform never covers or touches a ramp).
import { columnContact, columnHalfSizeAt, columnMaxHalf, columnTop } from '../column.js';
import { archClearSpan } from '../door-profile.js';
import { vaultBlockRects } from '../vault.js';
import { pathContact, footprintContains } from '../wall-path.js';
import { waterLevelAt as levelAt } from '../room.js';

const DIRS = new Set(['N', 'E', 'S', 'W']);

export function createWorld(room) {
  const u = room.unit, w = room.w, d = room.d;
  const base = new Float32Array(w * d);
  if (room.floor) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) base[z * w + x] = Number(room.floor[z][x]) * room.floorStep;
  const rampOf = new Int16Array(w * d).fill(-1);
  room.ramps.forEach((r, i) => {
    if (!DIRS.has(r.dir)) throw new Error(`ramp dir must be N, E, S or W, got "${r.dir}"`);
    for (let z = r.z0; z <= r.z1; z++) for (let x = r.x0; x <= r.x1; x++) rampOf[z * w + x] = i;
  });
  const isFloor = (cx, cz) => cx >= 0 && cz >= 0 && cx < w && cz < d && room.plan[cz][cx] === '.' && !room.floorOpeningCells.has(cz * w + cx);

  // height of floor cell (cx,cz) at the point (x,z) inside it
  function cellHeight(cx, cz, x, z) {
    const i = cz * w + cx, ri = rampOf[i];
    if (ri < 0) return room.platformHeights.get(i) ?? base[i]; // a platform keeps its exact double: top == waterLevel must stay exact
    const r = room.ramps[ri];
    const ax = r.x0 * u, bx = (r.x1 + 1) * u, az = r.z0 * u, bz = (r.z1 + 1) * u;
    let t = r.dir === 'E' ? (x - ax) / (bx - ax) : r.dir === 'W' ? (bx - x) / (bx - ax) : r.dir === 'S' ? (z - az) / (bz - az) : (bz - z) / (bz - az);
    t = Math.max(0, Math.min(1, t));
    return r.from + (r.to - r.from) * t;
  }
  // water level over a point (item 4), -Infinity where there is none
  const waterLevelAt = (x, z) => levelAt(room, x, z);
  // No limit requests terrain only, for water and the lighting solid.
  const groundHeight = (x, z, limit = -Infinity) => {
    const cx = Math.floor(x / u), cz = Math.floor(z / u);
    if (!isFloor(cx, cz)) return Infinity;
    let h = cellHeight(cx, cz, x, z);
    for (const s of room.wallPathCells?.get(cz * w + cx) ?? []) if (s.walkable && footprintContains(s.prep, x, z)) h = Math.max(h, s.topY); // K7: the top of a rounded platform is floor
    for (const b of room.deckCells?.get(cz * w + cx) ?? []) {
      if (b.walk && b.y1 <= limit && x >= b.x0 && x < b.x1 && z >= b.z0 && z < b.z1) h = Math.max(h, b.y1);
    }
    return h;
  };

  const closest = (cx, cz, x, z) => [Math.max(cx * u, Math.min((cx + 1) * u, x)), Math.max(cz * u, Math.min((cz + 1) * u, z))];
  // does this cell block a circle whose feet are at feetY? (height at the cell point nearest to the circle centre)
  // bodyHeight (0 = ignore): a doorway cell also blocks a body that does not fit under its top. The top is the cell's floor + the
  // doorway height; the feet count as at least the cell's floor (a body that steps up into the doorway needs that much room too).
  const floorHoles = room.surfaceOpenings.filter((o) => o.surface === 'floor'); // a hole blocks as one rectangle, whatever the height of the body
  function cellBlocks(cx, cz, x, z, feetY, climb, bodyHeight) {
    if (cx >= 0 && cz >= 0 && cx < w && cz < d && room.floorOpeningCells.has(cz * w + cx)) return false; // handled whole by holeHit
    if (!isFloor(cx, cz)) return true;
    const [qx, qz] = closest(cx, cz, x, z);
    const floorY = cellHeight(cx, cz, qx, qz);
    if (floorY > feetY + climb) return true;
    const doorH = room.doorHeights.get(cz * w + cx);
    if (doorH === undefined || !(bodyHeight > 0) || room.archCells.has(cz * w + cx)) return false; // an arch's head is handled by archContacts
    // the floor under the circle centre counts too: a body that is about to step onto higher ground raises its head with its feet
    const under = groundHeight(x, z, feetY + climb);
    const supportY = Number.isFinite(under) && under <= feetY + climb ? under : feetY;
    return Math.max(feetY, floorY, supportY) + bodyHeight > floorY + doorH + 1e-6;
  }

  function touching(x, z, r) {
    const out = [];
    for (let cz = Math.floor((z - r) / u); cz <= Math.floor((z + r) / u); cz++) {
      for (let cx = Math.floor((x - r) / u); cx <= Math.floor((x + r) / u); cx++) out.push([cx, cz]);
    }
    return out;
  }

  // Contact of the circle with a column, or null. A column is solid from its floor to its top; it is never stood on.
  // bodyHeight 0: the widest section (a pure floor-plan query). Else the section at the highest point of the body: a funnel is
  // wider up there, so a head can hit it while the feet are clear, and a body under the narrow part passes where it fits.
  function columnHit(c, x, z, feetY, radius, climb, bodyHeight) {
    let half = columnMaxHalf(c);
    if (bodyHeight > 0) {
      const under = groundHeight(x, z, feetY + climb), supportY = Number.isFinite(under) && under <= feetY + climb ? under : feetY;
      const high = Math.max(feetY, supportY) + bodyHeight; // a body about to step up raises its head with its feet (as for a doorway)
      if (high <= c.baseY || feetY >= columnTop(c)) return null;
      half = columnHalfSizeAt(c, Math.min(high, columnTop(c)));
    }
    return columnContact(c, x, z, radius, half);
  }

  // Contact of the circle with the rectangle [x0,x1] x [z0,z1] (circle against axis-aligned box), or null.
  function rectContact(x, z, radius, x0, z0, x1, z1) {
    if (!(x1 > x0) || !(z1 > z0)) return null;
    const qx = Math.max(x0, Math.min(x1, x)), qz = Math.max(z0, Math.min(z1, z));
    const dx = x - qx, dz = z - qz, d2 = dx * dx + dz * dz;
    if (d2 >= radius * radius) return null;
    if (d2 > 1e-12) { const dl = Math.sqrt(d2); return { nx: dx / dl, nz: dz / dl, push: radius - dl }; }
    const f = [x - x0, x1 - x, z - z0, z1 - z], m = Math.min(...f); // centre inside: leave through the nearest side (ties: -x, +x, -z, +z)
    const k = f.indexOf(m);
    return { nx: k === 0 ? -1 : k === 1 ? 1 : 0, nz: k === 2 ? -1 : k === 3 ? 1 : 0, push: m + radius };
  }

  // The parts of an arched doorway's tunnel that a body does not fit under, as contacts with the circle. The tunnel is clear only where the
  // curved head is higher than the top of the body (the feet count as the floor under the circle, as for a flat doorway); beside that
  // stretch the whole depth of the tunnel is solid for this body. bodyHeight 0: no contact.
  function archContacts(x, z, feetY, radius, climb, bodyHeight) {
    const out = [];
    if (!(bodyHeight > 0)) return out;
    for (const arch of room.arches) {
      if (x + radius <= arch.x0 || x - radius >= arch.x1 || z + radius <= arch.z0 || z - radius >= arch.z1) continue;
      const under = groundHeight(x, z, feetY + climb), supportY = Number.isFinite(under) && under <= feetY + climb ? under : feetY;
      const head = Math.max(feetY, arch.baseY, supportY) + bodyHeight - arch.baseY;
      const clear = archClearSpan(arch.profile, head - 1e-6);
      const rects = [];
      if (!clear || clear[1] - clear[0] < 2 * radius) rects.push([arch.x0, arch.z0, arch.x1, arch.z1]); // no room, or a gap narrower than the body: no centre fits, so the two sides would push in turn
      else if (arch.axis === 'x') rects.push([arch.x0, arch.z0, arch.x0 + clear[0], arch.z1], [arch.x0 + clear[1], arch.z0, arch.x1, arch.z1]);
      else rects.push([arch.x0, arch.z0, arch.x1, arch.z0 + clear[0]], [arch.x0, arch.z0 + clear[1], arch.x1, arch.z1]);
      for (const r of rects) { const hit = rectContact(x, z, radius, ...r); if (hit) out.push(hit); }
    }
    return out;
  }

  // K4: a vault ceiling blocks where it is lower than the head. The head is the higher of the feet and the floor about to be stepped onto, plus the body height; only the stretch of the
  // vault whose ceiling is lower than that is an obstacle (the high side of a cove joins the flat ceiling, so a body may stand half outside), and each blocked stretch is one rectangle.
  function vaultContacts(x, z, feetY, radius, climb, bodyHeight) {
    const out = [];
    if (!(bodyHeight > 0) || !room.vaults?.length) return out;
    for (const v of room.vaults) {
      if (x + radius <= v.X0 || x - radius >= v.X1 || z + radius <= v.Z0 || z - radius >= v.Z1) continue;
      const under = groundHeight(x, z, feetY + climb), supportY = Number.isFinite(under) && under <= feetY + climb ? under : feetY;
      for (const r of vaultBlockRects(v, Math.max(feetY, supportY) + bodyHeight - 1e-6)) { const hit = rectContact(x, z, radius, ...r); if (hit) out.push(hit); }
    }
    return out;
  }

  // Contact of the circle with a railing or ladder (anything with a bar-high envelope `bounds`), or null. The whole bar-high rectangle blocks (not just the posts: a body cannot slip between them).
  // bodyHeight 0: a pure floor-plan query. Else it blocks while the body (its head rises with the ground it is about to step onto) overlaps the rail's height range.
  function barrierHit(r, x, z, feetY, radius, climb, bodyHeight) {
    const b = r.bounds;
    if (bodyHeight > 0) {
      const under = groundHeight(x, z, feetY + climb), supportY = Number.isFinite(under) && under <= feetY + climb ? under : feetY;
      if (feetY >= b.y1 || Math.max(feetY, supportY) + bodyHeight <= b.y0) return null;
    }
    return rectContact(x, z, radius, b.x0, b.z0, b.x1, b.z1);
  }

  // Contact of the circle with a spiral stair: a cylinder of the outer radius from the floor to the top (a body cannot slip between the treads, climb them or pass under
  // a high one). The light sees the real treads (makeSolid); this envelope is deliberately plainer. bodyHeight 0: a pure floor-plan query.
  function spiralHit(s, x, z, feetY, radius, climb, bodyHeight) {
    if (bodyHeight > 0) {
      const under = groundHeight(x, z, feetY + climb), supportY = Number.isFinite(under) && under <= feetY + climb ? under : feetY;
      if (feetY >= s.topY || Math.max(feetY, supportY) + bodyHeight <= s.baseY) return null;
    }
    return columnContact(s, x, z, radius, s.radius);
  }
  // Contact of the circle with a wall path (item 16): its exact footprint, solid from its floor to its top. bodyHeight 0: a pure floor-plan query.
  function wallPathHit(p, x, z, feetY, radius, climb, bodyHeight) {
    if ((p.walkable || p.stepOver) && feetY + climb >= p.topY) return null; // K7: a block the body can step onto does not push it away; groundHeight lifts it onto the top
    if (bodyHeight > 0) {
      const under = groundHeight(x, z, feetY + climb), supportY = Number.isFinite(under) && under <= feetY + climb ? under : feetY;
      if (feetY >= p.topY || Math.max(feetY, supportY) + bodyHeight <= p.baseY) return null;
    }
    return pathContact(p.prep, x, z, radius);
  }
  const wallPaths = [...(room.wallPaths ?? []), ...(room.slabs ?? []), ...(room.roundProps ?? []), ...(room.pipes ?? [])]; // K7: rounded platforms block like wall paths, except where a body can step onto them
  const holeHit = (o, x, z, radius) => rectContact(x, z, radius, o.bounds.x0, o.bounds.z0, o.bounds.x1, o.bounds.z1);
  function deckHit(x, z, feet, radius, climb, height) {
    if (!room.deckCells) return null;
    const support = groundHeight(x, z, feet + climb);
    const head = Math.max(feet, support <= feet + climb ? support : feet) + height;
    for (const [cx, cz] of touching(x, z, radius)) {
      for (const b of room.deckCells.get(cz * w + cx) ?? []) {
        if (feet >= b.y1 || (b.walk && b.y1 <= feet + climb) || (height && head <= b.y0)) continue;
        const hit = rectContact(x, z, radius, b.x0, b.z0, b.x1, b.z1);
        if (hit) return hit;
      }
    }
    return null;
  }
  function blocked(x, z, feetY, radius, climb, bodyHeight = 0) {
    for (const [cx, cz] of touching(x, z, radius)) {
      if (!cellBlocks(cx, cz, x, z, feetY, climb, bodyHeight)) continue;
      const [qx, qz] = closest(cx, cz, x, z);
      if ((x - qx) ** 2 + (z - qz) ** 2 < radius * radius) return true;
    }
    return deckHit(x, z, feetY, radius, climb, bodyHeight) !== null || room.columns.some((c) => columnHit(c, x, z, feetY, radius, climb, bodyHeight) !== null) || archContacts(x, z, feetY, radius, climb, bodyHeight).length > 0 || vaultContacts(x, z, feetY, radius, climb, bodyHeight).length > 0
      || room.railings.some((r) => barrierHit(r, x, z, feetY, radius, climb, bodyHeight) !== null) || room.ladders.some((r) => barrierHit(r, x, z, feetY, radius, climb, bodyHeight) !== null) || room.spiralStairs.some((s) => spiralHit(s, x, z, feetY, radius, climb, bodyHeight) !== null) || room.props.some((r) => barrierHit(r, x, z, feetY, radius, climb, bodyHeight) !== null) || floorHoles.some((o) => holeHit(o, x, z, radius) !== null) || wallPaths.some((p) => wallPathHit(p, x, z, feetY, radius, climb, bodyHeight) !== null);
  }

  // push the circle out of every blocking cell, nearest cell first; returns the new centre and the push normals
  function resolve(x, z, feetY, radius, climb, bodyHeight = 0) {
    const normals = [];
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      const cells = touching(x, z, radius).filter(([cx, cz]) => cellBlocks(cx, cz, x, z, feetY, climb, bodyHeight)).map(([cx, cz]) => {
        const [qx, qz] = closest(cx, cz, x, z);
        return { cx, cz, d2: (x - qx) ** 2 + (z - qz) ** 2 };
      }).sort((a, b) => a.d2 - b.d2);
      for (const c of cells) {
        const [qx, qz] = closest(c.cx, c.cz, x, z);
        const dx = x - qx, dz = z - qz, d2 = dx * dx + dz * dz;
        if (d2 >= radius * radius) continue;
        let nx, nz, push;
        if (d2 > 1e-12) { const dl = Math.sqrt(d2); nx = dx / dl; nz = dz / dl; push = radius - dl; }
        else { // centre inside the cell: leave through the nearest face
          const fx0 = x - c.cx * u, fx1 = (c.cx + 1) * u - x, fz0 = z - c.cz * u, fz1 = (c.cz + 1) * u - z;
          const m = Math.min(fx0, fx1, fz0, fz1);
          if (m === fx0) { nx = -1; nz = 0; } else if (m === fx1) { nx = 1; nz = 0; } else if (m === fz0) { nx = 0; nz = -1; } else { nx = 0; nz = 1; }
          push = m + radius;
        }
        x += nx * push; z += nz * push; moved = true;
        normals.push([nx, nz]);
      }
      // columns after the cells, inside the same pass: the next pass checks the walls again where a column pushed the circle
      for (const c of room.columns) {
        const hit = columnHit(c, x, z, feetY, radius, climb, bodyHeight);
        if (!hit) continue;
        x += hit.nx * hit.push; z += hit.nz * hit.push; moved = true;
        normals.push([hit.nx, hit.nz]);
      }
      const hit = archContacts(x, z, feetY, radius, climb, bodyHeight)[0]; // arch heads after the columns; one push per pass, then everything is checked again
      if (hit) { x += hit.nx * hit.push; z += hit.nz * hit.push; moved = true; normals.push([hit.nx, hit.nz]); }
      const vhit = vaultContacts(x, z, feetY, radius, climb, bodyHeight)[0]; // K4: vault ceilings after the arch heads
      if (vhit) { x += vhit.nx * vhit.push; z += vhit.nz * vhit.push; moved = true; normals.push([vhit.nx, vhit.nz]); }
      for (const s of room.spiralStairs) { // spiral stairs after the columns' kin: the same circle against circle
        const sh = spiralHit(s, x, z, feetY, radius, climb, bodyHeight);
        if (!sh) continue;
        x += sh.nx * sh.push; z += sh.nz * sh.push; moved = true; normals.push([sh.nx, sh.nz]);
      }
      for (const r of [...room.railings, ...room.ladders, ...room.props, ...floorHoles]) { // railings, ladders, props and floor holes after the arches: the next pass checks the walls again
        const rh = r.surface ? holeHit(r, x, z, radius) : barrierHit(r, x, z, feetY, radius, climb, bodyHeight);
        if (!rh) continue;
        x += rh.nx * rh.push; z += rh.nz * rh.push; moved = true; normals.push([rh.nx, rh.nz]);
      }
      for (const p of wallPaths) { // wall paths last: the next pass checks the grid walls again where one pushed the circle
        const ph = wallPathHit(p, x, z, feetY, radius, climb, bodyHeight);
        if (!ph) continue;
        x += ph.nx * ph.push; z += ph.nz * ph.push; moved = true; normals.push([ph.nx, ph.nz]);
      }
      const deck = deckHit(x, z, feetY, radius, climb, bodyHeight);
      if (deck) { x += deck.nx * deck.push; z += deck.nz * deck.push; moved = true; normals.push([deck.nx, deck.nz]); }
      if (!moved) break;
    }
    return { x, z, normals };
  }

  return {
    unit: u, waterLevel: room.waterLevel, waterLevelAt, ceiling: room.ceiling,
    isFloor, isRamp: (cx, cz) => cx >= 0 && cz >= 0 && cx < w && cz < d && rampOf[cz * w + cx] >= 0, cellHeight, groundHeight, blocked, resolve,
    waterDepth: (x, z, limit) => Math.max(0, waterLevelAt(x, z) - groundHeight(x, z, limit)),
  };
}
