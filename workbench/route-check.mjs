// Checks a joined route sheet before anyone walks it, with the real mover (js/move/, feel preset of the sheet):
//   1. every room camera stands on floor inside the grid and is reachable on foot from the start camera ("main");
//   2. inside every room, each port can be walked to from each other port without leaving the room (a loop stays a loop);
//   2b. every point reachable from the start can walk back to it (no pit or ledge a player drops into and cannot leave);
//   3. the method 2 lightmap fits (texels x 128 rays within the bake limit) at quality "full" and "low".
//   node workbench/route-check.mjs <sheet> [--map=<file>]   exit 1 when 1 or 2 fails, or even "low" does not fit
// Limit: points are 0.25 m apart, so a passage narrower than about 0.7 m clear may be reported closed even when the body fits.
// Limit: points line up with the cells only when the cell size is a multiple of 0.25 m (it says so otherwise); with any other size a pit
// or ledge a little wider than the body can fall between points and be missed (example: cells of 0.36 m, a pit two cells wide).
// --map writes a top-down text map: "." floor, "*" under a skylight, "S" the start.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRoom } from './js/room.js';
import { loadSheetRoom } from './js/join-rooms.js';
import { createWorld } from './js/move/world.js';
import { createSim, advance, initialState } from './js/move/mover.js';
import { buildSurfaces, makeSolid } from './js/geometry.js';
import { buildLightmap, LIGHTMAP_FORMS, MAX_LIGHTMAP_LINKS } from './js/kit/lightmap.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2), name = args.find((a) => !a.startsWith('--'));
const mapFile = (args.find((a) => a.startsWith('--map=')) || '').slice(6);
if (!name || !/^[\w.-]+$/.test(name)) { console.error('usage: node workbench/route-check.mjs <sheet> [--map=<file>]'); process.exit(2); }
const read = (id) => fs.readFileSync(path.join(here, 'rooms', `${id}.room.json`), 'utf8');
const sheet = JSON.parse(fs.readFileSync(path.join(here, 'sheets', `${name}.json`), 'utf8'));
const room = await loadSheetRoom(sheet, async (id) => read(id));
const feel = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'feel', `${sheet.feel ?? 'mid'}.json`), 'utf8'));
const world = createWorld(room), u = room.unit, W = room.w, D = room.d;
let bad = false;

// Walk graph: points every h = 0.25 m (whatever the cell size: a 2-point step must carry the body over the band next to a drop
// where it cannot stand) where the body (feel radius) stands without touching anything, as the mover tests it.
// An edge to a neighbour point (see NB) counts when the mover, walking straight there from rest, gets within 0.05 m.
const h = 0.25, NX = Math.ceil(W * u / h), NZ = Math.ceil(D * u / h), R = feel.radius, climb = feel.stepHeight, body = feel.eyeHeight;
const ground = (x, z, limit) => world.groundHeight(x, z, limit);
const freeAt = (x, z, y) => Number.isFinite(y) && !world.blocked(x, z, y, R, climb, body);
const area = NX * NZ, heights = [], layers = [];
const pos = (n) => [((n % NX) + 0.5) * h, (Math.floor(n % area / NX) + 0.5) * h, heights[n]];
const cellOf = (n) => { const [x, z] = pos(n); return [Math.floor(x / u), Math.floor(z / u)]; };
for (let n = 0; n < area; n++) {
  const [x, z] = pos(n);
  const levels = new Set([ground(x, z)]);
  for (const b of room.deckCells?.get(Math.floor(z / u) * W + Math.floor(x / u)) ?? []) {
    if (b.walk) levels.add(ground(x, z, b.y1));
  }
  layers[n] = [];
  let i = n;
  for (const y of levels) {
    if (freeAt(x, z, y)) { heights[i] = y; layers[n].push(i); }
    i += area;
  }
}
const free = heights.map(Number.isFinite);
function walks(x0, z0, y0, x1, z1, y1) {
  if (room.decks && Math.abs(y1 - y0) > climb + 1e-6) return false;
  const sim = createSim(initialState(world, x0, z0, y0 + feel.eyeHeight, Math.atan2(-(x1 - x0), -(z1 - z0)), 0));
  const limit = 0.3 + 2 * Math.hypot(x1 - x0, z1 - z0) / feel.walkSpeed; // twice the walking time plus the start-up, at any cell size
  for (let t = 0; t < limit; t += 0.02) {
    advance(sim, { moveX: 0, moveZ: 1, lookDX: 0, lookDY: 0, run: false }, feel, world, 0.02);
    if (Math.hypot(sim.state.x - x1, sim.state.z - z1) < 0.05) return !room.decks || Math.abs(sim.state.y - y1) < 0.01;
  }
  return false;
}
const edge = new Map();
const canStep = (a, b) => { const k = a * free.length + b; if (!edge.has(k)) edge.set(k, walks(...pos(a), ...pos(b))); return edge.get(k); };
// neighbours 1 and 2 points away: a 2-point walk carries the body over an edge into a pit whose first point touches the higher floor
const NB = [1, 2].flatMap((k) => [[k, 0], [-k, 0], [0, k], [0, -k], [k, k], [k, -k], [-k, k], [-k, -k]]);
// points reachable from the seed points, staying inside box [x0,x1) x [z0,z1) in cells; value: path length in metres (8-neighbour BFS order)
function reach(seeds, box = [0, 0, W, D]) {
  const seen = new Map(seeds.map((n) => [n, 0])), queue = [...seeds];
  for (let i = 0; i < queue.length; i++) {
    const a = queue[i], ax = a % NX, az = Math.floor(a % area / NX);
    for (const [dx, dz] of NB) {
      const bx = ax + dx, bz = az + dz;
      if (bx < 0 || bz < 0 || bx >= NX || bz >= NZ) continue;
      for (const b of layers[bz * NX + bx]) {
        if (seen.has(b)) continue;
        const [cx, cz] = cellOf(b);
        if (cx < box[0] || cz < box[1] || cx >= box[2] || cz >= box[3] || !canStep(a, b)) continue;
        seen.set(b, seen.get(a) + h * Math.hypot(dx, dz)); queue.push(b);
      }
    }
  }
  return seen;
}
// a camera stands where the body fits; it joins the graph through the points within h (any spot has one within h/sqrt 2) that the mover walks to or from
const near = (x, z) => { const out = []; for (let n = 0; n < free.length; n++) if (free[n]) { const [px, pz] = pos(n); if (Math.hypot(px - x, pz - z) <= h) out.push(n); } return out; };
const camPoint = (c) => ({ x: c.pos[0], z: c.pos[2], y: ground(c.pos[0], c.pos[2], c.pos[1]), ok: c.pos[0] >= 0 && c.pos[2] >= 0 && c.pos[0] < W * u && c.pos[2] < D * u && freeAt(c.pos[0], c.pos[2], ground(c.pos[0], c.pos[2], c.pos[1])) });

