import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveRegionLook, scopeOfChunk, sanitizeOverrides, hexToRgb, rgbToHex } from '../../js/region-looks.js';

const BASE = {
  material: { wall: [0.9, 0.9, 0.9], floor: [0.85, 0.85, 0.85], ceiling: [0.95, 0.95, 0.95] },
  water: { tint: [0.5, 0.8, 0.9], deepTint: [0.1, 0.3, 0.6] },
  light: { lampGain: 1.0 },
};

test('scopeOfChunk maps landmarks, B1, and normal regions accurately', () => {
  assert.equal(scopeOfChunk({ zone: 0, cold: false }), 'z0');
  assert.equal(scopeOfChunk({ zone: 3, cold: true }), 'z3');
  assert.equal(scopeOfChunk({ zone: -1, cold: true }), 'b1');
  assert.equal(scopeOfChunk({ zone: -1, cold: false }), 'normal');
});

test('resolveRegionLook applies zN -> floor/area -> global -> base precedence independently', () => {
  const ov = sanitizeOverrides({
    global: { archColor: [0.7, 0.7, 0.7], lampGain: 0.8 },
    normal: { waterColor: [0.2, 0.9, 0.7], lampColor: [1, 0.8, 0.5] },
    z0: { waterColor: [0.9, 0.4, 0.2], floorColor: [0.5, 0.5, 0.6] },
    b1: { archColor: [0.3, 0.35, 0.4], lampGain: 1.4 },
    z3: { waterDeepColor: [0.02, 0.04, 0.1] },
    invalidScope: { archColor: [1, 1, 1] },
  });
  assert.equal(ov.invalidScope, undefined);

  // Zone 0 inherits archColor from global, lampGain from global, lampColor from normal, overrides waterColor & floorColor.
  const z0 = resolveRegionLook(ov, 'z0', BASE);
  assert.deepEqual(z0.waterColor, [0.9, 0.4, 0.2]);
  assert.deepEqual(z0.wallColor, [0.7, 0.7, 0.7]);
  assert.deepEqual(z0.ceilColor, [0.7, 0.7, 0.7]);
  assert.deepEqual(z0.floorColor, [0.5, 0.5, 0.6]);
  assert.equal(z0.lampGain, 0.8);
  assert.deepEqual(z0.lampColor, [1, 0.8, 0.5]);

  // Normal region unaffected by z0 overrides.
  const norm = resolveRegionLook(ov, 'normal', BASE);
  assert.deepEqual(norm.waterColor, [0.2, 0.9, 0.7]);
  assert.deepEqual(norm.floorColor, [0.7, 0.7, 0.7]);

  // Zone 3 falls back to b1 (not normal!).
  const z3 = resolveRegionLook(ov, 'z3', BASE);
  assert.deepEqual(z3.wallColor, [0.3, 0.35, 0.4]);
  assert.equal(z3.lampGain, 1.4);
  assert.deepEqual(z3.waterDeepColor, [0.02, 0.04, 0.1]);
  assert.deepEqual(z3.waterColor, [0.5, 0.8, 0.9]);
});

test('hexToRgb and rgbToHex validate and round-trip colors', () => {
  const rgb = hexToRgb('#33a0cc');
  assert.ok(rgb);
  assert.equal(rgbToHex(rgb), '#33a0cc');
  assert.equal(hexToRgb('not-a-color'), null);
});
