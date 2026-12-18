// Room -> triangle soup (positions, normals, UVs, albedo) + occupancy query.
// Pure: no THREE, no DOM. Units: metres. One plan character = room.unit metres.
import { cellAt, waterBodyAtCell } from './room.js';
import { tileUV } from './kit/tile-uv.js';
import { windowContains, mouthKey } from './window-row.js';
import { columnContains, columnFootprintCells, columnMaxHalf, columnTop, flareProfile } from './column.js';
import { applyFinishes, resolveFinishes } from './finishes.js';
import { componentFinishes, paintComponents, isTile } from './component-finishes.js';
import { createWorld } from './move/world.js';
import { archHeadAt, archLateral, archProfileSlice } from './door-profile.js';
import { spiralContains, spiralCoreCuts } from './spiral-stair.js';
import { footprintContains, capPoints, wallTopAt, slantTopAtS } from './wall-path.js';
import { ceilingOpenAt, ellipsePolygon, squareMinusEllipse } from './round-hole.js';
import { vaultHeightAt, vaultS, vaultCeilingAt } from './vault.js';

const STEP = 0.5; // max edge length of a sub-quad, so per-vertex indirect light has resolution

// Face class of every vertex, for materials (item 3) and layer views (item 28). Never renumber; a new class takes the next free id.
// Classes 8-12 mark every face of that component whatever its normal. Every new surface emitter must pass one of these ids.
export const FACE = Object.freeze({ floor: 0, ramp: 1, wall: 2, ceiling: 3, riser: 4, soffit: 5, lintel: 6, reveal: 7, column: 8, railing: 9, ladder: 10, spiralStair: 11, prop: 12 });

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
    const cx = Math.floor(x / u), cz = Math.floor(z / u), inPlan = cx >= 0 && cz >= 0 && cx < w && cz < d;
    if (y > H) return !(inPlan && (room.ceilingOpeningCells.has(cz * w + cx) || (room.ceilingEdgeCells.size > 0 && ceilingOpenAt(room, x, z)))); // open above a skylight (a round one: exact at its edge cells, K1)
    const hole = inPlan && room.floorOpeningCells.get(cz * w + cx); // no floor there: nothing is solid below it, unless it is a shaft with a bottom (item 19)
    if (hole && hole.bottomY !== undefined && y < hole.bottomY) return true;
    if (y < 0) return !hole;
    if (!inPlan) return false;
    const i = cz * w + cx, g = grid[i];
    if (g === 0) {
      if (!hole && y < ground(x, z)) return true;
      const vc = room.vaultCells.get(i);
      if (vc !== undefined && y > vaultHeightAt(vc.profile, vaultS(vc, x, z))) return true; // K4: under a vault ceiling
      const arch = room.archCells.get(i);
      if (arch) { if (y > arch.baseY + archHeadAt(arch.profile, archLateral(arch, x, z))) return true; } // the curved head, not its crown
      else if (dh.has(i) && y > ground(x, z) + dh.get(i)) return true;
      const cs = columnsAt.get(i);
      if (cs !== undefined && cs.some((c) => columnContains(c, x, y, z))) return true;
      const inBox = (b) => x >= b.x0 && x < b.x1 && z >= b.z0 && z < b.z1 && y >= b.y0 && y <= b.y1;
      const rs = room.railingCells.get(i), ls = room.ladderCells.get(i); // the posts and bar of a railing, the parts of a ladder; the gaps between them stay free for light
      const ss = room.spiralCells.get(i); // a spiral stair: the real treads and core, not its cylinder
      if (room.deckCells?.get(i)?.some(inBox)) return true;
      const ps = room.propCells.get(i); // a prop: its real boxes (the slats of a grille, not its envelope)
      const wp = room.wallPathCells?.get(i); // a wall path (item 16): its exact footprint
      if (wp !== undefined && wp.some((p) => y >= p.baseY && y <= wallTopAt(p, x, z) && footprintContains(p.prep, x, z))) return true;
      return (rs !== undefined && rs.some((b) => (b.slope === undefined ? inBox(b) : slopeBarContains(b, x, y, z)))) || (ls !== undefined && ls.some(inBox)) || (ss !== undefined && ss.some((s) => spiralContains(s, x, y, z))) || (ps !== undefined && ps.some(inBox));
    }
    if (g === 1) { const aps = room.windowCells.get(i); return aps === undefined || !aps.some((a) => windowContains(a, x, y, z)); }
    return y < sill[i] || y > head[i];
  };
}

// the leaning bar of a stairRailing (K2): inside its envelope box and between the top line and the top line minus its thickness
const slopeBarContains = (b, x, y, z) => {
  if (!(x >= b.x0 && x < b.x1 && z >= b.z0 && z < b.z1)) return false;
  const s = b.slope, top = s.top0 + (s.top1 - s.top0) * ((s.axis === 'x' ? x : z) - s.s0) / (s.s1 - s.s0);
  return y <= top && y >= top - s.t;
};

