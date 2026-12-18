import { rng } from '../rng.js';
import { grid } from './grid.js';

export const OPENNESS_LABELS = ['封閉', '收放交替', '開闊'];
export const FLOOR_LABELS = ['', '單層', '雙層', '三層'];

// Helper builder that manages volumes, subtractive wall openings, skylights,
// waterways, and optional X-axis mirroring so handedness varies across seeds.
function createBuilder(seed, w, d, ceiling, mirrorX) {
  const g = grid(w, d);
  const decks = [];
  const objects = [{ type: 'sun', dir: [0.36, -1, 0.24] }];
  const skies = [];
  const end = w - 1, south = d - 1;

  // Start interior dry; carve waterways explicitly.
  g.rect(1, 1, w - 2, d - 2, '1', g.floor);

  const mx = (x) => (mirrorX ? w - x : x);
  const mxSpan = (x0, x1) => (mirrorX ? [w - x1, w - x0] : [x0, x1]);

  function box(x0, z0, x1, z1, y0, y1, walk = false) {
    const [ax0, ax1] = mxSpan(x0, x1);
    if (ax1 <= ax0 + 1e-6 || z1 <= z0 + 1e-6 || y1 <= y0 + 1e-6) return;
    if (!(ax0 >= 1 && ax1 <= end && z0 >= 1 && z1 <= south && y0 >= 0 && y1 <= ceiling)) {
      throw new Error(`Invalid volume for seed ${seed}: [${ax0},${ax1}] [${z0},${z1}] [${y0},${y1}] in ${w}x${d}x${ceiling}`);
    }
    decks.push({ x0: ax0, z0, x1: ax1, z1, y0, y1, walk });
  }

  function slab(x0, z0, x1, z1, y) {
    box(x0, z0, x1, z1, y - 0.5, y, true);
  }

  function flight(x, z, dir, y, run) {
    for (let i = 0; i < run * 2; i++) {
      const a = z + (dir * i) / 2, b = a + dir / 2;
      box(x, Math.min(a, b), x + 3, Math.max(a, b), y, y + (i + 1) / 4, true);
      decks.at(-1).riseDir = dir;
    }
    decks.at(-1).lastTread = true;
  }

  // Lower ceiling volume (non-walkable) from bottomY up to ceiling.
  function dropCeiling(x0, z0, x1, z1, bottomY) {
    if (bottomY >= ceiling - 0.05) return;
    box(x0, z0, x1, z1, bottomY, ceiling, false);
  }

  // Subtractive wall along X at [z, z + thick], carving rectangular openings [{ a, b, bot, top }].
  function wallX(z, x0, x1, y0, y1, thick = 1, openings = []) {
    const ops = openings
      .map((o) => ({ a: Math.max(x0, o.a), b: Math.min(x1, o.b), bot: Math.max(y0, o.bot ?? y0), top: Math.min(y1, o.top ?? y1) }))
      .filter((o) => o.b > o.a + 1e-6 && o.top > o.bot + 1e-6)
      .sort((p, q) => p.a - q.a);
    let cur = x0;
    for (const o of ops) {
      if (o.a > cur + 1e-6) box(cur, z, o.a, z + thick, y0, y1, false);
      if (o.bot > y0 + 1e-6) box(o.a, z, o.b, z + thick, y0, o.bot, false);
      if (o.top < y1 - 1e-6) box(o.a, z, o.b, z + thick, o.top, y1, false);
      cur = Math.max(cur, o.b);
    }
    if (x1 > cur + 1e-6) box(cur, z, x1, z + thick, y0, y1, false);
  }

  // Subtractive wall along Z at [x, x + thick], carving rectangular openings [{ a, b, bot, top }].
  function wallZ(x, z0, z1, y0, y1, thick = 1, openings = []) {
    const ops = openings
      .map((o) => ({ a: Math.max(z0, o.a), b: Math.min(z1, o.b), bot: Math.max(y0, o.bot ?? y0), top: Math.min(y1, o.top ?? y1) }))
      .filter((o) => o.b > o.a + 1e-6 && o.top > o.bot + 1e-6)
      .sort((p, q) => p.a - q.a);
    let cur = z0;
    for (const o of ops) {
      if (o.a > cur + 1e-6) box(x, cur, x + thick, o.a, y0, y1, false);
      if (o.bot > y0 + 1e-6) box(x, o.a, x + thick, o.b, y0, o.bot, false);
      if (o.top < y1 - 1e-6) box(x, o.a, x + thick, o.b, o.top, y1, false);
      cur = Math.max(cur, o.b);
    }
    if (z1 > cur + 1e-6) box(x, cur, x + thick, z1, y0, y1, false);
  }

  function fillGrid(x0, z0, x1, z1, ch, target) {
    const [ax0, ax1] = mxSpan(x0, x1);
    const ix0 = Math.max(1, Math.round(ax0)), ix1 = Math.min(end, Math.round(ax1));
    const iz0 = Math.max(1, Math.round(z0)), iz1 = Math.min(south, Math.round(z1));
    if (ix1 > ix0 && iz1 > iz0) g.rect(ix0, iz0, ix1 - ix0, iz1 - iz0, ch, target);
  }

  const pool = (x0, z0, x1, z1) => fillGrid(x0, z0, x1, z1, '0', g.floor);
  const dry = (x0, z0, x1, z1) => fillGrid(x0, z0, x1, z1, '1', g.floor);
  const solidCell = (x0, z0, x1, z1) => fillGrid(x0, z0, x1, z1, '#', g.plan);

  // Add skylight over half-open cell box [x0, x1) x [z0, z1), keeping 1-cell clearance from walls and other skylights.
  function addSky(x0, z0, x1, z1) {
    const [ax0, ax1] = mxSpan(x0, x1);
    const rx0 = Math.max(1, Math.round(ax0)), rx1 = Math.min(end - 1, Math.round(ax1) - 1);
    const rz0 = Math.max(1, Math.round(z0)), rz1 = Math.min(south - 1, Math.round(z1) - 1);
    if (rx0 > rx1 || rz0 > rz1) return false;
    for (let z = rz0; z <= rz1; z++) {
      for (let x = rx0; x <= rx1; x++) {
        if (g.plan[z][x] !== '.') return false;
      }
    }
    for (const s of skies) {
      if (rx0 - 1 <= s.x[1] && s.x[0] - 1 <= rx1 && rz0 - 1 <= s.z[1] && s.z[0] - 1 <= rz1) return false;
    }
    const obj = { type: 'surfaceOpening', surface: 'ceiling', x: [rx0, rx1], z: [rz0, rz1] };
    skies.push(obj);
    objects.push(obj);
    return true;
  }

  function view(name, x, y, z, look) {
    objects.push({ type: 'camera', name, pos: [mx(x), y + 1.6, z], look: [mx(look[0]), look[1], look[2]] });
  }

  function finish(meta) {
    if (!skies.length) addSky(2, 2, 4, 4);
    const midX = Math.max(1, Math.min(end - 1, Math.floor(mx(meta.mid))));
    return {
      decks,
      tier: meta.floors - 1,
      floors: meta.floors,
      openness: meta.openness,
      high: meta.high,
      upper: meta.upper,
      front: meta.front,
      mid: midX,
      source: {
        id: 'trial-weave-' + seed,
        format: 2,
        unit: 1,
        ceiling,
        waterLevel: 0.2,
        floorStep: 0.25,
        grids: { plan: g.rows(), floor: g.rows(g.floor) },
        objects,
      },
    };
  }

  return { box, slab, flight, dropCeiling, wallX, wallZ, pool, dry, solidCell, addSky, view, finish };
}

