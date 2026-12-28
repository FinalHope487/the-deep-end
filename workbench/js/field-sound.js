// STAGE 4, showing
// What the place sounds of, and what is not right about it. Everything has a spot: a lamp hums where it hangs, water runs off
// at the edge of a pool, a vent blows from a ceiling, and a plant room works somewhere behind the walls. The spots follow from
// where they are, so they are there again when one comes back. Walls between make a sound dull.
//
//   const s = new Sounds(audio, seed);   every frame: s.update(dt, { player, F, view, D, anomalies })
// D: how far gone the player is (js/field-dread.js). The longer it goes on, the nearer and clearer the sounds of nobody; none is
// ever loud or sudden.
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (v) => { const t = clamp(v); return t * t * (3 - 2 * t); };
const EAR = 1.6, STRANGE = 0.2;
// loops: s of the loop, gain close by, m at which it is half as loud, m beyond which it is not heard, Hz that get through walls,
// bright: Hz that are heard of it with nothing between (all of them, if not said)
const LOOPS = {
  hum: { period: 6, gain: 0.18, half: 1.8, far: 9, dull: 500 },
  drain: { period: 12, gain: 0.28, half: 2.6, far: 17, dull: 600, bright: 4500 },
  vent: { period: 14, gain: 0.3, half: 3.5, far: 18, dull: 400 },
  pump: { period: 9, gain: 0.75, half: 26, far: 80, dull: 170 },
};
const SLOTS = ['hum', 'hum', 'drain', 'drain', 'vent', 'pump'];
const PLANT = 90;   // m from one plant room to the next

export class Sounds {
  constructor(audio, seed) {
    this.audio = audio; this.seed = seed >>> 0; this.ctx = null; this.slots = [];
    this.lookIn = 0; this.hush = 1; this.still = 1;   // still: what is left of it all at a landmark (field-arrive.js)
    this.walked = 0; this.wasMoving = false;
    this.next = 40; this.due = []; this.heard = []; this.of = null; this.told = 0; this.time = 0;
  }

