// K5: soft indirect light. CPU gather at load time, one value per vertex:
//   sky seen through openings + one bounce off sunlit surfaces (cosine-weighted rays marched through the room grid).
// Inputs are the declared sources (through the grid) and the light preset. No per-surface or per-room key.
// bounceFalloff > 0 (item 2, method 1) switches to buildLocalIndirect below: a hit reads the light of the surface it hits, not the room mean.
import { createSurfaceTracer } from './surface-trace.js';
import { lampIrradiance } from './lamp-math.js';
import { ceilingOpenAt } from '../round-hole.js';
const RAYS = 40;
const PASSES = 3; // pass k adds the mean light of pass k-1 to every hit surface: a cheap stand-in for further bounces
const MAX_DIST = 14;
const STEP = 0.3;


// A segment from `from` to `to` ([x,y,z] each) that crosses the ceiling plane (y = H, going up) or the floor plane (y = 0, going down) of a room, judged at the point where it
// really crosses: "sky" through a ceiling opening, "void" through a floor opening, "solid" through the closed surface, null when it crosses neither.
export function verticalBoundaryCrossing(room, from, to) {
  const H = room.ceiling, u = room.unit;
  let by;
  if (from[1] <= H && to[1] > H) by = H; else if (from[1] >= 0 && to[1] < 0) by = 0; else return null;
  const t = (by - from[1]) / (to[1] - from[1]);
  const cx = Math.floor((from[0] + t * (to[0] - from[0])) / u), cz = Math.floor((from[2] + t * (to[2] - from[2])) / u);
  if (cx < 0 || cz < 0 || cx >= room.w || cz >= room.d) return 'solid';
  const k = cz * room.w + cx;
  if (by === H) return room.ceilingOpeningCells.has(k) || ceilingOpenAt(room, from[0] + t * (to[0] - from[0]), from[2] + t * (to[2] - from[2])) ? 'sky' : 'solid'; // K1: a round opening's edge cell is judged at the exact point
  const hole = room.floorOpeningCells.get(k);
  return !hole ? 'solid' : hole.bottomY === undefined ? 'void' : hole.bottomY < 0 ? null : 'solid'; // item 19: a shaft goes on below the floor plane
}