// ============================================================================
// Prototype 0: CLOSED (openness = 0)
// Multi-chamber interlocking sequence, low ceilings, offset doorways, baffles,
// narrow lightwells, and stacked multi-level overlap when floors > 1.
// ============================================================================
function buildClosed(seed, floors, pick, mirrorX) {
  const variant = pick(0, 2);
  const wL = pick(8, 10), wR = pick(8, 10);
  const d1 = pick(8, 10), d2 = pick(10, 12), d3 = pick(9, 10);
  const x0 = 1, xM = x0 + wL, xE = xM + 1 + wR, w = xE + 1;
  const z0 = 1, z1 = z0 + d1, z2 = z1 + 1 + d2, zE = z2 + 1 + d3, d = zE + 1;

  const high = floors >= 2 ? 3.25 : 0;
  const upper = floors === 3 ? 6.25 : 0;
  const ceiling = floors === 1 ? pick(5, 6) : floors === 2 ? pick(7, 8) : pick(10, 11);
  const b = createBuilder(seed, w, d, ceiling, mirrorX);

  const gTop = floors >= 2 ? high - 0.5 : ceiling;
  const doorH = 2.45;
  const s1z = z1 + 2.5; // Floor 1 -> Floor 2 stair start (dir +1, ends at z1 + 8.5, before z2 >= z1 + 11)
  const s2z = z2 - 1.5; // Floor 2 -> Floor 3 stair start (dir -1, ends at z2 - 7.5 >= z1 + 3.5)

  // Slight outer shell corner recess for silhouette variety (clear of stairs and cameras).
  if (variant === 0) b.solidCell(xE - 2, z0, xE, z0 + 2);
  else if (variant === 1) b.solidCell(x0, zE - 2, x0 + 2, zE);
  else b.solidCell(xE - 3, z0, xE, z0 + 2);

  // ---- Ground level: 6-chamber partitioned maze with offset doorways & baffles ----
  const bafZ = z0 + 4.5;
  if (seed <= 21) {
    const nwDoor = z1 - 3.5;
    const midDoor = variant === 1 ? z1 + 2 : z2 - 4;
    const swDoor = zE - 3.5;
    b.wallZ(xM, z0, z1, 0, gTop, 1, [{ a: nwDoor, b: nwDoor + 3, top: doorH }]);
    b.wallZ(xM, z1 + 1, z2, 0, gTop, 1, [
      { a: midDoor, b: midDoor + 3, top: doorH },
      { a: variant === 1 ? z2 - 4 : z1 + 2.5, b: (variant === 1 ? z2 - 4 : z1 + 2.5) + 2, bot: 1.25, top: 2.25 },
    ]);
    b.wallZ(xM, z2 + 1, zE, 0, gTop, 1, [{ a: swDoor, b: swDoor + 3, top: doorH }]);

    const neDoor = xM + 2;
    // Offset loop door behind the entry baffle so it never creates a straight entry sightline.
    const nwLoop = variant === 2 ? [{ a: xM - 3.5, b: xM - 0.5, top: doorH }] : [];
    b.wallX(z1, x0, xM + 1, 0, gTop, 1, nwLoop);
    b.wallX(z1, xM + 1, xE, 0, gTop, 1, [{ a: neDoor, b: neDoor + 3, top: doorH }]);

    const cwDoor = variant === 0 ? x0 + 2 : xM - 4;
    b.wallX(z2, x0, xM + 1, 0, gTop, 1, [{ a: cwDoor, b: cwDoor + 3, top: doorH }]);
    b.wallX(z2, xM + 1, xE, 0, gTop, 1, variant === 2 ? [] : [{ a: xM + 2, b: xM + 4.5, top: doorH }]);

    // Entry baffle in NW chamber so entrance sightline is enclosed and turns immediately.
    b.box(x0 + 3, bafZ, xM - 1, bafZ + 1, 0, gTop, false);
    // Secondary interior screen in CW or NE to break cross-views.
    if (variant !== 1) b.box(x0 + 3.5, z1 + 4, x0 + 4.5, z2 - 2.5, 0, gTop, false);
    else b.box(xM + 3.5, z0 + 3, xE - 2.5, z0 + 4, 0, gTop, false);

    // ---- Waterways (carved through chambers, keeping camera & stair approaches dry) ----
    b.pool(xM + 2, z0 + 3, xE - 2, z1);
    b.pool(xM + 2, z1, xM + 5, z2 - 1);
    b.pool(x0 + 2, z1 + 2, xM - 1, z2 - 1);
    b.pool(x0 + 2, z2 + 2, xM - 2, zE - 2);
    if (variant === 0) b.pool(x0 + 4, z0 + 2, xM - 1, z0 + 4);
    b.dry(x0, z0, x0 + 4, z1); // NW entry strip
    b.dry(xE - 4, z1, xE, zE); // East stair corridor & SE dry floor
    b.dry(x0, z2 + 1, x0 + 3, zE); // SW west bank
  } else if (variant === 0) {
    // Seed 22+ Archetype 0: Branching twin-loops (V=6, E=7, cycleRank=2, dry loops + inner pools).
    b.wallZ(xM, z0, z1, 0, gTop, 1, [{ a: z1 - 3.5, b: z1 - 0.5, top: doorH }]);
    b.wallZ(xM, z1 + 1, z2, 0, gTop, 1, [
      { a: z1 + 2.5, b: z1 + 5.5, top: doorH },
      { a: z2 - 4, b: z2 - 2, bot: 1.25, top: 2.25 },
    ]);
    b.wallZ(xM, z2 + 1, zE, 0, gTop, 1, [{ a: zE - 3.5, b: zE - 0.5, top: doorH }]);
    b.wallX(z1, x0, xM + 1, 0, gTop, 1, [{ a: xM - 3.5, b: xM - 0.5, top: doorH }]);
    b.wallX(z1, xM + 1, xE, 0, gTop, 1, [{ a: xM + 2, b: xM + 5, top: doorH }]);
    b.wallX(z2, x0, xM + 1, 0, gTop, 1, [{ a: x0 + 1.5, b: x0 + 4.5, top: doorH }]);
    b.wallX(z2, xM + 1, xE, 0, gTop, 1, [{ a: xM + 2, b: xM + 4.5, top: doorH }]);

    // Entry baffle + staggered screens preserving enclosed sightlines across forks.
    const bafTop = floors === 1 ? 2.85 : gTop;
    b.box(x0 + 3, bafZ, xM - 1, bafZ + 1, 0, floors === 1 ? 2.55 : gTop, false);
    b.box(x0 + 4, z1 + 5.5, x0 + 5, z2 - 2.5, 0, floors === 1 ? 3.1 : gTop, false);
    b.box(xM + 3.5, z0 + 3, xE - 2.5, z0 + 4, 0, bafTop, false);

    // Dry circuits on both west and east loops with inner ornamental pools (water under Floor 2 slabs).
    b.pool(xM + 2, z0 + 4, xE - 3, z1 - 1);
    b.pool(x0 + 3, z1 + 3, xM - 2, z2 - 2);
    b.pool(x0 + 3, z2 + 3, xM - 2, zE - 3);
    b.dry(x0, z0, x0 + 3, zE);
    b.dry(x0, z1 - 3, xE - 1, z1 + 3);
    b.dry(xM - 2, z1 + 1, xM + 5, z2 + 3);
    b.dry(xE - 4, z1, xE, zE);
    b.dry(x0, zE - 3, xE, zE);
  } else if (variant === 1) {
    // Seed 22+ Archetype 1: Forced serpentine switchback & dead-end foldback (V=6, E=5, cycleRank=0).
    // Path: NW -> CW (S-bend baffles) -> SW -> SE -> CE (Stair 1 for 2F/3F) -> NE dead-end sanctuary.
    b.wallZ(xM, z0, z1, 0, gTop, 1, [{ a: z0 + 2.5, b: z0 + 5.5, bot: 1.25, top: 2.25 }]);
    b.wallZ(xM, z1 + 1, z2, 0, gTop, 1, [{ a: z1 + 3.5, b: z1 + 6.5, bot: 1.25, top: 2.25 }]);
    b.wallZ(xM, z2 + 1, zE, 0, gTop, 1, [{ a: zE - 3.5, b: zE - 0.5, top: doorH }]);
    b.wallX(z1, x0, xM + 1, 0, gTop, 1, [{ a: xM - 3.5, b: xM - 0.5, top: doorH }]);
    b.wallX(z1, xM + 1, xE, 0, gTop, 1, [{ a: xM + 2, b: xM + 5, top: doorH }]);
    b.wallX(z2, x0, xM + 1, 0, gTop, 1, [{ a: x0 + 1.5, b: x0 + 4.5, top: doorH }]);
    b.wallX(z2, xM + 1, xE, 0, gTop, 1, [{ a: xM + 2, b: xM + 4.5, top: doorH }]);

    // Counter-baffles forcing hairpin turns inside NW, CW, SW, and NE.
    b.box(x0 + 3, bafZ, xM - 1, bafZ + 1, 0, floors === 1 ? 2.55 : gTop, false);
    b.box(x0 + 2.5, z1 + 3.5, xM, z1 + 4.5, 0, floors === 1 ? 3.1 : gTop, false);
    b.box(x0, z2 - 3.5, xM - 3, z2 - 2.5, 0, floors === 1 ? 3.1 : gTop, false);
    b.box(x0 + 2.5, z2 + 4, xM - 2, z2 + 5, 0, floors === 1 ? 2.6 : gTop, false);
    b.box(xM + 3.5, z0 + 4.5, xE - 1, z0 + 5.5, 0, floors === 1 ? 2.9 : gTop, false);

    // Dry serpentine walkway with recessed side pools under Floor 2 slabs.
    b.pool(x0 + 3, z1 + 5, xM - 3, z2 - 4);
    b.pool(x0 + 3, z2 + 5, xM - 2, zE - 4);
    b.pool(xM + 5, z0 + 6, xE - 1, z1 - 1);
    b.dry(x0, z0, xM, z1);
    b.dry(x0, z1 + 1, x0 + 3, z2);
    b.dry(xM - 3, z1 + 1, xM, z2);
    b.dry(x0, z1 + 1, xM, z1 + 4);
    b.dry(x0, z2 - 3, xM, z2);
    b.dry(x0, z2 + 1, xM, z2 + 5);
    b.dry(x0 + 2, zE - 4, xM, zE);
    b.dry(xM - 2, z2 + 1, xM, zE);
    b.dry(xM + 1, z1, xE, zE);
    b.dry(xM + 1, z0, xE, z0 + 5);
    b.dry(xM + 1, z0, xM + 5, z1);
  } else {
    // Seed 22+ Archetype 2: Winding forced wading around a 6-chamber perimeter ring (V=6, E=6, cycleRank=1).
    // CW|CE closed with wide water-gallery window; wall-to-wall flooded NE & CW force winding wading with zero dry bypass.
    b.wallZ(xM, z0, z1, 0, gTop, 1, [{ a: z1 - 3.5, b: z1 - 0.5, top: doorH }]);
    b.wallZ(xM, z1 + 1, z2, 0, gTop, 1, [{ a: z1 + 4, b: z1 + 7, bot: 1.25, top: 2.25 }]);
    b.wallZ(xM, z2 + 1, zE, 0, gTop, 1, [{ a: zE - 3.5, b: zE - 0.5, top: doorH }]);
    b.wallX(z1, x0, xM + 1, 0, gTop, 1, [{ a: xM - 3.5, b: xM - 0.5, top: doorH }]);
    b.wallX(z1, xM + 1, xE, 0, gTop, 1, [{ a: xM + 4.5, b: xM + 7.5, top: doorH }]);
    b.wallX(z2, x0, xM + 1, 0, gTop, 1, [{ a: x0 + 1.5, b: x0 + 4.5, top: doorH }]);
    b.wallX(z2, xM + 1, xE, 0, gTop, 1, [{ a: xM + 2, b: xM + 4.5, top: doorH }]);

    // Entry baffle + staggered wet baffles in NE (U-turn around baffle) and CW (S-curve through water).
    b.box(x0 + 3, bafZ, xM - 1, bafZ + 1, 0, floors === 1 ? 2.55 : gTop, false);
    b.box(xM + 3, z0 + 3, xM + 4, z1, 0, floors === 1 ? 2.9 : gTop, false);
    b.box(x0 + 2.5, z1 + 3.5, xM, z1 + 4.5, 0, floors === 1 ? 3.1 : gTop, false);
    b.box(x0, z2 - 3.5, xM - 2.5, z2 - 2.5, 0, floors === 1 ? 3.1 : gTop, false);

    // Wall-to-wall flooded NE, CW, SW, and west CE/SE; dry pads only for entry, SW island, SE pad, and Stair 1 strip.
    b.pool(xM + 1, z0, xE, z1 + 1);
    b.pool(x0, z1 + 1, xM, zE);
    b.pool(xM + 1, z1 + 1, xE - 3, zE);
    b.dry(x0, z0, xM, z1);
    b.dry(x0 + 2, z2 + 3, x0 + 5, z2 + 6); // Dry stepping island in flooded SW
    b.dry(xE - 4, zE - 4, xE, zE); // SE dry platform
    if (floors >= 2) b.dry(xE - 3, z1 + 1, xE, zE); // East stair corridor
  }

  if (floors === 1) {
    // Pure single-level: NO walkable decks. Varied low ceilings with carved lightwells.
    b.dropCeiling(x0, z0, xM, z1, 2.55);
    const neSkyX0 = seed >= 22 && variant === 2 ? xM + 4 : xM + 3;
    const neSkyX1 = neSkyX0 + 3;
    b.dropCeiling(xM + 1, z0, xE, z0 + 3, 2.9);
    b.dropCeiling(xM + 1, z0 + 6, xE, z1, 2.9);
    b.dropCeiling(xM + 1, z0 + 3, neSkyX0, z0 + 6, 2.9);
    b.dropCeiling(neSkyX1, z0 + 3, xE, z0 + 6, 2.9);
    b.addSky(neSkyX0, z0 + 3, neSkyX1, z0 + 6);

    b.dropCeiling(xM + 1, z1 + 1, xE, z2, 2.65);
    b.dropCeiling(x0, z1 + 1, xM, z1 + 4, 3.1);
    b.dropCeiling(x0, z2 - 3, xM, z2, 3.1);
    b.dropCeiling(x0, z1 + 4, x0 + 3, z2 - 3, 3.1);
    b.dropCeiling(x0 + 6, z1 + 4, xM, z2 - 3, 3.1);
    b.addSky(x0 + 3, z1 + 4, x0 + 6, z2 - 3);

    b.dropCeiling(x0, z2 + 1, xM, zE, 2.6);
    b.dropCeiling(xM + 1, z2 + 1, xE, z2 + 4, 3.0);
    b.dropCeiling(xM + 1, zE - 3, xE, zE, 3.0);
    b.addSky(xM + 3, z2 + 4, xM + 6, zE - 3);

    b.view('main', x0 + 1.5, 0.25, z0 + 1.5, [x0 + 1.5, 1.5, z1 - 1]);
    if (seed >= 22 && variant === 1) {
      b.view('deep', xE - 2, 0.25, zE - 2, [xM + 2, 1.5, z2 + 2]);
      b.view('back', xE - 2, 0.25, z0 + 2.5, [xM + 1.5, 1.5, z0 + 3.5]);
    } else if (seed >= 22 && variant === 2) {
      b.view('deep', x0 + 3.5, 0.25, z2 + 4.5, [xM - 0.5, 1.4, zE - 2]);
      b.view('back', xE - 2, 0.25, zE - 2, [xM + 2, 1.5, z2 + 2]);
    } else {
      b.view('deep', x0 + 1.2, 0.25, z1 + 2.5, [xM - 0.5, 1.3, z2 - 2]);
      b.view('back', xE - 2, 0.25, zE - 2, [xM + 2, 1.5, z2 + 2]);
    }
  } else {
    // Floor 1 -> Floor 2 stair in East corridor (CE -> SE landing).
    b.flight(xE - 3, s1z, 1, 0.25, 6);

    // Floor 2 slabs (y = high = 3.25)
    b.slab(xM + 1, s1z + 6, xE, zE, high);
    if (variant === 1) {
      b.slab(x0, z2, xM + 1, zE - 2, high);
      b.slab(x0 + 2, zE - 2, xM + 1, zE, high);
    } else {
      b.slab(x0, z2, xM + 1, zE, high);
    }
    b.slab(x0, z1, xM + 1, z2, high);
    b.slab(x0, z0, xM + 1, z1, high);
    b.slab(xM + 1, z0, xM + 5, z1 + 1, high);

    const mTop = floors === 3 ? upper - 0.5 : ceiling;
    b.wallZ(xM, z2 + 1, zE, high, mTop, 1, [{ a: z2 + 2.5, b: z2 + 5.5, top: high + 2.35 }]);
    const f2Door = x0 + 4;
    b.wallX(z2, x0, xM + 1, high, mTop, 1, [{ a: f2Door, b: Math.min(xM, f2Door + 3), top: high + 2.35 }]);
    const f2Overlook = seed >= 22
      ? [{ a: z1 + 3.5, b: z1 + 6.5, bot: high, top: high + 2.4 }]
      : [{ a: z1 + 2.5, b: z1 + 7.5, bot: high, top: high + 2.4 }];
    b.wallZ(xM, z1 + 1, z2, high, mTop, 1, f2Overlook);

    if (floors === 2) {
      const f2NorthDoors = seed >= 22 && variant === 0
        ? [{ a: x0 + 1, b: x0 + 3.5, top: high + 2.35 }, { a: xM - 3, b: xM - 0.5, top: high + 2.35 }]
        : [{ a: x0 + 1.5, b: x0 + 4.5, top: high + 2.35 }];
      b.wallX(z1, x0, xM + 1, high, mTop, 1, f2NorthDoors);
      b.dropCeiling(x0, z2 + 1, xM, zE, high + 2.6);
      b.dropCeiling(x0, z0, xM, z1, high + 2.75);
      b.addSky(xM + 2, z1 + 2, xE - 4, z1 + 7);
      b.addSky(xM + 6, z0 + 2, xE - 2, z1 - 1);

      b.view('main', x0 + 1.5, 0.25, z0 + 1.5, [x0 + 1.5, 1.5, z1 - 1]);
      if (seed >= 22 && variant === 1) {
        b.view('deep', xE - 2, 0.25, z0 + 2.5, [xM + 1.5, 1.5, z0 + 3.5]);
      } else if (seed >= 22 && variant === 2) {
        b.view('deep', x0 + 3.5, 0.25, z2 + 4.5, [xM - 0.5, 1.4, zE - 2]);
      } else {
        b.view('deep', x0 + 1.5, 0.25, z1 + 2.5, [xM + 3, 1.6, z1 + 5]);
      }
      b.view('back', xM - 0.8, high, z1 + 5, [xE - 2, 1.8, z1 + 5.5]);
    } else {
      // Floor 2 -> Floor 3 stair along west wall (x0..x0+3), rising -Z from s2z to f3LandZ.
      b.flight(x0, s2z, -1, high, 6);
      const f3LandZ = s2z - 6; // >= z1 + 3.5

      // Floor 3 interlocking enclosed chambers over Floor 2 CW & Ground CW waterway!
      b.slab(x0, z0, xM + 1, f3LandZ, upper);
      b.slab(x0 + 3.5, f3LandZ, xM + 1, z2, upper); // Triple-layer overlap >= (wL-3.5) x 6 m²
      b.slab(xM + 1, z1 + 3, xM + 4, z1 + 5, upper);
      b.slab(x0 + 3.5, z2, xM + 4, zE - 2, upper);

      // Partition north of stair 2 landing (keep 2.5 m clear around stair exit at f3LandZ)
      b.wallX(f3LandZ - 3.5, x0, xM + 1, upper, ceiling, 1, [{ a: x0 + 4, b: Math.min(xM, x0 + 7), top: upper + 2.35 }]);
      b.wallX(z2, x0 + 3.5, xM + 4, upper, ceiling, 1, [{ a: x0 + 4.5, b: x0 + 7.5, top: upper + 2.35 }]);
      const f3Overlook = seed >= 22
        ? [{ a: z1 + 5, b: z1 + 8, bot: upper, top: upper + 2.4 }]
        : [{ a: z1 + 5, b: z2 - 1.5, bot: upper, top: upper + 2.4 }];
      b.wallZ(xM, z1 + 5, z2, upper, ceiling, 1, f3Overlook);
      b.dropCeiling(x0, z0, xM + 1, f3LandZ - 3.5, upper + 2.6);
      b.dropCeiling(x0 + 3.5, z2 + 1, xM + 4, zE - 2, upper + 2.6);

      b.addSky(xM + 4, z1 + 2, xE - 3, z1 + 7);
      b.addSky(xM + 6, z0 + 2, xE - 2, z1 - 1);

      b.view('main', x0 + 1.5, 0.25, z0 + 1.5, [x0 + 1.5, 1.5, z1 - 1]);
      b.view('deep', xM - 0.8, high, z1 + 5, [xE - 2, 1.8, z1 + 5.5]);
      b.view('back', xM - 0.8, upper, z1 + 6.5, [xE - 2, 2.8, z1 + 5.5]);
    }
  }

  return b.finish({ floors, openness: 0, high, upper, front: z1, mid: xM - 2 });
}

