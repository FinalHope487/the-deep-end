// Item 2, method 2: a light texture for the room, filled at load. Pure functions (no three.js).
// Charts: all triangles of one axis-aligned plane with one normal share a chart (the same world point gets the same light); every
// other triangle has its own. Each texel gathers cosine rays against the real mesh: sky through the openings, and from a hit the
// sun, the lamps and the previous pass at the hit's texel, attenuated like method 1 (bounceFalloff, bounceGain).
// The texture holds what method 1 holds per vertex (radiance before albedo) plus the lamps' direct light; the sun stays live.
import { FACE } from '../geometry.js';
import { createSurfaceTracer } from './surface-trace.js';
import { makeRoomExit } from './indirect.js';
import { lampIrradiance } from './lamp-math.js';

export const LIGHTMAP_FORMS = { full: { texel: 0.25, rays: 128, bounces: 4 }, low: { texel: 0.5, rays: 128, bounces: 1 } };
export const MAX_LIGHTMAP_SIZE = 2048, MAX_LIGHTMAP_LINKS = 8000000;
const MAX_DIST = 14, ATLAS_W = 1024;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

// a light texture must fit a half float: never clamped, never an infinity on the GPU
export const MAX_HALF = 65504;
export function checkHalfRange(data, room, name) {
  for (const v of data) if (!(Number.isFinite(v) && Math.abs(v) <= MAX_HALF)) throw new Error(`room "${room}": ${name} has the value ${v}, outside a half float (at most ${MAX_HALF})`);
}

// the charts of a surface mesh, packed into one atlas. Returns { width, height, charts, uvPx (per triangle corner, in texels) }
export function chartSurfaces(surf, texel) {
  const { pos, nor, idx } = surf, nTri = idx.length / 3;
  const P = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], N = (i) => [nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]];
  const planes = new Map(), charts = [];
  for (let t = 0; t < nTri; t++) {
    const ids = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]], p = ids.map(P), n = ids.map(N);
    const axis = [0, 1, 2].find((a) => n.every((v) => Math.abs(v[a]) > 0.999 && Math.sign(v[a]) === Math.sign(n[0][a])) && p.every((v) => Math.abs(v[a] - p[0][a]) < 1e-4));
    let chart;
    if (axis !== undefined) {
      const key = `${axis}:${Math.sign(n[0][axis])}:${p[0][axis].toFixed(3)}`;
      chart = planes.get(key);
      if (!chart) {
        const U = axis === 0 ? [0, 0, 1] : [1, 0, 0], V = axis === 1 ? [0, 0, 1] : [0, 1, 0], origin = [0, 0, 0];
        origin[axis] = p[0][axis];
        planes.set(key, (chart = { origin, U, V, tris: [] }));
        charts.push(chart);
      }
    } else {
      const U = unit(sub(p[1], p[0])), face = unit(cross(sub(p[1], p[0]), sub(p[2], p[0])));
      charts.push((chart = { origin: p[0], U, V: cross(face, U), tris: [] }));
    }
    chart.tris.push({ t, uv: p.map((q) => { const d = sub(q, chart.origin); return [dot(d, chart.U), dot(d, chart.V)]; }) });
  }
  for (const c of charts) {
    let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
    for (const tr of c.tris) for (const [u, v] of tr.uv) { u0 = Math.min(u0, u); v0 = Math.min(v0, v); u1 = Math.max(u1, u); v1 = Math.max(v1, v); }
    c.u0 = u0; c.v0 = v0;
    c.w = Math.max(1, Math.ceil((u1 - u0) / texel - 1e-6)) + 2; c.h = Math.max(1, Math.ceil((v1 - v0) / texel - 1e-6)) + 2; // 1 texel of gutter all round
    if (c.w > ATLAS_W) throw new Error(`lightmap: a surface is ${c.w} texels wide, at most ${ATLAS_W}`);
  }
  let x = 0, y = 0, row = 0; // shelves, tallest first
  for (const c of [...charts].sort((a, b) => b.h - a.h || b.w - a.w)) {
    if (x + c.w > ATLAS_W) { x = 0; y += row; row = 0; }
    c.x = x; c.y = y; x += c.w; row = Math.max(row, c.h);
  }
  const width = ATLAS_W, height = y + row;
  if (height > MAX_LIGHTMAP_SIZE) throw new Error(`lightmap: the atlas would be ${height} texels high, at most ${MAX_LIGHTMAP_SIZE}`);
  const uvPx = new Float32Array(nTri * 6);
  for (const c of charts) for (const tr of c.tris) tr.uv.forEach(([u, v], k) => { uvPx[tr.t * 6 + k * 2] = c.x + 1 + (u - c.u0) / texel; uvPx[tr.t * 6 + k * 2 + 1] = c.y + 1 + (v - c.v0) / texel; });
  return { width, height, charts, uvPx };
}