// 1. cameras
const main = camPoint(room.cameras.main);
if (!main.ok) { console.log('the start camera "main" is not on free floor inside the grid'); process.exit(1); }
const seeds = near(main.x, main.z).filter((n) => walks(main.x, main.z, main.y, ...pos(n)));
if (!seeds.length) { console.log('the start camera "main" cannot walk to any point of the walk graph'); process.exit(1); }
const dist = reach(seeds);
if (dist.size < 2) { console.log('the start camera "main" has nowhere to walk'); process.exit(1); }
console.log(`grid ${W}x${D}, feel "${sheet.feel ?? 'mid'}"`);
if (Math.abs(u / h - Math.round(u / h)) > 1e-9) console.log(`  WARNING: cell size ${u} m is not a multiple of ${h} m, so a pit or ledge a little wider than the body may be missed`);
// 2b. walk back: points from which the start can be reached (the same edges, followed backwards)
const home = near(main.x, main.z).filter((n) => dist.has(n) && walks(...pos(n), main.x, main.z, main.y));
const back = new Set(home), queue = [...home];
for (let i = 0; i < queue.length; i++) {
  const b = queue[i], bx = b % NX, bz = Math.floor(b % area / NX);
  for (const [dx, dz] of NB) {
    const ax = bx + dx, az = bz + dz;
    if (ax < 0 || az < 0 || ax >= NX || az >= NZ) continue;
    for (const a of layers[az * NX + ax]) {
      if (back.has(a) || !dist.has(a) || !canStep(a, b)) continue;
      back.add(a); queue.push(a);
    }
  }
}
if (room.decks) {
  const overlap = layers.filter(nodes => nodes.filter(n => back.has(n)).length > 1).length * h * h;
  const hasWalkDeck = room.decks.some(b => b.walk);
  const slabLevels = new Set(room.decks.filter(b => b.walk && !b.riseDir).map(b => b.y1));
  const reachedHeights = [...back].map(n => heights[n]);
  const hasGround = reachedHeights.some(y => y <= room.floorStep + 1e-6);
  const reachedSlabs = new Set(reachedHeights.filter(y => slabLevels.has(y)));
  const actualFloors = (hasGround ? 1 : 0) + reachedSlabs.size;
  const expectedFloors = room.expectedFloors ?? (hasWalkDeck ? Math.max(2, 1 + slabLevels.size) : 1);
  console.log(`  walkable floors ${actualFloors}/${expectedFloors}, overlapping walkable area ${overlap} m²`);
  if (actualFloors !== expectedFloors) {
    console.log(`  FLOOR COUNT MISMATCH: expected ${expectedFloors}, reached ${actualFloors}`);
    bad = true;
  }
  if (expectedFloors === 1) {
    // Single-level exempts multi-level overlap ONLY when there is truly no walkable upper deck.
    if (hasWalkDeck || overlap > 0) {
      console.log('  SINGLE-LEVEL ROOM MUST NOT HAVE WALKABLE UPPER DECKS');
      bad = true;
    }
  } else {
    if (!overlap) bad = true;
    if (expectedFloors === 3 && !layers.some(nodes => nodes.filter(n => back.has(n)).length >= 3)) {
      console.log('  MISSING 3-LEVEL STACKED OVERLAP');
      bad = true;
    }
  }
}
const trapped = [...dist.keys()].filter((n) => !back.has(n));
if (trapped.length) {
  bad = true;
  const cells = [...new Set(trapped.map((n) => `(${cellOf(n).join(',')})`))];
  console.log(`  NO WAY BACK to the start from ${trapped.length} points, in cells ${cells.slice(0, 8).join(' ')}${cells.length > 8 ? ' ...' : ''}`);
}
for (const [cam, c] of Object.entries(room.cameras)) {
  if (cam === 'main') continue;
  const p = camPoint(c);
  const via = p.ok ? near(p.x, p.z).filter((n) => dist.has(n) && walks(...pos(n), p.x, p.z, p.y)) : [];
  const m = via.length ? Math.min(...via.map((n) => dist.get(n))) : undefined;
  if (m === undefined) bad = true;
  console.log(`  ${cam.padEnd(20)} ${!p.ok ? 'NOT ON FREE FLOOR INSIDE THE GRID' : m === undefined ? 'NOT REACHABLE' : `about ${Math.round(m)} m from the start`}`);
}

