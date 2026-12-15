// K4 (pure, no three.js, no DOM): vault ceilings. One piecewise-linear profile [s, h] is the single source of the ceiling height for the mesh, the solid query and the collision
// (the lightmap samples sit on the mesh; a solid test on the exact curve would drop some of them into solid). s = distance from the low edge across the vault (m), h = world height (m).

const MAX_SEGMENT = 0.25; // m of arc per segment
const MAX_SAGITTA = 0.005; // m of chord error
const MAX_SEGMENTS = 4096; // work bound, not a quality knob

// kind "slope": a straight line from the spring to the ceiling. "cove": a quarter ellipse, nearly vertical at the low edge, level where it meets the ceiling.
// "barrel": a half ellipse, highest in the middle. width = the vault's extent across; spring < ceiling.
export function makeVaultProfile(kind, spring, ceiling, width) {
  if (![spring, ceiling, width].every(Number.isFinite) || !(width > 0) || !(spring > 0) || !(spring < ceiling)) {
    throw new RangeError(`vault profile needs 0 < spring < ceiling and width > 0 (got ${spring}, ${ceiling}, ${width})`);
  }
  if (kind === 'slope') { // straight, but cut into pieces of at most MAX_SEGMENT so the mesh has vertices to light
    const n = Math.ceil(Math.hypot(width, ceiling - spring) / MAX_SEGMENT);
    if (n > MAX_SEGMENTS) throw new RangeError('vault profile exceeds tessellation bounds');
    return Array.from({ length: n + 1 }, (_, i) => [(width * i) / n, spring + ((ceiling - spring) * i) / n]);
  }
  const R = ceiling - spring, theta = kind === 'cove' ? Math.PI / 2 : Math.PI, a = kind === 'cove' ? width : width / 2;
  const at = (th) => [a * (1 - Math.cos(th)), spring + R * Math.sin(th)];
  const err = (n) => { // the largest distance of a chord's points (5 along each segment) from the curve, and the longest chord
    let e = 0, longest = 0;
    for (let i = 0; i < n; i++) {
      const p = at((theta * i) / n), q = at((theta * (i + 1)) / n), dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1;
      longest = Math.max(longest, l);
      for (let k = 1; k < 5; k++) { const m = at((theta * (i + k / 5)) / n); e = Math.max(e, Math.abs((m[0] - p[0]) * dy - (m[1] - p[1]) * dx) / l); }
    }
    return Math.max(e / MAX_SAGITTA, longest / MAX_SEGMENT);
  };
  let len = 0, prev = at(0);
  for (let i = 1; i <= 64; i++) { const p = at((theta * i) / 64); len += Math.hypot(p[0] - prev[0], p[1] - prev[1]); prev = p; }
  let n = Math.max(16, Math.ceil(len / MAX_SEGMENT));
  if (n > MAX_SEGMENTS) throw new RangeError('vault profile exceeds tessellation bounds');
  while (err(n) > 1) { n = Math.ceil(n * 1.25); if (!Number.isSafeInteger(n) || n > MAX_SEGMENTS) throw new RangeError('vault profile exceeds tessellation bounds'); }
  if (n > MAX_SEGMENTS) throw new RangeError('vault profile exceeds tessellation bounds');
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push(i === 0 ? [0, spring] : i === n ? [kind === 'cove' ? width : width, kind === 'cove' ? ceiling : spring] : at((theta * i) / n));
  if (kind === 'cove') pts[n] = [width, ceiling]; else pts[n] = [width, spring];
  for (let i = 1; i <= n; i++) if (!(pts[i][0] > pts[i - 1][0])) throw new RangeError('vault profile lost precision');
  return pts;
}

// the height of a profile at s (clamped to the vault's extent)
export function vaultHeightAt(profile, s) {
  if (s <= profile[0][0]) return profile[0][1];
  const last = profile.length - 1;
  if (s >= profile[last][0]) return profile[last][1];
  let lo = 0, hi = last;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (profile[mid][0] <= s) lo = mid; else hi = mid; }
  const [s0, h0] = profile[lo], [s1, h1] = profile[hi];
  return h0 + ((h1 - h0) * (s - s0)) / (s1 - s0);
}

// the lateral distance s of a point from the vault's low edge. v: { latAxis: 'x' | 'z', L0, dir, W } (s = dir * (coordinate - L0))
export const vaultS = (v, x, z) => Math.min(v.W, Math.max(0, v.dir * ((v.latAxis === 'x' ? x : z) - v.L0)));

// the ceiling height at (x, z): the vault's profile inside a vault cell, else room.ceiling. room.vaultCells: cell index -> vault
export function vaultCeilingAt(room, x, z) {
  const cx = Math.floor(x / room.unit), cz = Math.floor(z / room.unit);
  if (cx < 0 || cz < 0 || cx >= room.w || cz >= room.d) return room.ceiling;
  const v = room.vaultCells?.get(cz * room.w + cx);
  return v === undefined ? room.ceiling : vaultHeightAt(v.profile, vaultS(v, x, z));
}

// the lowest ceiling of a vault over the lateral range s0..s1 (breakpoints included)
export function vaultMinOver(v, s0, s1) {
  let m = Math.min(vaultHeightAt(v.profile, s0), vaultHeightAt(v.profile, s1));
  for (const [s, h] of v.profile) if (s > s0 && s < s1 && h < m) m = h;
  return m;
}

// the rectangles [x0, z0, x1, z1] of a vault where a head at headY would hit the ceiling (the clear part is where the ceiling is at least headY)
export function vaultBlockRects(v, headY) {
  const p = v.profile, n = p.length, blocked = []; // blocked lateral ranges [s0, s1]
  let start = null;
  for (let i = 0; i + 1 < n; i++) {
    const [sa, ha] = p[i], [sb, hb] = p[i + 1], lowA = ha < headY, lowB = hb < headY;
    const sx = ha === hb ? sa : sa + ((headY - ha) * (sb - sa)) / (hb - ha); // where the segment crosses headY
    if (lowA && start === null) start = sa;
    if (lowA && !lowB) { blocked.push([start, sx]); start = null; }
    else if (!lowA && lowB) start = sx;
  }
  if (start !== null) blocked.push([start, v.W]);
  const out = [];
  for (const [s0, s1] of blocked) {
    if (!(s1 - s0 > 1e-9)) continue;
    const a = v.L0 + v.dir * s0, b = v.L0 + v.dir * s1, lo = Math.min(a, b), hi = Math.max(a, b);
    out.push(v.latAxis === 'x' ? [lo, v.Z0, hi, v.Z1] : [v.X0, lo, v.X1, hi]);
  }
  return out;
}
