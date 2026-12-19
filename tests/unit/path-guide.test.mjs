import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../../js/world.js';
import { buildGuidePath, sampleGuideBeads, GUIDE_SPACING } from '../../js/path-guide.js';

test('guide beads follow walkable corridors, keep >= 3 visible in open path, and stay under ceiling', () => {
  const w = new World(28, { cleanTerrain: true, noScatterPillars: true, noShortWalls: true });
  const z0 = w.zones[0];
  const tgt = { x: z0.x, z: z0.z, y: 0, zone: 0 };
  const px = 8.5, pz = 8.5;
  const pts = buildGuidePath(w, px, pz, tgt);
  assert.ok(pts.length >= 2, 'should produce a walkable path');
  const beads = sampleGuideBeads(w, pts, px, pz, 1.6, tgt);
  assert.ok(beads.length >= 3, `expected >= 3 beads ahead, got ${beads.length}`);
  for (let i = 1; i < beads.length; i++) {
    const gap = Math.hypot(beads[i].x - beads[i - 1].x, beads[i].z - beads[i - 1].z);
    assert.ok(gap > GUIDE_SPACING * 0.7 && gap < GUIDE_SPACING * 1.35, `spacing ${gap} out of range`);
  }
  for (const b of beads) {
    const L = w.layout(Math.floor(b.x / 16), Math.floor(b.z / 16));
    const lx = Math.floor(b.x) - L.ox, lz = Math.floor(b.z) - L.oz;
    const ceil = L.baseY + (L.ceilT ? L.ceilT[lz * 16 + lx] : (L.ceilFixed || 5));
    assert.ok(b.y <= ceil - 0.3, `bead y=${b.y} too close to ceil=${ceil}`);
  }
});

test('guide beads shorten cleanly as player approaches target and clear on arrival', () => {
  const w = new World(28, { cleanTerrain: true, noScatterPillars: true, noShortWalls: true });
  const tgt = { x: 12.5, z: 8.5, y: 0, zone: 0 };
  const pts = buildGuidePath(w, 8.5, 8.5, tgt);
  const far = sampleGuideBeads(w, pts, 8.5, 8.5, 1.6, tgt);
  const near = sampleGuideBeads(w, pts, 11.8, 8.5, 1.6, tgt);
  assert.ok(near.length < far.length || far.length <= 2, 'fewer beads when near goal');
  assert.equal(sampleGuideBeads(w, buildGuidePath(w, 12.3, 8.5, tgt), 12.3, 8.5, 1.6, tgt).length, 0);
});
