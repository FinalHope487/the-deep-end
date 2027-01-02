// STAGE 4, showing
// The sound engine of the endless world: that of the original (js/audio.js) with rooms that ring as tiled rooms do, steps that tell what one
// walks on, water that is as deep as it is, and a few things no recording was needed for.
//   const audio = new FieldAudio();  audio.ground = 'tile' | 'stone' | 'rough' | 'metal'
//   audio.noise(kind), audio.burst({...}), audio.tone({...})   short sounds from nothing, for who wants one (field-sound.js, field-music.js)
//   audio.resonate()    what a great hall answers to whoever steps into it
import { AudioSys } from '/v1js/audio.js';

const r = (a, b) => a + Math.random() * (b - a);
// A room's answer: a few hard echoes off the tiles, then a tail whose high tones the wet air eats. early: s in which the echoes come, hi -> lo: Hz left at its beginning and its end
function answer(ctx, seconds, early, hi, lo) {
  const rate = ctx.sampleRate, n = Math.floor(rate * seconds), buf = ctx.createBuffer(2, n, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch); let a = 0, b = 0, c = 0, low = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n, w = Math.random() * 2 - 1; a = 0.997 * a + 0.03 * w; b = 0.963 * b + 0.07 * w; c = 0.57 * c + 0.3 * w;   // (pink, near enough)
      const hz = hi * (lo / hi) ** Math.min(1, t * 1.6), k = 1 - Math.exp((-2 * Math.PI * hz) / rate);
      low += ((a + b + c + 0.1 * w) - low) * k;
      d[i] = low * 10 ** (-3 * t) * Math.min(1, i / (early * 0.5 * rate)) * 0.9;
    }
    for (let k = 0; k < 8; k++) { const at = Math.floor(early * (0.06 + 0.94 * ((k + r(0.1, 0.9)) / 8) ** 1.2) * rate), g = (k & 1 ? -1 : 1) * 0.75 * (1 - k / 10); for (let q = 0; q < 5; q++) d[at + q] += g * [0.35, 1, 0.5, -0.2, -0.1][q]; }
  }
  return buf;
}

export class FieldAudio extends AudioSys {
  constructor() { super(); this.ground = 'tile'; this.wetFor = 0; this.noises = {}; this.wades = this.places = true; this.water = 0.5; }

  unlock() {
    const had = this.ctx; super.unlock();
    if (!this.ctx || this.ctx === had) return;
    const { ctx } = this;
    this.noises = {}; this.verb.buffer = answer(ctx, 2.4, 0.11, 4800, 750);
    // what is meant to fill a hall goes here, whatever room one stands in
    this.hall = ctx.createGain(); this.hall.gain.value = 1;
    const deep = ctx.createConvolver(), wet = ctx.createGain(); deep.buffer = answer(ctx, 5.8, 0.18, 3200, 480); wet.gain.value = 0.58;
    this.hall.connect(this.master); this.hall.connect(deep); deep.connect(wet); wet.connect(this.master); this.deep = deep;
  }
  setRoom(room) {
    if (!this.ready) return;
    if (!this.ring) {
      this.ring = {};
      for (const [name, buffer] of [['short', answer(this.ctx, 1.1, 0.045, 6500, 1200)], ['long', this.deep.buffer]]) { const verb = this.ctx.createConvolver(), send = this.ctx.createGain(); verb.buffer = buffer; send.gain.value = 0; this.dry.connect(send); send.connect(verb); verb.connect(this.master); this.ring[name] = send; }
    }
    super.setRoom(room);
  }

