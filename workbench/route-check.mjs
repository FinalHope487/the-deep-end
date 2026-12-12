// Checks a joined route sheet before anyone walks it: every room camera is reachable on foot from the start camera ("main"),
// and the lightmap for method 2 fits (texels x 128 rays within the bake limit) at quality "full" and "low".
//   node workbench/route-check.mjs <sheet> [--map=<file>]   exit 1 when a room is unreachable or even "low" does not fit
// --map writes a top-down text map: "." floor, "*" under a skylight, "S" the start.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSheetRoom } from './js/join-rooms.js';
import { buildSurfaces, makeSolid } from './js/geometry.js';
import { buildLightmap, LIGHTMAP_FORMS, MAX_LIGHTMAP_LINKS } from './js/kit/lightmap.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2), name = args.find((a) => !a.startsWith('--'));
const mapFile = (args.find((a) => a.startsWith('--map=')) || '').slice(6);
if (!name || !/^[\w.-]+$/.test(name)) { console.error('usage: node workbench/route-check.mjs <sheet> [--map=<file>]'); process.exit(2); }
const sheet = JSON.parse(fs.readFileSync(path.join(here, 'sheets', `${name}.json`), 'utf8'));
const room = await loadSheetRoom(sheet, async (id) => fs.readFileSync(path.join(here, 'rooms', `${id}.room.json`), 'utf8'));
let bad = false;

// reachability: 4-neighbour steps over floor and doorway cells
const W = room.w, D = room.d, open = (x, z) => x >= 0 && z >= 0 && x < W && z < D && (room.plan[z][x] === '.' || room.doorHeights.has(z * W + x));
const cell = (p) => [Math.floor(p[0] / room.unit), Math.floor(p[2] / room.unit)];
const start = cell(room.cameras.main.pos), dist = new Map([[start[1] * W + start[0], 0]]), queue = [start];
while (queue.length) {
  const [x, z] = queue.shift(), d = dist.get(z * W + x);
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const k = (z + dz) * W + x + dx;
    if (open(x + dx, z + dz) && !dist.has(k)) { dist.set(k, d + 1); queue.push([x + dx, z + dz]); }
  }
}
console.log(`grid ${W}x${D}`);
for (const [cam, c] of Object.entries(room.cameras)) {
  if (cam === 'main') continue;
  const [x, z] = cell(c.pos), steps = dist.get(z * W + x);
  if (steps === undefined) bad = true;
  console.log(`  ${cam.padEnd(20)} ${steps === undefined ? 'NOT REACHABLE' : `${steps} m from the start (shortest)`}`);
}

// lightmap size: one cheap pass (1 ray, no bounce) counts the texels; the real bake uses 128 rays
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
  const rows = room.plan.map((r, z) => [...r].map((_, x) => (open(x, z) ? (room.ceilingOpeningCells.has(z * W + x) ? '*' : '.') : ' ')).join(''));
  rows[start[1]] = rows[start[1]].slice(0, start[0]) + 'S' + rows[start[1]].slice(start[0] + 1);
  fs.writeFileSync(mapFile, rows.map((r) => r.trimEnd()).join('\n') + '\n');
}
process.exit(bad ? 1 : 0);