// ============================================================================
// Prototype 1: MIXED (openness = 1) — Compression & Release
// Low, narrow enclosed entry vestibule -> sudden high bright main water hall
// -> compressed rear/side passage -> secondary bright court or cantilevered overlook.
// ============================================================================
function buildMixed(seed, floors, pick, mirrorX) {
  const variant = pick(0, 2);
  const w = pick(22, 26);
  const dEntry = pick(7, 8);
  const dHall = pick(15, 18);
  const dRear = floors >= 2 ? pick(12, 13) : pick(10, 12);
  const x0 = 1, xE = w - 1;
  const z0 = 1, z1 = z0 + dEntry, z2 = z1 + dHall, zE = z2 + dRear, d = zE + 1;

  const high = floors >= 2 ? (floors === 2 && pick(0, 1) ? 3.75 : 3.25) : 0;
  const steps1 = high === 3.75 ? 7 : 6;
  const upper = floors === 3 ? 6.25 : 0;
  const ceiling = floors === 1 ? pick(8, 10) : floors === 2 ? Math.ceil(high + pick(5, 6)) : pick(11, 12);
  const b = createBuilder(seed, w, d, ceiling, mirrorX);

  const lowH = floors >= 2 ? high - 0.5 : 2.55;
  const entryX = variant === 0 ? 5 : variant === 1 ? 6 : Math.floor(w / 2) - 2;
  const entryW = 3.0;

  // ---- Front compression zone (z0..z1): low, narrow vestibule ----
  const frontTop = floors >= 2 ? high - 0.5 : ceiling;
  if (variant === 1) {
    // L-turn compressed vestibule: enter at west, walk +X behind baffle, turn +Z into bright hall!
    b.box(x0, z0 + 4, entryX, z1, 0, frontTop, false);
    b.box(entryX + entryW, z0, xE, z1, 0, frontTop, false);
    if (floors === 1) b.dropCeiling(x0, z0, xE, z1, lowH);
    b.wallX(z1 - 1, entryX, entryX + entryW, 0, frontTop, 1, [{ a: entryX, b: entryX + entryW, top: 2.45 }]);
  } else {
    // Straight narrow vestibule flanked by solid masses
    b.box(x0, z0, entryX, z1, 0, frontTop, false);
    b.box(entryX + entryW, z0, xE, z1, 0, frontTop, false);
    if (floors === 1) b.dropCeiling(entryX, z0, entryX + entryW, z1, lowH);
    b.wallX(z1 - 1, entryX, entryX + entryW, 0, frontTop, 1, [{ a: entryX, b: entryX + entryW, top: 2.45 }]);
  }

  // ---- Central HIGH BRIGHT WATER HALL (z1..z2): sudden spatial release! ----
  const bankW = floors >= 2 ? 4 : 3;
  b.pool(x0 + bankW, z1 + 2, xE - bankW, z2 - 2);
  if (variant === 0) {
    b.dry(x0 + bankW, z1 + Math.floor(dHall / 2) - 1, x0 + bankW + 5, z1 + Math.floor(dHall / 2) + 2);
  } else if (variant === 2) {
    b.pool(x0 + bankW, z1 + 3, xE - 2, z2 - 3);
  }
  b.dry(x0, z0, xE, z1 + 2);
  b.dry(xE - 4, z2 - 3, xE, zE);

  // ---- Rear secondary compression & release (z2..zE) ----
  const rearSplit = Math.floor((x0 + xE) / 2);
  const rearTop = floors >= 2 ? high - 0.5 : ceiling;
  b.wallX(z2, x0, xE, 0, rearTop, 1, [
    { a: x0 + 1.5, b: x0 + 4.5, top: 2.45 },
    { a: xE - 4, b: xE - 0.5, top: 2.45 },
  ]);

  if (floors === 1) {
    // Central dry pier/island stepping into the bright hall so the explorer experiences full release.
    const hallMidX = Math.floor((x0 + xE) / 2);
    const hallMidZ = Math.floor((z1 + z2) / 2);
    b.dry(hallMidX - 1, hallMidZ - 1, hallMidX + 2, hallMidZ + 2);
    b.dropCeiling(x0, z2 + 1, rearSplit, zE, 2.55);
    b.wallZ(rearSplit, z2 + 1, zE, 0, ceiling, 1, [{ a: zE - 4.5, b: zE - 1.5, top: 2.45 }]);
    b.pool(rearSplit + 2, z2 + 3, xE - 2, zE - 2);
    b.addSky(x0 + 3, z1 + 2, xE - 3, z2 - 2);
    b.addSky(rearSplit + 2, z2 + 3, xE - 2, zE - 2);

    if (variant === 1) b.view('main', x0 + 1.5, 0.25, z0 + 2, [entryX + 1.5, 1.5, z0 + 2]);
    else b.view('main', entryX + entryW / 2, 0.25, z0 + 2, [entryX + entryW / 2, 2.2, z1 + 8]);
    b.view('deep', hallMidX + 0.5, 0.25, hallMidZ + 0.5, [xE - 3, 2.6, z2 - 2]);
    b.view('back', xE - 2, 0.25, zE - 1.5, [rearSplit + 3, 1.8, z2 + 3]);
  } else {
    // Stair 1 on east side: clear approach [z2+1, z2+2.5] -> rises +Z to z2 + 2.5 + steps1 <= z2 + 9.5, landing to zE >= z2 + 12.
    const st1z = z2 + 2.5;
    b.dry(xE - 4, z2 - 1, xE, zE);
    b.flight(xE - 3, st1z, 1, 0.25, steps1);

    // Floor 2 slabs (y = high)
    b.slab(x0, st1z + steps1, xE, zE, high); // Rear landing + compressed gallery
    b.slab(x0, z2, xE - 4, st1z + steps1, high); // Rear west gallery (clear of stair 1 at xE-3..xE)
    b.slab(x0, z1, x0 + 4.5, z2, high); // West cantilevered promenade over ground water!
    b.slab(x0, z0, xE, z1, high); // Front volume directly above compressed entry vestibule!
    b.slab(x0 + 5, z1, xE - 3, z1 + 2.5, high); // Overlook balcony into bright hall

    // Water runs under west promenade and rear gallery
    b.pool(x0 + 1, z1 + 3, x0 + 4, z2 - 3);
    b.pool(x0 + 2, z2 + 2, xE - 5, zE - 2);

    const mTop = floors === 3 ? upper - 0.5 : ceiling;
    b.wallX(z2, x0 + 4.5, xE - 4, high, mTop, 1, [
      { a: x0 + 6, b: x0 + 10, bot: high + 0.9, top: high + 2.4 },
      { a: xE - 9, b: xE - 5.5, bot: high + 0.9, top: high + 2.4 },
    ]);

    if (floors === 2) {
      b.dropCeiling(x0, z2 + 1, xE - 4, zE, high + 2.75);
      b.wallX(z1 - 1, x0 + 4.5, xE, high, ceiling, 1, [{ a: x0 + 7, b: x0 + 11, top: high + 2.5 }]);
      b.addSky(x0 + 5, z1 + 3, xE - 2, z2 - 2);

      if (variant === 1) b.view('main', x0 + 1.5, 0.25, z0 + 2, [entryX + 1.5, 1.5, z0 + 2]);
      else b.view('main', entryX + entryW / 2, 0.25, z0 + 2, [entryX + entryW / 2, 2.2, z1 + 8]);
      b.dry(xE - 2, z1, xE, z2);
      b.view('deep', xE - 1.5, 0.25, z1 + 5, [x0 + 4, 2.5, z2 - 3]);
      b.view('back', x0 + 9, high, z1 + 1.4, [xE - 5, 1.4, z2 - 3]);
    } else {
      // Floor 2 -> Floor 3 stair along west edge (x0..x0+3) rising -Z from z1 + 6.5 to z1 + 0.5
      const st2z = z1 + 6.5;
      b.flight(x0, st2z, -1, high, 6);
      // Floor 3 front volume (triple overlap over Floor 2 front + Ground vestibule!)
      b.slab(x0, z0, xE - 3, z1 + 0.5, upper);
      // Dramatic cantilevered sky-deck over the 3-story hall
      b.slab(x0 + 5, z1 + 0.5, xE - 4, z1 + 3.5, upper);
      b.wallX(z1 - 1, x0 + 4, xE - 3, upper, ceiling, 1, [{ a: x0 + 7, b: x0 + 10.5, top: upper + 2.4 }]);
      b.dropCeiling(x0 + 4, z0, xE - 3, z1 - 1, upper + 2.65);

      b.addSky(x0 + 5, z1 + 4, xE - 2, z2 - 2);

      if (variant === 1) b.view('main', x0 + 1.5, 0.25, z0 + 2, [entryX + 1.5, 1.5, z0 + 2]);
      else b.view('main', entryX + entryW / 2, 0.25, z0 + 2, [entryX + entryW / 2, 2.2, z1 + 8]);
      b.view('deep', x0 + 2.2, high, z2 - 2, [xE - 4, 2.0, z1 + 3]);
      b.view('back', x0 + 8.5, upper, z1 + 2.2, [xE - 5, 1.5, z2 - 3]);
    }
  }

  return b.finish({ floors, openness: 1, high, upper, front: z1, mid: Math.round(entryX + 1) });
}

