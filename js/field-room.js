// STAGE 5, putting together: one patch (js/field-patch.js) as a world of its own
import { restart } from './field-ground.js';
import { Field } from './field.js';
import { stamp } from './field-patch.js';
import { SIZE } from './field-size.js';

const N = SIZE * SIZE;

// a small closed world that holds the patch and nothing else: what /field.html?space= shows
export function roomOf(name, patch, seed = 28) {
  const F = new Field(null), X = -(patch.w >> 1), Z = -(patch.d >> 1), none = [];
  Object.assign(F, { base: seed >>> 0, seed: seed >>> 0, area: null, ox: 0, oz: 0, stepUp: 0.45, stepDown: 0.7, gates: [], hall: null, shafts: [], lands: [], reaches: [], marks: [], columns: [], windows: [], lamps: [], fittings: [], chambers: [], slides: [], arches: [], patches: [], ladders: [], by: new Map(), floors: new Map(), line: [] });
  F.foreign = new Uint8Array(N); F.keep = new Uint8Array(N); F.mass = new Uint8Array(N).fill(1); F.pool = new Uint8Array(N); F.walk = new Uint8Array(N); F.near = new Uint8Array(N).fill(255); F.own = new Uint16Array(N);
  F.h = new Float32Array(N); F.top = new Float32Array(N); F.cap = new Float32Array(N).fill(NaN); F.wl = new Float32Array(N).fill(NaN);
  restart(F); F.spans.fill(none);
  const g = patch.gates?.[0];
  stamp(F, name, patch, X, Z);
  F.lamps = F.fittings;   // (only those it asks for)
  const s = patch.start ?? (g ? [g.x + (g.dz ? 1 : 0), g.z + (g.dx ? 1 : 0)] : [patch.w >> 1, patch.d >> 1]);
  F.start = [s[0] + X, s[1] + Z];
  F.line = [{ x: F.start[0], z: F.start[1], y: F.column(...F.start)[0].lo }];
  if (g) F.face = [-g.dx, -g.dz];
  return F;
}
