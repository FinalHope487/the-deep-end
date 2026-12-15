// The shadow-only lid of the sun (see sun.js) with the ceiling openings left out (item 17): for every row of cells, one rectangle per run of cells without an opening,
// two triangles each, at y = ceiling height. Returns the flat list of vertex coordinates (9 numbers per triangle). No renderer needed, so it can be tested.
// K1: a cell that a round opening cuts through gets the pieces of the cell that lie outside the ellipse (the same polygon the ceiling mesh uses) instead.
import { ellipsePolygon, squareMinusEllipse } from '../round-hole.js';

export function lidTriangles(room) {
  const u = room.unit, H = room.ceiling, p = [], edge = room.ceilingEdgeCells;
  const skip = (k) => room.ceilingOpeningCells.has(k) || edge.has(k); // a run of plain lid ends at an opening cell or a round one's edge cell
  for (let z = 0; z < room.d; z++) {
    for (let x = 0; x < room.w; ) {
      const k0 = z * room.w + x;
      if (room.ceilingOpeningCells.has(k0)) { x++; continue; }
      if (edge.has(k0)) {
        const o = edge.get(k0), poly = (o.polygon ??= ellipsePolygon(o.ellipse));
        for (const piece of squareMinusEllipse(x * u, (x + 1) * u, z * u, (z + 1) * u, poly)) for (let k = 1; k + 1 < piece.length; k++) p.push(piece[0][0], H, piece[0][1], piece[k][0], H, piece[k][1], piece[k + 1][0], H, piece[k + 1][1]);
        x++; continue;
      }
      let e = x; while (e < room.w && !skip(z * room.w + e)) e++;
      const x0 = x * u, x1 = e * u, z0 = z * u, z1 = (z + 1) * u;
      p.push(x0, H, z0, x1, H, z0, x0, H, z1, x1, H, z0, x1, H, z1, x0, H, z1);
      x = e;
    }
  }
  return p;
}
