// Shared validation & startup resolution for default workbench/release snapshots.
// Pure module (no three.js, no DOM, no server dependency) so serve.mjs, v1-render.js, build.mjs, and main.js share one contract.
import { sanitizeOverrides, REGION_SCOPES, REGION_KEYS } from './region-looks.js';

export const SNAPSHOT_VERSION = 1;
export const SNAPSHOT_KINDS = Object.freeze(['light', 'water', 'material', 'finish', 'feel']);
const SNAPSHOT_TOP_KEYS = new Set(['version', 'presets', 'regionOverrides', 'gen', 'vis', 'wet']);
const SNAPSHOT_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SNAPSHOT_VALID_SCOPES = new Set(REGION_SCOPES.map((s) => s.id));
const SNAPSHOT_VALID_RKEYS = new Set(REGION_KEYS);
const SNAPSHOT_GEN_KEYS = new Set(['shortWalls', 'poolFreqPct', 'poolSharePct']);
const SNAPSHOT_VIS_KEYS = new Set(['floaters', 'signs']);
const SNAPSHOT_WET_KEYS = new Set(['distort']);
const isSnapObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isSnapNum = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

export function validateDefaultSnapshot(raw, checkPresetFn = null) {
  const errors = [];
  if (!isSnapObj(raw)) return { ok: false, snapshot: null, errors: ['snapshot: must be a JSON object'] };
  for (const k of Object.keys(raw)) {
    if (!SNAPSHOT_TOP_KEYS.has(k)) errors.push(`${k}: unexpected top-level field`);
  }
  if (raw.version !== SNAPSHOT_VERSION) errors.push(`version: expected ${SNAPSHOT_VERSION}, got ${JSON.stringify(raw.version)}`);

  const presets = {};
  if (!isSnapObj(raw.presets)) {
    errors.push('presets: must be an object containing light, water, material, finish, feel');
  } else {
    for (const k of Object.keys(raw.presets)) {
      if (!SNAPSHOT_KINDS.includes(k)) errors.push(`presets.${k}: unknown preset kind`);
    }
    for (const kind of SNAPSHOT_KINDS) {
      const entry = raw.presets[kind];
      if (!isSnapObj(entry)) { errors.push(`presets.${kind}: missing or not an object`); continue; }
      for (const k of Object.keys(entry)) {
        if (k !== 'id' && k !== 'values') errors.push(`presets.${kind}.${k}: unexpected field`);
      }
      if (typeof entry.id !== 'string' || !SNAPSHOT_ID_RE.test(entry.id)) {
        errors.push(`presets.${kind}.id: invalid preset id ${JSON.stringify(entry.id)}`);
      }
      if (!isSnapObj(entry.values)) {
        errors.push(`presets.${kind}.values: must be an object`);
      } else {
        if (checkPresetFn) {
          for (const msg of checkPresetFn(kind, entry.values)) errors.push(`presets.${kind}.values: ${msg}`);
        }
        presets[kind] = { id: entry.id, values: JSON.parse(JSON.stringify(entry.values)) };
      }
    }
  }

  let regionOverrides = {};
  if (!isSnapObj(raw.regionOverrides)) {
    errors.push('regionOverrides: must be an object');
  } else {
    for (const [scopeId, entry] of Object.entries(raw.regionOverrides)) {
      if (!SNAPSHOT_VALID_SCOPES.has(scopeId)) { errors.push(`regionOverrides.${scopeId}: unknown scope`); continue; }
      if (!isSnapObj(entry)) { errors.push(`regionOverrides.${scopeId}: must be an object`); continue; }
      for (const k of Object.keys(entry)) {
        if (!SNAPSHOT_VALID_RKEYS.has(k)) errors.push(`regionOverrides.${scopeId}.${k}: unknown key`);
      }
    }
    regionOverrides = sanitizeOverrides(raw.regionOverrides);
  }

  let gen = null;
  if (!isSnapObj(raw.gen)) {
    errors.push('gen: must be an object');
  } else {
    for (const k of Object.keys(raw.gen)) if (!SNAPSHOT_GEN_KEYS.has(k)) errors.push(`gen.${k}: unexpected field`);
    if (typeof raw.gen.shortWalls !== 'boolean') errors.push('gen.shortWalls: must be boolean');
    if (!isSnapNum(raw.gen.poolFreqPct, 0, 100)) errors.push('gen.poolFreqPct: must be a number in 0..100');
    if (!isSnapNum(raw.gen.poolSharePct, 0, 90)) errors.push('gen.poolSharePct: must be a number in 0..90');
    if (typeof raw.gen.shortWalls === 'boolean' && isSnapNum(raw.gen.poolFreqPct, 0, 100) && isSnapNum(raw.gen.poolSharePct, 0, 90)) {
      gen = { shortWalls: raw.gen.shortWalls, poolFreqPct: raw.gen.poolFreqPct, poolSharePct: raw.gen.poolSharePct };
    }
  }

  let vis = null;
  if (!isSnapObj(raw.vis)) {
    errors.push('vis: must be an object');
  } else {
    for (const k of Object.keys(raw.vis)) if (!SNAPSHOT_VIS_KEYS.has(k)) errors.push(`vis.${k}: unexpected field`);
    if (typeof raw.vis.floaters !== 'boolean') errors.push('vis.floaters: must be boolean');
    if (typeof raw.vis.signs !== 'boolean') errors.push('vis.signs: must be boolean');
    if (typeof raw.vis.floaters === 'boolean' && typeof raw.vis.signs === 'boolean') {
      vis = { floaters: raw.vis.floaters, signs: raw.vis.signs };
    }
  }

  let wet = null;
  if (!isSnapObj(raw.wet)) {
    errors.push('wet: must be an object');
  } else {
    for (const k of Object.keys(raw.wet)) if (!SNAPSHOT_WET_KEYS.has(k)) errors.push(`wet.${k}: unexpected field`);
    if (typeof raw.wet.distort !== 'boolean') errors.push('wet.distort: must be boolean');
    if (typeof raw.wet.distort === 'boolean') wet = { distort: raw.wet.distort };
  }

  if (errors.length) return { ok: false, snapshot: null, errors };
  return {
    ok: true,
    snapshot: { version: SNAPSHOT_VERSION, presets, regionOverrides, gen, vis, wet },
    errors: [],
  };
}

