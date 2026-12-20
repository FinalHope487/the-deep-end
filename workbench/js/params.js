// The one list of look parameters. One table for each preset kind (a file in looks/<kind>/*.json).
// An entry: { key, label, group, kind, min, max, step | options, default, level }
//   kind: 'range' (min, max, step) | 'colour' ([r, g, b], 0..1, sRGB) | 'select' (options: array of values) | 'toggle' (true or false)
//   level: 'common' (always shown) | 'advanced' (shown when the panel switch "advanced" is on)
//   default: used when a preset file has no value for the key (see fillDefaults), and checked by feel-check.mjs.
// A new parameter needs ONE new entry here plus the place that reads the value. The panel (js/panel.js) has no code for a key.
// The order of the entries is the order in the panel; a group appears where its first entry is.

const r = (key, label, group, min, max, step, def, level = 'common') => ({ key, label, group, kind: 'range', min, max, step, default: def, level });
const c = (key, label, group, def, level = 'common') => ({ key, label, group, kind: 'colour', default: def, level });
const s = (key, label, group, options, def, level = 'common') => ({ key, label, group, kind: 'select', options, default: def, level });

export const PARAMS = {
  light: [
    c('sunColor', 'Sun colour', 'sun', [1, 1, 1]),
    r('sunStrength', 'Sun strength', 'sun', 0, 8, 0.05, 2),
    c('skyTop', 'Sky top colour', 'sky', [0.6, 0.7, 0.9]),
    c('skyHorizon', 'Sky horizon colour', 'sky', [0.9, 0.9, 0.95]),
    r('skyStrength', 'Sky strength', 'sky', 0, 3, 0.05, 1),
    r('bounceGain', 'Bounce gain', 'bounce', 0, 4, 0.05, 1),
    r('bounceFalloff', 'Bounce half-distance (m)', 'bounce', 0, 14, 0.25, 0),
    r('bounceMix', 'Bounce mix (room mean under local)', 'bounce', 0, 1, 0.05, 0), // only with a half-distance > 0 (method 1) and in method 2
    r('ambientFloor', 'Ambient floor', 'bounce', 0, 0.2, 0.005, 0, 'advanced'),
    r('exposure', 'Exposure', 'exposure', 0.2, 3, 0.05, 1),
    s('toneMapping', 'Tone mapping', 'exposure', ['aces', 'agx', 'neutral'], 'aces'), // aces washes bright warm light towards white; agx and neutral keep its hue
    r('lampGain', 'Lamp gain', 'lamps', 0, 8, 0.05, 1), // item 25 (second part)
    s('lampShadowSize', 'Lamp shadow map size', 'lamps', [256, 512, 1024, 2048], 512, 'advanced'),
    { key: 'lampGloss', label: 'Panels in the gloss', group: 'lamps', kind: 'toggle', default: false, level: 'common' },
    r('cornerShade', 'Corner shade', 'corner', 0, 1, 0.05, 0), // methods 1 and 2; method 3 keeps strength 1
    r('cornerRadius', 'Corner shade radius (m)', 'corner', 0.1, 1, 0.05, 0.35, 'advanced'),
    r('shadowSoftness', 'Shadow softness', 'shadow', 0, 10, 0.5, 3, 'advanced'),
    s('shadowMapSize', 'Shadow map size', 'shadow', [512, 1024, 2048, 4096], 2048, 'advanced'),
    // exact: sun patches through ceiling openings and outer-wall windows and openings have straight edges (sun-mask.js); map: the shadow map draws them, the low form (user, 2026-12-13)
    s('sunEdges', 'Sun patch edges', 'shadow', ['exact', 'map'], 'exact', 'advanced'),
  ],
  water: [
    c('tint', 'Tint colour', 'colour', [0.8, 0.9, 1]),
    r('tintWeight', 'Tint weight', 'colour', 0, 1, 0.01, 1),
    c('deepTint', 'Deep water tint', 'deep water', [0.1, 0.24, 0.6]),
    r('deepStrength', 'Deep tint strength', 'deep water', 0, 1, 0.01, 0),
    r('deepDepth', 'Full tint depth (m)', 'deep water', 0.1, 10, 0.1, 2),
    r('ambientTint', 'Ambient tint', 'colour', 0, 1, 0.01, 1, 'advanced'),
    r('skyMix', 'Sky mix', 'colour', 0, 1, 0.01, 0, 'advanced'),
    r('absorption', 'Absorption', 'clarity', 0, 40, 0.1, 1),
    r('haze', 'Haze', 'clarity', 0, 1, 0.01, 0),
    r('sunScatter', 'Sun scattering', 'sunlit water', 0, 2, 0.01, 0),
    r('floorPathCap', 'Sunlit floor path cap', 'sunlit water', 1, 16, 0.5, 16),
    r('caustics', 'Caustics (share of sun in the pattern)', 'caustics', 0, 1, 0.01, 0),
    r('causticScale', 'Caustic cell size (m)', 'caustics', 0.2, 3, 0.05, 0.9),
    r('causticSpeed', 'Caustic speed', 'caustics', 0, 2, 0.05, 0.35),
    r('causticFade', 'Caustic fade depth (m)', 'caustics', 0.2, 10, 0.1, 2.5, 'advanced'),
    r('reflection', 'Reflection strength', 'reflection', 0, 2, 0.05, 1),
    r('f0', 'Reflection at face-on (f0)', 'reflection', 0, 1, 0.01, 0.1),
    r('reflectionScale', 'Reflection resolution', 'reflection', 0.05, 1, 0.05, 0.6, 'advanced'),
    r('distort', 'Reflection distortion', 'reflection', 0, 0.3, 0.005, 0.07, 'advanced'),
    r('distortFalloff', 'Distortion distance falloff (1/m)', 'reflection', 0, 1, 0.01, 0, 'advanced'),
    r('reflectionBlur', 'Reflection blur (rough water)', 'reflection', 0, 0.08, 0.002, 0),
    s('rippleStyle', 'Ripple style', 'ripple shape', ['noise', 'waves', 'mixed', 'warped', 'warped-low'], 'noise'),
    r('rippleScale', 'Ripple scale', 'ripple shape', 0.5, 12, 0.1, 2.2),
    r('rippleAmp', 'Ripple height', 'ripple shape', 0, 0.4, 0.005, 0.07),
    r('rippleAngle', 'Ripple direction (deg)', 'ripple shape', -90, 90, 1, 0),
    r('rippleStretch', 'Ripple stretch (crest length)', 'ripple shape', 1, 6, 0.1, 1),
    r('rippleSpeed', 'Ripple speed', 'motion', 0, 3, 0.05, 0.6),
    r('glint', 'Glint strength', 'glints', 0, 3, 0.05, 0.5),
    r('glintSize', 'Glint tightness', 'glints', 8, 600, 1, 160, 'advanced'),
  ],
  material: [
    c('wall', 'Wall colour', 'colour', [0.9, 0.9, 0.9]),
    c('ceiling', 'Ceiling colour', 'colour', [0.9, 0.9, 0.9]),
    c('floor', 'Floor colour', 'colour', [0.8, 0.8, 0.8]),
    c('groutColor', 'Grout colour', 'colour', [0.7, 0.7, 0.7]),
    r('tileSize', 'Tile size (m)', 'tile', 0.1, 1, 0.01, 0.3),
    r('groutWidth', 'Grout width (m)', 'tile', 0, 0.05, 0.001, 0.012),
    r('roughness', 'Roughness', 'surface', 0, 1, 0.01, 0.5),
    r('bump', 'Grout depth', 'surface', 0, 3, 0.05, 1, 'advanced'),
    r('gloss', 'Tile gloss (format 2; finishes without their own)', 'gloss', 0, 5, 0.01, 0), // item 36; 0 = off; above 1 is stronger than a real glaze (ppool12)
    r('glossRoughness', 'Gloss blur', 'gloss', 0.01, 0.5, 0.01, 0.08),
    // item 3: name -> { colour, tileSize, groutWidth, groutColour }, used by format 2 rooms; edited in the preset file
    { key: 'finishes', label: 'Finishes', group: 'finishes', kind: 'finishes', default: {}, level: 'common' },
    { key: 'componentFinish', label: 'Component finishes', group: 'finishes', kind: 'componentFinish', default: {}, level: 'common' },
  ],
  finish: [
    r('gradeStrength', 'Grade strength', 'colour grade', 0, 1, 0.01, 0),
    r('gradeContrast', 'Contrast', 'colour grade', 0, 2, 0.01, 1),
    r('gradeSaturation', 'Saturation', 'colour grade', 0, 2, 0.01, 1),
    c('gradeTint', 'Grade tint', 'colour grade', [1, 1, 1]),
    r('bloomStrength', 'Bloom strength', 'bloom', 0, 2, 0.01, 0), // item 41; 0 = off
    r('bloomThreshold', 'Bloom threshold', 'bloom', 0, 1, 0.01, 0.9),
    r('bloomRadius', 'Bloom radius', 'bloom', 0, 1, 0.01, 0.5),
    r('shadowLift', 'Lift dark areas', 'brightness', 1, 3, 0.05, 1.4), // user 2026-12-12; 1 = off; black and white stay; default 1.4 in every scene (user, 2026-12-13)
    s('postAA', 'Additional anti-aliasing', 'anti-aliasing', ['off', 'edge'], 'off'),
  ],
  feel: [
    r('walkSpeed', 'Walk speed (m/s)', 'pace', 0.5, 6, 0.1, 2.2),
    r('accel', 'Speed up (m/s^2)', 'pace', 2, 120, 1, 100),
    r('decel', 'Slow down (m/s^2)', 'pace', 2, 120, 1, 100),
    r('radius', 'Body radius (m)', 'body', 0.15, 0.4, 0.01, 0.25, 'advanced'),
    r('eyeHeight', 'Eye height (m)', 'body', 1.2, 1.9, 0.01, 1.6),
    { ...r('stepHeight', 'Step height (m)', 'body', 0.05, 0.6, 0.01, 0.35, 'advanced'), only: 'bench' },
    // ?v1render= walks the game's own world, which takes one limit each way; optional so older presets still load
    { ...r('climbUp', 'Walk-up height (m)', 'body', 0.05, 2, 0.05, 0.45), only: 'v1', optional: true },
    { ...r('climbDown', 'Walk-down height (m)', 'body', 0.05, 4, 0.05, 0.7), only: 'v1', optional: true },
    r('stepSmooth', 'Step smoothing (s)', 'body', 0, 0.4, 0.01, 0.1, 'advanced'),
    r('lookSensitivity', 'Look sensitivity', 'look', 0.3, 3, 0.05, 1),
    r('bobAmp', 'Bob height (m)', 'bob', 0, 0.06, 0.001, 0.02),
    r('bobFreq', 'Bob speed (Hz)', 'bob', 0.5, 3, 0.05, 1.9),
    r('ledgeStop', 'Stop at drops higher than step height (1 on, 0 off)', 'body', 0, 1, 1, 1), // user 2026-12-16: what you can walk down you can walk up
  ],
};