// 2. port to port inside each room: from any free point in one doorway to any free point in the other, both ways, without leaving the room.
// A room's offset is how far the join moved its "main" camera.
for (const r of sheet.assembly?.rooms ?? []) {
  const own = parseRoom(read(r.room)), moved = room.cameras[`${r.id}-main`], mine = own.cameras.main;
  if (!moved || !mine) { console.log(`room "${r.id}": needs a camera "main" for this check`); bad = true; continue; }
  const off = [Math.round((moved.pos[0] - mine.pos[0]) / u), Math.round((moved.pos[2] - mine.pos[2]) / u)];
  const box = [off[0], off[1], off[0] + own.w, off[1] + own.d];
  const doors = own.ports.map((p) => {
    const along = p.wall === 'N' || p.wall === 'S', edgeCell = p.wall === 'N' || p.wall === 'W' ? 0 : (along ? own.d : own.w) - 1, pts = [];
    for (let c = p.from; c < p.to; c++) {
      const [cx, cz] = along ? [c + off[0], edgeCell + off[1]] : [edgeCell + off[0], c + off[1]];
      for (let j = Math.floor(cz * u / h); j < Math.min(NZ, Math.ceil((cz + 1) * u / h)); j++) for (let i = Math.floor(cx * u / h); i < Math.min(NX, Math.ceil((cx + 1) * u / h)); i++) {
        const n = j * NX + i, [px, pz] = cellOf(n); if (free[n] && px === cx && pz === cz) pts.push(n);
      }
    }
    return { name: p.name, pts };
  });
  for (const a of doors) {
    const got = reach(a.pts, box);
    for (const b of doors) if (a !== b && !b.pts.some((n) => got.has(n))) { bad = true; console.log(`  room "${r.id}": cannot walk from port "${a.name}" to port "${b.name}" inside the room`); }
  }
}

// 3. lightmap size: one cheap pass (1 ray, no bounce) counts the texels; the real bake uses 128 rays
const light = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'light', `${sheet.light}.json`), 'utf8'));
const surf = buildSurfaces(room, { floor: [0.5, 0.5, 0.5], wall: [0.5, 0.5, 0.5], ceiling: [0.5, 0.5, 0.5], tileSize: 0.25 }), solid = makeSolid(room);
const fits = {};
for (const form of ['full', 'low']) {
  try {
    const n = buildLightmap(room, solid, surf, light, [], { ...LIGHTMAP_FORMS[form], rays: 1, bounces: 0 }).stats.texels, links = n * LIGHTMAP_FORMS[form].rays;
    fits[form] = links <= MAX_LIGHTMAP_LINKS;
    console.log(`lightmap ${form}: ${n} texels, ${links} of ${MAX_LIGHTMAP_LINKS} links ${fits[form] ? 'fits' : 'TOO BIG'}`);
  } catch (e) { fits[form] = false; console.log(`lightmap ${form}: ${e.message}`); }
}
if (!fits.low) bad = true;

if (mapFile) {
  const walked = new Set([...dist.keys()].map((n) => { const [x, z] = cellOf(n); return z * W + x; }));
  const rows = room.plan.map((row, z) => [...row].map((_, x) => (walked.has(z * W + x) ? (room.ceilingOpeningCells.has(z * W + x) ? '*' : '.') : ' ')).join(''));
  const sx = Math.floor(main.x / u), sz = Math.floor(main.z / u);
  rows[sz] = rows[sz].slice(0, sx) + 'S' + rows[sz].slice(sx + 1);
  fs.writeFileSync(mapFile, rows.map((r) => r.trimEnd()).join('\n') + '\n');
}
console.log(bad ? 'FAIL' : 'OK');
process.exit(bad ? 1 : 0);
