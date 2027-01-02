// STAGE 2, asked of the finished ground
// A body that can also be off the ground: over the end of the board into the deep (js/field-exit.js), and, where that is allowed, by a
// small jump. Everything else it does as js/player.js has it. Only reads the ground.
//
//   const p = new Walker(); p.update(world, dt, move);   also while `p.air` is set, with no key pressed
//   p.jump(world) -> whether it left the ground;  p.on = (what) => ...   'jump' 'land' 'fall' 'plunge' 'bed'
//
// A jump never brings one where one could not walk back from: in the air the floor one may come to is at most LIFT higher than what a step
// climbs, which is no more than a step goes down, and never lower than a step. Over railings, into pools and onto furniture it does not help.
import { Player } from './player.js';

const G = 9.8, UP = 3.3, LIFT = 0.25, EYE = 1.6;   // m/s2; m/s off the ground, half a metre high
const SINK = 2.9, DRAG = 2.6, OUT = 1.5;           // m/s one sinks; how fast the water brakes one; m/s off the end of the board
const TURN = 0.75;                                 // rad/s the water turns one while one sinks
const WADE = 0.5;                                  // m of water one still jumps out of

export class Walker extends Player {
  reset(...a) { super.reset(...a); this.air = null; this.on ??= null; }
  teleport(...a) { this.air = null; super.teleport(...a); }

  update(world, dt, move) {
    if (this.air?.leap) { this.sink(world, dt); return; }
    if (this.air) { this.hop(world, dt, move); return; }
    super.update(world, dt, move);
    if (this.moving && !this.ride && !this.climb) this.edge(world, move);
  }

  // does one walk off the end of the board?
  edge(world, move) {
    for (const { leap: l } of world.marks ?? []) {
      if (!l || Math.abs(this.floorH - l.y) > 0.1) continue;
      const x = this.x - l.x - 0.5, z = this.z - l.z - 0.5, s = Math.sin(this.yaw), c = Math.cos(this.yaw), m = Math.hypot(move.x, move.z) || 1;
      if (x * l.dx + z * l.dz < 0.02 || x * l.dx + z * l.dz > 0.6 || Math.abs(x * l.dz + z * l.dx) > 1.6) continue;
      if (((-s * move.z + c * move.x) * l.dx + (-c * move.z - s * move.x) * l.dz) / m < 0.5) continue;
      this.air = { leap: l, y: this.floorH, v: 0, out: OUT, wet: false }; this.on?.('fall');
    }
  }
  sink(world, dt) {
    const a = this.air, l = a.leap;
    a.v += a.wet ? (-SINK - a.v) * (1 - Math.exp(-dt * DRAG)) : -G * dt;
    if (a.wet) a.out *= Math.exp(-dt * 1.2);
    a.y = Math.max(l.to.y, a.y + a.v * dt);
    if (!a.wet && a.y < l.wl) { a.wet = true; a.v = Math.max(a.v, -SINK * 1.9); this.on?.('plunge'); }
    // (ahead, as far as the water before the board goes)
    const x = this.x + l.dx * a.out * dt, z = this.z + l.dz * a.out * dt;
    if (world.column(Math.floor(x + l.dx * 0.4), Math.floor(z + l.dz * 0.4)).some((s) => s.dive && Math.abs(s.lo - l.to.y) < 0.05)) { this.distance += Math.hypot(x - this.x, z - this.z); this.x = x; this.z = z; }
    // the water turns one slowly to the arch that shines down there, which may lie to the side; who looks elsewhere may
    if (a.wet && l.arch) { const to = Math.atan2(this.x - l.arch.x, this.z - l.arch.z) - this.yaw, off = Math.atan2(Math.sin(to), Math.cos(to)); this.yaw += Math.max(-TURN, Math.min(TURN, off)) * Math.min(1, Math.abs(off) * 2) * dt; }
    this.floorH = a.y; this.y = a.y + EYE; this.wl = l.wl; this.dive = true; this.inWater = a.wet; this.moving = false; this.running = false;
    if (a.y > l.to.y) return;
    this.air = null; this.on?.('bed'); this.settle(world, dt);
  }

  jump(world) {
    if (this.air || this.ride || this.climb || this.dive || this.waterDepth > WADE || !(this.room(world) > EYE + 0.55)) return false;
    this.air = { y: this.floorH, v: UP }; this.on?.('jump');
    return true;
  }
  room(world) { const s = world.column(Math.floor(this.x), Math.floor(this.z)).find((q) => Math.abs(q.lo - this.floorH) < 0.5); return s ? s.hi - this.floorH : Infinity; }
  hop(world, dt, move) {
    const a = this.air;
    a.v -= G * dt; a.y += a.v * dt;
    const over = this.room(world) - 0.2 - EYE;   // (the head stays under the ceiling)
    if (a.y - this.floorH > over) { a.y = this.floorH + over; a.v = Math.min(0, a.v); }
    this.floorH += Math.min(LIFT, Math.max(0, a.y - this.floorH));
    super.update(world, dt, move);
    this.moving = false;
    if (this.ride || this.climb) { this.air = null; return; }
    if (a.v < 0 && a.y <= this.floorH) { this.air = null; this.on?.('land'); return; }
    this.y = Math.max(this.y, a.y + EYE);
  }
}