  // ---------- from nothing ----------
  // two seconds of it, used over and over: white, pink, or brown
  noise(kind = 'white') {
    if (this.noises[kind]) return this.noises[kind];
    const { ctx } = this, b = (this.noises[kind] = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)), d = b.getChannelData(0); let a = 0, c = 0, e = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; if (kind === 'white') d[i] = w; else if (kind === 'brown') d[i] = (a = (a + 0.02 * w) / 1.02) * 3.5; else { a = 0.997 * a + 0.03 * w; c = 0.963 * c + 0.07 * w; e = 0.57 * e + 0.3 * w; d[i] = (a + c + e + 0.1 * w) * 0.9; } }
    return b;
  }
  // a gain that goes up in `a` s, stays for `h` and is gone `l` s later
  swell(gain, a, h, l, at = this.ctx.currentTime) { const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(gain, at + a); g.gain.setValueAtTime(gain, at + a + h); g.gain.exponentialRampToValueAtTime(0.0001, at + a + h + l); return g; }
  // noise through a filter that may move: kind, from -> to Hz, q, gain, a h l (s), wait (s)
  burst({ kind = 'white', type = 'bandpass', from = 1000, to = from, q = 1, gain = 0.2, a = 0.002, h = 0, l = 0.05, wait = 0, dest = this.dry }) {
    if (!this.ready) return;
    const { ctx } = this, t = ctx.currentTime + wait, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = this.swell(gain, a, h, l, t);
    s.buffer = this.noise(kind); s.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(from, t); if (to !== from) f.frequency.exponentialRampToValueAtTime(to, t + a + h + l);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random() * 1.5); s.stop(t + a + h + l + 0.05);
  }
  tone({ type = 'sine', from = 440, to = from, gain = 0.1, a = 0.002, h = 0, l = 0.1, wait = 0, dest = this.dry }) {
    if (!this.ready) return;
    const { ctx } = this, t = ctx.currentTime + wait, o = ctx.createOscillator(), g = this.swell(gain, a, h, l, t);
    o.type = type; o.frequency.setValueAtTime(from, t); if (to !== from) o.frequency.exponentialRampToValueAtTime(to, t + a + h + l);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + a + h + l + 0.05);
  }

  // ---------- feet ----------
  // a step of the original's, heard through what it falls on
  play(name, gain = 1, rate = 1, dest = this.dry) { if (/^step\d/.test(name) && dest === this.dry) this.step(name, gain, rate); else super.play(name, gain, rate, dest); }
  step(name, gain, rate) {
    const b = this.buf[name]; if (!this.ready || !b) return;
    const { ctx, ground } = this, k = gain * 1.1, p = r(0.92, 1.08), s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = b; s.playbackRate.value = rate * ({ tile: 1.18, stone: 0.72, rough: 0.9, metal: 1 }[ground] ?? 1);
    const [type, hz, q] = { tile: ['highpass', 620, 0.9], stone: ['lowpass', 900, 0.7], rough: ['bandpass', 1500, 0.5], metal: ['bandpass', 900, 0.8] }[ground] ?? ['allpass', 1000, 0.7];
    f.type = type; f.frequency.value = hz; f.Q.value = q;
    g.gain.value = k * (ground === 'metal' ? 0.55 : 0.8); s.connect(f); f.connect(g); g.connect(this.dry); s.start();
    if (ground === 'tile') { this.tone({ from: 1900 * p, to: 900, gain: k * 0.1, l: 0.014 }); this.burst({ kind: 'white', type: 'highpass', from: 3800, q: 0.7, gain: k * 0.1, a: 0.001, l: 0.02 }); }
    else if (ground === 'stone') this.tone({ from: 190 * p, to: 75, gain: k * 0.34, l: 0.05 });
    else if (ground === 'rough') this.burst({ kind: 'pink', from: 1800 * p, q: 0.8, gain: k * 0.75, a: 0.004, l: 0.09 });
    else if (ground === 'metal') { for (const [hz, v, l] of [[523, 0.2, 0.34], [1187, 0.13, 0.26], [2210, 0.06, 0.16]]) this.tone({ from: hz * p, gain: k * v, l }); this.tone({ from: 110 * p, to: 78, gain: k * 0.16, l: 0.1 }); }
    // just out of the water: it sticks a little
    if (this.wetFor > 0) { this.wetFor--; this.burst({ from: 2400, to: 4800, q: 1.6, gain: k * 0.11 * Math.min(1, this.wetFor / 6), a: 0.012, l: 0.035, wait: 0.05 }); }
  }
  wade(depth) {
    const k = this.water; this.wetFor = 10;
    if (depth < 0.42) {
      this.burst({ from: 1600 * r(0.9, 1.1), q: 0.9, gain: 0.16 * k, a: 0.006, l: 0.055 }); this.burst({ from: 2900 * r(0.9, 1.1), to: 1100, q: 0.8, gain: 0.15 * k, a: 0.03, l: 0.16, wait: 0.05 });
      super.play('splash' + [1, 3, 4][Math.floor(Math.random() * 3)], (0.08 + 0.3 * depth) * k, r(1.2, 1.4));
      return;
    }
    const deep = Math.min(1, (depth - 0.42) / 0.8);
    this.burst({ kind: 'pink', from: 450, to: 950 - 250 * deep, q: 0.9, gain: (0.4 + 0.25 * deep) * k, a: 0.09, h: 0.04, l: 0.24 });
    super.play('splash' + [1, 3, 4][Math.floor(Math.random() * 3)], (0.26 + 0.1 * deep) * k, 0.98 - 0.3 * deep + r(0, 0.1));
    for (let n = Math.floor(r(1, 3.9)); n > 0; n--) this.tone({ from: r(450, 620), to: r(1100, 1500), gain: 0.05 * k, a: 0.004, l: 0.022, wait: r(0.08, 0.34) });
  }

  // ---------- places ----------
  resonate(root = 65.4, gain = 0.2) {
    if (!this.ready) return;
    const { ctx } = this, t = ctx.currentTime, f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.7;
    f.frequency.setValueAtTime(260, t); f.frequency.linearRampToValueAtTime(720, t + 2.4); f.frequency.linearRampToValueAtTime(220, t + 9); f.connect(this.hall);
    for (const [k, g] of [[1, 1], [1.5, 0.55], [2, 0.5], [0.5, 0.8]]) for (const cents of [-4, 4]) { const o = ctx.createOscillator(), e = this.swell(gain * g * 0.5, 1.8, 2.2, 6.5, t); o.type = 'triangle'; o.frequency.value = root * k; o.detune.value = cents; o.connect(e); e.connect(f); o.start(t); o.stop(t + 10.6); }
  }
}
