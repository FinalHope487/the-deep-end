// Native one-metre flooded plans. Keep the authored interior intact and adapt only the outer thresholds.
import { CHUNK, WALL, SHALLOW, DEEP_WATER, FORM_DEEPER, STEP_UP, newGrid } from './tiles.js';
import { hash2 } from './rng.js';

// whether a 2x1-chunk plan can stand at chunk (cx, cz): it and a ring of chunks round it are ordinary ground floor
export function roomFits(world, cx, cz) {
  for (let z = cz - 1; z <= cz + 1; z++) for (let x = cx - 1; x <= cx + 2; x++) {
    if (!world.isRegion(x, z) || world.lm.levelOf(x, z) !== 0) return false;
  }
  return true;
}

// `taken`: sites already given to other rooms; a new plan stands clear of their rings
export function siteReferenceRoom(world, room, taken = []) {
  const plan = room.grids?.plan;
  const opening = room.objects?.find(o => o.type === 'opening' && o.wall === 'W');
  const camera = room.objects?.find(o => o.type === 'camera' && o.name === 'main');
  if (room.unit !== 1 || plan?.length !== CHUNK || !plan.every(row => /^[#.=]+$/.test(row) && row.length === 2 * CHUNK)
      || room.grids.floor || !(room.waterLevel > 0 && room.waterLevel - DEEP_WATER <= STEP_UP)
      || !opening || !camera || !(room.objects.find(o => o.type === 'sun')?.dir[1] < 0) || !(room.ceiling > opening.head && opening.head > 2)
      || !room.objects.every(o => ['sun', 'opening', 'camera'].includes(o.type))) {
    throw new Error('Unsupported reference room geometry: ' + room.id);
  }
  // A full loop of ordinary ground-floor tiles keeps all approach paths and the return walk open.
  // Rotate the plan 180 degrees so its west opening faces the shared afternoon sun.
  let best = null;
  for (let radius = 1; radius <= 6 && !best; radius++) {
    for (let cz = -radius; cz <= radius; cz++) for (let cx = -radius; cx < radius; cx++) {
      if (taken.some(t => Math.abs(cx - t.cx) < 3 && Math.abs(cz - t.cz) < 2) || !roomFits(world, cx, cz)) continue;
      const score = hash2(world.seed, cx, cz, 9135);
      if (!best || score > best.score) best = { cx, cz, score };
    }
  }
  if (!best) return null;
  const { cx, cz } = best;
  const x1 = (cx + 2) * CHUNK, z1 = (cz + 1) * CHUNK;
  // Align the side approach with an existing pair of internal doorways.
  const doors = [];
  for (let x = 1; x < plan[0].length - 2; x++) {
    if (plan[4].slice(x, x + 2) === '..' && plan[0].slice(x, x + 2) === '##') doors.push(x);
  }
  if (!doors.length) throw new Error('No side approach in ' + room.id);
  const side = doors[hash2(world.seed, cx, cz, 9136) % doors.length];
  return { room, cx, cz, x1, z1, side, opening, camera };
}

export function referenceGrid(site, cx, cz) {
  const { room, opening, side } = site;
  const g = newGrid(CHUNK);
  g.ox = g.oz = 0;
  g.kind = 'region';
  g.variant = room.id;
  g.squareDoors = true;
  g.ceilT = new Float32Array(CHUNK * CHUNK).fill(room.ceiling - room.waterLevel + DEEP_WATER);
  for (let i = 0; i < g.tiles.length; i++) {
    const u = site.x1 - cx * CHUNK - i % CHUNK - 1;
    const v = CHUNK - 1 - Math.floor(i / CHUNK);
    const cell = room.grids.plan[v][u];
    const port = v === 0 && (u === side || u === side + 1);
    if (cell === '#' && !port) { g.tiles[i] = WALL; continue; }
    g.tiles[i] = SHALLOW;
    g.h[i] = DEEP_WATER - room.waterLevel;
    g.form[i] = FORM_DEEPER;
    if (cell === '=') g.ceilT[i] = g.h[i] + opening.head;
    if (port) g.ceilT[i] = g.h[i] + 2.6;
  }
  return g;
}

// Daylight enters through the original opening from a sky court on the dry side.
export function referenceCourt(g, site) {
  const { from, to } = site.opening;
  const x = 2, z = CHUNK - (from + to) / 2;
  for (let row = CHUNK - to; row < CHUNK - from; row++) {
    g.ceilT.fill(site.room.ceiling, row * CHUNK, row * CHUNK + 4);
  }
  g.suns.push({ x, z, wx: x, wz: z, w: 4, d: to - from, sky: true, own: true });
}

// The room's own low sun, rotated with the plan, while the player is inside it or its sky court; null elsewhere.
// `portal` is an undrawn sky rectangle: every ray that leaves through the opening, however low, reaches the sky.
export function referenceLight(site, x, z) {
  const { room, opening, x1, z1 } = site;
  if (x < x1 - 2 * CHUNK || x >= x1 + 4 || z < z1 - CHUNK || z >= z1) return null;
  const [dx, dy, dz] = room.objects.find(o => o.type === 'sun').dir;
  const reach = room.ceiling / -dy, w = dx * reach, drift = dz * reach;
  const d = opening.to - opening.from + drift;
  return {
    dir: [-dx, dy, -dz],
    portal: { wx: x1 + w / 2, wz: z1 - opening.to + d / 2, w, d, lv: 0, ceilY: room.ceiling, baseY: 0, directOnly: true,
      outside: { min: [x1 + 0.2, -1, z1 - opening.to - 1], max: [x1 + w + 1, room.ceiling + 2, z1 - opening.to + d + 1] } },
  };
}