export function buildSurfaces(room, mat) {
  const u = room.unit, H = room.ceiling;
  const pos = [], nor = [], uv = [], col = [], idx = [], cls = [], wraps = []; // wraps: [first vertex, end, tiles around] of each wrapped surface
  const marks = []; // item 37: [first vertex, component object, class] of each component
  const world = createWorld(room);
  // top of the room in cell (cx,cz): the ceiling, or the lintel for a doorway cell
  const topAt = (cx, cz) => { const h = room.doorHeights.get(cz * room.w + cx); return h === undefined ? H : Math.min(H, world.cellHeight(cx, cz, (cx + 0.5) * u, (cz + 0.5) * u) + h); };
  const colorFor = (n) => (n[1] > 0.5 ? mat.floor : n[1] < -0.5 ? mat.ceiling : mat.wall);

  // quad: origin o, edge vectors a and b, outward normal n
  function quad(o, a, b, n, face) {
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
        pos.push(x, y, z); nor.push(...n); col.push(...c); cls.push(face);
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

  // one vertex per call; returns its index
  const vert = (p, n, c, st, face) => { pos.push(...p); nor.push(...n); col.push(...c); uv.push(...st); cls.push(face); return pos.length / 3 - 1; };
  // a triangle whose winding agrees with the vertex normal n
  const tri = (a, b, c, n) => {
    const P = (k) => pos.slice(3 * k, 3 * k + 3), pa = P(a), pb = P(b), pc = P(c);
    const e1 = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]], e2 = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0) idx.push(a, c, b); else idx.push(a, b, c);
  };
  // one flat triangle with its own vertices (tile UVs as for quad)
  function flatTri(p0, p1, p2, n, face) {
    const axis = Math.abs(n[0]) > 0.5 ? 0 : Math.abs(n[1]) > 0.5 ? 1 : 2, c = colorFor(n);
    const v = (p) => vert(p, n, c, tileUV(p[0], p[1], p[2], axis, mat.tileSize), face);
    tri(v(p0), v(p1), v(p2), n);
  }
  // Arches (item 10). Face classes: curved head `soffit`, the wall above a mouth `lintel`, side faces `reveal`.
  // The curved head under one cell: one strip per profile segment, extruded over the cell's depth along the passage.
  function archSoffit(arch, cx, cz) {
    const across = arch.axis === 'x', s0 = across ? cx * u - arch.x0 : cz * u - arch.z0;
    const sl = archProfileSlice(arch.profile, s0, s0 + u);
    for (let k = 0; k + 1 < sl.length; k++) {
      const [sa, ha] = sl[k], [sb, hb] = sl[k + 1], ds = sb - sa, dy = hb - ha, len = Math.hypot(ds, dy);
      if (len < 1e-9) continue;
      if (across) quad([arch.x0 + sa, arch.baseY + ha, cz * u], [ds, dy, 0], [0, 0, u], [dy / len, -ds / len, 0], FACE.soffit);
      else quad([cx * u, arch.baseY + ha, arch.z0 + sa], [0, dy, ds], [u, 0, 0], [0, -ds / len, dy / len], FACE.soffit);
    }
  }
  // The wall face of an ordinary cell (cx,cz) that looks at an arch cell: everything from the curve up to `top`.
  function archMouth(arch, cx, cz, dx, dz, top) {
    const across = arch.axis === 'x', s0 = across ? cx * u - arch.x0 : cz * u - arch.z0;
    const fixed = across ? (dz === 1 ? (cz + 1) * u : cz * u) : (dx === 1 ? (cx + 1) * u : cx * u);
    const P = (s, y) => (across ? [arch.x0 + s, y, fixed] : [fixed, y, arch.z0 + s]);
    const n = [-dx, 0, -dz], sl = archProfileSlice(arch.profile, s0, s0 + u);
    for (let k = 0; k + 1 < sl.length; k++) {
      const [sa, ha] = sl[k], [sb, hb] = sl[k + 1], ya = arch.baseY + ha, yb = arch.baseY + hb, ymax = Math.max(ya, yb);
      if (top - ymax > 1e-6) { const o = P(sa, ymax), e = P(sb, ymax); quad(o, [e[0] - o[0], 0, e[2] - o[2]], [0, top - ymax, 0], n, FACE.lintel); }
      if (Math.abs(ya - yb) > 1e-9) flatTri(P(sa, ya), P(sb, yb), P(ya < yb ? sa : sb, ymax), n, FACE.lintel); // between the curve and the rectangle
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
        const key = cz * room.w + cx, ramped = world.isRamp(cx, cz);
        if (!room.floorOpeningCells.has(key)) quad([x0, y00, z0], [u, ay, 0], [0, by, u], [-ay * u / nl, u * u / nl, -by * u / nl], ramped ? FACE.ramp : FACE.floor); // item 17: a floor hole has no floor
        else { const bottom = room.floorOpeningCells.get(key).bottomY; if (bottom !== undefined) quad([x0, bottom, z0], [u, 0, 0], [0, 0, u], [0, 1, 0], FACE.floor); } // item 19: the bottom of a shaft
        const top = topAt(cx, cz), arch = room.archCells.get(key);
        const edgeHole = room.ceilingEdgeCells.get(key); // K1: a round skylight cuts this cell: the ceiling is the cell minus the ellipse
        if (arch) archSoffit(arch, cx, cz); else if (edgeHole) {
          for (const piece of squareMinusEllipse(x0, x0 + u, z0, z0 + u, edgeHole.polygon ??= ellipsePolygon(edgeHole.ellipse))) for (let k = 1; k + 1 < piece.length; k++) flatTri([piece[0][0], top, piece[0][1]], [piece[k][0], top, piece[k][1]], [piece[k + 1][0], top, piece[k + 1][1]], [0, -1, 0], FACE.ceiling);
        } else if (!room.ceilingOpeningCells.has(key) && !room.vaultCells.has(key)) quad([x0, top, z0], [u, 0, 0], [0, 0, u], [0, -1, 0], room.doorHeights.has(key) ? FACE.soffit : FACE.ceiling); // item 17: a skylight has no ceiling
        for (const [dx, dz] of dirs) {
          const nc = cellAt(room, cx + dx, cz + dz);
          if (nc === 'out') continue;
          // lowest floor height along this edge (flat cell: the cell height)
          const eh = dx === 1 ? Math.min(y10, y11) : dx === -1 ? Math.min(y00, y01) : dz === 1 ? Math.min(y01, y11) : Math.min(y00, y10);
          const edge = dx === 1 ? { o: [x0 + u, eh, z0], a: [0, 0, u] } : dx === -1 ? { o: [x0, eh, z0], a: [0, 0, u] }
            : dz === 1 ? { o: [x0, eh, z0 + u], a: [u, 0, 0] } : { o: [x0, eh, z0], a: [u, 0, 0] };
          const n = [-dx, 0, -dz];
          // a light well over a skylight with depth: the wall from the ceiling up to its top, on every edge that leaves the hole, looking into it
          const well = room.ceilingOpeningCells.get(key);
          if (well?.topY !== undefined && room.ceilingOpeningCells.get((cz + dz) * room.w + cx + dx) !== well) quad([edge.o[0], top, edge.o[2]], edge.a, [0, well.topY - top, 0], n, FACE.reveal);
          // item 17: the edge of a floor hole (face class `reveal`): a wall from the bottom (y 0) up to the floor beside it, looking into the hole
          const nh = nc === '.' && !room.floorOpeningCells.has(cz * room.w + cx) ? room.floorOpeningCells.get((cz + dz) * room.w + cx + dx) : undefined, bottom = nh?.bottomY ?? 0;
          if (nh && y00 - bottom > 1e-6) { quad(dx === 1 ? [x0 + u, bottom, z0] : dx === -1 ? [x0, bottom, z0] : dz === 1 ? [x0, bottom, z0 + u] : [x0, bottom, z0], edge.a, [0, y00 - bottom, 0], [dx, 0, dz], nh.bottomY === undefined ? FACE.reveal : FACE.wall); continue; }
          const narch = nc === '.' ? room.archCells.get((cz + dz) * room.w + cx + dx) : undefined;
          if (narch) { // an arch cell next to this one: the face is cut along the curve (arch to arch: no face)
            if (!arch && (narch.axis === 'x' ? dz !== 0 : dx !== 0)) archMouth(narch, cx, cz, dx, dz, top);
          } else if (nc === '.') { // lintel face: this cell is higher than its doorway neighbour
            const nt = topAt(cx + dx, cz + dz);
            if (nt < top - 1e-6) quad([edge.o[0], nt, edge.o[2]], edge.a, [0, top - nt, 0], n, FACE.lintel);
          }
          if (nc === '#') {
            // beside an arch the wall ends at the spring line: the head height at this edge, not the crown
            const archSide = arch && (arch.axis === 'x' ? dx !== 0 : dz !== 0); // a side wall of an arch passage
            const wallTop = archSide ? arch.baseY + archHeadAt(arch.profile, archLateral(arch, edge.o[0], edge.o[2])) : top;
            const win = room.windowMouths.get(mouthKey((cz + dz) * room.w + cx + dx, dx, dz)); // a window or niche mouth: the wall is cut
            if (!win) quad(edge.o, edge.a, [0, wallTop - eh, 0], n, archSide ? FACE.reveal : FACE.wall);
            else {
              if (win.sill > eh) quad(edge.o, edge.a, [0, win.sill - eh, 0], n, FACE.wall);
              if (win.head < wallTop) quad([edge.o[0], win.head, edge.o[2]], edge.a, [0, wallTop - win.head, 0], n, FACE.wall);
            }
          } else if (nc === '=') {
            const op = room.openings.get((cz + dz) * room.w + (cx + dx));
            if (op.sill > eh) quad(edge.o, edge.a, [0, op.sill - eh, 0], n, FACE.wall);
            if (op.head < H) quad([edge.o[0], op.head, edge.o[2]], edge.a, [0, H - op.head, 0], n, FACE.wall);
          } else if (nc === '.' && !ramped && !world.isRamp(cx + dx, cz + dz)) {
            // riser toward a lower flat neighbour (drawn by the higher cell; ramp sides are not supported)
            const nh = world.cellHeight(cx + dx, cz + dz, (cx + dx + 0.5) * u, (cz + dz + 0.5) * u);
            if (nh < y00 - 1e-6) {
              const ro = dx === 1 ? [x0 + u, nh, z0] : dx === -1 ? [x0, nh, z0] : dz === 1 ? [x0, nh, z0 + u] : [x0, nh, z0];
              quad(ro, edge.a, [0, y00 - nh, 0], [dx, 0, dz], FACE.riser);
            }
          }
        }
      } else if (ch === '=') {
        const op = room.openings.get(cz * room.w + cx);
        quad([x0, op.sill, z0], [u, 0, 0], [0, 0, u], [0, 1, 0], FACE.reveal); // tunnel floor
        quad([x0, op.head, z0], [u, 0, 0], [0, 0, u], [0, -1, 0], FACE.soffit); // tunnel ceiling
        for (const [dx, dz] of dirs) {
          if (cellAt(room, cx + dx, cz + dz) !== '#') continue;
          const edge = dx === 1 ? { o: [x0 + u, op.sill, z0], a: [0, 0, u] } : dx === -1 ? { o: [x0, op.sill, z0], a: [0, 0, u] }
            : dz === 1 ? { o: [x0, op.sill, z0 + u], a: [u, 0, 0] } : { o: [x0, op.sill, z0], a: [u, 0, 0] };
          quad(edge.o, edge.a, [0, op.head - op.sill, 0], [-dx, 0, -dz], FACE.reveal);
        }
      }
    }
  }
  // Window and niche cavities (item 9). Face classes: sill and side reveals `reveal`, the cavity ceiling `soffit`, the back wall and the wall pieces above and below a mouth `wall`.
  for (const a of room.windowApertures) {
    const h = a.head - a.sill, dx = a.x1 - a.x0, dz = a.z1 - a.z0;
    if (a.slant > 0) { // K8: a niche whose side reveals lean in toward its back wall (it is `slant` m narrower on each side at the back)
      const alongX = a.across[0] === 1, [lo, hi] = alongX ? [a.x0, a.x1] : [a.z0, a.z1], [ix, iz] = a.inward, k = a.slant;
      const m = alongX ? (iz === 1 ? a.z0 : a.z1) : (ix === 1 ? a.x0 : a.x1), b = alongX ? (iz === 1 ? a.z1 : a.z0) : (ix === 1 ? a.x1 : a.x0);
      const P = (s, y, d) => (alongX ? [s, y, d] : [d, y, s]), mid = P((lo + hi) / 2, (a.sill + a.head) / 2, (m + b) / 2);
      const face = (p0, p1, p2, p3, n, cls) => { flatTri(p0, p1, p2, n, cls); flatTri(p0, p2, p3, n, cls); };
      const into = (p0, p1, p3) => { // the unit normal of the quad p0 p1 .. p3 on the side that faces the middle of the cavity
        const e = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], f = [p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]];
        let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; const l = Math.hypot(...n); n = n.map((v) => v / l);
        return n[0] * (mid[0] - p0[0]) + n[1] * (mid[1] - p0[1]) + n[2] * (mid[2] - p0[2]) < 0 ? n.map((v) => -v) : n;
      };
      for (const [s0, s1] of [[lo, lo + k], [hi, hi - k]]) { const q = [P(s0, a.sill, m), P(s1, a.sill, b), P(s1, a.head, b), P(s0, a.head, m)]; face(...q, into(q[0], q[1], q[3]), FACE.reveal); }
      face(P(lo, a.sill, m), P(hi, a.sill, m), P(hi - k, a.sill, b), P(lo + k, a.sill, b), [0, 1, 0], FACE.reveal);
      face(P(lo, a.head, m), P(hi, a.head, m), P(hi - k, a.head, b), P(lo + k, a.head, b), [0, -1, 0], FACE.soffit);
      face(P(lo + k, a.sill, b), P(hi - k, a.sill, b), P(hi - k, a.head, b), P(lo + k, a.head, b), alongX ? [0, 0, -iz] : [-ix, 0, 0], FACE.wall);
      continue;
    }
    quad([a.x0, a.sill, a.z0], [dx, 0, 0], [0, 0, dz], [0, 1, 0], FACE.reveal); // sill
    quad([a.x0, a.head, a.z0], [dx, 0, 0], [0, 0, dz], [0, -1, 0], FACE.soffit); // soffit
    const xPlane = (p, s, face) => quad([p, a.sill, a.z0], [0, 0, dz], [0, h, 0], [s, 0, 0], face);
    const zPlane = (p, s, face) => quad([a.x0, a.sill, p], [dx, 0, 0], [0, h, 0], [0, 0, s], face);
    const [side, lo, hi] = a.across[0] === 1 ? [xPlane, a.x0, a.x1] : [zPlane, a.z0, a.z1];
    side(lo, 1, FACE.reveal); side(hi, -1, FACE.reveal); // reveals
    if (a.mode === 'niche') { // back wall: the far end of the cavity, facing the room
      const [ix, iz] = a.inward;
      (ix !== 0 ? xPlane : zPlane)(ix === 1 ? a.x1 : ix === -1 ? a.x0 : iz === 1 ? a.z1 : a.z0, -(ix || iz), FACE.wall);
    }
  }
  // Columns (item 8). Sides take the wall colour, an exposed top the floor colour; every face is class `column`.
  const normalize = (v) => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
  for (const c of room.columns) {
    marks.push([pos.length / 3, c, 'column']);
    const [cx, cz] = c.center, y0 = c.baseY, y1 = columnTop(c), h0 = c.baseSize / 2, h1 = c.topSize / 2;
    if (c.shape === 'square') {
      const s = 2 * h0;
      quad([cx + h0, y0, cz - h0], [0, 0, s], [0, c.height, 0], [1, 0, 0], FACE.column);
      quad([cx - h0, y0, cz - h0], [0, 0, s], [0, c.height, 0], [-1, 0, 0], FACE.column);
      quad([cx - h0, y0, cz + h0], [s, 0, 0], [0, c.height, 0], [0, 0, 1], FACE.column);
      quad([cx - h0, y0, cz - h0], [s, 0, 0], [0, c.height, 0], [0, 0, -1], FACE.column);
      if (y1 < H - 1e-6) quad([cx - h0, y1, cz - h0], [s, 0, 0], [0, 0, s], [0, 1, 0], FACE.column);
      continue;
    }
    const R = columnMaxHalf(c), S = Math.max(24, Math.ceil(Math.PI * 2 * R / 0.25)); // arc segments of at most 0.25 m on the widest ring
    const fp = c.flare > 1 ? flareProfile(c) : null; // K4: the rings follow the flare polyline
    const rings = fp ? fp.length - 1 : Math.max(1, Math.ceil(Math.hypot(h1 - h0, c.height) / STEP));
    const segSlope = (j) => (fp ? (fp[j + 1][1] - fp[j][1]) / (c.height * (fp[j + 1][0] - fp[j][0])) : (h1 - h0) / c.height);
    const tiles = Math.max(1, Math.round(2 * Math.PI * ((h0 + h1) / 2) / mat.tileSize)); // whole tiles around, so the seam matches
    const first = pos.length / 3;
    const slope = (h1 - h0) / c.height;
    const ringAt = [];
    for (let j = 0; j <= rings; j++) {
      const t = fp ? fp[j][0] : j / rings, r = fp ? fp[j][1] : h0 + (h1 - h0) * t, y = y0 + c.height * t, row = [], rs = fp ? (segSlope(Math.max(0, j - 1)) + segSlope(Math.min(rings - 1, j))) / 2 : slope;
      for (let k = 0; k <= S; k++) { // k = S repeats k = 0: the seam has its own vertices so the UVs can wrap
        const a = (2 * Math.PI * k) / S, ca = Math.cos(a), sa = Math.sin(a);
        row.push(vert([cx + r * ca, y, cz + r * sa], normalize([ca, -rs, sa]), mat.wall, [(k / S) * tiles, y / mat.tileSize], FACE.column));
      }
      ringAt.push(row);
    }
    wraps.push([first, pos.length / 3, tiles]);
    for (let j = 0; j < rings; j++) {
      for (let k = 0; k < S; k++) {
        const n = normalize([Math.cos(((k + 0.5) / S) * 2 * Math.PI), -segSlope(j), Math.sin(((k + 0.5) / S) * 2 * Math.PI)]);
        tri(ringAt[j][k], ringAt[j + 1][k], ringAt[j][k + 1], n);
        tri(ringAt[j][k + 1], ringAt[j + 1][k], ringAt[j + 1][k + 1], n);
      }
    }
    if (y1 < H - 1e-6) { // exposed top: a fan of concentric rings, so the light has samples across it
      const caps = Math.max(1, Math.ceil(h1 / STEP)), up = [0, 1, 0], top = [vert([cx, y1, cz], up, mat.floor, tileUV(cx, y1, cz, 1, mat.tileSize), FACE.column)]; // top[0] is the centre
      const ring = (i) => { const r = (h1 * i) / caps, row = []; for (let k = 0; k <= S; k++) { const a = (2 * Math.PI * k) / S, x = cx + r * Math.cos(a), z = cz + r * Math.sin(a); row.push(vert([x, y1, z], up, mat.floor, tileUV(x, y1, z, 1, mat.tileSize), FACE.column)); } return row; };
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
  // Railings (item 14). Posts show four sides (the foot is on the floor, the head is under the bar); the bar shows its four sides, its top and
  // the underside between the posts. Every face is class `railing`.
  const boxSides = (b) => {
    const dx = b.x1 - b.x0, dy = b.y1 - b.y0, dz = b.z1 - b.z0;
    quad([b.x1, b.y0, b.z0], [0, 0, dz], [0, dy, 0], [1, 0, 0], FACE.railing);
    quad([b.x0, b.y0, b.z0], [0, 0, dz], [0, dy, 0], [-1, 0, 0], FACE.railing);
    quad([b.x0, b.y0, b.z1], [dx, 0, 0], [0, dy, 0], [0, 0, 1], FACE.railing);
    quad([b.x0, b.y0, b.z0], [dx, 0, 0], [0, dy, 0], [0, 0, -1], FACE.railing);
  };
  for (const r of room.railings) {
    marks.push([pos.length / 3, r, 'railing']);
    for (const p of r.posts) boxSides(p);
    const bar = r.bar;
    if (r.sloped) { // K2: the bar leans from one end to the other; two sides, two end caps, a top and an underside, all one piece
      const sl = bar.slope, ax = sl.axis === 'x', a0 = ax ? bar.x0 : bar.z0, a1 = ax ? bar.x1 : bar.z1, L = a1 - a0, tA0 = sl.top0 + (sl.top1 - sl.top0) * (a0 - sl.s0) / (sl.s1 - sl.s0), tA1 = sl.top0 + (sl.top1 - sl.top0) * (a1 - sl.s0) / (sl.s1 - sl.s0), dy = tA1 - tA0, t = sl.t;
      const along = ax ? [L, dy, 0] : [0, dy, L], acrossV = ax ? [0, 0, bar.z1 - bar.z0] : [bar.x1 - bar.x0, 0, 0];
      const P = (a, y, c) => (ax ? [a, y, c] : [c, y, a]), c0 = ax ? bar.z0 : bar.x0, c1 = ax ? bar.z1 : bar.x1, nl = Math.hypot(dy, L), nt = ax ? [-dy / nl, L / nl, 0] : [0, L / nl, -dy / nl];
      quad(P(a0, tA0 - t, c1), along, [0, t, 0], ax ? [0, 0, 1] : [1, 0, 0], FACE.railing);
      quad(P(a0, tA0 - t, c0), along, [0, t, 0], ax ? [0, 0, -1] : [-1, 0, 0], FACE.railing);
      quad(P(a0, tA0 - t, c0), acrossV, [0, t, 0], ax ? [-1, 0, 0] : [0, 0, -1], FACE.railing);
      quad(P(a1, tA1 - t, c0), acrossV, [0, t, 0], ax ? [1, 0, 0] : [0, 0, 1], FACE.railing);
      quad(P(a0, tA0, c0), along, acrossV, nt, FACE.railing);
      quad(P(a0, tA0 - t, c0), along, acrossV, nt.map((v) => -v), FACE.railing);
      continue;
    }
    boxSides(r.bar);
    quad([bar.x0, bar.y1, bar.z0], [bar.x1 - bar.x0, 0, 0], [0, 0, bar.z1 - bar.z0], [0, 1, 0], FACE.railing);
    for (let k = 0; k + 1 < r.posts.length; k++) { // the open underside between two posts
      const a = r.posts[k], b = r.posts[k + 1], x0 = r.axis === 'x' ? a.x1 : bar.x0, x1 = r.axis === 'x' ? b.x0 : bar.x1, z0 = r.axis === 'x' ? bar.z0 : a.z1, z1 = r.axis === 'x' ? bar.z1 : b.z0;
      quad([x0, bar.y0, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], [0, -1, 0], FACE.railing);
    }
  }
  // Ladders (item 15). One AABB face at a time; a face can have y ranges left out where another part is joined to it, so no cap is buried.
  // faceOf and faceCut take the face class: ladders and props share them.
  const faceOf = (b, ax, sg, face, ya = b.y0, yb = b.y1) => {
    if (!(yb - ya > 1e-9)) return;
    if (ax === 'x') quad([sg > 0 ? b.x1 : b.x0, ya, b.z0], [0, 0, b.z1 - b.z0], [0, yb - ya, 0], [sg, 0, 0], face);
    else if (ax === 'z') quad([b.x0, ya, sg > 0 ? b.z1 : b.z0], [b.x1 - b.x0, 0, 0], [0, yb - ya, 0], [0, 0, sg], face);
    else quad([b.x0, sg > 0 ? b.y1 : b.y0, b.z0], [b.x1 - b.x0, 0, 0], [0, 0, b.z1 - b.z0], [0, sg, 0], face);
  };
  const faceCut = (b, ax, sg, face, cuts) => { // a vertical face without the (sorted, disjoint) y intervals in `cuts`
    let y = b.y0;
    for (const [c0, c1] of cuts) { faceOf(b, ax, sg, face, y, c0); y = c1; }
    faceOf(b, ax, sg, face, y, b.y1);
  };
  for (const r of room.ladders) {
    marks.push([pos.length / 3, r, 'ladder']);
    const lat = r.ns ? 'x' : 'z', dep = r.ns ? 'z' : 'x', toLow = r.sg, toWall = -r.sg; // the sign, on the depth axis, of the way to the low floor
    const rungCuts = r.steps.map((b) => [b.y0, b.y1]), bracketCut = [[r.brackets[0].y0, r.brackets[0].y1]];
    r.uprights.forEach((b, n) => {
      const inner = n === 0 ? 1 : -1; // the face that looks at the other upright
      faceCut(b, lat, inner, FACE.ladder, rungCuts); faceOf(b, lat, -inner, FACE.ladder);
      faceOf(b, dep, toLow, FACE.ladder); faceCut(b, dep, toWall, FACE.ladder, bracketCut);
      if (!r.hoop) faceOf(b, 'y', 1, FACE.ladder);
    });
    for (const b of r.legs) for (const ax of ['x', 'z']) for (const sd of [-1, 1]) faceOf(b, ax, sd, FACE.ladder);
    if (r.hoop) { // the half circles, from the upright (angle 0) over to the leg (angle 180 degrees)
      const { c, nc, sg, dc, R, t, y, spans } = r.hoop, N = 10;
      const P = (s, a, rad) => { const d = dc - R + rad * Math.cos(a), h = y + rad * Math.sin(a); return r.ns ? [c + s, h, nc + sg * d] : [nc + sg * d, h, c + s]; };
      const radial = (a, out) => (r.ns ? [0, out * Math.sin(a), out * sg * Math.cos(a)] : [out * sg * Math.cos(a), out * Math.sin(a), 0]);
      const strip = (p0, p1, p2, p3, n) => { flatTri(p0, p1, p2, n, FACE.ladder); flatTri(p0, p2, p3, n, FACE.ladder); };
      for (const [s0, s1] of spans) for (let k = 0; k < N; k++) {
        const a = (Math.PI * k) / N, b = (Math.PI * (k + 1)) / N, m = (a + b) / 2, hi = R + t / 2, lo = R - t / 2;
        strip(P(s0, a, hi), P(s1, a, hi), P(s1, b, hi), P(s0, b, hi), radial(m, 1));
        strip(P(s0, a, lo), P(s1, a, lo), P(s1, b, lo), P(s0, b, lo), radial(m, -1));
        for (const [s, sd] of [[s0, -1], [s1, 1]]) strip(P(s, a, lo), P(s, a, hi), P(s, b, hi), P(s, b, lo), r.ns ? [sd, 0, 0] : [0, 0, sd]);
      }
    }
    for (const b of r.steps) { faceOf(b, dep, toLow, FACE.ladder); faceOf(b, dep, toWall, FACE.ladder); faceOf(b, 'y', 1, FACE.ladder); faceOf(b, 'y', -1, FACE.ladder); }
    for (const b of r.brackets) { faceOf(b, lat, 1, FACE.ladder); faceOf(b, lat, -1, FACE.ladder); faceOf(b, 'y', 1, FACE.ladder); faceOf(b, 'y', -1, FACE.ladder); }
  }
  // Spiral stairs (item 18). Every tread is a prism over slices of two shared rings: top and bottom (the radial strips give the light samples across a wide tread),
  // the outer chord wall of each slice, and the two radial end faces. The core shows only the parts of its chord walls that no tread is joined to, and a cap on top.
  // Every face is class `spiralStair`.
  const hsub = (v) => Math.max(1, Math.ceil(v / STEP));
  for (const s of room.spiralStairs) {
    marks.push([pos.length / 3, s, 'spiralStair']);
    const { S, q, ringIn, ringOut, treads } = s, lerp = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], K = hsub(s.radius - s.coreRadius);
    // the outward horizontal unit normal of chord j of a ring, from the chord itself (the one of its two perpendiculars that points away from the centre)
    const chordN = (ring, j) => { const p = ring[j], q2 = ring[(j + 1) % S], ex = q2[0] - p[0], ez = q2[1] - p[1], l = Math.hypot(ex, ez), nx = ez / l, nz = -ex / l; return nx * ((p[0] + q2[0]) / 2 - s.center[0]) + nz * ((p[1] + q2[1]) / 2 - s.center[1]) > 0 ? [nx, nz] : [-nx, -nz]; };
    treads.forEach((tr, k) => {
      for (let n = 0; n < q; n++) {
        const j = (k * q + n) % S, j2 = (j + 1) % S;
        for (let m = 0; m < K; m++) { // the top and the underside, in K radial strips
          const a0 = lerp(ringIn[j], ringOut[j], m / K), a1 = lerp(ringIn[j], ringOut[j], (m + 1) / K), b0 = lerp(ringIn[j2], ringOut[j2], m / K), b1 = lerp(ringIn[j2], ringOut[j2], (m + 1) / K);
          for (const [y, nn] of [[tr.y1, [0, 1, 0]], [tr.y0, [0, -1, 0]]]) {
            const P3 = (p) => [p[0], y, p[1]];
            flatTri(P3(a0), P3(a1), P3(b0), nn, FACE.spiralStair); flatTri(P3(b0), P3(a1), P3(b1), nn, FACE.spiralStair);
          }
        }
        const [mx, mz] = chordN(ringOut, j);
        quad([ringOut[j][0], tr.y0, ringOut[j][1]], [ringOut[j2][0] - ringOut[j][0], 0, ringOut[j2][1] - ringOut[j][1]], [0, tr.y1 - tr.y0, 0], [mx, 0, mz], FACE.spiralStair);
      }
      for (const [j, sg] of [[(k * q) % S, -1], [(k * q + q) % S, 1]]) { // the two radial end faces; their normal runs along the turn
        const vx = ringOut[j][0] - ringIn[j][0], vz = ringOut[j][1] - ringIn[j][1], vl = Math.hypot(vx, vz), nn = [-vz / vl * s.sign * sg, 0, vx / vl * s.sign * sg]; // along the turn, from the real radial edge
        quad([ringIn[j][0], tr.y0, ringIn[j][1]], [ringOut[j][0] - ringIn[j][0], 0, ringOut[j][1] - ringIn[j][1]], [0, tr.y1 - tr.y0, 0], nn, FACE.spiralStair);
      }
    });
    for (let j = 0; j < S; j++) { // the core's chord walls, cut where a tread is joined
      const j2 = (j + 1) % S, [mx, mz] = chordN(ringIn, j);
      let y = s.baseY;
      const wall = (ya, yb) => { if (yb - ya > 1e-9) quad([ringIn[j][0], ya, ringIn[j][1]], [ringIn[j2][0] - ringIn[j][0], 0, ringIn[j2][1] - ringIn[j][1]], [0, yb - ya, 0], [mx, 0, mz], FACE.spiralStair); };
      for (const [c0, c1] of spiralCoreCuts(s, j)) { wall(y, c0); y = c1; }
      wall(y, s.topY);
    }
    const rings = hsub(s.coreRadius), [cx, cz] = s.center, up = [0, 1, 0]; // the cap: concentric copies of the inner ring, so the light has samples across it
    const at = (j, f) => [cx + (ringIn[j][0] - cx) * f, s.topY, cz + (ringIn[j][1] - cz) * f];
    for (let j = 0; j < S; j++) {
      const j2 = (j + 1) % S;
      for (let i = 0; i < rings; i++) {
        const f0 = i / rings, f1 = (i + 1) / rings;
        if (i === 0) flatTri(at(j, 0), at(j, f1), at(j2, f1), up, FACE.spiralStair);
        else { flatTri(at(j, f0), at(j, f1), at(j2, f0), up, FACE.spiralStair); flatTri(at(j2, f0), at(j, f1), at(j2, f1), up, FACE.spiralStair); }
      }
    }
  }
  const subtractRects = (rect, cuts) => {
    let rects = [rect];
    for (const c of cuts) {
      const next = [];
      for (const r of rects) {
        const ix0 = Math.max(r[0], c[0]), ix1 = Math.min(r[2], c[2]);
        const iz0 = Math.max(r[1], c[1]), iz1 = Math.min(r[3], c[3]);
        if (ix1 <= ix0 + 1e-6 || iz1 <= iz0 + 1e-6) { next.push(r); continue; }
        if (ix0 > r[0] + 1e-6) next.push([r[0], r[1], ix0, r[3]]);
        if (ix1 < r[2] - 1e-6) next.push([ix1, r[1], r[2], r[3]]);
        if (iz0 > r[1] + 1e-6) next.push([ix0, r[1], ix1, iz0]);
        if (iz1 < r[3] - 1e-6) next.push([ix0, iz1, ix1, r[3]]);
      }
      rects = next;
      if (!rects.length) break;
    }
    return rects;
  };
  const decks = room.decks ?? [];
  const stairSoffitRects = (b) => {
    const cuts = [];
    for (const o of decks) {
      if (o === b || !(o.y0 < b.y0 - 1e-6 && o.y1 >= b.y0 - 1e-6)) continue;
      if (o.x1 > b.x0 + 1e-6 && o.x0 < b.x1 - 1e-6 && o.z1 > b.z0 + 1e-6 && o.z0 < b.z1 - 1e-6) cuts.push([o.x0, o.z0, o.x1, o.z1]);
    }
    const cx0 = Math.floor(b.x0 / u), cx1 = Math.ceil(b.x1 / u) - 1;
    const cz0 = Math.floor(b.z0 / u), cz1 = Math.ceil(b.z1 / u) - 1;
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const x0 = cx * u, z0 = cz * u;
        if (cx < 0 || cz < 0 || cx >= room.w || cz >= room.d || room.plan[cz][cx] !== '.') { cuts.push([x0, z0, x0 + u, z0 + u]); continue; }
        if (room.floorOpeningCells.has(cz * room.w + cx)) continue;
        const floorY = world.isRamp(cx, cz)
          ? Math.min(world.cellHeight(cx, cz, x0, z0), world.cellHeight(cx, cz, x0 + u, z0), world.cellHeight(cx, cz, x0, z0 + u), world.cellHeight(cx, cz, x0 + u, z0 + u))
          : world.cellHeight(cx, cz, x0 + u / 2, z0 + u / 2);
        if (floorY >= b.y0 - 1e-6) cuts.push([x0, z0, x0 + u, z0 + u]);
      }
    }
    return subtractRects([b.x0, b.z0, b.x1, b.z1], cuts);
  };
  for (const b of decks) {
    for (const sg of [-1, 1]) {
      faceOf(b, 'x', sg, FACE.wall);
      // A full interior face puts the low-resolution light sample inside the preceding tread.
      if (!b.riseDir || b.lastTread && sg === b.riseDir) faceOf(b, 'z', sg, FACE.wall);
      else if (sg === -b.riseDir) faceOf(b, 'z', sg, FACE.riser, b.y1 - 0.25);
    }
    faceOf(b, 'y', 1, FACE.floor);
    if (b.y0 > 0) {
      if (!b.riseDir) faceOf(b, 'y', -1, FACE.soffit);
      else for (const [x0, z0, x1, z1] of stairSoffitRects(b)) quad([x0, b.y0, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], [0, -1, 0], FACE.soffit);
    }
  }
  // Small props (item 20): every part is one box. A block has no underside (it stands on the floor); a grille has none for its lowest slat when it sits on the floor, and no face on
  // the wall it is fixed to. Every face is class `prop`.
  for (const p of room.props) {
    marks.push([pos.length / 3, p, 'prop']);
    const grille = p.kind === 'grille', backAx = p.ns ? 'z' : 'x';
    p.parts.forEach((b, k) => {
      for (const ax of ['x', 'z']) for (const sg of [-1, 1]) { if (grille && ax === backAx && sg === -p.sgn) continue; faceOf(b, ax, sg, FACE.prop); }
      faceOf(b, 'y', 1, FACE.prop);
      if (grille && !(k === 0 && p.lift === 0)) faceOf(b, 'y', -1, FACE.prop);
    });
  }
  // Round props (K5) and wall pipes (K6): surfaces of revolution drawn as grids of vertices (class `prop`, the colour of a wall; tile UVs by the dominant axis of the normal).
  const gridMesh = (nu, nv, at, closeU) => { // at(i, j) -> [position, normal]; i runs along u (0..nu), j along v (0..nv)
    const v = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const [p, n] = at(i, j), ax = Math.abs(n[0]) > 0.5 ? 0 : Math.abs(n[1]) > 0.5 ? 1 : 2; v.push(vert(p, n, mat.wall, tileUV(p[0], p[1], p[2], ax, mat.tileSize), FACE.prop)); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = v[j * (nu + 1) + i], b = v[j * (nu + 1) + i + 1], c = v[(j + 1) * (nu + 1) + i], d = v[(j + 1) * (nu + 1) + i + 1], n = [0, 0, 0];
      for (const k of [a, b, c, d]) for (let t = 0; t < 3; t++) n[t] += nor[3 * k + t];
      tri(a, b, c, n); tri(b, d, c, n);
    }
  };
  const discMesh = (cx, y, cz, r, n, up) => { const cc = vert([cx, y, cz], [0, up, 0], mat.floor, tileUV(cx, y, cz, 1, mat.tileSize), FACE.prop), ring = []; for (let k = 0; k <= n; k++) { const a = (2 * Math.PI * k) / n, p = [cx + r * Math.cos(a), y, cz + r * Math.sin(a)]; ring.push(vert(p, [0, up, 0], mat.floor, tileUV(p[0], y, p[2], 1, mat.tileSize), FACE.prop)); } for (let k = 0; k < n; k++) tri(cc, ring[k], ring[k + 1], [0, up, 0]); };
  for (const o of room.roundProps ?? []) {
    marks.push([pos.length / 3, o, 'prop']);
    const [cx, cz] = o.center, r = o.radius, y0 = o.baseY, S = 24;
    if (o.kind === 'ball') {
      gridMesh(S, 12, (i, j) => { const th = (Math.PI * j) / 12, ph = (2 * Math.PI * i) / S, n = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)]; return [[cx + r * n[0], y0 + r + r * n[1], cz + r * n[2]], n]; });
    } else if (o.kind === 'pot') {
      const rb = 0.7 * r, h = o.tall, dr = r - rb, nl = Math.hypot(h, dr);
      if (o.lift > 0) discMesh(cx, y0, cz, rb, S, -1); // a floating pot is seen from below
      gridMesh(S, 1, (i, j) => { const ph = (2 * Math.PI * i) / S, rr = j === 0 ? rb : r; return [[cx + rr * Math.cos(ph), y0 + j * h, cz + rr * Math.sin(ph)], [(h / nl) * Math.cos(ph), -dr / nl, (h / nl) * Math.sin(ph)]]; });
      discMesh(cx, y0 + h, cz, r, S, 1);
    } else { // ring: a torus lying flat
      const R = r - o.tube, t = o.tube;
      gridMesh(32, 12, (i, j) => { const ph = (2 * Math.PI * i) / 32, ps = (2 * Math.PI * j) / 12, n = [Math.cos(ps) * Math.cos(ph), Math.sin(ps), Math.cos(ps) * Math.sin(ph)]; return [[cx + (R + t * Math.cos(ps)) * Math.cos(ph), y0 + t + t * Math.sin(ps), cz + (R + t * Math.cos(ps)) * Math.sin(ph)], n]; });
    }
  }
  for (const o of room.pipes ?? []) {
    marks.push([pos.length / 3, o, 'prop']);
    const [wx, wz] = o.wall, [ix, iz] = o.inward, r = o.radius, y = o.baseY + r, L = o.length, S = 16, ax = Math.abs(iz), az = Math.abs(ix); // y: the pipe axis; ax, az: the across direction
    const at = (s, a) => [wx + ix * s + ax * a, wz + iz * s + az * a]; // s: along the pipe from the wall face, a: across
    gridMesh(S, 1, (i, j) => { const ph = (2 * Math.PI * i) / S, c = Math.cos(ph), sn = Math.sin(ph), q = at(j * L, r * c); return [[q[0], y + r * sn, q[1]], [ax * c + ix * 0, sn, az * c]]; });
    { // the end cap: a disc facing out of the pipe's end, along the inward axis
      const e = at(L, 0), n = [ix, 0, iz], ring = [], cc = vert([e[0], y, e[1]], n, mat.wall, tileUV(e[0], y, e[1], Math.abs(ix) > 0.5 ? 0 : 2, mat.tileSize), FACE.prop);
      for (let k = 0; k <= S; k++) { const ph = (2 * Math.PI * k) / S, q = at(L, r * Math.cos(ph)); ring.push(vert([q[0], y + r * Math.sin(ph), q[1]], n, mat.wall, tileUV(q[0], y + r * Math.sin(ph), q[1], Math.abs(ix) > 0.5 ? 0 : 2, mat.tileSize), FACE.prop)); }
      for (let k = 0; k < S; k++) tri(cc, ring[k], ring[k + 1], n);
    }
    if (o.streamR > 0) { // the falling water: a thin column from under the pipe's end to the floor
      const e = at(Math.max(L - r, 0), 0), sr = o.streamR, yt = y - r, yb = o.floorY, SS = 10;
      gridMesh(SS, 1, (i, j) => { const ph = (2 * Math.PI * i) / SS; return [[e[0] + sr * Math.cos(ph), j === 0 ? yt : yb, e[1] + sr * Math.sin(ph)], [Math.cos(ph), 0, Math.sin(ph)]]; });
    }
  }
  // Vault ceilings (K4): the curved strips (class ceiling, one strip per cell along the vault and per profile segment) and the vertical closures (class soffit) on every edge whose neighbour is not wall.
  for (const v of room.vaults ?? []) {
    marks.push([pos.length / 3, v, 'vault']);
    const p = v.profile, lat = (s) => v.L0 + v.dir * s, xzAt = (l, c) => (v.latAxis === 'x' ? [l, c] : [c, l]);
    const [i0, i1] = v.latAxis === 'x' ? [v.z0, v.z1] : [v.x0, v.x1];
    for (let c = i0; c <= i1; c++) for (let k = 0; k + 1 < p.length; k++) {
      const [sa, ha] = p[k], [sb, hb] = p[k + 1], ds = sb - sa, dh = hb - ha, len = Math.hypot(ds, dh), nl = (v.dir > 0 ? dh : -dh) / len, ny = -ds / len;
      const o = v.latAxis === 'x' ? [lat(sa), ha, c * u] : [c * u, ha, lat(sa)];
      quad(o, v.latAxis === 'x' ? [0, 0, u] : [u, 0, 0], v.latAxis === 'x' ? [v.dir * ds, dh, 0] : [0, dh, v.dir * ds], v.latAxis === 'x' ? [nl, ny, 0] : [0, ny, nl], ny < -0.5 ? FACE.ceiling : FACE.soffit); // a steep facet of a cove or barrel is a soffit (same finish): class ceiling means "faces down"
    }
    const own = (x, z) => vaultHeightAt(p, vaultS(v, x, z));
    for (let cz = v.z0; cz <= v.z1; cz++) for (let cx = v.x0; cx <= v.x1; cx++) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, nz = cz + dz;
      if (room.vaultCells.get(nz * room.w + nx) === v || room.plan[nz][nx] === '#') continue;
      const nbr = (x, z) => (room.vaultCells.has(nz * room.w + nx) ? vaultCeilingAt(room, x + dx * 1e-4, z + dz * 1e-4) : topAt(nx, nz)), nn = [dx, 0, dz];
      const strip = (a, b, la, lb, ua, ub) => { // a, b: the two ends of a piece of edge [x, z]; la, lb own ceiling; ua, ub the neighbour's
        ua = Math.max(ua, la); ub = Math.max(ub, lb);
        if (ua - la < 1e-6 && ub - lb < 1e-6) return;
        const P = [[a[0], la, a[1]], [b[0], lb, b[1]], [b[0], ub, b[1]], [a[0], ua, a[1]]];
        flatTri(P[0], P[1], P[2], nn, FACE.soffit); flatTri(P[0], P[2], P[3], nn, FACE.soffit);
      };
      const alongLat = v.latAxis === 'x' ? dx === 0 : dz === 0; // the edge runs along the lateral axis (the neighbour is along the vault)
      if (alongLat) {
        const ic = v.latAxis === 'x' ? (dz === 1 ? (cz + 1) * u : cz * u) : (dx === 1 ? (cx + 1) * u : cx * u), c0 = (v.latAxis === 'x' ? cx : cz) * u;
        const sa = Math.min(...[c0, c0 + u].map((q) => vaultS(v, ...xzAt(q, ic)))), sb = Math.max(...[c0, c0 + u].map((q) => vaultS(v, ...xzAt(q, ic))));
        const cuts = [sa, ...p.map((q) => q[0]).filter((s) => s > sa + 1e-9 && s < sb - 1e-9), sb];
        for (let k = 0; k + 1 < cuts.length; k++) {
          const pieces = room.vaultCells.has(nz * room.w + nx) ? Math.ceil((cuts[k + 1] - cuts[k]) / 0.05) : 1; // two vault ceilings can cross along a shared edge: short pieces keep the cap on the true region
          for (let q = 0; q < pieces; q++) {
            const A = xzAt(lat(cuts[k] + ((cuts[k + 1] - cuts[k]) * q) / pieces), ic), B = xzAt(lat(cuts[k] + ((cuts[k + 1] - cuts[k]) * (q + 1)) / pieces), ic);
            strip(A, B, own(...A), own(...B), nbr(...A), nbr(...B));
          }
        }
      } else {
        const L = v.latAxis === 'x' ? (dx === 1 ? (cx + 1) * u : cx * u) : (dz === 1 ? (cz + 1) * u : cz * u), c0 = (v.latAxis === 'x' ? cz : cx) * u;
        const A = xzAt(L, c0), B = xzAt(L, c0 + u), h = own(...A);
        strip(A, B, h, h, nbr(...A), nbr(...B));
      }
    }
  }
  const partsEnd = pos.length / 3; // the components marked above end here (wall paths are not marked)
  // Wall paths (item 16): two sides offset by thickness / 2, the end caps, and a top when the wall stops under the ceiling. Sides and caps are
  // class `wall`, the top `floor`. Side normals are smooth along arcs and straight runs; a joint that turns by more than 20 degrees gets a
  // crease. Tiles run along the centre line (a ring has a whole number of them round, so its seam matches).
  for (const p of room.wallPaths ?? []) {
    const o = p.prep.o, y0 = p.baseY, y1 = p.topY, ts = mat.tileSize, m = o.line.length;
    const sl = p.slant; // K3: a slanted top: every column has its own top (by its distance along the line), the rows are counted for the higher end
    const topOfS = (sAt) => (sl === undefined ? y1 : slantTopAtS(sl, sAt)), topOfP = (P) => (sl === undefined ? y1 : slantTopAtS(sl, (P[0] - sl.x0) * sl.dx + (P[1] - sl.z0) * sl.dz));
    const rows = Math.max(1, Math.ceil((y1 - y0) / STEP));
    const tiles = o.closed ? Math.max(1, Math.round(o.total / ts)) : 0;
    const uOf = (sAt) => (o.closed ? (sAt / o.total) * tiles : sAt / ts);
    const leftOf = (d) => [d[1], -d[0]];
    const wallStrip = (cols) => { // cols: { P: [x, z], n: [nx, nz], s, cut } in order; a column with cut starts a new strip at the same place
      const grid = cols.map((c) => { const out = []; const yt = topOfS(c.s); for (let j = 0; j <= rows; j++) { const y = y0 + ((yt - y0) * j) / rows; out.push(vert([c.P[0], y, c.P[1]], [c.n[0], 0, c.n[1]], mat.wall, [uOf(c.s), y / ts], FACE.wall)); } return out; });
      for (let i = 0; i + 1 < cols.length; i++) {
        if (cols[i + 1].cut) continue;
        const n = normalize([cols[i].n[0] + cols[i + 1].n[0], 0, cols[i].n[1] + cols[i + 1].n[1]]);
        for (let j = 0; j < rows; j++) { tri(grid[i][j], grid[i + 1][j], grid[i][j + 1], n); tri(grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1], n); }
      }
    };
    for (const sign of [1, -1]) { // the left side, then the right one
      const pts = sign > 0 ? o.lefts : o.rights, cols = [], first = pos.length / 3;
      const count = o.closed ? m + 1 : m;
      for (let i = 0; i < count; i++) {
        const k = i % m, sAt = i === m ? o.total : o.line[k].s, P = pts[k];
        const dIn = o.closed ? o.dirs[(k - 1 + m) % m] : o.dirs[Math.max(0, k - 1)], dOut = o.dirs[k];
        const crease = o.line[k].corner && dIn[0] * dOut[0] + dIn[1] * dOut[1] < Math.cos(Math.PI / 9) && i > 0 && i < count - 1;
        const nIn = leftOf(dIn), nOut = leftOf(dOut);
        if (crease) { cols.push({ P, n: [nIn[0] * sign, nIn[1] * sign], s: sAt }); cols.push({ P, n: [nOut[0] * sign, nOut[1] * sign], s: sAt, cut: true }); }
        else { const nn = i === 0 && !o.closed ? nOut : i === count - 1 && !o.closed ? nIn : o.normals[k]; cols.push({ P, n: [nn[0] * sign, nn[1] * sign], s: sAt }); }
      }
      wallStrip(cols);
      if (o.closed) wraps.push([first, pos.length / 3, tiles]);
    }
    const caps = capPoints(p, o);
    for (const [list, centre, d, sAt, dir] of [[caps.end, o.line[m - 1].p, o.dirs[m - 1], o.total, 1], [caps.start, o.line[0].p, [-o.dirs[0][0], -o.dirs[0][1]], 0, -1]]) {
      if (!list.length) continue;
      let run = 0;
      const cols = list.map((P, k) => {
        if (k) run += Math.hypot(P[0] - list[k - 1][0], P[1] - list[k - 1][1]);
        const r = Math.hypot(P[0] - centre[0], P[1] - centre[1]);
        const n = p.caps === 'round' && r > 1e-9 ? [(P[0] - centre[0]) / r, (P[1] - centre[1]) / r] : d;
        return { P, n, s: sAt + dir * run };
      });
      wallStrip(cols);
    }
    if (Math.min(topOfS(0), topOfS(o.total), y1) < H - 1e-6) { // the top: quads between the two offsets, fans over round caps
      const sn = sl === undefined ? 0 : (sl.top1 - sl.top0) / sl.L, nl = Math.hypot(sn, 1), up = sl === undefined ? [0, 1, 0] : [-sn * sl.dx / nl, 1 / nl, -sn * sl.dz / nl];
      const tv = (P) => { const yP = topOfP(P); return vert([P[0], yP, P[1]], up, mat.floor, tileUV(P[0], yP, P[1], 1, ts), FACE.floor); };
      const L = o.lefts.map(tv), R = o.rights.map(tv);
      for (let i = 0; i < (o.closed ? m : m - 1); i++) { const j = (i + 1) % m; tri(L[i], R[i], L[j], up); tri(L[j], R[i], R[j], up); }
      if (p.caps === 'round') for (const [list, centre] of [[caps.end, o.line[m - 1].p], [caps.start, o.line[0].p]]) {
        const flat = [0, 1, 0], tvF = (P) => { const yP = topOfP(P); return vert([P[0], yP, P[1]], flat, mat.floor, tileUV(P[0], yP, P[1], 1, ts), FACE.floor); }; // the cap lies beyond the end: its height is the end's, so it is level
        const c = tvF(centre), ring = list.map(tvF);
        for (let k = 0; k + 1 < ring.length; k++) tri(c, ring[k], ring[k + 1], flat);
      }
    }
  }
  // Rounded platforms (K7): the side wall round the polygon (class `riser`, smooth along an arc, a crease at a corner that turns by more than about 20 degrees) and the top (class `floor`).
  for (const sl of room.slabs ?? []) {
    const loop = sl.prep.loops[0], ns = sl.prep.edgeNormals[0], m = loop.length, y0 = sl.baseY, y1 = sl.topY, ts = mat.tileSize, rows = Math.max(1, Math.ceil((y1 - y0) / STEP));
    const S = [0];
    for (let k = 0; k < m; k++) { const b = loop[(k + 1) % m]; S.push(S[k] + Math.hypot(b[0] - loop[k][0], b[1] - loop[k][1])); }
    const blend = (n, o) => { const d = n[0] * o[0] + n[1] * o[1]; if (d <= 0.94) return n; const v = [n[0] + o[0], n[1] + o[1]], l = Math.hypot(v[0], v[1]); return [v[0] / l, v[1] / l]; };
    const column = (P, nn, sAt) => { const out = []; for (let j = 0; j <= rows; j++) { const y = y0 + ((y1 - y0) * j) / rows; out.push(vert([P[0], y, P[1]], [nn[0], 0, nn[1]], mat.wall, [sAt / ts, y / ts], FACE.riser)); } return out; };
    for (let k = 0; k < m; k++) {
      const n = ns[k], ca = column(loop[k], blend(n, ns[(k - 1 + m) % m]), S[k]), cb = column(loop[(k + 1) % m], blend(n, ns[(k + 1) % m]), S[k + 1]), nv = [n[0], 0, n[1]];
      for (let j = 0; j < rows; j++) { tri(ca[j], cb[j], ca[j + 1], nv); tri(cb[j], cb[j + 1], ca[j + 1], nv); }
    }
    const up = [0, 1, 0], tv = (P) => vert([P[0], y1, P[1]], up, mat.floor, tileUV(P[0], y1, P[1], 1, ts), FACE.floor);
    const c = tv([loop.reduce((a, p) => a + p[0], 0) / m, loop.reduce((a, p) => a + p[1], 0) / m]), ring = loop.map(tv);
    for (let k = 0; k < m; k++) tri(c, ring[k], ring[(k + 1) % m], up);
  }
  // part: for each vertex, the index in marks of the component it belongs to, -1 for none (the sun mask tells its own boxes' objects by it)
  const part = new Array(pos.length / 3).fill(-1);
  marks.forEach(([first], i) => part.fill(i, first, i + 1 < marks.length ? marks[i + 1][0] : partsEnd));
  const surf = { pos, nor, uv, col, idx, cls, part, marks };
  const finishes = resolveFinishes(mat), own = componentFinishes(marks, pos.length / 3, mat, finishes, partsEnd); // item 37
  // item 3; a format 1 preset that gives a component its own tile needs the per-face grout too
  const ownTile = !!own && own.some((n) => n && (n !== 'wall' || Object.hasOwn(mat.finishes ?? {}, n)) && isTile(finishes[n]));
  if (room.format === 2 || ownTile) return applyFinishes(room, { ...surf, wraps, own }, mat);
  if (own) paintComponents(surf, own, finishes, mat);
  return surf;
}