// separateDirect (item 25): also give the lamps' direct part alone, in the same texels, so that corner shade can leave it unshaded
export function buildLightmap(room, solid, surf, light, lamps, form, separateDirect = false) {
  const { pos, nor, col, idx } = surf, { texel, rays, bounces } = form;
  const { width, height, charts, uvPx } = chartSurfaces(surf, texel);
  const size = width * height;
  // the receivers: texel centres that lie on a triangle (a triangle too small for a centre takes the texel of its middle)
  const owner = new Int32Array(size).fill(-1), recv = []; // recv: { k, p, n, chart }
  const tracer = createSurfaceTracer(surf);
  const add = (c, tr, k, w0, w1, w2) => {
    const ids = [idx[tr.t * 3], idx[tr.t * 3 + 1], idx[tr.t * 3 + 2]], mix = (a, q) => w0 * a[ids[0] * 3 + q] + w1 * a[ids[1] * 3 + q] + w2 * a[ids[2] * 3 + q];
    const n = unit([mix(nor, 0), mix(nor, 1), mix(nor, 2)]), off = (d) => [mix(pos, 0) + n[0] * d, mix(pos, 1) + n[1] * d, mix(pos, 2) + n[2] * d];
    let p = off(1e-3);
    // a face of a faceted round column lies up to 8 mm inside the true circle: step out further, unless another surface is in the way.
    // Only for columns: anywhere else "solid" means the texel is covered, and a longer step could climb over a thin cover.
    if (surf.cls[ids[0]] === FACE.column && solid(p[0], p[1], p[2]) && tracer.trace(p, n, 9e-3) === null) p = off(1e-2);
    if (solid(p[0], p[1], p[2])) return;
    owner[k] = recv.length;
    recv.push({ k, p, n, chart: c });
  };
  charts.forEach((c) => {
    for (const tr of c.tris) {
      const [a, b, d] = tr.uv, det = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(det) < 1e-12) continue;
      const px = (u) => 1 + (u - c.u0) / texel, py = (v) => 1 + (v - c.v0) / texel;
      const xs = tr.uv.map((q) => px(q[0])), ys = tr.uv.map((q) => py(q[1]));
      let hit = false;
      for (let j = Math.floor(Math.min(...ys)); j <= Math.floor(Math.max(...ys)) && j < c.h; j++) for (let i = Math.floor(Math.min(...xs)); i <= Math.floor(Math.max(...xs)) && i < c.w; i++) {
        const u = c.u0 + (i + 0.5 - 1) * texel, v = c.v0 + (j + 0.5 - 1) * texel;
        const w1 = ((u - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (v - a[1])) / det, w2 = ((b[0] - a[0]) * (v - a[1]) - (u - a[0]) * (b[1] - a[1])) / det;
        if (w1 < -1e-6 || w2 < -1e-6 || w1 + w2 > 1 + 1e-6) continue;
        const k = (c.y + j) * width + c.x + i;
        hit = true;
        if (owner[k] < 0) add(c, tr, k, 1 - w1 - w2, w1, w2);
      }
      if (!hit) {
        const mu = (a[0] + b[0] + d[0]) / 3, mv = (a[1] + b[1] + d[1]) / 3, k = (c.y + Math.floor(py(mv))) * width + c.x + Math.floor(px(mu));
        if (owner[k] < 0) add(c, tr, k, 1 / 3, 1 / 3, 1 / 3);
      }
    }
  });
  const m = recv.length;
  if (m * rays > MAX_LIGHTMAP_LINKS) throw new Error(`lightmap: ${m} texels x ${rays} rays is more than ${MAX_LIGHTMAP_LINKS}`);

  const sunSrc = room.sources.find((s) => s.type === 'sun');
  const L = sunSrc ? unit(sunSrc.dir.map((v) => -v)) : null;
  const sunE = light.sunColor.map((c) => c * light.sunStrength);
  const exitOf = makeRoomExit(room);
  const sunSeen = (p) => { const ex = exitOf(p, L); return ex.sky && tracer.trace(p, L, ex.t) === null; };
  const seen = (p, d, r) => tracer.trace(p, d, r - 1e-3) === null;
  // per receiver: the lamps' direct light (E / pi) and what it sends on without bounces (lamps + sun), before albedo
  const lamp = new Float32Array(m * 3), direct = new Float32Array(m * 3);
  recv.forEach((r, i) => {
    const e = lamps.length ? lampIrradiance(r.p, r.n, lamps, seen) : [0, 0, 0];
    const cl = L ? dot(r.n, L) : 0, sun = cl > 0 && sunSeen(r.p) ? cl / Math.PI : 0;
    for (let k = 0; k < 3; k++) { lamp[i * 3 + k] = e[k] / Math.PI; direct[i * 3 + k] = e[k] / Math.PI + sunE[k] * sun; }
  });
  // the receiver of a hit: its texel, or the nearest one with light around it
  const at = (tri, u, v) => {
    const w = 1 - u - v, a = tri * 6;
    const x = Math.floor(w * uvPx[a] + u * uvPx[a + 2] + v * uvPx[a + 4]), y = Math.floor(w * uvPx[a + 1] + u * uvPx[a + 3] + v * uvPx[a + 5]);
    for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) { const o = owner[(y + dy) * width + x + dx]; if (o >= 0) return o; }
    return -1;
  };
  const samples = [];
  for (let i = 0; i < rays; i++) { const u1 = (i + 0.5) / rays, u2 = (i * 0.618034) % 1, r = Math.sqrt(u1), ph = 2 * Math.PI * u2; samples.push([r * Math.cos(ph), r * Math.sin(ph), Math.sqrt(1 - u1)]); }
  const half = light.bounceFalloff, g = light.bounceGain, tmp = [0, 0, 0];
  // one receiver: sky into base[bo..], and for every front hit link(receiver, albedo x attenuation)
  function gather(p, n, turn, base, bo, link) {
    const t = unit(cross(n, Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), b = cross(n, t), cs = Math.cos(turn), sn = Math.sin(turn);
    for (const [sa0, sb0, sc] of samples) {
      const sa = sa0 * cs - sb0 * sn, sb = sa0 * sn + sb0 * cs;
      const d = [t[0] * sa + b[0] * sb + n[0] * sc, t[1] * sa + b[1] * sb + n[1] * sc, t[2] * sa + b[2] * sb + n[2] * sc];
      const ex = exitOf(p, d), hit = tracer.trace(p, d, Math.min(ex.t, MAX_DIST));
      if (hit) {
        if (!hit.front) continue;
        const o = at(hit.triangle, hit.u, hit.v);
        if (o < 0) continue;
        const att = Math.pow(2, -hit.t / half), w = 1 - hit.u - hit.v, ia = idx[hit.triangle * 3] * 3, ib = idx[hit.triangle * 3 + 1] * 3, ic = idx[hit.triangle * 3 + 2] * 3;
        for (let k = 0; k < 3; k++) tmp[k] = att * (w * col[ia + k] + hit.u * col[ib + k] + hit.v * col[ic + k]);
        link(o, tmp);
      } else if (ex.sky && ex.t <= MAX_DIST) {
        const k = Math.max(0, Math.min(1, d[1]));
        for (let c = 0; c < 3; c++) base[bo + c] += (light.skyHorizon[c] + (light.skyTop[c] - light.skyHorizon[c]) * k) * light.skyStrength;
      }
    }
  }
  // a fixed, scattered turn of the sample set per texel, so that neighbours do not repeat the same error
  const turnOf = (k) => (((k * 2654435761) >>> 0) / 4294967296) * 2 * Math.PI;
  const sky = new Float32Array(m * 3), start = new Uint32Array(m + 1), to = new Int32Array(m * rays), rho = new Float32Array(m * rays * 3);
  let count = 0;
  const link = (o, a) => { to[count] = o; rho[count * 3] = a[0]; rho[count * 3 + 1] = a[1]; rho[count * 3 + 2] = a[2]; count++; };
  recv.forEach((r, i) => { start[i] = count; gather(r.p, r.n, turnOf(r.k), sky, i * 3, link); });
  start[m] = count;
  let got = new Float32Array(m * 3);
  for (let pass = 0; pass < bounces; pass++) {
    const next = new Float32Array(m * 3);
    for (let i = 0; i < m; i++) for (let k = 0; k < 3; k++) {
      let s = sky[i * 3 + k];
      for (let l = start[i]; l < start[i + 1]; l++) { const o = to[l] * 3 + k; s += rho[l * 3 + k] * (direct[o] + g * got[o]); }
      next[i * 3 + k] = s / rays;
    }
    got = next;
  }
  // smooth the gathered part over the 3 x 3 neighbours of the same chart (the lamps' own falloff stays sharp), add lamps and floor
  const data = new Float32Array(size * 4), set = new Uint8Array(size);
  const alone = separateDirect ? new Float32Array(size * 4) : null;
  recv.forEach((r, i) => {
    const c = r.chart, sum = [0, 0, 0];
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = (r.k % width) + dx, y = Math.floor(r.k / width) + dy;
      if (x < c.x || y < c.y || x >= c.x + c.w || y >= c.y + c.h) continue;
      const o = owner[y * width + x];
      if (o < 0) continue;
      n++;
      for (let k = 0; k < 3; k++) sum[k] += got[o * 3 + k];
    }
    for (let k = 0; k < 3; k++) data[r.k * 4 + k] = sum[k] / n + lamp[i * 3 + k] + light.ambientFloor;
    data[r.k * 4 + 3] = 1;
    if (alone) { for (let k = 0; k < 3; k++) alone[r.k * 4 + k] = lamp[i * 3 + k]; alone[r.k * 4 + 3] = 1; }
    set[r.k] = 1;
  });
  for (const c of charts) for (let pass = 0; pass < 2; pass++) { // grow into the gutter and into texels no centre covered
    const grown = [];
    for (let y = c.y; y < c.y + c.h; y++) for (let x = c.x; x < c.x + c.w; x++) {
      const k = y * width + x;
      if (set[k]) continue;
      const near = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].filter(([i, j]) => i >= c.x && j >= c.y && i < c.x + c.w && j < c.y + c.h && set[j * width + i]);
      if (!near.length) continue;
      for (const t of alone ? [data, alone] : [data]) for (let q = 0; q < 4; q++) t[k * 4 + q] = near.reduce((s, [i, j]) => s + t[(j * width + i) * 4 + q], 0) / near.length;
      grown.push(k);
    }
    for (const k of grown) set[k] = 1;
  }
  const uv = new Float32Array(uvPx.length);
  for (let i = 0; i < uv.length; i += 2) { uv[i] = uvPx[i] / width; uv[i + 1] = uvPx[i + 1] / height; }

  // the water: the same gather at each water vertex (normal up), reading the last pass of the surfaces; alpha = the sun reaches it
  function sampleWater(plan) {
    const n = plan.pos.length / 3, out = new Float32Array(n * 4), u = room.unit;
    for (let q = 0; q < n; q += 4) {
      const sh = Math.min(0.01, u / 4, Math.abs(plan.pos[(q + 3) * 3] - plan.pos[q * 3]) / 4, Math.abs(plan.pos[(q + 3) * 3 + 2] - plan.pos[q * 3 + 2]) / 4);
      const cx = (plan.pos[q * 3] + plan.pos[(q + 3) * 3]) / 2, cz = (plan.pos[q * 3 + 2] + plan.pos[(q + 3) * 3 + 2]) / 2;
      for (let j = q; j < q + 4; j++) {
        const x = plan.pos[j * 3], z = plan.pos[j * 3 + 2];
        const p = [x + Math.sign(cx - x) * sh, plan.pos[j * 3 + 1] + 1e-4, z + Math.sign(cz - z) * sh];
        if (solid(p[0], p[1], p[2])) continue;
        const s = [0, 0, 0], e = lamps.length ? lampIrradiance(p, [0, 1, 0], lamps, seen) : [0, 0, 0];
        gather(p, [0, 1, 0], 0, s, 0, (o, a) => { for (let k = 0; k < 3; k++) s[k] += a[k] * (direct[o * 3 + k] + g * got[o * 3 + k]); });
        for (let k = 0; k < 3; k++) out[j * 4 + k] = s[k] / rays + e[k] / Math.PI + light.ambientFloor;
        out[j * 4 + 3] = L && sunSeen([p[0], p[1] + 1e-3, p[2]]) ? 1 : 0;
      }
    }
    return out;
  }
  return { width, height, data, direct: alone, uv, sampleWater, stats: { texels: m, rays, bounces, texel, links: count } };
}
