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
// what runs without end at a place with a name (js/styles/ sound): noise, filter Hz and its width, gain close by, m at which it is half as loud, m beyond which it is not heard
const RUNS = { pour: { kind: 'brown', type: 'lowpass', hz: 900, q: 0.5, gain: 0.85, half: 7, far: 44 }, shower: { kind: 'white', type: 'bandpass', hz: 3400, q: 0.45, gain: 0.12, half: 6, far: 30 } };
const THUD = { ring: [150, 70], ball: [260, 120], board: [330, 150], noodle: [200, 110], pearl: [95, 48], hoop: [130, 62] };   // what floats, when it is bumped into: Hz from, to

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

  // ---------- things that happen ----------
  bump(kind, speed) {
    if (this.time - (this.bumped ?? -1) < 0.16) return;
    this.bumped = this.time; const k = clamp(speed / 3, 0.25, 1), [a, b] = THUD[kind] ?? [210, 100];
    this.audio.tone({ from: a, to: b, gain: 0.22 * k, a: 0.003, l: 0.09 }); this.audio.burst({ kind: 'pink', type: 'lowpass', from: 700, gain: 0.16 * k, a: 0.004, l: 0.08 }); this.audio.burst({ from: 1500, to: 900, gain: 0.05 * k, a: 0.03, l: 0.16, wait: 0.03 });
  }
  // the one who stands there (field-figure.js): the lamps go, it is gone, it goes under. Nobody cries out
  figure(what) {
    const { audio } = this;
    if (what === 'blink') {
      audio.burst({ from: 2200, q: 2, gain: 0.16, l: 0.018 }); audio.tone({ from: 120, to: 62, gain: 0.2, l: 0.09 });
      for (const [hz, g] of [[38, 0.16], [40.5, 0.16], [76, 0.045], [78.5, 0.045]]) audio.tone({ from: hz, gain: g, a: 1.2, h: 0.8, l: 1.6 });
      this.music?.rest(12);
    } else if (what === 'gone') { if (Math.random() < 0.4) this.backwards(); this.music?.rest(8); } else if (what === 'sink') { audio.tone({ from: 300, to: 95, gain: 0.08, a: 0.02, l: 0.3 }); for (let k = 0; k < 4; k++) audio.tone({ from: 380 + 60 * k, to: 900 + 90 * k, gain: 0.022, a: 0.01, l: 0.05, wait: 0.5 + k * 0.23 + Math.random() * 0.1 }); }
  }
  // a drop heard from its end to its beginning
  backwards() {
    const { audio } = this, { ctx } = audio, t = ctx.currentTime + 0.35, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(820, t); o.frequency.exponentialRampToValueAtTime(1500, t + 0.25); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.245); g.gain.linearRampToValueAtTime(0, t + 0.252);
    o.connect(g); g.connect(audio.dry); o.start(t); o.stop(t + 0.3);
  }
  // the last board: a row of lamps behind one goes out, and then all there is
  finale(what, n = 0) {
    const { audio } = this, dest = audio.hall;
    this.music?.rest(20);
    if (what === 'clack') { const k = 0.7 + 0.15 * n; audio.burst({ from: 950, q: 1.6, gain: 0.3 * k, l: 0.035, dest }); audio.tone({ from: 92, to: 44, gain: 0.5 * k, a: 0.003, l: 0.32, dest }); for (const hz of [412, 703, 1180]) audio.tone({ from: hz * (1 - 0.04 * n), gain: 0.03 * k, l: 0.5, dest }); } else { audio.tone({ from: 62, to: 30, gain: 0.5, a: 0.02, l: 2.4, dest }); this.void = 1; }
  }
  // the body itself (js/field-walker.js)
  body(what, wet) {
    const { audio } = this;
    if (what === 'jump') audio.burst({ kind: 'pink', from: 900, to: 1600, q: 0.7, gain: 0.09, a: 0.02, l: 0.09 });
    else if (what === 'land') { if (wet) audio.wade(0.5); else { audio.play('step' + Math.floor(Math.random() * 5), 0.6, 0.85); audio.tone({ from: 120, to: 58, gain: 0.2, l: 0.08 }); } } else if (what === 'fall') audio.burst({ kind: 'pink', type: 'lowpass', from: 260, to: 1500, q: 0.4, gain: 0.3, a: 0.7, l: 0.25 });
    else if (what === 'plunge') { audio.play('splash1', 0.9, 0.6); audio.play('splash3', 0.6, 0.45); audio.tone({ from: 78, to: 33, gain: 0.7, a: 0.008, l: 1.3 }); audio.burst({ kind: 'brown', type: 'lowpass', from: 900, to: 160, gain: 0.8, a: 0.03, h: 0.2, l: 2.2 }); for (let k = 0; k < 16; k++) audio.tone({ from: 240 + Math.random() * 360, to: 700 + Math.random() * 900, gain: 0.035, a: 0.01, l: 0.07, wait: 0.5 + k * 0.13 + Math.random() * 0.2 }); } else if (what === 'bed') { audio.tone({ from: 70, to: 40, gain: 0.3, a: 0.01, l: 0.4 }); this.void = 0; this.later(1.6, () => this.music?.release()); }
  }
  // the water that runs at some named places, and the little laps at an edge
  run(ear, world) {
    const { audio } = this, { ctx } = audio;
    if (this.runs?.ctx !== ctx) {
      this.runs = { ctx };
      for (const [kind, R] of Object.entries({ ...RUNS, lap: { kind: 'pink', type: 'lowpass', hz: 380, q: 0.6 } })) { const c = this.chain('equalpower'), s = ctx.createBufferSource(); s.buffer = audio.noise(R.kind); s.loop = true; c.low.type = R.type; c.low.frequency.value = R.hz; c.low.Q.value = R.q; c.gain.gain.value = 0; s.connect(c.low); s.start(0, Math.random()); this.runs[kind] = c; }
    }
    for (const [kind, R] of Object.entries(RUNS)) {
      let best = null;
      for (const A of world.F.areas ?? []) for (const f of A.forms ?? []) if (f.sound === kind) { const p = { x: (f.see?.[0] ?? f.x) + A.ox, y: f.y + 1, z: (f.see?.[1] ?? f.z) + A.oz }, d = Math.hypot(p.x - ear.x, p.y - ear.y, p.z - ear.z); if (d < R.far && (!best || d < best.d)) best = { ...p, d }; }
      const c = this.runs[kind]; if (best) this.put(c.pan, best, world.player, true);
      audio.ease(c.gain.gain, best ? (R.gain / (1 + (best.d / R.half) ** 2)) * smooth((R.far - best.d) / (R.far * 0.35)) * (this.open(world.F, ear, best) ? 1 : 0.45) * this.hush : 0, 0.4, 0.001);
    }
    const c = this.runs.lap, w = this.edge; if (w) this.put(c.pan, w, world.player, true);
    audio.ease(c.gain.gain, w ? (0.06 + 0.05 * Math.sin(this.time * 0.88)) * smooth((4.5 - w.d) / 3) * this.hush : 0, 0.5, 0.001);
  }
  // the nearest water within four metres
  nearWater(F, ear, floor) {
    let best = null; const X = Math.floor(ear.x), Z = Math.floor(ear.z);
    for (let x = X - 4; x <= X + 4; x++) for (let z = Z - 4; z <= Z + 4; z++) { const s = F.column(x, z).find((t) => t.wl > t.lo && Math.abs(t.wl - floor) < 2.5), d = s && Math.hypot(x + 0.5 - ear.x, z + 0.5 - ear.z); if (s && d < 4.5 && (!best || d < best.d)) best = { x: x + 0.5, y: s.wl, z: z + 0.5, d }; }
    return best;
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
    const { player, F, view = {}, D = 0, watched = 0 } = world;
    this.time += dt;
    this.begin();
    const ear = { x: player.x, y: player.floorH + EAR, z: player.z };
    if ((this.lookIn -= dt) <= 0) {
      this.lookIn = 0.4;
      const spots = this.about(F, ear, player.floorH), taken = {}; this.edge = this.nearWater(F, ear, player.floorH);
      for (const s of this.slots) {
        const n = (taken[s.kind] = (taken[s.kind] ?? -1) + 1), list = spots[s.kind].slice(0, SLOTS.filter((k) => k === s.kind).length);
        const same = (a, b) => a && b && a.x === b.x && a.y === b.y && a.z === b.z;
        // it stays with its spot as long as that is one of the nearest
        s.want = list.find((p) => same(p, s.at)) ?? list.filter((p) => !this.slots.some((o) => o !== s && o.kind === s.kind && (same(o.at, p) || same(o.want, p))))[0] ?? null;
        s.n = n;
        if (s.at && same(s.want, s.at)) s.clear = s.kind !== 'pump' && this.open(F, ear, s.at);
      }
    }
    // it goes quiet while one looks at the one who stands there, and with the current
    const figure = (1 - 0.5 * watched) * (1 - 0.92 * (this.void ?? 0)), power = clamp((view.flicker ?? 1) * 1.6 - 0.6);
    this.hush += (figure * this.still - this.hush) * Math.min(1, dt * (figure * this.still < this.hush ? 6 : 0.7));   // (it goes in a quarter of a second, and takes its time to come back)
    this.run(ear, world);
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