// Not a preset: switches of the viewer itself. Shown in the panel group "diagnostics".
export const DIAGNOSTICS = [
  { key: 'stats', label: 'Frame time (mean, p99)', group: 'diagnostics', kind: 'toggle', default: false, level: 'common' },
  s('view', 'Layer view', 'diagnostics', ['final', 'faces', 'surface', 'direct', 'indirect', 'no-water', 'no-fog', 'no-finish'], 'final'),
];

// Kinds that must name every key in the file (a missing key is an error, not a default). M2 architecture section 4.
export const STRICT = new Set(['feel']);

// A copy of the preset with the table default for every key that the file leaves out. Strict kinds only take their optional keys.
export function fillDefaults(kind, preset) {
  const out = { ...preset };
  for (const e of PARAMS[kind]) if (out[e.key] === undefined && (e.optional || !STRICT.has(kind))) out[e.key] = e.default;
  return out;
}

// Problems of a whole preset as read from a file (before fillDefaults): a strict kind must name every key; every key present must be valid.
export function checkPreset(kind, preset) {
  if (!preset || typeof preset !== 'object' || Array.isArray(preset)) return [`${kind} preset must be an object`];
  const out = [], known = new Set(PARAMS[kind].map((e) => e.key));
  for (const k of Object.keys(preset)) if (!known.has(k)) out.push(`${kind} preset: key "${k}" is not in the table`);
  for (const e of PARAMS[kind]) {
    if (preset[e.key] === undefined) { if (STRICT.has(kind) && !e.optional) out.push(`${kind} preset: missing key "${e.key}"`); } else out.push(...checkValue(e, preset[e.key]));
  }
  return out;
}

