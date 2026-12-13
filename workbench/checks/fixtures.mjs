import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRoom } from '../js/room.js';
import { checkFeel } from '../js/move/mover.js';

export const here = fileURLToPath(new URL('../', import.meta.url));
export const feelRoom = () => parseRoom(fs.readFileSync(path.join(here, 'rooms', 'feel-test.room.json'), 'utf8'));
export const presets = () => fs.readdirSync(path.join(here, 'looks', 'feel')).filter((f) => f.endsWith('.json')).sort()
  .map((f) => [f.slice(0, -5), checkFeel(JSON.parse(fs.readFileSync(path.join(here, 'looks', 'feel', f), 'utf8')))]);

export const EAST = -Math.PI / 2, WEST = Math.PI / 2, SOUTH = Math.PI;
export const NONE = { moveX: 0, moveZ: 0, lookDX: 0, lookDY: 0 };
export const FWD = { moveX: 0, moveZ: 1, lookDX: 0, lookDY: 0 };
export const near = (a, b, tol) => Math.abs(a - b) <= tol;

// first hit of a ray with the mesh (two-sided Moller-Trumbore); null when nothing is hit within tmax
export const rayHit = (m, o, d, tmax) => {
  let best = null;
  for (let t = 0; t < m.idx.length; t += 3) {
    const P = (k) => m.pos.slice(3 * m.idx[t + k], 3 * m.idx[t + k] + 3), a = P(0), b = P(1), c = P(2);
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (Math.abs(det) < 1e-12) continue;
    const s = [o[0] - a[0], o[1] - a[1], o[2] - a[2]], u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det;
    if (u < 0 || u > 1) continue;
    const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
    if (v < 0 || u + v > 1) continue;
    const tt = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
    if (tt > 1e-6 && tt <= tmax && (best === null || tt < best)) best = tt;
  }
  return best;
};
