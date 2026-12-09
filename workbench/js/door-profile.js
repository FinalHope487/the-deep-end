// Layer 1 (pure): the curved head of an arched doorway. No three.js, no DOM, no other module.
// One piecewise-linear profile is the single source of the head height for the mesh, the solid query and the collision.
// Coordinates: s = distance across the opening from its first jamb (m), h = height above the doorway floor (m).

const MAX_SEGMENT = 0.25; // m of arc per segment
const MAX_SAGITTA = 0.005; // m of chord error
const MAX_SEGMENTS = 4096; // work bound, not a quality knob

// Circular arc through the two spring points (s = 0 and s = width at height - rise) and the crown (s = width / 2 at height).
// rise = width / 2 is a semicircle, a smaller rise a shallower (segmental) arc. Needs width > 0, 0 < rise <= width / 2, height > rise.
export function makeArchProfile(width, height, rise) {
  if (![width, height, rise].every(Number.isFinite) || !(width > 0) || !(rise > 0) || rise > width / 2 + 1e-9 || !(height > rise)) {
    throw new RangeError(`arch profile needs width > 0, 0 < rise <= width / 2 and height > rise (got ${width}, ${height}, ${rise})`);
  }
  const a = width / 2, R = (a * a + rise * rise) / (2 * rise);
  const theta = Math.asin(Math.min(1, a / R));
  const byLength = Math.ceil((2 * theta * R) / MAX_SEGMENT);
  const bySagitta = Math.ceil((2 * theta) / (4 * Math.asin(Math.min(1, Math.sqrt(MAX_SAGITTA / (2 * R))))));
  let n = Math.max(16, byLength, bySagitta);
  if (!Number.isSafeInteger(n) || n > MAX_SEGMENTS) throw new RangeError('arch profile exceeds tessellation bounds');
  if (n % 2) n++;
  const points = [];
  for (let i = 0; i <= n; i++) {
    if (i === 0) points.push([0, height - rise]);
    else if (i === n) points.push([width, height - rise]);
    else if (i === n / 2) points.push([a, height]);
    else {
      const t = theta * (2 * i / n - 1);
      points.push([a + R * Math.sin(t), height - 2 * R * Math.sin(t / 2) ** 2]);
    }
  }
  for (let i = 0; i <= n; i++) {
    if (!Number.isFinite(points[i][0]) || !Number.isFinite(points[i][1]) || (i > 0 && !(points[i][0] > points[i - 1][0]))) throw new RangeError('arch profile lost precision');
  }
  return points;
}

// index of the segment [i, i + 1] that holds s
function segmentAt(profile, s) {
  let lo = 0, hi = profile.length - 2;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (profile[mid][0] <= s) lo = mid; else hi = mid - 1; }
  return lo;
}

// head height at s (linear between samples; s outside the opening is clamped to its ends)
export function archHeadAt(profile, s) {
  const last = profile.length - 1;
  if (s <= 0) return profile[0][1];
  if (s >= profile[last][0]) return profile[last][1];
  const i = segmentAt(profile, s), [s0, h0] = profile[i], [s1, h1] = profile[i + 1];
  return h0 + (h1 - h0) * (s - s0) / (s1 - s0);
}

// the part of the profile between s0 and s1 (s0 < s1): both ends interpolated, the samples between them kept
export function archProfileSlice(profile, s0, s1) {
  const out = [[s0, archHeadAt(profile, s0)]];
  for (const p of profile) if (p[0] > s0 + 1e-9 && p[0] < s1 - 1e-9) out.push(p);
  out.push([s1, archHeadAt(profile, s1)]);
  return out;
}

// the stretch [lo, hi] across the opening where the head is higher than h; the whole width at or below the spring line,
// null at or above the crown (nobody fits)
export function archClearSpan(profile, h) {
  const last = profile.length - 1, mid = last / 2;
  if (h <= profile[0][1]) return [0, profile[last][0]];
  if (h >= profile[mid][1]) return null;
  let i = 0;
  while (profile[i + 1][1] < h) i++; // left half rises: the crossing is in [i, i + 1]
  const lo = profile[i][0] + (profile[i + 1][0] - profile[i][0]) * (h - profile[i][1]) / (profile[i + 1][1] - profile[i][1]);
  let j = last;
  while (profile[j - 1][1] < h) j--; // right half falls: the crossing is in [j - 1, j]
  const hi = profile[j][0] + (profile[j - 1][0] - profile[j][0]) * (h - profile[j][1]) / (profile[j - 1][1] - profile[j][1]);
  return [lo, hi];
}

// distance of the point (x, z) across the opening from its first jamb
export function archLateral(arch, x, z) {
  return arch.axis === 'x' ? x - arch.x0 : z - arch.z0;
}
