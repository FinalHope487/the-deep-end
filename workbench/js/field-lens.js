// STAGE 4, showing
// What kind of lens the place is seen through: like a cheap camera carried about, bent and soft towards the edges, clear in the
// middle. How much depends on where one is, never on chance:
//   everywhere    bent and soft towards the edges, always alike: a bend that changed with the room would make the tiles crawl
//                 at every doorway. What is bright spills over
//   narrow way    softer and more coloured at the edges
//   vast place    a little sharper: there the size itself is to be seen
//   water         the edges swim as deep as one stands in it; for some seconds after a splash the glass is wet
//   the dark      grain, and softer
//   out into light, or into the dark   what is bright spills over until the eye has got used to it
//   standing still before the dark or deep water   it closes in slowly, and is gone at the first step
//   on a slide    the edges are drawn past, by the speed
//   turning fast, on stairs   the softness goes: that is what makes one giddy
// All of it goes over slowly from one to the other. Writes bend, soft, fringe, bloom, wet, rush, night, swim, close into view:
// Post draws them.
const DIRS = Array.from({ length: 12 }, (_, k) => [Math.cos((k / 12) * Math.PI * 2), Math.sin((k / 12) * Math.PI * 2)]);
const FAR = 24;
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

// how far it is to the walls about (the middle one of twelve looks, and the narrowest way across), and how high it goes up
export function roomAbout(F, x, y, z) {
  const d = DIRS.map(([dx, dz]) => { let k = 0.5; while (k < FAR && F.column(Math.floor(x + dx * k), Math.floor(z + dz * k)).some((s) => s.lo < y && s.hi > y)) k += 0.5; return k; });
  const across = Math.min(...Array.from({ length: 6 }, (_, k) => d[k] + d[k + 6])), s = F.column(Math.floor(x), Math.floor(z)).find((q) => q.lo < y && q.hi > y);
  return { open: d.slice().sort((a, b) => a - b)[6], across, high: s ? s.hi - s.lo : 3 };
}

// what a place asks for. at: { open, across, high, depth of water, light 0.., speed on a slide }
export function lensFor(at) {
  const vast = Math.max(smooth(11, 20, at.open), smooth(7, 12, at.high) * smooth(5, 10, at.across)), tight = smooth(6.5, 2.6, at.across) * (1 - vast), water = smooth(0.1, 0.9, at.depth), dark = smooth(0.16, 0.03, at.light), rush = smooth(2, 8, at.speed);
  return {
    bend: 0.1 + 0.05 * rush,
    soft: 0.6 + 0.2 * tight - 0.2 * vast + 0.3 * water + 0.2 * dark,
    fringe: 0.5 + 0.3 * tight - 0.1 * vast + 0.3 * rush,
    bloom: 1.5 + 0.3 * water + 0.4 * dark, rush, night: dark, swim: 0.35 * water,
  };
}

export class Lens {
  constructor(calm) { this.calm = calm; this.spare = false; this.now = null; this.to = null; this.clock = 0; this.wet = 0; this.glare = 0; this.used = 0; this.deep = 0; this.still = 0; this.turn = 0; this.yaw = null; }
  // dt; at: { F, player, light, speed }
  update(dt, { F, player, light, speed = 0 }) {
    const depth = player.waterDepth ?? 0;
    if ((this.clock -= dt) <= 0 || !this.to) { this.clock = 0.2; this.room = roomAbout(F, player.x, player.y - 0.2, player.z); }
    this.to = lensFor({ ...this.room, depth, light, speed });
    // off a slide into the water, or down into deep water at once
    if ((this.fast > 2 && !speed && depth > 0.2) || depth - this.deep > 0.6) this.wet = 1;
    this.fast = speed; this.deep = depth; this.wet = Math.max(0, this.wet - dt / 4.5);
    // light the eye is not used to yet
    if (!this.now) this.used = light;
    this.used += (light - this.used) * (1 - Math.exp(-dt / (light > this.used ? 1.6 : 0.5)));
    const over = Math.min(1, Math.max(0, Math.max(light / Math.max(0.03, this.used), 0.6 * this.used / Math.max(0.03, light)) - 1.25) * 0.9);
    this.glare = Math.max(over, this.glare - dt / 1.5);
    // how fast one turns, or goes up and down
    const spin = this.yaw === null ? 0 : (Math.abs(Math.atan2(Math.sin(player.yaw - this.yaw), Math.cos(player.yaw - this.yaw))) + Math.abs(player.floorH - this.floor) * 0.8) / Math.max(dt, 0.004);
    this.yaw = player.yaw; this.floor = player.floorH;
    this.turn = Math.max(smooth(1.2, 4, spin), this.turn - dt / 0.6);
    // how long one has been standing there looking
    this.still = player.moving || speed || spin > 0.4 ? Math.max(0, this.still - dt * 8) : Math.min(14, this.still + dt);
    this.close = smooth(4, 14, this.still) * Math.max(smooth(0.25, 0.06, light), smooth(0.5, 1, depth));
    if (!this.now) this.now = { ...this.to };
    for (const k in this.to) this.now[k] += (this.to[k] - this.now[k]) * (1 - Math.exp(-dt / (k === 'rush' ? 0.3 : 0.8)));
  }
  apply(view, on = true) {
    const n = this.now, still = this.calm ? 0.35 : 1;
    if (!on || !n) { view.bend = view.soft = view.fringe = view.bloom = view.wet = view.rush = view.night = view.swim = view.close = 0; return; }
    view.bend = n.bend * still; view.soft = n.soft * (1 - 0.75 * this.turn) + 0.3 * this.close; view.fringe = n.fringe * (1 - 0.5 * this.turn); view.bloom = Math.min(3, n.bloom + 1.2 * this.glare);
    if (this.spare) view.soft = view.bloom = view.fringe = 0;   // a machine that cannot keep up: only the bend, which costs next to nothing
    view.wet = this.calm ? 0 : this.wet; view.rush = this.calm || this.spare ? 0 : n.rush; view.night = n.night; view.swim = this.calm ? 0 : n.swim; view.close = this.close;
  }
}