// Water covers every floor cell that has some floor below the water level.
// With includeDepth (item 22) it also returns the signed vertical water depth at each vertex, from the floor height of the quad's own
// cell: negative at the dry corner of a ramp that rises out of the water, so the shader can interpolate first and clamp per fragment.
// the distinct water levels of the room; format 1 has one
export function waterLevels(room) {
  const world = createWorld(room), used = room.windowApertures.filter((a) => a.water).map((a) => a.water.level);
  for (let cz = 0; cz < room.d; cz++) for (let cx = 0; cx < room.w; cx++) { const l = surfaceLevel(room, world, cx, cz); if (l !== null) used.push(l); }
  return used.length ? [...new Set(used)].sort((a, b) => a - b) : [room.waterLevel];
}

// level of the water surface over a cell, or null. The floor heights are the mesh ones (world.cellHeight), as before item 4.
function surfaceLevel(room, world, cx, cz) {
  const body = waterBodyAtCell(room, cx, cz), u = room.unit;
  if (body === null) return null;
  const level = body === 'a' ? room.waterLevel : room.waterBodies.get(body);
  const bottom = room.floorOpeningCells.get(cz * room.w + cx)?.bottomY;
  return (bottom ?? Math.min(world.cellHeight(cx, cz, cx * u, cz * u), world.cellHeight(cx, cz, (cx + 1) * u, (cz + 1) * u))) < level ? level : null;
}

