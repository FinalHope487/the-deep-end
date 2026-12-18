// 3D horizontal sightline measurement against real room solids (makeSolid).
// Pure: no DOM, no three.js.

const RAY_STEP = 0.25;
const RAY_COUNT = 24;

function rayDist(solid, w, d, x, y, z, dx, dz, maxDist) {
  for (let dist = RAY_STEP; dist <= maxDist; dist += RAY_STEP) {
    const px = x + dx * dist, pz = z + dz * dist;
    if (px <= 0 || pz <= 0 || px >= w || pz >= d || solid(px, y, pz)) return dist - RAY_STEP;
  }
  return maxDist;
}

// Measure 360-degree horizontal sightlines at eye height y, plus forward cone if look is given.
export function sightAt(solid, w, d, x, y, z, look = null) {
  const maxDist = Math.hypot(w, d);
  const rays = [];
  for (let i = 0; i < RAY_COUNT; i++) {
    const a = (i * 2 * Math.PI) / RAY_COUNT;
    rays.push(rayDist(solid, w, d, x, y, z, Math.cos(a), Math.sin(a), maxDist));
  }
  rays.sort((a, b) => a - b);
  const mean = rays.reduce((s, v) => s + v, 0) / rays.length;
  const median = rays[Math.floor(rays.length / 2)];
  const p75 = rays[Math.floor(rays.length * 0.75)];
  const max = rays[rays.length - 1];
  let forward = mean;
  if (look) {
    const lx = look[0] - x, lz = look[2] - z;
    const base = Math.atan2(lz, lx);
    const offsets = [-30, -15, 0, 15, 30];
    let sum = 0;
    for (const deg of offsets) {
      const a = base + (deg * Math.PI) / 180;
      sum += rayDist(solid, w, d, x, y, z, Math.cos(a), Math.sin(a), maxDist);
    }
    forward = sum / offsets.length;
  }
  return { forward, mean, median, p75, max };
}

// Measure entry sightline and along-route sightline variation across shortest walkable paths
// from main camera to deep and back cameras using the prebuilt 0.5 m walk graph.
export function measureSightlines(room, solid, points, width, eyeHeight, targets) {
  const w = room.w * room.unit, d = room.d * room.unit;
  const mainCam = room.cameras.main;
  const entry = sightAt(solid, w, d, mainCam.pos[0], mainCam.pos[1], mainCam.pos[2], mainCam.look);

  // Reconstruct shortest walkable paths from targets[0] (main) to each other camera via BFS parents.
  const parent = new Map();
  const q = [targets[0]];
  parent.set(targets[0], null);
  for (let i = 0; i < q.length; i++) {
    const p = q[i];
    for (const delta of [-1, 1, width, -width]) {
      for (const next of points.get(p.key + delta) ?? []) {
        if (parent.has(next) || Math.abs(next.y - p.y) > 0.35) continue;
        parent.set(next, p);
        q.push(next);
      }
    }
  }

  const routeNodes = [];
  const seenKey = new Set();
  for (let t = 1; t < targets.length; t++) {
    const chain = [];
    for (let cur = targets[t]; cur; cur = parent.get(cur)) chain.push(cur);
    chain.reverse();
    // Sample every 2 steps (1 m) along the route, always keeping start and end.
    for (let i = 0; i < chain.length; i++) {
      if (i !== 0 && i !== chain.length - 1 && i % 2 !== 0) continue;
      const n = chain[i];
      const id = `${n.key}:${n.y}`;
      if (seenKey.has(id)) continue;
      seenKey.add(id);
      routeNodes.push(n);
    }
  }

  const means = [], maxes = [], p75s = [];
  for (const n of routeNodes) {
    const x = (n.key % width) / 2 + 0.25;
    const z = Math.floor(n.key / width) / 2 + 0.25;
    const s = sightAt(solid, w, d, x, n.y + eyeHeight, z);
    means.push(s.mean);
    maxes.push(s.max);
    p75s.push(s.p75);
  }
  const routeMean = means.reduce((a, b) => a + b, 0) / Math.max(1, means.length);
  const routeMin = Math.min(...means);
  const routeMax = Math.max(...means);
  const routeMaxRayMin = Math.min(...maxes);
  const routeMaxRayMax = Math.max(...maxes);
  const routeP75Min = Math.min(...p75s);
  const routeP75Max = Math.max(...p75s);

  return {
    entryFwd: +entry.forward.toFixed(2),
    entryMean: +entry.mean.toFixed(2),
    entryMax: +entry.max.toFixed(2),
    routeMean: +routeMean.toFixed(2),
    routeMin: +routeMin.toFixed(2),
    routeMax: +routeMax.toFixed(2),
    routeSpan: +(routeMax - routeMin).toFixed(2),
    routeRatio: +(routeMax / Math.max(0.5, routeMin)).toFixed(2),
    routeMaxSpan: +(routeMaxRayMax - routeMaxRayMin).toFixed(2),
    routeP75Span: +(routeP75Max - routeP75Min).toFixed(2),
    samples: routeNodes.length,
  };
}