export function computeIndirect(room, solid, surf, light, mat) {
  if (light.bounceFalloff > 0) return buildLocalIndirect(room, solid, surf, light, mat).indirect;
  const { pos, nor } = surf;
  const n = pos.length / 3;
  const out = new Float32Array(n * 3);
  const W = room.w * room.unit, D = room.d * room.unit, H = room.ceiling;
  const sunSrc = room.sources.find((s) => s.type === 'sun');
  let L = null;
  if (sunSrc) { const l = Math.hypot(...sunSrc.dir); L = sunSrc.dir.map((v) => -v / l); } // towards the sun
  const sunE = light.sunColor.map((c) => c * light.sunStrength);
  const skyTop = light.skyTop, skyHor = light.skyHorizon, skyK = light.skyStrength;
    const albedo = (nm) => (nm[1] > 0.5 ? mat.floor : nm[1] < -0.5 ? mat.ceiling : mat.wall);

  // fixed cosine-weighted hemisphere samples in local frame (z = normal)
  const samples = [];
  for (let i = 0; i < RAYS; i++) {
    const u1 = (i + 0.5) / RAYS, u2 = ((i * 0.618034) % 1);
    const r = Math.sqrt(u1), ph = 2 * Math.PI * u2;
    samples.push([r * Math.cos(ph), r * Math.sin(ph), Math.sqrt(1 - u1)]);
  }

  const outside = (x, z) => x < 0 || z < 0 || x > W || z > D;
  const hasOpen = room.ceilingOpeningCells.size > 0 || room.floorOpeningCells.size > 0; // item 17: only these rooms look at the ceiling and floor planes
  function sunVisible(x, y, z) {
    let ax = x, ay = y, az = z;
    for (let t = 0.1; t < 40; t += 0.35) {
      const px = x + L[0] * t, py = y + L[1] * t, pz = z + L[2] * t;
      if (hasOpen) {
        const cr = verticalBoundaryCrossing(room, [ax, ay, az], [px, py, pz]);
        ax = px; ay = py; az = pz;
        if (cr === 'sky') return true;
        if (cr === 'void' || cr === 'solid') return false;
      }
      if (solid(px, py, pz)) return false;
      if (outside(px, pz) && py > 0 && py < H) return true;
    }
    return true;
  }

  const r = [0, 0, 0];
  let amb = [0, 0, 0];
  for (let pass = 0; pass < PASSES; pass++) {
  const sum = [0, 0, 0];
  for (let v = 0; v < n; v++) {
    const nx = nor[v * 3], ny = nor[v * 3 + 1], nz = nor[v * 3 + 2];
    const px = pos[v * 3] + nx * 0.03, py = pos[v * 3 + 1] + ny * 0.03, pz = pos[v * 3 + 2] + nz * 0.03;
    // tangent frame
    let tx, ty, tz;
    if (Math.abs(ny) > 0.9) { tx = 1; ty = 0; tz = 0; } else { tx = 0; ty = 1; tz = 0; }
    let bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
    let bl = Math.hypot(bx, by, bz); bx /= bl; by /= bl; bz /= bl;
    tx = by * nz - bz * ny; ty = bz * nx - bx * nz; tz = bx * ny - by * nx;
    const cr = 1, sr = 0;
    r[0] = r[1] = r[2] = 0;
    for (let s = 0; s < RAYS; s++) {
      const [sa0, sb0, sc] = samples[s];
      const sa = sa0 * cr - sb0 * sr, sb = sa0 * sr + sb0 * cr;
      const dx = tx * sa + bx * sb + nx * sc, dy = ty * sa + by * sb + ny * sc, dz = tz * sa + bz * sb + nz * sc;
      let ax = px, ay = py, az = pz; // the previous sample of this ray (its origin for the first step)
      for (let t = 0.1; t < MAX_DIST; t += STEP) {
        const qx = px + dx * t, qy = py + dy * t, qz = pz + dz * t;
        let forcedHn = null, cr = null;
        if (hasOpen) { cr = verticalBoundaryCrossing(room, [ax, ay, az], [qx, qy, qz]); ax = qx; ay = qy; az = qz; if (cr === 'void') break; if (cr === 'solid') forcedHn = [0, dy > 0 ? -1 : 1, 0]; }
        if (cr === 'sky' || (!forcedHn && outside(qx, qz) && qy > 0 && qy < H)) { // escaped through an opening: sky
          const k = Math.max(0, Math.min(1, dy)) ;
          r[0] += (skyHor[0] + (skyTop[0] - skyHor[0]) * k) * skyK;
          r[1] += (skyHor[1] + (skyTop[1] - skyHor[1]) * k) * skyK;
          r[2] += (skyHor[2] + (skyTop[2] - skyHor[2]) * k) * skyK;
          break;
        }
        if (!forcedHn && !solid(qx, qy, qz)) continue;
        {
          // entry axis -> hit normal
          const bx2 = qx - dx * STEP, by2 = qy - dy * STEP, bz2 = qz - dz * STEP;
          let hn = forcedHn;
          if (hn) { /* a crossing of the closed ceiling or floor plane: the normal looks into the room */ }
          else if (!solid(bx2, qy, qz)) hn = [-Math.sign(dx), 0, 0];
          else if (!solid(qx, qy, bz2)) hn = [0, 0, -Math.sign(dz)];
          else hn = [0, -Math.sign(dy), 0];
          const a0 = albedo(hn);
          r[0] += a0[0] * amb[0]; r[1] += a0[1] * amb[1]; r[2] += a0[2] * amb[2];
          const cl = L ? hn[0] * L[0] + hn[1] * L[1] + hn[2] * L[2] : 0;
          if (cl > 0 && sunVisible(qx + hn[0] * 0.08, qy + hn[1] * 0.08, qz + hn[2] * 0.08)) {
            const a = a0, k = cl / Math.PI;
            r[0] += a[0] * sunE[0] * k; r[1] += a[1] * sunE[1] * k; r[2] += a[2] * sunE[2] * k;
          }
        }
        break;
      }
    }
    const f = 1 / RAYS, af = light.ambientFloor;
    out[v * 3] = r[0] * f + af; out[v * 3 + 1] = r[1] * f + af; out[v * 3 + 2] = r[2] * f + af;
    sum[0] += out[v * 3]; sum[1] += out[v * 3 + 1]; sum[2] += out[v * 3 + 2];
  }
  amb = sum.map((x) => (x / n) * light.bounceGain);
  }
  return out;
}