// the water surface at one level: floor cells of every body at that level, and the window openings holding it
export function buildWaterPlan(room, includeDepth = false, level = room.waterLevel) {
  const world = createWorld(room);
  const u = room.unit, y = level, pos = [], idx = [];
  const depth = includeDepth ? [] : null;
  for (let cz = 0; cz < room.d; cz++) {
    for (let cx = 0; cx < room.w; cx++) {
      if (surfaceLevel(room, world, cx, cz) !== level) continue;
      const b = pos.length / 3, x0 = cx * u, z0 = cz * u;
      pos.push(x0, y, z0, x0 + u, y, z0, x0, y, z0 + u, x0 + u, y, z0 + u);
      const bottom = room.floorOpeningCells.get(cz * room.w + cx)?.bottomY;
      if (depth !== null) { const d = (x, z) => y - (bottom ?? world.cellHeight(cx, cz, x, z)); depth.push(d(x0, z0), d(x0 + u, z0), d(x0, z0 + u), d(x0 + u, z0 + u)); }
      idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }
  for (const ap of room.windowApertures) { // water inside openings below the level, one quad per cell
    if (ap.water?.level !== level) continue;
    for (let x = ap.x0; x < ap.x1 - 1e-9; x = (Math.floor(x / u + 1e-9) + 1) * u) {
      for (let z = ap.z0; z < ap.z1 - 1e-9; z = (Math.floor(z / u + 1e-9) + 1) * u) {
        const b = pos.length / 3, x1 = Math.min(ap.x1, (Math.floor(x / u + 1e-9) + 1) * u), z1 = Math.min(ap.z1, (Math.floor(z / u + 1e-9) + 1) * u);
        pos.push(x, y, z, x1, y, z, x, y, z1, x1, y, z1);
        if (depth !== null) depth.push(...Array(4).fill(y - ap.sill));
        idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }
  }
  return includeDepth ? { pos, idx, depth } : { pos, idx };
}