// ============================================================================
// Prototype 2: OPEN (openness = 2)
// Long uninterrupted sightlines, high bright ceilings, wide expanses of water,
// varied spatial archetypes avoiding repetitive bank-to-bank bridge layouts.
// ============================================================================
function buildOpen(seed, floors, pick, mirrorX) {
  const variant = pick(0, 2);
  const w = pick(22, 27);
  const d = pick(29, 35);
  const x0 = 1, xE = w - 1, z0 = 1, zE = d - 1;

  const high = floors >= 2 ? (floors === 2 && pick(0, 1) ? 3.75 : 3.25) : 0;
  const steps1 = high === 3.75 ? 7 : 6;
  const upper = floors === 3 ? 6.25 : 0;
  const ceiling = floors === 1 ? pick(8, 10) : floors === 2 ? Math.ceil(high + pick(5, 7)) : pick(11, 13);
  const b = createBuilder(seed, w, d, ceiling, mirrorX);

  const midX = Math.floor(w / 2);
  const midZ = Math.floor(d / 2);

  // ---- Base expansive water basin with archetype variation ----
  b.pool(x0 + 3, z0 + 3, xE - 3, zE - 3);

  if (variant === 0) {
    // Asymmetric dog-leg causeway & wide open basin
    b.dry(x0 + 3, z0 + 3, x0 + 6, midZ);
    b.dry(x0 + 3, midZ - 2, midX + 2, midZ + 1);
    b.pool(x0 + 6, z0 + 2, xE - 2, zE - 4);
    if (floors === 1) {
      b.box(midX + 4, midZ - 1, midX + 5.5, midZ + 0.5, 0, ceiling, false);
      b.box(xE - 5, z0 + 7, xE - 3.5, z0 + 8.5, 0, ceiling, false);
    }
  } else if (variant === 1) {
    // Stepped twin open halls linked by wide tall portal piers
    b.pool(x0 + 2, z0 + 4, xE - 3, midZ - 1);
    b.pool(x0 + 4, midZ + 2, xE - 2, zE - 4);
    b.pool(x0 + 6, midZ - 1, xE - 6, midZ + 2);
    if (floors === 1) {
      b.box(x0 + 3.5, midZ, x0 + 5, midZ + 1.5, 0, ceiling, false);
      b.box(xE - 5, midZ, xE - 3.5, midZ + 1.5, 0, ceiling, false);
    }
  } else {
    // Peristyle giant basin with open central floating deck & wide diagonal sightline
    b.pool(x0 + 3, z0 + 3, xE - 3, zE - 3);
    b.dry(midX - 2, midZ - 3, midX + 3, midZ + 3);
    b.dry(x0 + 3, midZ - 1, midX - 2, midZ + 1);
    if (floors === 1) b.box(midX + 4, z0 + 6, midX + 5.5, z0 + 7.5, 0, ceiling, false);
  }

  // Keep perimeter banks dry for smooth navigation and stair approaches
  b.dry(x0, z0, xE, z0 + 3);
  b.dry(x0, zE - 3, xE, zE);
  b.dry(x0, z0, x0 + 3, zE);
  b.dry(xE - 3, z0, xE, zE);

  if (floors === 1) {
    // Pure single-level open architecture: NO walkable decks!
    b.addSky(x0 + 2, z0 + 2, xE - 2, midZ - 1);
    b.addSky(x0 + 2, midZ + 1, xE - 2, zE - 2);

    b.view('main', x0 + 2, 0.25, z0 + 1.5, [xE - 3, 2.2, zE - 4]);
    b.view('deep', variant === 2 ? midX : xE - 2, 0.25, midZ, [x0 + 3, 2.0, z0 + 3]);
    b.view('back', xE - 2, 0.25, zE - 1.5, [x0 + 3, 2.2, z0 + 3]);
  } else if (floors === 2) {
    // Open 2-level layouts: L-promenade, cantilevered peninsula, or stepped diagonal terrace
    const st1z = z0 + 4;
    b.dry(x0, st1z - 2, x0 + 4, st1z + steps1 + 2);
    b.flight(x0, st1z, 1, 0.25, steps1);

    const landZ = st1z + steps1;
    b.slab(x0, landZ, x0 + 5, zE - 3, high);
    if (variant === 0) {
      b.slab(x0, zE - 6, xE - 4, zE - 2, high);
      b.slab(x0 + 5, midZ - 2, midX + 3, midZ + 3, high);
    } else if (variant === 1) {
      const eastLand = zE - 9;
      b.slab(x0 + 5, midZ - 2, xE - 4, midZ + 3, high);
      b.slab(xE - 4, midZ - 2, xE, eastLand, high);
      b.flight(xE - 3, eastLand + steps1, -1, 0.25, steps1);
    } else {
      b.slab(x0 + 5, landZ + 1, midX + 2, landZ + 6, high);
      b.slab(midX - 2, landZ + 6, xE - 5, zE - 5, high);
    }

    b.pool(x0 + 3, landZ + 1, xE - 4, zE - 4);
    b.dry(x0, z0, x0 + 3, st1z + 1);
    if (variant === 1) b.dry(xE - 4, zE - 9 + steps1 - 1, xE, zE);

    b.addSky(x0 + 3, z0 + 2, xE - 3, midZ - 2);
    b.addSky(x0 + 3, midZ + 1, xE - 3, zE - 3);

    b.view('main', xE - 2, 0.25, z0 + 1.5, [x0 + 5, 2.8, zE - 5]);
    b.view('deep', x0 + 2.5, high, landZ + 3, [xE - 4, 1.8, midZ + 3]);
    const backPos = variant === 0 ? [midX, zE - 4] : variant === 1 ? [x0 + 6, midZ + 1] : [midX + 1, landZ + 7.5];
    b.view('back', backPos[0], high, backPos[1], [xE - 3, 1.6, z0 + 4]);
  } else {
    // Open 3-level layouts: orthogonal interlocking open sky-walks & cantilevers
    const st1z = z0 + 4;
    b.dry(x0, st1z - 2, x0 + 4, st1z + 8);
    b.flight(x0, st1z, 1, 0.25, 6);

    const f2Start = st1z + 6;
    b.slab(x0, f2Start, x0 + 5, zE - 3, high);
    b.slab(x0 + 5, midZ - 2, xE - 5, midZ + 3, high);
    b.slab(x0, zE - 7, xE - 3, zE - 3, high);

    const st2z = zE - 7;
    b.slab(xE - 4, st2z, xE, zE - 3, high);
    b.flight(xE - 3, st2z, -1, high, 6);

    const f3Land = st2z - 6;
    b.slab(xE - 4, z0 + 5, xE, f3Land, upper);
    // Triple-layer overlap over Floor 2 mid-basin terrace & Ground open water!
    b.slab(x0 + 5, midZ - 2, xE - 4, midZ + 2, upper);
    if (variant === 0) {
      b.slab(midX - 2, z0 + 5, midX + 3, midZ - 2, upper);
    } else if (variant === 1) {
      b.slab(x0 + 5, z0 + 5, midX + 1, midZ - 2, upper);
    } else {
      b.slab(midX - 1, z0 + 5, xE - 4, z0 + 9, upper);
      b.slab(midX - 1, z0 + 9, midX + 3, midZ - 2, upper);
    }

    b.pool(x0 + 4, z0 + 4, xE - 4, zE - 4);
    b.dry(x0, z0, x0 + 4, st1z + 1);

    b.addSky(x0 + 3, z0 + 2, xE - 3, midZ - 2);
    b.addSky(x0 + 3, midZ + 1, xE - 3, zE - 3);

    b.view('main', xE - 2, 0.25, z0 + 1.5, [x0 + 6, 3.2, zE - 6]);
    b.view('deep', midX, high, midZ + 1, [x0 + 4, 2.2, z0 + 5]);
    b.view('back', variant === 1 ? x0 + 7 : midX + 1, upper, z0 + 7, [x0 + 4, 2.0, zE - 5]);
  }

  return b.finish({ floors, openness: 2, high, upper, front: z0 + 4, mid: midX });
}

export function weaveV2(seed) {
  if (!Number.isSafeInteger(seed) || seed < 13) throw new RangeError('Invalid weave v2 seed: ' + seed);
  const random = rng('weave-v2', seed);
  const pick = (min, max) => min + Math.floor(random() * (max - min + 1));

  let openness, floors;
  if (seed <= 21) {
    const idx = seed - 13;
    floors = 1 + Math.floor(idx / 3); // 13-15: 1, 16-18: 2, 19-21: 3
    openness = idx % 3; // 0: closed, 1: mixed, 2: open
  } else {
    openness = pick(0, 2);
    floors = pick(1, 3);
  }
  const mirrorX = seed <= 21 ? (seed % 2 === 0 ? 1 : 0) : pick(0, 1);

  if (openness === 0) return buildClosed(seed, floors, pick, mirrorX);
  if (openness === 1) return buildMixed(seed, floors, pick, mirrorX);
  return buildOpen(seed, floors, pick, mirrorX);
}