export function buildDefaultSnapshotPayload({ ids, look, regionOverrides, genState, visState, wetState }) {
  const presets = {};
  for (const kind of SNAPSHOT_KINDS) {
    presets[kind] = { id: ids[kind], values: JSON.parse(JSON.stringify(look[kind])) };
  }
  return {
    version: SNAPSHOT_VERSION,
    presets,
    regionOverrides: sanitizeOverrides(regionOverrides),
    gen: {
      shortWalls: Boolean(genState.shortWalls),
      poolFreqPct: Number(genState.poolFreqPct),
      poolSharePct: Number(genState.poolSharePct),
    },
    vis: {
      floaters: Boolean(visState.floaters),
      signs: Boolean(visState.signs),
    },
    wet: {
      distort: Boolean(wetState.distort),
    },
  };
}

export function parseEmbeddedSnapshot(raw) {
  if (raw === undefined || raw === null) return { present: false, ok: true, snapshot: null, errors: [] };
  const res = validateDefaultSnapshot(raw, null);
  return { present: true, ...res };
}

export function snapshotToWorldOpts(gen, baseOpts = {}) {
  if (!gen) return { ...baseOpts };
  return {
    ...baseOpts,
    noShortWalls: !gen.shortWalls,
    poolFreq: Math.max(0, Math.min(1, gen.poolFreqPct / 100)),
    poolShare: Math.max(0, Math.min(0.9, gen.poolSharePct / 100)),
  };
}

export async function resolveStartupSnapshot({ snapshot, urlParams, fallbackIds, loadPreset, fillPreset = (_k, v) => v }) {
  const hasSnap = Boolean(snapshot);
  const ids = {};
  const look = {};
  for (const kind of SNAPSHOT_KINDS) {
    const qVal = urlParams ? urlParams.get(kind) : null;
    if (qVal) {
      ids[kind] = qVal;
      look[kind] = await loadPreset(kind, qVal);
    } else if (hasSnap) {
      ids[kind] = snapshot.presets[kind].id;
      look[kind] = fillPreset(kind, JSON.parse(JSON.stringify(snapshot.presets[kind].values)));
    } else {
      ids[kind] = fallbackIds[kind];
      look[kind] = await loadPreset(kind, fallbackIds[kind]);
    }
  }
  const hasUrlAmbient = Boolean(urlParams && urlParams.has('ambientFloor'));
  if (hasUrlAmbient) {
    const n = Number(urlParams.get('ambientFloor'));
    if (Number.isFinite(n)) look.light.ambientFloor = Math.max(0, Math.min(0.2, n));
  } else if (!hasSnap && (!urlParams || !urlParams.has('light'))) {
    // Keep legacy v1render default (0) only when no snapshot and no explicit ambientFloor query param exist.
    look.light.ambientFloor = 0;
  }
  const regionOverrides = hasSnap ? sanitizeOverrides(snapshot.regionOverrides) : {};
  const genState = hasSnap
    ? { ...snapshot.gen }
    : { shortWalls: false, poolFreqPct: 60, poolSharePct: 65 };
  const visState = hasSnap
    ? { ...snapshot.vis }
    : { floaters: true, signs: true };
  const wetState = hasSnap
    ? { distort: snapshot.wet.distort, paused: false }
    : { distort: true, paused: false };
  return { ids, look, regionOverrides, genState, visState, wetState, fromSnapshot: hasSnap };
}
