// STAGE 1, the terrain
// The shortest whole example of a patch (see js/field-patch.js): a vaulted room with water to one side, behind two arches,
// capsule windows on the other, a way in at one end and one out at the other. vary changes its length and height.
const VAULT = 12;

export function make(vary, rng) {
  const w = 14, d = 16 + (vary % 3) * 4, high = 4.8 + (rng() < 0.5 ? 0 : 0.8), rise = 1.4, wet = 8;
  const lamps = [], arches = [], columns = [], windows = [];
  for (let z = 4; z < d - 2; z += 5) lamps.push({ kind: 'panel', x: 10.5, z, r: 0.9, y: 3.6, power: 0.8 });
  for (let z = 3; z < d - 3; z += 4) windows.push({ x: 1, z, dx: 1, dz: 0, y0: 0.8, y1: 2.9, wide: 0.84, shape: 'capsule' });
  for (let z = 1; z + 4 < d; z += 4) { columns.push({ x: wet - 0.5, z: z + 0.5, hx: 0.45, y0: 0, y1: high, kind: 'pier' }); if (z + 8 < d) arches.push({ x: wet - 0.5, z: z + 2.5, axis: 0, half: 1.55, thick: 0.45, y: 0, top: high }); }
  return {
    w, d, lamps, arches, columns, windows,
    spans(x, z) {
      if (x < 1 || x >= w - 1) return [];
      if (z < 1 || z >= d - 1) return x >= 3 && x < 6 ? [{ lo: 0, hi: 2.8 }] : [];
      return x < wet ? [{ lo: 0, hi: high }] : [{ lo: -1.2, hi: 3.6, wl: -0.12 }];
    },
    gates: [{ x: 3, z: 0, dx: 0, dz: -1, y: 0, wide: 3 }, { x: 3, z: d - 1, dx: 0, dz: 1, y: 0, wide: 3 }],
    args: { x0: 1, x1: wet - 1, z0: 1, z1: d - 1, foot: high - rise, rise },
  };
}

// a barrel vault under the flat ceiling of the dry side
export function dress(put, { x0, x1, z0, z1, foot, rise }, KIND) {
  const mid = (x0 + x1) / 2, half = (x1 - x0) / 2, p = (k) => { const t = Math.PI * (k / VAULT); return [mid - Math.cos(t) * half, foot + Math.sin(t) * (rise - 0.02), t]; };
  for (let k = 0; k < VAULT; k++) {
    const [a, y, s] = p(k), [b, h, t] = p(k + 1), n = (q) => { const u = Math.cos(q) / half, v = -Math.sin(q) / rise, l = Math.hypot(u, v); return [u / l, v / l, 0]; };
    put([[a, y, z0], [b, h, z0], [b, h, z1], [a, y, z1]], [n(s), n(t), n(t), n(s)], [[z0, a], [z0, b], [z1, b], [z1, a]], KIND.ceiling);
  }
}
