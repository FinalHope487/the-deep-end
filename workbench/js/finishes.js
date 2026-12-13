// Item 3 (room format 2): which finish each surface takes. Pure. The room says where a finish goes; the material preset says
// what it looks like. A pass over the finished mesh: triangles are cut along the rule boundaries, so one triangle has one finish.
import { waterLevelAt, FACE_NAMES, floorHeight } from './room.js';
import { createWorld } from './move/world.js';
import { COMPONENT_DEFAULTS, isTile, surfaceOf } from './component-finishes.js';

const EPS = 1e-6;
const COMPONENT_CLASSES = new Set(['column', 'railing', 'ladder', 'spiralStair', 'prop']);
const warned = new Set(); // unknown finish names, one warning each

// The finishes of a material (colours already linear). wall, floor and ceiling come from the old keys when absent; pool from floor.
export function resolveFinishes(mat) {
  const own = mat.finishes || {};
  const base = (colour) => ({ colour, tileSize: mat.tileSize, groutWidth: mat.groutWidth ?? 0.012, groutColour: mat.groutColor ?? [1, 1, 1] });
  const out = { wall: base(mat.wall), floor: base(mat.floor), ceiling: base(mat.ceiling), ...COMPONENT_DEFAULTS, ...own };
  out.pool ??= out.floor;
  return out;
}

// default finish of a face: by its class; the component classes (column and later) by the way they face
function classFinish(cls, ny) {
  const name = FACE_NAMES[cls];
  if (name === 'floor' || name === 'ramp') return 'floor';
  if (name === 'wall' || name === 'riser' || name === 'lintel' || name === 'reveal') return 'wall';
  if (name === 'ceiling' || name === 'soffit') return 'ceiling';
  return ny > 0.5 ? 'floor' : ny < -0.5 ? 'ceiling' : 'wall';
}

// rim areas: where a flat floor cell meets a floor cell that is lower there (a ramp: only along the part of the edge where it is
// lower), that part of the lower cell grown by `width`. Water lies on lower floor, so a drop into water is such an edge too.
// Any width: the area decides, not the neighbourhood.
function rimAreas(room, width, world) {
  const u = room.unit, out = [];
  const floor = (x, z) => x >= 0 && z >= 0 && x < room.w && z < room.d && room.plan[z][x] === '.';
  const onRamp = (x, z) => room.ramps.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
  for (let z = 0; z < room.d; z++) {
    for (let x = 0; x < room.w; x++) {
      if (!floor(x, z) || onRamp(x, z) || room.floorOpeningCells.get(z * room.w + x)?.bottomY !== undefined) continue; // rim faces are class floor, so the higher side is flat
      const h = floorHeight(room, x, z);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const lx = x + dx, lz = z + dz;
          if (!floor(lx, lz) || (!dx && !dz)) continue;
          // the shared edge as two end points (a diagonal neighbour: the corner twice)
          const px = (t) => (x + (dx ? (dx + 1) / 2 : t)) * u, pz = (t) => (z + (dz ? (dz + 1) / 2 : t)) * u;
          const bottom = room.floorOpeningCells.get(lz * room.w + lx)?.bottomY, low0 = (t) => bottom ?? world.cellHeight(lx, lz, px(t), pz(t)); // item 19: the edge of a shaft drops
          const d0 = h - low0(0), d1 = h - low0(1); // the drop, linear along the edge
          if (d0 <= EPS && d1 <= EPS) continue;
          const t0 = d0 <= EPS ? d0 / (d0 - d1) : 0, t1 = d1 <= EPS ? d0 / (d0 - d1) : 1;
          const low = [lx * u, (lx + 1) * u, lz * u, (lz + 1) * u];
          if (dx && !dz) { low[2] = (z + t0) * u; low[3] = (z + t1) * u; }
          if (dz && !dx) { low[0] = (x + t0) * u; low[1] = (x + t1) * u; }
          out.push({ h, low, x0: low[0] - width, x1: low[1] + width, z0: low[2] - width, z1: low[3] + width });
        }
      }
    }
  }
  return out;
}

// the deck reaches the lower cell in a straight line, through floor cells only: a rim does not go through a wall
function inReach(room, x, z, [ax, bx, az, bz]) {
  const tx = Math.max(ax, Math.min(bx, x)), tz = Math.max(az, Math.min(bz, z)), u = room.unit;
  const ts = [0, 1]; // the line cut at every grid line it crosses: one cell between two cuts
  for (const [a, b] of [[x, tx], [z, tz]]) if (a !== b) for (let k = Math.ceil(Math.min(a, b) / u); k * u < Math.max(a, b); k++) ts.push((k * u - a) / (b - a));
  ts.sort((p, q) => p - q);
  return ts.slice(1).every((t, i) => {
    if (t - ts[i] < 1e-9) return true;
    const m = (t + ts[i]) / 2;
    return room.plan[Math.floor((z + (tz - z) * m) / u)]?.[Math.floor((x + (tx - x) * m) / u)] === '.';
  });
}

