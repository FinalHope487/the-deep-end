// STAGE 3, placing (docs/project-rules.md〈模組邊界〉). Reads the finished ground (F.column, F.look), writes its own list and nothing else. A hollow, niche or recess it
// wants is cut by a ground file that leaves a list of the places. No import from another placing file: what two need goes to a file of its own.
// What floats on the water of an area: plain data, the same from the same seed. Few, so that most water is empty.
//   layFloats(F, { most }) -> [{ kind, x, y, z, yaw, colour, old, phase, room }]      the area's own positions; y: the water
// room: how far it may drift from (x, z) and stay on open water. kind 'bead' is one float of a lane rope (they do not drift)
import { HALF } from './field-size.js';

// 'pearl' and 'hoop' go round by themselves: orbit { x, z, r, a, w } the middle, how far off, where at the start, how fast (rad/s)
export const KINDS = ['ring', 'board', 'ball', 'buoy', 'noodle', 'duck', 'bead', 'pearl', 'hoop'];
// how far each reaches from its middle, metres
export const REACH = { ring: 0.45, board: 0.32, ball: 0.2, buoy: 0.48, noodle: 0.68, duck: 0.16, bead: 0.12, pearl: 1.1, hoop: 0.45 };
const MIX = [['ring', 0.3], ['board', 0.14], ['ball', 0.14], ['buoy', 0.08], ['noodle', 0.14], ['duck', 0.2]];

export function layFloats(F, { most = 20, ropes = 2 } = {}) {
  let seed = (F.seed ^ 0x666c6f74) >>> 0;
  const r = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const waterAt = (x, z, wl) => x >= -HALF + 4 && z >= -HALF + 4 && x < HALF - 4 && z < HALF - 4 && !F.foreign[F.at(x, z)]
    && F.column(x, z).some((s) => Math.abs(s.wl - wl) < 0.02 && s.wl > s.lo + 0.15 && s.hi > s.wl + 0.8);
  // is the whole disc of radius d about (x, z) open water with nothing standing in it?
  const open = (x, z, wl, d) => {
    for (let c = Math.floor(z - d); c <= Math.floor(z + d); c++) for (let a = Math.floor(x - d); a <= Math.floor(x + d); a++) {
      if (Math.hypot(Math.max(a - x, 0, x - a - 1), Math.max(c - z, 0, z - c - 1)) >= d) continue;
      if (!waterAt(a, c, wl) || F.blockedBy(a + 0.5, c + 0.5, wl - 0.1, 0.5)) return false;
    }
    return true;
  };
  const spots = [];
  for (let z = -HALF + 4; z < HALF - 4; z++) for (let x = -HALF + 4; x < HALF - 4; x++) {
    if (F.foreign[F.at(x, z)]) continue;
    for (const s of F.column(x, z)) if (s.wl > s.lo + 0.15 && s.hi > s.wl + 0.8 && !s.well) spots.push([x, z, s.wl, r()]);
  }
  spots.sort((a, b) => a[3] - b[3]);

  const out = [], taken = [];
  // the slow round of js/styles/slow-orbit.js: a ball nearer in, twelve rings further out, all a quarter of a turn a minute
  for (const o of F.orbits ?? []) {
    const w = o.still ? 0 : (-2 * Math.PI * 0.25) / 60, turn = r() * 6.28, put = (kind, r, a) => out.push({ kind, x: o.x + Math.cos(a) * r, y: o.y, z: o.z + Math.sin(a) * r, yaw: 0, colour: 0, old: 0.1, phase: a, room: 0, orbit: { x: o.x, z: o.z, r, a, w } });
    // (or nothing goes round any more: the ball is gone, and the rings lie in a row)
    if (!o.still) put('pearl', o.r * 0.5, turn);
    for (let k = 0; k < 12; k++) if (o.still) put('hoop', ((k - 5.5) / 5.5) * o.out, turn); else put('hoop', o.out, turn + (k / 12) * 2 * Math.PI);
    taken.push([o.x, o.z]);
  }
  const far = (x, z, how) => taken.every(([a, c]) => Math.hypot(a - x, c - z) > how);
  // lane ropes: only across a long, wide, straight stretch of water
  let strung = 0;
  for (const [x, z, wl] of spots) {
    if (strung >= ropes) break;
    for (const [dx, dz] of [[1, 0], [0, 1]]) {
      if (waterAt(x - dx, z - dz, wl) || !far(x, z, 30)) continue;   // it starts at an end
      let long = 0;
      while (long < 26 && open(x + dx * long + 0.5, z + dz * long + 0.5, wl, 0.45)) long++;
      // wide enough for a lane either side over most of its length
      let wide = 0;
      for (let k = 0; k < long; k++) if (open(x + dx * k + 0.5, z + dz * k + 0.5, wl, 2)) wide++;
      if (long < 12 || wide < long * 0.75) continue;
      for (let s = 0.14; s < long - 0.1; s += 0.26) out.push({ kind: 'bead', x: x + 0.5 + dx * (s - 0.5), y: wl, z: z + 0.5 + dz * (s - 0.5), yaw: dx ? 0 : Math.PI / 2, colour: s < 3 || s > long - 3 ? 0 : 1 + (Math.floor(s / 0.78) % 2), old: 0.4, phase: s * 0.9, room: 0 });
      for (let k = 0; k < long; k += 6) taken.push([x + dx * k, z + dz * k]);
      strung++;
      break;
    }
  }
  const count = 10 + Math.floor(r() * 11);
  let loose = 0;
  const pickKind = () => { let t = r(); for (const [k, p] of MIX) { if ((t -= p) <= 0) return k; } return 'ring'; };
  for (const [x, z, wl] of spots) {
    if (loose >= Math.min(most, count)) break;
    const cx = x + 0.5, cz = z + 0.5, kind = pickKind();
    if (!far(cx, cz, 14) || !open(cx, cz, wl, REACH[kind] + 0.15)) continue;
    // now and then two that have drifted together
    const pile = r() < 0.3 ? 2 : 1;
    for (let n = 0; n < pile && loose < most; n++) {
      const k = n ? pickKind() : kind, px = cx + (n ? (r() - 0.5) * 2.4 : 0), pz = cz + (n ? (r() - 0.5) * 2.4 : 0);
      if (n && (!open(px, pz, wl, REACH[k] + 0.1) || Math.hypot(px - cx, pz - cz) < REACH[k] + REACH[kind])) continue;
      let room = 0;
      while (room < 1.5 && open(px, pz, wl, REACH[k] + room + 0.25)) room += 0.25;
      out.push({ kind: k, x: Math.round(px * 100) / 100, y: wl, z: Math.round(pz * 100) / 100, yaw: r() * Math.PI * 2, colour: Math.floor(r() * 5), old: Math.round((k === 'duck' ? r() * 0.5 : r()) * 100) / 100, phase: r() * 6.3, room });
      loose++;
    }
    taken.push([cx, cz]);
  }
  return out;
}
