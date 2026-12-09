// The shadow-only lid of the sun (see sun.js) with the ceiling openings left out (item 17): for every row of cells, one rectangle per run of cells without an opening,
// two triangles each, at y = ceiling height. Returns the flat list of vertex coordinates (9 numbers per triangle). No renderer needed, so it can be tested.
export function lidTriangles(room) {
  const u = room.unit, H = room.ceiling, p = [];
  for (let z = 0; z < room.d; z++) {
    for (let x = 0; x < room.w; ) {
      if (room.ceilingOpeningCells.has(z * room.w + x)) { x++; continue; }
      let e = x; while (e < room.w && !room.ceilingOpeningCells.has(z * room.w + e)) e++;
      const x0 = x * u, x1 = e * u, z0 = z * u, z1 = (z + 1) * u;
      p.push(x0, H, z0, x1, H, z0, x0, H, z1, x1, H, z0, x1, H, z1, x0, H, z1);
      x = e;
    }
  }
  return p;
}