// ---- local bounce (bounceFalloff > 0) ----
// Every receiver gathers `rays` (localRayCount) cosine rays against the real mesh (surface-trace.js). A ray that leaves the room box through a declared opening (or a
// ceiling opening) within MAX_DIST adds sky; a ray that hits the front of a triangle adds, attenuated by 2^(-t / bounceFalloff), the hit's albedo times
// (direct sun at the hit + bounceGain x the hit's light of the previous pass, interpolated from its three vertices). A back face blocks and adds nothing;
// no hit and no opening adds nothing. ambientFloor is added once to the output and takes no part in the passes.
// Returns { indirect: RGB per surface vertex, sampleWater(plan): RGBA per water vertex (local light, sun visibility 0/1) }.
// where a ray from o along d leaves the room box ({ t, sky }), sky = through a declared opening (to exclusive) or a ceiling opening
// an origin outside the box is no sky; a ray leaving through an edge or corner (several faces at once) is sky only if every face lets it through
export function makeRoomExit(room) {
  const u = room.unit, W = room.w * u, D = room.d * u, H = room.ceiling, openings = room.sources.filter((s) => s.type === 'opening');
  const low = Math.min(0, ...[...(room.floorOpeningCells?.values() ?? [])].map((o) => o.bottomY ?? 0)); // item 19: shafts reach below the floor plane
  // a light well over a skylight (ceiling hole with depth) reaches above the ceiling: the box goes up to the highest well top, so the well's own walls are inside it
  // and a ray up through a well leaves at its top; elsewhere the mesh (the ceiling) stops a ray before it gets there
  const top = Math.max(H, ...[...(room.ceilingOpeningCells?.values() ?? [])].map((o) => o.topY ?? H));
  // o must already be pushed off its surface along the normal: a point exactly on a cell edge is judged in the higher-index cell
  return function exitOf(o, d) {
    if (!(o[0] >= 0 && o[0] <= W && o[1] >= low && o[1] <= top && o[2] >= 0 && o[2] <= D)) return { t: 0, sky: false };
    const hits = [];
    const tryFace = (a, plane, f) => { if (d[a] !== 0) hits.push([Math.max(0, (plane - o[a]) / d[a]), f]); };
    // the top a ray going up is judged at: the top of the opening it goes up through (where it crosses the ceiling, or the well it starts in), else the ceiling
    let up = H;
    if (d[1] > 0 && top > H) {
      const tc = Math.max(0, (H - o[1]) / d[1]), cx = Math.floor((o[0] + d[0] * tc) / u), cz = Math.floor((o[2] + d[2] * tc) / u);
      const op = cx >= 0 && cx < room.w && cz >= 0 && cz < room.d ? room.ceilingOpeningCells.get(cz * room.w + cx) : undefined;
      up = op?.topY ?? H;
    }
    tryFace(0, d[0] > 0 ? W : 0, d[0] > 0 ? 'E' : 'W'); tryFace(1, d[1] > 0 ? up : low, d[1] > 0 ? 'top' : 'bottom'); tryFace(2, d[2] > 0 ? D : 0, d[2] > 0 ? 'S' : 'N');
    if (hits.length === 0) return { t: 0, sky: false };
    const t = Math.min(...hits.map((h) => h[0])), x = o[0] + d[0] * t, y = o[1] + d[1] * t, z = o[2] + d[2] * t;
    const skyThrough = (face) => {
      if (face === 'bottom') return false;
      if (face === 'top') return ceilingOpenAt(room, x, z); // a whole opening cell, or the inside of a round opening's edge cell (K1)
      const along = face === 'N' || face === 'S' ? x : z;
      return openings.some((s) => s.wall === face && along >= s.from * u && along < s.to * u && y >= s.sill && y <= s.head); // to is exclusive
    };
    return { t, sky: hits.filter((h) => h[0] === t).every((h) => skyThrough(h[1])) };
  };
}

