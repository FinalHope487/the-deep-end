// Shared per-region appearance override definitions & resolution (pure data, no three.js).
// Precedence: landmark zone (z0..z3) -> floor/area (b1 | normal) -> global preset.

export const REGION_SCOPES = Object.freeze([
  { id: 'global', label: 'All regions' },
  { id: 'normal', label: 'Exploration areas' },
  { id: 'b1', label: 'Basement (B1)' },
  { id: 'z0', label: '1 · Shallow hall' },
  { id: 'z1', label: '2 · Tiered pools' },
  { id: 'z2', label: '3 · Pipe corridor' },
  { id: 'z3', label: '4 · Deep pool' },
]);

export const REGION_KEYS = Object.freeze([
  'archColor',
  'wallColor',
  'floorColor',
  'ceilColor',
  'waterColor',
  'waterDeepColor',
  'lampGain',
  'lampColor',
  'ambientFloor',
  'skyStrength',
  'ceilMin',
  'ceilMax',
  'ceilStepFreq',
]);

const VALID_SCOPES = new Set(REGION_SCOPES.map((s) => s.id));
const VALID_KEYS = new Set(REGION_KEYS);

const isRGB = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function rgbToHex(c) {
  return '#' + c.map((v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
}

export function hexToRgb(h) {
  if (typeof h !== 'string') return null;
  const m = /^#?([0-9a-fA-F]{6})$/.exec(h.trim());
  if (!m) return null;
  const s = m[1];
  return [0, 2, 4].map((i) => Math.round((parseInt(s.slice(i, i + 2), 16) / 255) * 1000) / 1000);
}

export function scopeOfChunk(L) {
  if (L && L.zone >= 0 && L.zone <= 3) return `z${L.zone}`;
  if (L && L.cold) return 'b1';
  return 'normal';
}

export function sanitizeOverrides(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [scopeId, entry] of Object.entries(raw)) {
    if (!VALID_SCOPES.has(scopeId) || !entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const clean = {};
    for (const [k, v] of Object.entries(entry)) {
      if (!VALID_KEYS.has(k)) continue;
      if (k === 'lampGain') {
        if (typeof v === 'number' && Number.isFinite(v)) clean[k] = clamp(v, 0, 3);
      } else if (k === 'ambientFloor') {
        if (typeof v === 'number' && Number.isFinite(v)) clean[k] = clamp(v, 0, 0.2);
      } else if (k === 'skyStrength') {
        if (typeof v === 'number' && Number.isFinite(v)) clean[k] = clamp(v, 0, 3);
      } else if (k === 'ceilMin' || k === 'ceilMax') {
        if (typeof v === 'number' && Number.isFinite(v)) clean[k] = Math.round(clamp(v, 2.0, 14.0) * 20) / 20;
      } else if (k === 'ceilStepFreq') {
        if (typeof v === 'number' && Number.isFinite(v)) clean[k] = Math.round(clamp(v, 0, 100));
      } else if (isRGB(v)) {
        clean[k] = v.map((n) => Math.round(clamp(n, 0, 1) * 1000) / 1000);
      }
    }
    if (Object.keys(clean).length) out[scopeId] = clean;
  }
  return out;
}

// Resolve effective appearance values for a given scope chain: [zN] -> [b1|normal] -> global -> base look presets.
export function resolveRegionLook(overrides, scopeOrChunk, baseLook) {
  const ov = overrides || {};
  const primary = typeof scopeOrChunk === 'string' ? scopeOrChunk : scopeOfChunk(scopeOrChunk);
  const secondary = primary.startsWith('z') ? (primary === 'z3' ? 'b1' : 'normal') : null;
  const chain = [];
  if (primary !== 'global' && ov[primary]) chain.push(ov[primary]);
  if (secondary && ov[secondary]) chain.push(ov[secondary]);
  if (ov.global) chain.push(ov.global);

  const pick = (key, fallback) => {
    for (const layer of chain) if (layer[key] !== undefined) return layer[key];
    return fallback;
  };
  const pickSurface = (surfKey, fallback) => {
    // Specific surface override first -> archColor along the same chain -> base preset colour.
    for (const layer of chain) if (layer[surfKey] !== undefined) return layer[surfKey];
    for (const layer of chain) if (layer.archColor !== undefined) return layer.archColor;
    return fallback;
  };

  const baseMat = baseLook.material;
  const baseWater = baseLook.water;
  const baseLight = baseLook.light;
  const hasArch = chain.some((l) => l.archColor !== undefined);
  const archColor = pick('archColor', baseMat.wall);
  const defaultCeil = primary === 'b1' ? [2.2, 3.0] : primary === 'z2' ? [2.4, 3.2] : [3.0, 8.0];

  return {
    scope: primary,
    archColor,
    wallColor: pickSurface('wallColor', baseMat.wall),
    floorColor: pickSurface('floorColor', baseMat.floor),
    ceilColor: pickSurface('ceilColor', baseMat.ceiling),
    hasArch,
    waterColor: pick('waterColor', baseWater.tint),
    waterDeepColor: pick('waterDeepColor', baseWater.deepTint),
    lampGain: pick('lampGain', baseLight.lampGain),
    lampColor: pick('lampColor', baseLook.landmarkColours?.[primary] ?? [1, 1, 1]),
    hasLampColor: !!baseLook.landmarkColours?.[primary] || chain.some((l) => l.lampColor !== undefined),
    ambientFloor: pick('ambientFloor', baseLight.ambientFloor ?? 0),
    skyStrength: pick('skyStrength', baseLight.skyStrength ?? 1),
    ceilMin: pick('ceilMin', defaultCeil[0]),
    ceilMax: pick('ceilMax', defaultCeil[1]),
    ceilStepFreq: pick('ceilStepFreq', 100),
  };
}

// Validate merged ceiling bounds for every scope; returns array of { scope, label, reason }.
export function validateCeilOverrides(overrides, baseLook) {
  const MIN_CLEARANCE = { b1: 2.2, z2: 2.4, normal: 2.4, z0: 3.0, z1: 4.2, z3: 3.0 };
  const issues = [];
  for (const s of REGION_SCOPES) {
    const r = resolveRegionLook(overrides, s.id, baseLook);
    if (r.ceilMin > r.ceilMax + 1e-6) {
      issues.push({ scope: s.id, label: s.label, reason: `minimum height (${r.ceilMin} m) exceeds maximum height (${r.ceilMax} m)` });
      continue;
    }
    const minReq = MIN_CLEARANCE[s.id];
    if (minReq !== undefined && r.ceilMax + 1e-6 < minReq) {
      issues.push({ scope: s.id, label: s.label, reason: `maximum height (${r.ceilMax} m) is below required clearance (${minReq} m)` });
    }
  }
  return issues;
}
