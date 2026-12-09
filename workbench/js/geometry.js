// Room -> triangle soup (positions, normals, UVs, albedo) + occupancy query.
// Pure: no THREE, no DOM. Units: metres. One plan character = room.unit metres.
import { cellAt } from './room.js';
import { tileUV } from './kit/tile-uv.js';
import { windowContains, mouthKey } from './window-row.js';
import { columnContains, columnFootprintCells, columnMaxHalf, columnTop } from './column.js';
import { createWorld } from './move/world.js';

const STEP = 0.5; // max edge length of a sub-quad, so per-vertex indirect light has resolution

export function makeSolid(room) {
  const ground = createWorld(room).groundHeight; // floor height: a point below it is solid
  const u = room.unit, w = room.w, d = room.d, H = room.ceiling;
  const grid = new Uint8Array(w * d); // 0 free, 1 wall, 2 opening
  const sill = new Float32Array(w * d), head = new Float32Array(w * d);
  const dh = room.doorHeights; // doorway cells: the room ends dh above the local floor
  for (let z = 0; z < d; z++) {
    for (let x = 0; x < w; x++) {
      const c = room.plan[z][x];
      grid[z * w + x] = c === '#' ? 1 : c === '=' ? 2 : 0;
      if (c === '=') { const op = room.openings.get(z * w + x); sill[z * w + x] = op.sill; head[z * w + x] = op.head; }
    }
  }
  const columnsAt = new Map(); // cell index -> columns whose widest section covers that cell
  for (const c of room.columns) for (const [cx, cz] of columnFootprintCells(c, u)) { const k = cz * w + cx; (columnsAt.get(k) ?? columnsAt.set(k, []).get(k)).push(c); }
  return (x, y, z) => {
    if (y < 0 || y > H) return true;
    const cx = Math.floor(x / u), cz = Math.floor(z / u);
    if (cx < 0 || cz < 0 || cx >= w || cz >= d) return false;
    const i = cz * w + cx, g = grid[i];
    if (g === 0) {
      if (y < ground(x, z) || (dh.has(i) && y > ground(x, z) + dh.get(i))) return true;
      const cs = columnsAt.get(i);
      return cs !== undefined && cs.some((c) => columnContains(c, x, y, z));
    }
    if (g === 1) { const aps = room.windowCells.get(i); return aps === undefined || !aps.some((a) => windowContains(a, x, y, z)); }
    return y < sill[i] || y > head[i];
  };
}