export const MAX_LOCAL_LINKS = 4000000;
// Rays per receiver of the local solver: the target is 400 (fewer rays leave bright and dark blotches where a small light is hit by luck), cut down so that
// vertices x rays stays within MAX_LOCAL_LINKS, never below 40; a mesh that cannot afford 40 is refused. One count for the whole mesh, so every receiver (surface
// and water) is gathered and normalised the same way. The old solver (bounceFalloff 0) keeps its own RAYS = 40.
const MIN_LOCAL_RAYS = 40, TARGET_LOCAL_RAYS = 400;
export function localRayCount(n, roomId) {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`room "${roomId}": invalid surface vertex count ${n}`);
  if (n * MIN_LOCAL_RAYS > MAX_LOCAL_LINKS) throw new Error(`room "${roomId}": local bounce needs ${n * MIN_LOCAL_RAYS} ray links, more than ${MAX_LOCAL_LINKS}`);
  return Math.min(TARGET_LOCAL_RAYS, Math.floor(MAX_LOCAL_LINKS / Math.max(1, n)));
}
// item 25: the direct light of lamp samples at every surface vertex, as radiance before albedo (E / pi), blocked by the mesh; null for no samples
export function lampDirectAt(surf, samples, tracer = null) {
  if (!samples.length) return null;
  tracer ??= createSurfaceTracer(surf);
  const { pos, nor } = surf, n = pos.length / 3, out = new Float32Array(n * 3);
  const seen = (p, d, r) => tracer.trace(p, d, r - 1e-3) === null;
  for (let v = 0; v < n; v++) {
    const nm = [nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]];
    const e = lampIrradiance([pos[v * 3] + nm[0] * 1e-3, pos[v * 3 + 1] + nm[1] * 1e-3, pos[v * 3 + 2] + nm[2] * 1e-3], nm, samples, seen);
    for (let k = 0; k < 3; k++) out[v * 3 + k] = e[k] / Math.PI;
  }
  return out;
}
// lamps: lamp samples (item 2); their direct light at each surface vertex is bounced like the sun's.
// bakedDirect: the samples of the lamps that are not live (item 25); their direct light comes back beside the result as lampDirect.
export function buildLocalIndirect(room, solid, surf, light, mat, lamps = [], bakedDirect = []) {
  const { pos, nor, col, idx } = surf, n = pos.length / 3, u = room.unit;
  const half = light.bounceFalloff;
  const rays = localRayCount(n, room.id);
  const tracer = createSurfaceTracer(surf);
  const sunSrc = room.sources.find((s) => s.type === 'sun');
  const L = sunSrc ? (() => { const l = Math.hypot(...sunSrc.dir); return sunSrc.dir.map((v) => -v / l); })() : null;
  const sunE = light.sunColor.map((c) => c * light.sunStrength);
  const skyTop = light.skyTop, skyHor = light.skyHorizon, skyK = light.skyStrength, g = light.bounceGain;
  const mix = light.bounceMix ?? 0; // share of the room-mean bounce (the method without falloff) added on top: local contrast with a fill under it
  const samples = [];
  for (let i = 0; i < rays; i++) { const u1 = (i + 0.5) / rays, u2 = ((i * 0.618034) % 1), r = Math.sqrt(u1), ph = 2 * Math.PI * u2; samples.push([r * Math.cos(ph), r * Math.sin(ph), Math.sqrt(1 - u1)]); }

  // where a ray leaves the room box, and whether that point is sky (a declared opening or a ceiling opening)
  const exitOf = makeRoomExit(room);
  function sunVisible(p) {
    if (!L) return false;
    const ex = exitOf(p, L);
    return ex.sky && tracer.trace(p, L, ex.t) === null;
  }
  const albedoAt = (tri, uu, vv, out) => { const w = 1 - uu - vv, a = idx[tri * 3] * 3, b = idx[tri * 3 + 1] * 3, c = idx[tri * 3 + 2] * 3; for (let k = 0; k < 3; k++) out[k] = w * col[a + k] + uu * col[b + k] + vv * col[c + k]; };
  // the hit point's direct sun (albedo not included), from its interpolated normal
  function directAt(tri, uu, vv, t, o, d) {
    if (!L) return 0;
    const w = 1 - uu - vv, a = idx[tri * 3] * 3, b = idx[tri * 3 + 1] * 3, c = idx[tri * 3 + 2] * 3;
    let nx = w * nor[a] + uu * nor[b] + vv * nor[c], ny = w * nor[a + 1] + uu * nor[b + 1] + vv * nor[c + 1], nz = w * nor[a + 2] + uu * nor[b + 2] + vv * nor[c + 2];
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    const cl = nx * L[0] + ny * L[1] + nz * L[2];
    if (cl <= 0) return 0;
    const p = [o[0] + d[0] * t + nx * 1e-3, o[1] + d[1] * t + ny * 1e-3, o[2] + d[2] * t + nz * 1e-3];
    return sunVisible(p) ? cl / Math.PI : 0;
  }
  const seen = (p, d, r) => tracer.trace(p, d, r - 1e-3) === null;
  const lampAt = (p, nm) => lampIrradiance([p[0] + nm[0] * 1e-3, p[1] + nm[1] * 1e-3, p[2] + nm[2] * 1e-3], nm, lamps, seen);
  const lit = lampDirectAt(surf, lamps, tracer); // direct lamp light per vertex, as radiance before albedo (E / pi)
  // one receiver: fills base (sky + attenuated albedo x direct) and appends its surface links
  const tmp = [0, 0, 0];
  function gather(p, nm, base, bo, add, alb = null) { // alb: the receiver's sum of hit albedos, unattenuated (for bounceMix)
    let tx, ty, tz;
    if (Math.abs(nm[1]) > 0.9) { tx = 1; ty = 0; tz = 0; } else { tx = 0; ty = 1; tz = 0; }
    let bx = nm[1] * tz - nm[2] * ty, by = nm[2] * tx - nm[0] * tz, bz = nm[0] * ty - nm[1] * tx; const bl = Math.hypot(bx, by, bz); bx /= bl; by /= bl; bz /= bl;
    tx = by * nm[2] - bz * nm[1]; ty = bz * nm[0] - bx * nm[2]; tz = bx * nm[1] - by * nm[0];
    const o = [p[0] + nm[0] * 1e-4, p[1] + nm[1] * 1e-4, p[2] + nm[2] * 1e-4];
    for (const [sa, sb, sc] of samples) {
      const d = [tx * sa + bx * sb + nm[0] * sc, ty * sa + by * sb + nm[1] * sc, tz * sa + bz * sb + nm[2] * sc];
      const ex = exitOf(o, d), lim = Math.min(ex.t, MAX_DIST), hit = tracer.trace(o, d, lim);
      if (hit) {
        if (!hit.front) continue;
        const att = Math.pow(2, -hit.t / half), dir = directAt(hit.triangle, hit.u, hit.v, hit.t, o, d);
        albedoAt(hit.triangle, hit.u, hit.v, tmp);
        if (alb) for (let k = 0; k < 3; k++) alb[bo + k] += tmp[k];
        for (let k = 0; k < 3; k++) base[bo + k] += att * tmp[k] * sunE[k] * dir;
        if (lit) {
          const w = 1 - hit.u - hit.v, a = idx[hit.triangle * 3] * 3, b = idx[hit.triangle * 3 + 1] * 3, c = idx[hit.triangle * 3 + 2] * 3;
          for (let k = 0; k < 3; k++) base[bo + k] += att * tmp[k] * (w * lit[a + k] + hit.u * lit[b + k] + hit.v * lit[c + k]);
        }
        add(hit.triangle, hit.u, hit.v, att * tmp[0], att * tmp[1], att * tmp[2]);
      } else if (ex.sky && ex.t <= MAX_DIST) {
        const k = Math.max(0, Math.min(1, d[1]));
        for (let c = 0; c < 3; c++) base[bo + c] += (skyHor[c] + (skyTop[c] - skyHor[c]) * k) * skyK;
      }
    }
  }
  // surface links: typed arrays sized by the guarded n x rays; a water receiver keeps its few links in plain arrays
  const mkLinks = () => { const l = { tri: [], u: [], v: [], rho: [] }; l.add = (t, uu, vv, r, gg, b) => { l.tri.push(t); l.u.push(uu); l.v.push(vv); l.rho.push(r, gg, b); }; return l; };
  // the light a link brings from the previous pass E (RGB per surface vertex)
  function linked(links, li, E, k) {
    const t = links.tri[li], w = 1 - links.u[li] - links.v[li], a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    return links.rho[li * 3 + k] * g * (w * E[a + k] + links.u[li] * E[b + k] + links.v[li] * E[c + k]);
  }
  const cap = n * rays, base = new Float32Array(n * 3);
  let links = { tri: new Int32Array(cap), u: new Float64Array(cap), v: new Float64Array(cap), rho: new Float32Array(cap * 3), start: new Uint32Array(n + 1) }, count = 0;
  const addSurf = (t, uu, vv, r, gg, b) => { links.tri[count] = t; links.u[count] = uu; links.v[count] = vv; links.rho[count * 3] = r; links.rho[count * 3 + 1] = gg; links.rho[count * 3 + 2] = b; count++; };
  const albSum = mix > 0 ? new Float32Array(n * 3) : null;
  for (let v = 0; v < n; v++) { links.start[v] = count; gather([pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]], [nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]], base, v * 3, addSurf, albSum); }
  links.start[n] = count;
  const stats = { rays, links: count, capacity: cap, bytes: links.tri.byteLength + links.u.byteLength + links.v.byteLength + links.rho.byteLength + links.start.byteLength };
  // the room-mean fill a pass gets from the previous one: what the method without falloff adds at every hit, scaled by bounceMix
  const fillOf = (E) => { const a = [0, 0, 0]; if (!(mix > 0)) return a; for (let v = 0; v < n; v++) for (let k = 0; k < 3; k++) a[k] += E[v * 3 + k]; return a.map((x) => (mix * g * x) / n); };
  let prev = new Float32Array(n * 3), E2 = null, fill2 = [0, 0, 0];
  for (let pass = 0; pass < PASSES; pass++) {
    const next = new Float32Array(n * 3), fill = fillOf(prev);
    for (let v = 0; v < n; v++) for (let k = 0; k < 3; k++) {
      let s = base[v * 3 + k];
      if (albSum) s += albSum[v * 3 + k] * fill[k];
      for (let li = links.start[v]; li < links.start[v + 1]; li++) s += linked(links, li, prev, k);
      next[v * 3 + k] = s / rays;
    }
    if (pass === PASSES - 2) { E2 = next; fill2 = fillOf(E2); }
    prev = next;
  }
  const indirect = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) indirect[i] = prev[i] + light.ambientFloor;
  links = null; // the water needs only the tracer, the surfaces and E2

  // water: the same gather at each water vertex (normal up), reading the surfaces' pass-2 light, so the water is in the same third pass
  function sampleWater(plan) {
    const m = plan.pos.length / 3, out = new Float32Array(m * 4);
    for (let q = 0; q < m; q += 4) {
      const sh = Math.min(0.01, u / 4, Math.abs(plan.pos[(q + 3) * 3] - plan.pos[q * 3]) / 4, Math.abs(plan.pos[(q + 3) * 3 + 2] - plan.pos[q * 3 + 2]) / 4);
      const cx = (plan.pos[q * 3] + plan.pos[(q + 3) * 3]) / 2, cz = (plan.pos[q * 3 + 2] + plan.pos[(q + 3) * 3 + 2]) / 2;
      for (let j = q; j < q + 4; j++) {
        const x = plan.pos[j * 3], z = plan.pos[j * 3 + 2];
        const p = [x + Math.sign(cx - x) * sh, plan.pos[j * 3 + 1] + 1e-4, z + Math.sign(cz - z) * sh];
        if (solid(p[0], p[1], p[2])) continue; // zero light, not lit by the sun
        const b = new Float32Array(3), lk = mkLinks(), wa = mix > 0 ? new Float32Array(3) : null;
        gather(p, [0, 1, 0], b, 0, lk.add, wa);
        if (wa) for (let k = 0; k < 3; k++) b[k] += wa[k] * fill2[k];
        const e = lit ? lampAt(p, [0, 1, 0]) : null;
        for (let k = 0; k < 3; k++) { let s = b[k]; for (let li = 0; li < lk.tri.length; li++) s += linked(lk, li, E2, k); out[j * 4 + k] = s / rays + light.ambientFloor + (e ? e[k] / Math.PI : 0); }
        out[j * 4 + 3] = sunVisible([p[0], p[1] + 1e-3, p[2]]) ? 1 : 0;
      }
    }
    return out;
  }
  return { indirect, lampDirect: lampDirectAt(surf, bakedDirect, tracer), sampleWater, stats };
}
