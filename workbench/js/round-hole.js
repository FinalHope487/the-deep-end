// K1: round ceiling openings. Pure geometry (no three.js, no DOM), shared by the parser, the mesh, the sun lid and the sky tests.
// A round opening is the ellipse inscribed in the cell rectangle of its surfaceOpening (a circle when the rectangle is square). Cells entirely
// inside it are ordinary opening cells (`room.ceilingOpeningCells`); cells it cuts through are "edge cells" (`room.ceilingEdgeCells`, cell index -> the opening).
export const ROUND_SEGMENTS = 64;
export const ROUND_MIN_CELLS = 3; // under 3 x 3 cells no cell lies wholly inside, and the sun mask could not tell the hole from a lid

export function ellipseOf(bounds) {
  return { cx: (bounds.x0 + bounds.x1) / 2, cz: (bounds.z0 + bounds.z1) / 2, rx: (bounds.x1 - bounds.x0) / 2, rz: (bounds.z1 - bounds.z0) / 2 };
}
export const inEllipse = (e, x, z) => ((x - e.cx) / e.rx) ** 2 + ((z - e.cz) / e.rz) ** 2 < 1;

// how a cell [x0, x1] x [z0, z1] (metres) lies to the ellipse: 'inside' (all four corners), 'outside' (no point of the cell), 'edge'
export function cellVsEllipse(e, x0, x1, z0, z1) {
  const corners = [[x0, z0], [x1, z0], [x0, z1], [x1, z1]];
  if (corners.every(([x, z]) => ((x - e.cx) / e.rx) ** 2 + ((z - e.cz) / e.rz) ** 2 <= 1 - 1e-9)) return 'inside';
  const nx = Math.max(x0, Math.min(x1, e.cx)), nz = Math.max(z0, Math.min(z1, e.cz)); // the point of the cell nearest the centre
  return inEllipse(e, nx, nz) ? 'edge' : 'outside';
}

// the polygon (increasing angle from +x toward +z) that the mesh and the lid leave open
export function ellipsePolygon(e, n = ROUND_SEGMENTS) {
  const p = [];
  for (let k = 0; k < n; k++) { const a = (2 * Math.PI * k) / n; p.push([e.cx + e.rx * Math.cos(a), e.cz + e.rz * Math.sin(a)]); }
  return p;
}

// is the ceiling open at (x, z)? `room` needs ceilingOpeningCells and (for round holes) ceilingEdgeCells; a point on a cell edge is judged in the higher-index cell
export function ceilingOpenAt(room, x, z) {
  const u = room.unit, cx = Math.floor(x / u), cz = Math.floor(z / u);
  if (cx < 0 || cz < 0 || cx >= room.w || cz >= room.d) return false;
  const k = cz * room.w + cx;
  if (room.ceilingOpeningCells.has(k)) return true;
  const o = room.ceilingEdgeCells?.get(k);
  return o !== undefined && inEllipse(o.ellipse, x, z);
}

// keep the part of a convex polygon on one side of the line through a -> b (side +1: left of a -> b, -1: right)
function clipHalf(poly, a, b, side) {
  const d = (p) => side * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], dp = d(p), dq = d(q);
    if (dp >= 0) out.push(p);
    if ((dp > 0 && dq < 0) || (dp < 0 && dq > 0)) { const t = dp / (dp - dq); out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]); }
  }
  return out;
}

export function polygonArea(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; }
  return Math.abs(a) / 2;
}

// The cell square minus the ellipse polygon, as convex pieces that do not overlap: piece k lies outside edge k and inside edges 0..k-1.
// The polygon is convex, so its outside is the union of the half planes outside each edge. Pieces are lists of [x, z] points; empty ones are left out.
export function squareMinusEllipse(x0, x1, z0, z1, poly) {
  const pieces = [], n = poly.length;
  for (let k = 0; k < n; k++) {
    const a = poly[k], b = poly[(k + 1) % n];
    let piece = clipHalf([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], a, b, -1); // right of a -> b = outside for the polygon that turns from +x toward +z
    for (let j = 0; j < k && piece.length >= 3; j++) piece = clipHalf(piece, poly[j], poly[(j + 1) % n], 1);
    if (piece.length >= 3 && polygonArea(piece) > 1e-10) pieces.push(piece);
  }
  return pieces;
}

// the open area (m2) of one edge cell: the cell square minus what the mesh keeps closed; the lamps and the sun's flux (method 3) use it
export function edgeCellOpenArea(room, k) {
  const o = room.ceilingEdgeCells.get(k), u = room.unit, x0 = (k % room.w) * u, z0 = Math.floor(k / room.w) * u;
  o.polygon ??= ellipsePolygon(o.ellipse);
  return u * u - squareMinusEllipse(x0, x0 + u, z0, z0 + u, o.polygon).reduce((a, q) => a + polygonArea(q), 0);
}
