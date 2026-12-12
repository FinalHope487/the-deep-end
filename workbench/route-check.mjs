// Checks a joined route sheet before anyone walks it, with the real mover (js/move/, feel preset of the sheet):
//   1. every room camera stands on floor inside the grid and is reachable on foot from the start camera ("main");
//   2. inside every room, each port can be walked to from each other port without leaving the room (a loop stays a loop);
//   3. the method 2 lightmap fits (texels x 128 rays within the bake limit) at quality "full" and "low".
//   node workbench/route-check.mjs <sheet> [--map=<file>]   exit 1 when 1 or 2 fails, or even "low" does not fit
// --map writes a top-down text map: "." floor, "*" under a skylight, "S" the start.
// A step between neighbour cells counts when the mover, walking straight from one cell centre for at most 1 s, reaches the other.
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

// one step from cell a to neighbour cell b, by the mover; cached
const inGrid = (x, z) => x >= 0 && z >= 0 && x < W && z < D;
const standable = (x, z) => inGrid(x, z) && Number.isFinite(world.groundHeight((x + 0.5) * u, (z + 0.5) * u));
const stepCache = new Map();
function canStep(ax, az, bx, bz) {
  const key = `${ax},${az},${bx},${bz}`;
  if (stepCache.has(key)) return stepCache.get(key);
  let ok = false;
  if (standable(ax, az) && standable(bx, bz)) {
    const x0 = (ax + 0.5) * u, z0 = (az + 0.5) * u, x1 = (bx + 0.5) * u, z1 = (bz + 0.5) * u;
    const sim = createSim(initialState(world, x0, z0, world.groundHeight(x0, z0) + feel.eyeHeight, Math.atan2(-(x1 - x0), -(z1 - z0)), 0));
    for (let t = 0; t < 1 && !ok; t += 0.05) {
      advance(sim, { moveX: 0, moveZ: 1, lookDX: 0, lookDY: 0, run: false }, feel, world, 0.05);
      ok = Math.hypot(sim.state.x - x1, sim.state.z - z1) < 0.15 * u;
    }
  }
  stepCache.set(key, ok);
  return ok;
}
// cells reachable from start, staying inside box [x0,x1) x [z0,z1)
function reach(start, box = [0, 0, W, D]) {
  const seen = new Map([[start[1] * W + start[0], 0]]), queue = [start];
  while (queue.length) {
    const [x, z] = queue.shift(), d = seen.get(z * W + x);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz, k = nz * W + nx;
      if (nx < box[0] || nz < box[1] || nx >= box[2] || nz >= box[3] || seen.has(k) || !canStep(x, z, nx, nz)) continue;
      seen.set(k, d + 1); queue.push([nx, nz]);
    }
  }
  return seen;
}
const cell = (p) => [Math.floor(p[0] / u), Math.floor(p[2] / u)];

// 1. cameras
const start = cell(room.cameras.main.pos);
if (!standable(...start)) { console.log('the start camera "main" does not stand on floor inside the grid'); process.exit(1); }
const dist = reach(start);
console.log(`grid ${W}x${D}, feel "${sheet.feel ?? 'mid'}"`);
for (const [cam, c] of Object.entries(room.cameras)) {
  if (cam === 'main') continue;
  const [x, z] = cell(c.pos), steps = standable(x, z) ? dist.get(z * W + x) : undefined;
  if (steps === undefined) bad = true;
  console.log(`  ${cam.padEnd(20)} ${!standable(x, z) ? 'NOT ON FLOOR INSIDE THE GRID' : steps === undefined ? 'NOT REACHABLE' : `${steps} m from the start (shortest)`}`);
}

// 2. port to port inside each room. A room's offset is how far the join moved its "main" camera.
for (const r of sheet.assembly?.rooms ?? []) {
  const own = parseRoom(read(r.room)), moved = room.cameras[`${r.id}-main`], mine = own.cameras.main;
  if (!moved || !mine) { console.log(`room "${r.id}": needs a camera "main" for this check`); bad = true; continue; }
  const off = [Math.round((moved.pos[0] - mine.pos[0]) / u), Math.round((moved.pos[2] - mine.pos[2]) / u)];
  const box = [off[0], off[1], off[0] + own.w, off[1] + own.d];
  const inner = own.ports.map((p) => {
    const c = Math.floor((p.from + p.to - 1) / 2), along = p.wall === 'N' || p.wall === 'S';
    const lx = along ? c : p.wall === 'W' ? 1 : own.w - 2, lz = along ? (p.wall === 'N' ? 1 : own.d - 2) : c;
    return { name: p.name, at: [lx + off[0], lz + off[1]] };
  });
  for (const a of inner) {
    const got = reach(a.at, box);
    for (const b of inner) if (a !== b && !got.has(b.at[1] * W + b.at[0])) { bad = true; console.log(`  room "${r.id}": cannot walk from port "${a.name}" to port "${b.name}" inside the room`); }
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
  const rows = room.plan.map((row, z) => [...row].map((_, x) => (dist.has(z * W + x) ? (room.ceilingOpeningCells.has(z * W + x) ? '*' : '.') : ' ')).join(''));
  rows[start[1]] = rows[start[1]].slice(0, start[0]) + 'S' + rows[start[1]].slice(start[0] + 1);
  fs.writeFileSync(mapFile, rows.map((r) => r.trimEnd()).join('\n') + '\n');
}
console.log(bad ? 'FAIL' : 'OK');
process.exit(bad ? 1 : 0);