// Problems of one value against its entry; an empty list means the value is valid.
export function checkValue(e, v) {
  if (e.kind === 'range') return typeof v === 'number' && Number.isFinite(v) ? (v < e.min || v > e.max ? [`${e.key} = ${v} is outside ${e.min}..${e.max}`] : []) : [`${e.key} is not a number`];
  if (e.kind === 'colour') return Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && x >= 0 && x <= 1) ? [] : [`${e.key} must be [r, g, b] with 0..1`];
  if (e.kind === 'select') return e.options.includes(v) ? [] : [`${e.key} = ${v} is not one of ${e.options.join(', ')}`];
  if (e.kind === 'toggle') return typeof v === 'boolean' ? [] : [`${e.key} must be true or false`];
  if (e.kind === 'finishes') {
    const colour = (c) => Array.isArray(c) && c.length === 3 && c.every((x) => typeof x === 'number' && x >= 0 && x <= 1);
    const size = (n, lo, hi) => typeof n === 'number' && n >= lo && n <= hi;
    const flat = (f) => { const keys = Object.keys(f).sort().join(), stone = f.kind === 'stone'; return keys === (stone ? 'colour,kind,mottle,mottleSize,roughness' : 'colour,kind,roughness') && ['plain', 'metal', 'stone'].includes(f.kind) && colour(f.colour) && size(f.roughness, 0, 1) && (!stone || (size(f.mottle, 0, 1) && size(f.mottleSize, 0.01, 10))); };
    const optional = ['tileVariation', 'gloss', 'glossRoughness']; // items 40 and 36: keys a tile finish may add
    const tiled = (f) => Object.keys(f).filter((k) => k !== 'kind' && !optional.includes(k)).sort().join() === 'colour,groutColour,groutWidth,tileSize' && colour(f.colour) && colour(f.groutColour) && size(f.tileSize, 0.1, 1) && size(f.groutWidth, 0, 0.05) && (!('tileVariation' in f) || size(f.tileVariation, 0, 1)) && (!('gloss' in f) || size(f.gloss, 0, 5)) && (!('glossRoughness' in f) || size(f.glossRoughness, 0.01, 0.5));
    const ok = (f) => !!f && typeof f === 'object' && (f.kind !== undefined && f.kind !== 'tile' ? flat(f) : tiled(f));
    if (!v || typeof v !== 'object' || Array.isArray(v)) return [`${e.key} must be an object of finishes`];
    return Object.entries(v).filter(([, f]) => !ok(f)).map(([n]) => `${e.key}.${n} must be { colour, tileSize 0.1..1, groutWidth 0..0.05, groutColour, optional tileVariation 0..1, gloss 0..5, glossRoughness 0.01..0.5 }`);
  }
  if (e.kind === 'componentFinish') {
    const classes = ['column', 'prop', 'spiralStair', 'railing', 'ladder'];
    return v && typeof v === 'object' && !Array.isArray(v) && Object.entries(v).every(([k, n]) => classes.includes(k) && typeof n === 'string' && n) ? [] : [`${e.key} must be an object: ${classes.join(', ')} -> finish name`];
  }
  return [`${e.key}: unknown kind "${e.kind}"`];
}