// split a polygon (list of vertices, each a flat number list whose first three are x, y, z) where the linear function f is 0
function split(poly, f) {
  const lo = [], hi = [], d = poly.map(f);
  if (!d.some((v) => v < -EPS) || !d.some((v) => v > EPS)) return [poly];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], da = d[i], db = d[(i + 1) % poly.length];
    if (da <= EPS) lo.push(a);
    if (da >= -EPS) hi.push(a);
    if ((da < -EPS && db > EPS) || (da > EPS && db < -EPS)) {
      const t = da / (da - db), m = a.map((v, k) => v + (b[k] - v) * t);
      lo.push(m); hi.push(m);
    }
  }
  return [lo, hi];
}

// item 40: one seed per flat axis-aligned plane, so facing walls do not repeat each other's shades. Columns, curves and slopes share seed 0.
function planeSeed(poly, n) {
  if (poly[0][8]) return 0;
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(n[axis]) < 1 - 1e-6 || poly.some((p) => Math.abs(p[axis] - poly[0][axis]) > 1e-6)) continue;
    return (Math.imul(Math.round(poly[0][axis] * 1e5), 0x9e3779b1) ^ Math.imul(axis, 0x85ebca6b)) & 0xffffff;
  }
  return 0;
}

// surf: the mesh of buildSurfaces (uv in tile units of mat.tileSize). Returns the same arrays plus grout (width in tile units), groutCol
// and finish (name per vertex).
export function applyFinishes(room, surf, mat) {
  const u = room.unit, finishes = resolveFinishes(mat), world = createWorld(room);
  const rules = room.finishRules.map((r) => (r.type === 'rim' ? { ...r, areas: rimAreas(room, r.width, world) } : r));
  const planes = [new Set(), new Set(), new Set()]; // cut positions on x, y, z
  const heights = new Set();
  for (let z = 0; z < room.d; z++) for (let x = 0; x < room.w; x++) if (room.plan[z][x] === '.') heights.add(floorHeight(room, x, z));
  for (const level of room.waterBodies.values()) planes[1].add(level);
  for (const r of rules) {
    if (r.type === 'finish') { planes[0].add(r.x0 * u).add((r.x1 + 1) * u); planes[2].add(r.z0 * u).add((r.z1 + 1) * u); }
    if (r.type === 'band') for (const h of heights) planes[1].add(h + r.from).add(h + r.to);
    if (r.type === 'rim') for (const a of r.areas) { planes[0].add(a.x0).add(a.x1); planes[2].add(a.z0).add(a.z1); }
  }
  const cuts = planes.flatMap((set, axis) => [...set].map((at) => (p) => p[axis] - at));
  // a band follows a ramp: its two edges are sloped planes, used only over that ramp
  const slopes = [];
  for (const r of rules) {
    if (r.type !== 'band') continue;
    for (const m of room.ramps) {
      const along = m.dir === 'E' || m.dir === 'W' ? 0 : 2, a0 = (along ? m.z0 : m.x0) * u, a1 = ((along ? m.z1 : m.x1) + 1) * u;
      const floorAlong = (v) => { const t = Math.max(-1, Math.min(2, (v - a0) / (a1 - a0))); return m.from + (m.to - m.from) * (m.dir === 'E' || m.dir === 'S' ? t : 1 - t); };
      const near = (x, z) => x > m.x0 * u - 0.02 && x < (m.x1 + 1) * u + 0.02 && z > m.z0 * u - 0.02 && z < (m.z1 + 1) * u + 0.02;
      for (const edge of [r.from, r.to]) slopes.push({ near, f: (p) => p[1] - floorAlong(p[along]) - edge });
    }
  }

  // the finish of a triangle, from its centre c, normal n and class
  // the water level a face looks into: the floor cell, or the window opening it lies in (items 3 and 4)
  const levelOver = (x, z) => {
    const l = waterLevelAt(room, x, z);
    if (l > -Infinity) return l;
    return room.windowApertures.find((a) => a.level !== undefined && x > a.x0 && x < a.x1 && z > a.z0 && z < a.z1)?.level ?? -Infinity;
  };
  const nameAt = (c, n, cls) => {
    const fx = c[0] + n[0] * 1e-4 * u, fz = c[2] + n[2] * 1e-4 * u; // the walkable side of the face; tiny, so it agrees with the cuts
    const cx = Math.floor(fx / u), cz = Math.floor(fz / u), inside = cx >= 0 && cz >= 0 && cx < room.w && cz < room.d;
    const local = inside && room.plan[cz][cx] === '.' ? world.cellHeight(cx, cz, fx, fz) : 0, className = FACE_NAMES[cls];
    let over = null, area = null;
    for (const r of rules) { // later objects win
      if (r.type === 'finish') {
        if (r.classes.includes(className) && cx >= r.x0 && cx <= r.x1 && cz >= r.z0 && cz <= r.z1) area = r.name;
      } else if (r.type === 'band') {
        if (r.classes.includes(className) && c[1] > local + r.from && c[1] < local + r.to) over = r.name;
      } else if (className === 'floor' && inside && !room.floorOpeningCells.has(cz * room.w + cx) && r.areas.some( // a floor face over a floor opening is the bottom of a shaft
        (a) => Math.abs(a.h - local) < EPS && fx > a.x0 && fx < a.x1 && fz > a.z0 && fz < a.z1 && inReach(room, fx, fz, a.low))) over = r.name;
    }
    const pool = room.format === 2 && c[1] < levelOver(fx, fz) - EPS ? 'pool' : null; // format 1 has no pool finish
    const name = over ?? area ?? pool ?? classFinish(cls, n[1]);
    if (Object.hasOwn(finishes, name)) return name;
    if (!warned.has(name)) { warned.add(name); console.warn(`unknown finish "${name}": the wall finish is used`); }
    return 'wall';
  };

  const out = { pos: [], nor: [], uv: [], col: [], idx: [], cls: [], grout: [], groutCol: [], finish: [], water: [], rough: [], mottle: [], mottleSize: [], part: [], marks: surf.marks };
  const seen = new Map();
  const vertex = (p, name, cls, level, seed, part) => { // p = [x, y, z, nx, ny, nz, s, t, tiles around (0: no seam)]; part: as in buildSurfaces
    const f = finishes[name], tile = isTile(f), k = tile ? mat.tileSize / f.tileSize : 1;
    const vary = room.format === 2 && tile ? f.tileVariation ?? 0 : 0; // item 40
    const key = `${name}|${cls}|${part}|${level}|${p.map((v) => v.toFixed(5)).join()}${vary > 0 ? `|${seed}` : ''}`;
    let i = seen.get(key);
    if (i !== undefined) return i;
    i = out.pos.length / 3;
    const ks = p[8] ? Math.max(1, Math.round(p[8] * k)) / p[8] : k; // a column keeps a whole number of tiles around its seam
    out.pos.push(p[0], p[1], p[2]); out.nor.push(p[3], p[4], p[5]); out.uv.push(tile ? p[6] * ks : 0.5, tile ? p[7] * k : 0.5); // no grout: the middle of a tile
    out.col.push(...f.colour); out.cls.push(cls); out.part.push(part); out.grout.push(tile ? f.groutWidth / f.tileSize : 0); out.groutCol.push(...(tile ? f.groutColour : [1, 1, 1]));
    const [r, m, s] = surfaceOf(f); out.rough.push(r); out.mottle.push(m); out.mottleSize.push(s); out.finish.push(name); out.water.push(level);
    if (vary > 0 && !out.tileVar) { out.tileVar = new Array(i).fill(0); out.tileSeed = new Array(i).fill(0); } // only a varied finish makes the arrays
    if (out.tileVar) { out.tileVar.push(vary); out.tileSeed.push(vary > 0 ? seed : 0); }
    // item 36: grid surfaces only (component meshes are out of scope); the finish's own value wins, also an explicit 0
    const gloss = room.format === 2 && tile && !COMPONENT_CLASSES.has(FACE_NAMES[cls]) ? f.gloss ?? mat.gloss ?? 0 : 0;
    if (gloss > 0 && !out.gloss) { out.gloss = new Array(i).fill(0); out.glossRough = new Array(i).fill(0.08); }
    if (out.gloss) { out.gloss.push(gloss); out.glossRough.push(f.glossRoughness ?? mat.glossRoughness ?? 0.08); }
    seen.set(key, i);
    return i;
  };
  for (let t = 0; t < surf.idx.length; t += 3) {
    const ids = [surf.idx[t], surf.idx[t + 1], surf.idx[t + 2]], cls = surf.cls[ids[0]];
    let polys = [ids.map((i) => [surf.pos[3 * i], surf.pos[3 * i + 1], surf.pos[3 * i + 2], surf.nor[3 * i], surf.nor[3 * i + 1], surf.nor[3 * i + 2], surf.uv[2 * i], surf.uv[2 * i + 1], (surf.wraps || []).find((s) => i >= s[0] && i < s[1])?.[2] ?? 0])];
    for (const f of cuts) polys = polys.flatMap((p) => split(p, f));
    for (const s of slopes) if (polys[0].some((v) => s.near(v[0], v[2]))) polys = polys.flatMap((p) => split(p, s.f));
    for (const poly of polys) {
      const mean = (k) => poly.reduce((s, p) => s + p[k], 0) / poly.length;
      const name = surf.own?.[ids[0]] ?? nameAt([mean(0), mean(1), mean(2)], [mean(3), mean(4), mean(5)], cls);
      // the water the face looks at (item 4, caustics); dry faces get a level far below the room
      const l = levelOver(mean(0) + mean(3) * 1e-4 * room.unit, mean(2) + mean(5) * 1e-4 * room.unit);
      const level = !room.waterGrid ? room.waterLevel : l > -Infinity ? l : -1000; // one water: the plain level, no extra vertices
      const seed = planeSeed(poly, [mean(3), mean(4), mean(5)]);
      const v = poly.map((p) => vertex(p, name, cls, level, seed, surf.part?.[ids[0]] ?? -1));
      for (let k = 1; k + 1 < v.length; k++) if (v[0] !== v[k] && v[k] !== v[k + 1] && v[0] !== v[k + 1]) out.idx.push(v[0], v[k], v[k + 1]);
    }
  }
  return out;
}