  // 0..1 for a place, always the same
  chance(x, z, salt) {
    let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(z | 0, 0x165667b1) ^ Math.imul(this.seed + salt, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // whether air goes straight from one point to the other
  open(F, a, b) {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 0.7);
    for (let i = 1; i < n; i++) {
      const y = a.y + ((b.y - a.y) * i) / n;
      if (!F.look(Math.floor(a.x + ((b.x - a.x) * i) / n), Math.floor(a.z + ((b.z - a.z) * i) / n)).some((s) => s.lo <= y + 0.05 && y <= s.hi + 0.05)) return false;
    }
    return true;
  }

  // the spots about the player, nearest first: { hum, drain, vent, pump }
  about(F, ear, floor) {
    const out = { hum: [], drain: [], vent: [], pump: [] }, add = (kind, p) => { p.d = Math.hypot(p.x - ear.x, p.y - ear.y, p.z - ear.z); if (p.d < LOOPS[kind].far) out[kind].push(p); };
    for (const l of F.lamps) {
      if (l.kind === 'sky' || Math.abs(l.x - ear.x) > 9 || Math.abs(l.z - ear.z) > 9 || l.y < floor || l.y > floor + 9) continue;
      add('hum', { x: l.x, y: l.y - 0.1, z: l.z, rate: 0.97 + 0.06 * this.chance(l.x * 8, l.z * 8, 1) });
    }
    const X = Math.floor(ear.x), Z = Math.floor(ear.z), R = 17;
    for (let x = X - R; x <= X + R; x++) for (let z = Z - R; z <= Z + R; z++) {
      const c = this.chance(x, z, 2);
      if (c < 0.05) {   // a gutter that swallows: water with a floor to stand on beside it
        const s = F.column(x, z).find((t) => t.wl > t.lo && Math.abs(t.wl - floor) < 5);
        if (s && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => F.column(x + a, z + b).some((t) => !(t.wl > t.lo) && t.lo >= s.wl - 0.05 && t.lo < s.wl + 0.6))) add('drain', { x: x + 0.5, y: s.wl, z: z + 0.5, rate: 0.9 + 4 * c });
      } else if (c > 0.996) {
        const s = F.column(x, z).find((t) => t.lo < ear.y && t.hi > ear.y);
        if (s && s.hi - s.lo < 7) add('vent', { x: x + 0.5, y: s.hi - 0.1, z: z + 0.5, rate: 0.9 + 50 * (c - 0.996) });
      }
    }
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) {
      const a = Math.floor(ear.x / PLANT) + i, b = Math.floor(ear.z / PLANT) + k;
      add('pump', { x: (a + this.chance(a, b, 3)) * PLANT, y: -10 + 24 * this.chance(a, b, 4), z: (b + this.chance(a, b, 5)) * PLANT, rate: 0.94 + 0.12 * this.chance(a, b, 6) });
    }
    for (const k in out) out[k].sort((p, q) => p.d - q.d);
    return out;
  }

  // ---------- playing ----------
  // where a point is for the ears: right, up, back
  put(pan, p, player, slow) {
    const dx = p.x - player.x, dy = p.y - (player.floorH + EAR), dz = p.z - player.z, d = Math.hypot(dx, dy, dz) || 1, s = Math.sin(player.yaw), c = Math.cos(player.yaw);
    const at = [(dx * c - dz * s) / d, dy / d, (dx * s + dz * c) / d];
    if (!pan.positionX) pan.setPosition(...at);
    else if (slow) ['positionX', 'positionY', 'positionZ'].forEach((k, i) => this.audio.ease(pan[k], at[i], 0.04, 0.03));
    else ['positionX', 'positionY', 'positionZ'].forEach((k, i) => { pan[k].value = at[i]; });
    return d;
  }
  chain(model) {
    const { ctx, dry } = this.audio, low = ctx.createBiquadFilter(), pan = ctx.createPanner(), gain = ctx.createGain();
    low.type = 'lowpass'; low.frequency.value = 18000; low.Q.value = 0.3;
    pan.panningModel = model; pan.rolloffFactor = 0;
    low.connect(pan); pan.connect(gain); gain.connect(dry);
    return { low, pan, gain };
  }
  // the six loops, each begun once its file is there. They run on unheard
  begin() {
    if (this.ctx !== this.audio.ctx) { this.ctx = this.audio.ctx; this.slots = SLOTS.map((kind) => ({ kind, src: null, at: null, fade: 0 })); }
    for (const s of this.slots) {
      const b = this.audio.buf[s.kind];
      if (s.src || !b) continue;
      Object.assign(s, this.chain('equalpower')); s.gain.gain.value = 0;
      s.src = this.ctx.createBufferSource();
      s.src.buffer = b; s.src.loop = true; s.src.loopStart = 0.1; s.src.loopEnd = 0.1 + LOOPS[s.kind].period;
      s.src.connect(s.low); s.src.start(0, 0.1 + Math.random() * LOOPS[s.kind].period);
    }
  }
  // one sound from a point. muffled: something is between
  from(name, p, gain, rate, world, muffled = !this.open(world.F, { x: world.player.x, y: world.player.floorH + EAR, z: world.player.z }, p)) {
    const { audio } = this, b = audio.buf[name];
    if (!audio.ctx || !b) return;
    const c = this.chain('HRTF'), src = audio.ctx.createBufferSource(), d = this.put(c.pan, p, world.player, false);
    c.low.frequency.value = muffled ? 700 : Math.max(1500, 12000 - d * 300);
    c.gain.gain.value = Math.min(0.5, gain) / (1 + d / 7);
    src.buffer = b; src.playbackRate.value = rate; src.connect(c.low); src.start();
    src.onended = () => c.gain.disconnect();
    this.heard.push({ name, d, gain: c.gain.gain.value, t: this.time });
    if (this.heard.length > 40) this.heard.shift();
  }
  later(wait, play) { this.due.push({ t: this.time + wait, play }); }

  update(dt, world) {
    if (!this.audio.ready || this.audio.ctx.state !== 'running') return;
    const { player, F, view = {}, D = 0, anomalies } = world;
    this.time += dt;
    this.begin();
    const ear = { x: player.x, y: player.floorH + EAR, z: player.z };
    if ((this.lookIn -= dt) <= 0) {
      this.lookIn = 0.4;
      const spots = this.about(F, ear, player.floorH), taken = {};
      for (const s of this.slots) {
        const n = (taken[s.kind] = (taken[s.kind] ?? -1) + 1), list = spots[s.kind].slice(0, SLOTS.filter((k) => k === s.kind).length);
        const same = (a, b) => a && b && a.x === b.x && a.y === b.y && a.z === b.z;
        // it stays with its spot as long as that is one of the nearest
        s.want = list.find((p) => same(p, s.at)) ?? list.filter((p) => !this.slots.some((o) => o !== s && o.kind === s.kind && (same(o.at, p) || same(o.want, p))))[0] ?? null;
        s.n = n;
        if (s.at && same(s.want, s.at)) s.clear = s.kind !== 'pump' && this.open(F, ear, s.at);
      }
    }
    // it goes quiet when someone stands there, and with the current
    const figure = anomalies?.live.some((e) => e.entry.kind === 'figure') ? 0.25 : 1, power = clamp((view.flicker ?? 1) * 1.6 - 0.6);
    this.hush += (figure * this.still - this.hush) * Math.min(1, dt * (this.still < 1 ? 2.5 : 0.7));
    for (const s of this.slots) {
      if (!s.src) continue;
      const L = LOOPS[s.kind], moved = !s.want || !s.at || s.want.x !== s.at.x || s.want.z !== s.at.z || s.want.y !== s.at.y;
      if (moved && (s.fade -= dt) <= 0) { s.at = s.want; s.clear = Boolean(s.at) && s.kind !== 'pump' && this.open(F, ear, s.at); s.fade = 0.9; if (s.at) { s.src.playbackRate.value = s.at.rate; this.put(s.pan, s.at, player, false); } }
      if (!moved) s.fade = 0.9;
      let g = 0;
      if (s.at && !moved) {
        const d = this.put(s.pan, s.at, player, true);
        g = (L.gain / (1 + (d / L.half) ** 2)) * smooth((L.far - d) / (L.far * 0.3)) * (s.clear || s.kind === 'pump' ? 1 : 0.4) * this.hush;
        if (s.kind === 'hum') { g *= power; for (const q of view.dead ?? []) if (Math.hypot(s.at.x - q.x, s.at.y - q.y, s.at.z - q.z) < q.r) g *= 1 - q.k; }
        else if (s.kind === 'vent') g *= 0.3 + 0.7 * power;
        this.audio.ease(s.low.frequency, s.clear ? L.bright ?? 16000 : L.dull, 0.25, 20);
      }
      s.now = g;
      this.audio.ease(s.gain.gain, g, moved ? 0.2 : 0.3, 0.001);
    }
    this.strange(dt, world, clamp((D - STRANGE) / (1 - STRANGE)));
    for (let i = this.due.length - 1; i >= 0; i--) if (this.due[i].t <= this.time) this.due.splice(i, 1)[0].play();
  }

  // a floor some way behind the player, with air between: where the one who follows would be
  behind({ player, F }, far) {
    for (let d = far; d >= 1.5; d -= 1) for (const off of [0, 0.35, -0.35, 0.8, -0.8, 1.2, -1.2]) {
      const a = player.yaw + off, x = player.x + Math.sin(a) * d, z = player.z + Math.cos(a) * d;
      const s = F.column(Math.floor(x), Math.floor(z)).find((t) => Math.abs(t.lo - player.floorH) < 1.2 && t.hi - t.lo > 1.8);
      if (s && this.open(F, { x: player.x, y: player.floorH + EAR, z: player.z }, { x, y: s.lo + 1, z })) return { x, y: s.wl > s.lo ? s.wl : s.lo, z, wet: s.wl > s.lo };
    }
    return null;
  }
  tread(p, gain, world) {
    if (p.wet) this.from('splash' + [1, 3, 4][(Math.random() * 3) | 0], p, gain * 0.55, 0.85 + Math.random() * 0.1, world);
    else this.from('step' + ((Math.random() * 5) | 0), p, gain, 0.86 + Math.random() * 0.08, world);
  }

  // k: 0 when it begins .. 1 when one is far gone
  strange(dt, world, k) {
    const { player, anomalies } = world;
    // what is seen is heard, too
    if (this.of !== anomalies) { this.of = anomalies; this.told = anomalies?.list.length ?? 0; }
    while (anomalies && this.told < anomalies.list.length) this.tell(anomalies.list[this.told++], world, k);
    if (k <= 0) { this.wasMoving = player.moving; this.walked = 0; return; }
    // one stops, and there is a step more: at first now and then and far back, later nearer and more than one
    if (player.moving) this.walked += dt;
    else if (this.wasMoving) {
      if (this.walked > 3 && Math.random() < 0.12 + 0.4 * k) {
        const p = this.behind(world, 13 - 10 * k), n = 1 + (Math.random() < k - 0.4 ? 1 : 0) + (Math.random() < k - 0.7 ? 1 : 0);
        if (p) for (let i = 0; i < n; i++) this.later(0.42 + i * 0.55, () => this.tread(p, 0.3 + 0.16 * k, world));
      }
      this.walked = 0;
    }
    this.wasMoving = player.moving;
    // something in the water, or a door, where nobody is
    if ((this.next -= dt) > 0) return;
    this.next = (95 - 65 * k) * (0.7 + Math.random() * 0.6);
    const a = player.yaw + Math.PI + (Math.random() - 0.5) * 2.4, d = 34 - 22 * k;
    const p = this.behind(world, d) ?? { x: player.x + Math.sin(a) * -d, y: player.floorH, z: player.z + Math.cos(a) * -d };
    if (Math.random() < 0.3) this.from('door', p, 0.3 + 0.12 * k, 0.8 + Math.random() * 0.1, world, true);
    else this.from('far' + (1 + ((Math.random() * 4) | 0)), p, 0.28 + 0.2 * k, 0.8 + Math.random() * 0.15, world);
  }
  tell(e, world, k) {
    if (e.kind === 'ripples') this.from('far' + (1 + ((Math.random() * 4) | 0)), e, 0.22 + 0.2 * k, 0.9, world);
    // the switch of a lamp going out
    else if (e.kind === 'lamps' || e.kind === 'row') (e.spheres ?? [e]).forEach((p, i) => this.later(0.4 + i * 1.5, () => this.from('door', p, 0.16 + 0.1 * k, 0.62, world, true)));
    else if (e.kind === 'footprints') e.steps.forEach((s, i) => this.later(i * 0.6, () => this.from('step' + (i % 5), { x: s.x, y: e.y, z: s.z }, 0.14 + 0.2 * k, 0.88, world)));
  }
}