export function buildSurfaces(room, mat) {
  const u = room.unit, H = room.ceiling;
  const pos = [], nor = [], uv = [], col = [], idx = [];
  const world = createWorld(room);
  // top of the room in cell (cx,cz): the ceiling, or the lintel for a doorway cell
  const topAt = (cx, cz) => { const h = room.doorHeights.get(cz * room.w + cx); return h === undefined ? H : Math.min(H, world.cellHeight(cx, cz, (cx + 0.5) * u, (cz + 0.5) * u) + h); };
  const colorFor = (n) => (n[1] > 0.5 ? mat.floor : n[1] < -0.5 ? mat.ceiling : mat.wall);

  // quad: origin o, edge vectors a and b, outward normal n
  function quad(o, a, b, n) {
    const la = Math.hypot(...a), lb = Math.hypot(...b);
    if (la < 1e-6 || lb < 1e-6) return;
    const na = Math.max(1, Math.ceil(la / STEP)), nb = Math.max(1, Math.ceil(lb / STEP));
    const axis = Math.abs(n[0]) > 0.5 ? 0 : Math.abs(n[1]) > 0.5 ? 1 : 2;
    const cr = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const flip = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0;
    const base = pos.length / 3;
    const c = colorFor(n);
    for (let j = 0; j <= nb; j++) {
      for (let i = 0; i <= na; i++) {
        const s = i / na, t = j / nb;
        const x = o[0] + a[0] * s + b[0] * t, y = o[1] + a[1] * s + b[1] * t, z = o[2] + a[2] * s + b[2] * t;
        pos.push(x, y, z); nor.push(...n); col.push(...c);
        uv.push(...tileUV(x, y, z, axis, mat.tileSize));
      }
    }
    for (let j = 0; j < nb; j++) {
      for (let i = 0; i < na; i++) {
        const p0 = base + j * (na + 1) + i, p1 = p0 + 1, p2 = p0 + na + 1, p3 = p2 + 1;
        if (flip) idx.push(p0, p2, p1, p1, p2, p3); else idx.push(p0, p1, p2, p1, p3, p2);
      }
    }
  }

  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let cz = 0; cz < room.d; cz++) {
    for (let cx = 0; cx < room.w; cx++) {
      const ch = room.plan[cz][cx];
      const x0 = cx * u, z0 = cz * u;
      if (ch === '.') {
        // floor: flat at the cell height, or tilted when the cell is part of a ramp
        const h = (x, z) => world.cellHeight(cx, cz, x, z);
        const y00 = h(x0, z0), y10 = h(x0 + u, z0), y01 = h(x0, z0 + u), y11 = h(x0 + u, z0 + u);
        const ay = y10 - y00, by = y01 - y00, nl = Math.hypot(ay * u, u * u, by * u);
        quad([x0, y00, z0], [u, ay, 0], [0, by, u], [-ay * u / nl, u * u / nl, -by * u / nl]);
        const top = topAt(cx, cz);
        quad([x0, top, z0], [u, 0, 0], [0, 0, u], [0, -1, 0]);
        const ramped = world.isRamp(cx, cz);
        for (const [dx, dz] of dirs) {
          const nc = cellAt(room, cx + dx, cz + dz);
          if (nc === 'out') continue;
          // lowest floor height along this edge (flat cell: the cell height)
          const eh = dx === 1 ? Math.min(y10, y11) : dx === -1 ? Math.min(y00, y01) : dz === 1 ? Math.min(y01, y11) : Math.min(y00, y10);
          const edge = dx === 1 ? { o: [x0 + u, eh, z0], a: [0, 0, u] } : dx === -1 ? { o: [x0, eh, z0], a: [0, 0, u] }
            : dz === 1 ? { o: [x0, eh, z0 + u], a: [u, 0, 0] } : { o: [x0, eh, z0], a: [u, 0, 0] };
          const n = [-dx, 0, -dz];
          if (nc === '.') { // lintel face: this cell is higher than its doorway neighbour
            const nt = topAt(cx + dx, cz + dz);
            if (nt < top - 1e-6) quad([edge.o[0], nt, edge.o[2]], edge.a, [0, top - nt, 0], n);
          }
          if (nc === '#') {
            const win = room.windowMouths.get(mouthKey((cz + dz) * room.w + cx + dx, dx, dz)); // a window or niche mouth: the wall is cut
            if (!win) quad(edge.o, edge.a, [0, top - eh, 0], n);
            else {
              if (win.sill > eh) quad(edge.o, edge.a, [0, win.sill - eh, 0], n);
              if (win.head < top) quad([edge.o[0], win.head, edge.o[2]], edge.a, [0, top - win.head, 0], n);
            }
          } else if (nc === '=') {
            const op = room.openings.get((cz + dz) * room.w + (cx + dx));
            if (op.sill > eh) quad(edge.o, edge.a, [0, op.sill - eh, 0], n);
            if (op.head < H) quad([edge.o[0], op.head, edge.o[2]], edge.a, [0, H - op.head, 0], n);
          } else if (nc === '.' && !ramped && !world.isRamp(cx + dx, cz + dz)) {
            // riser toward a lower flat neighbour (drawn by the higher cell; ramp sides are not supported)
            const nh = world.cellHeight(cx + dx, cz + dz, (cx + dx + 0.5) * u, (cz + dz + 0.5) * u);
            if (nh < y00 - 1e-6) {
              const ro = dx === 1 ? [x0 + u, nh, z0] : dx === -1 ? [x0, nh, z0] : dz === 1 ? [x0, nh, z0 + u] : [x0, nh, z0];
              quad(ro, edge.a, [0, y00 - nh, 0], [dx, 0, dz]);
            }
          }
        }
      } else if (ch === '=') {
        const op = room.openings.get(cz * room.w + cx);
        quad([x0, op.sill, z0], [u, 0, 0], [0, 0, u], [0, 1, 0]); // tunnel floor
        quad([x0, op.head, z0], [u, 0, 0], [0, 0, u], [0, -1, 0]); // tunnel ceiling
        for (const [dx, dz] of dirs) {
          if (cellAt(room, cx + dx, cz + dz) !== '#') continue;
          const edge = dx === 1 ? { o: [x0 + u, op.sill, z0], a: [0, 0, u] } : dx === -1 ? { o: [x0, op.sill, z0], a: [0, 0, u] }
            : dz === 1 ? { o: [x0, op.sill, z0 + u], a: [u, 0, 0] } : { o: [x0, op.sill, z0], a: [u, 0, 0] };
          quad(edge.o, edge.a, [0, op.head - op.sill, 0], [-dx, 0, -dz]);
        }
      }
    }
  }
  // Window and niche cavities (item 9). Face classes (item 5): sill and side reveals `reveal`, the cavity ceiling `soffit`, the back wall and the wall pieces above and below a mouth `wall`.
  for (const a of room.windowApertures) {
    const h = a.head - a.sill, dx = a.x1 - a.x0, dz = a.z1 - a.z0;
    quad([a.x0, a.sill, a.z0], [dx, 0, 0], [0, 0, dz], [0, 1, 0]); // sill
    quad([a.x0, a.head, a.z0], [dx, 0, 0], [0, 0, dz], [0, -1, 0]); // soffit
    const xPlane = (p, s) => quad([p, a.sill, a.z0], [0, 0, dz], [0, h, 0], [s, 0, 0]);
    const zPlane = (p, s) => quad([a.x0, a.sill, p], [dx, 0, 0], [0, h, 0], [0, 0, s]);
    if (a.across[0] === 1) { xPlane(a.x0, 1); xPlane(a.x1, -1); } else { zPlane(a.z0, 1); zPlane(a.z1, -1); } // reveals
    if (a.mode === 'niche') { // back wall: the far end of the cavity, facing the room
      const [ix, iz] = a.inward;
      if (ix === 1) xPlane(a.x1, -1); else if (ix === -1) xPlane(a.x0, 1); else if (iz === 1) zPlane(a.z1, -1); else zPlane(a.z0, 1);
    }
  }
  // Columns (item 8). Sides are `wall`, an exposed top is `floor`; item 5 adds the face class tag next to these colours.
  const normalize = (v) => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
  // one vertex per call; returns its index
  const vert = (p, n, c, st) => { pos.push(...p); nor.push(...n); col.push(...c); uv.push(...st); return pos.length / 3 - 1; };
  // a triangle whose winding agrees with the vertex normal n
  const tri = (a, b, c, n) => {
    const P = (k) => pos.slice(3 * k, 3 * k + 3), pa = P(a), pb = P(b), pc = P(c);
    const e1 = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]], e2 = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0) idx.push(a, c, b); else idx.push(a, b, c);
  };
  for (const c of room.columns) {
    const [cx, cz] = c.center, y0 = c.baseY, y1 = columnTop(c), h0 = c.baseSize / 2, h1 = c.topSize / 2;
    if (c.shape === 'square') {
      const s = 2 * h0;
      quad([cx + h0, y0, cz - h0], [0, 0, s], [0, c.height, 0], [1, 0, 0]);
      quad([cx - h0, y0, cz - h0], [0, 0, s], [0, c.height, 0], [-1, 0, 0]);
      quad([cx - h0, y0, cz + h0], [s, 0, 0], [0, c.height, 0], [0, 0, 1]);
      quad([cx - h0, y0, cz - h0], [s, 0, 0], [0, c.height, 0], [0, 0, -1]);
      if (y1 < H - 1e-6) quad([cx - h0, y1, cz - h0], [s, 0, 0], [0, 0, s], [0, 1, 0]);
      continue;
    }
    const R = columnMaxHalf(c), S = Math.max(24, Math.ceil(Math.PI * 2 * R / 0.25)); // arc segments of at most 0.25 m on the widest ring
    const rings = Math.max(1, Math.ceil(Math.hypot(h1 - h0, c.height) / STEP));
    const tiles = Math.max(1, Math.round(2 * Math.PI * ((h0 + h1) / 2) / mat.tileSize)); // whole tiles around, so the seam matches
    const slope = (h1 - h0) / c.height;
    const ringAt = [];
    for (let j = 0; j <= rings; j++) {
      const t = j / rings, r = h0 + (h1 - h0) * t, y = y0 + c.height * t, row = [];
      for (let k = 0; k <= S; k++) { // k = S repeats k = 0: the seam has its own vertices so the UVs can wrap
        const a = (2 * Math.PI * k) / S, ca = Math.cos(a), sa = Math.sin(a);
        row.push(vert([cx + r * ca, y, cz + r * sa], normalize([ca, -slope, sa]), mat.wall, [(k / S) * tiles, y / mat.tileSize]));
      }
      ringAt.push(row);
    }
    for (let j = 0; j < rings; j++) {
      for (let k = 0; k < S; k++) {
        const n = normalize([Math.cos(((k + 0.5) / S) * 2 * Math.PI), -slope, Math.sin(((k + 0.5) / S) * 2 * Math.PI)]);
        tri(ringAt[j][k], ringAt[j + 1][k], ringAt[j][k + 1], n);
        tri(ringAt[j][k + 1], ringAt[j + 1][k], ringAt[j + 1][k + 1], n);
      }
    }
    if (y1 < H - 1e-6) { // exposed top: a fan of concentric rings, so the light has samples across it
      const caps = Math.max(1, Math.ceil(h1 / STEP)), up = [0, 1, 0], top = [vert([cx, y1, cz], up, mat.floor, tileUV(cx, y1, cz, 1, mat.tileSize))]; // top[0] is the centre
      const ring = (i) => { const r = (h1 * i) / caps, row = []; for (let k = 0; k <= S; k++) { const a = (2 * Math.PI * k) / S, x = cx + r * Math.cos(a), z = cz + r * Math.sin(a); row.push(vert([x, y1, z], up, mat.floor, tileUV(x, y1, z, 1, mat.tileSize))); } return row; };
      let prev = null;
      for (let i = 1; i <= caps; i++) {
        const row = ring(i);
        for (let k = 0; k < S; k++) {
          if (!prev) tri(top[0], row[k], row[k + 1], up);
          else { tri(prev[k], row[k], prev[k + 1], up); tri(prev[k + 1], row[k], row[k + 1], up); }
        }
        prev = row;
      }
    }
  }
  return { pos, nor, uv, col, idx };
}

// Water covers every floor cell that has some floor below the water level.
export function buildWaterPlan(room) {
  const world = createWorld(room);
  const u = room.unit, y = room.waterLevel, pos = [], idx = [];
  for (let cz = 0; cz < room.d; cz++) {
    for (let cx = 0; cx < room.w; cx++) {
      if (room.plan[cz][cx] !== '.') continue;
      if (Math.min(world.cellHeight(cx, cz, cx * u, cz * u), world.cellHeight(cx, cz, (cx + 1) * u, (cz + 1) * u)) >= room.waterLevel) continue;
      const b = pos.length / 3, x0 = cx * u, z0 = cz * u;
      pos.push(x0, y, z0, x0 + u, y, z0, x0, y, z0 + u, x0 + u, y, z0 + u);
      idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }
  return { pos, idx };
}
