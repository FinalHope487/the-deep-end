// STAGE 4, showing
// There is no tune. Each of the five worlds has a handful of tones, and every so often one or two of them swell up, hang in the hall and
// go; for most of a minute there is nothing. Where something happens that wants silence it says rest(seconds).
//   const m = new Music(audio);  every frame: m.update(dt, { zone, calm })     calm: 0..1, how much of it is left (at a landmark, beside the figure)
//   m.level = 0..1   m.rest(s)   m.release()   the long warm chord one comes out into
// wave: what a tone is made of: [type, detune in cents, share]; fm: [ratio, depth at first, depth later]; low / band: the filter, lfo: how far and how fast it breathes
const WORLDS = [
  { tones: [146.8, 220, 329.6, 370, 415.3], wave: [['sine', -4, 0.45], ['sine', 4, 0.45], ['triangle', 0, 0.25]], low: 900, q: 1.2, breath: [250, 0.08], env: [3.5, 1.5, 5.5], every: [14, 22], pairs: [[0, 1], [1, 2], [0, 3], [2, 4], [1, 4]], two: 0.6, gain: 0.08 },
  { tones: [92.5, 138.6, 220, 329.6], detune: -12, fm: [2, 0.65, 0.15], wave: [['sine', 0, 0.8]], band: 620, q: 0.9, breath: [90, 0.06], env: [4, 2, 6.5], every: [16, 24], pairs: [[0, 1], [1, 2], [2, 3], [0, 2]], two: 0.35, gain: 0.13 },
  { tones: [61.7, 65.4, 92.5, 123.5, 146.8], wave: [['sawtooth', -7, 0.3], ['sawtooth', 0, 0.3], ['sawtooth', 7, 0.3]], low: 420, q: 1.6, breath: [260, 0.05], env: [5, 2, 7], every: [20, 30], pairs: [[0, 1], [2, 3], [1, 2], [3, 4], [0, 3]], two: 0.75, gain: 0.1 },
  { tones: [55, 58.3, 164.8], wave: [['triangle', 0, 0.5], ['triangle', 100, 0.5]], low: 300, q: 2, breath: [60, 0.07], env: [4.5, 3, 6], every: [22, 35], pairs: [[0, 2]], two: 0.25, gain: 0.13, pipe: 0.5 },
  { tones: [65.4, 98, 146.8, 155.6], wave: [['sine', -3, 0.5], ['sine', 3, 0.5], ['triangle', 0, 0.2]], low: 550, q: 0.8, voice: [520, 1150], breath: [70, 0.04], env: [6, 2, 9], every: [34, 52], pairs: [[0, 1], [1, 2], [1, 3], [0, 3]], two: 0.7, gain: 0.1 },
];
const span = ([a, b]) => a + Math.random() * (b - a);

export class Music {
  constructor(audio) { this.audio = audio; this.level = 0.6; this.wait = 9; this.quiet = 0; this.calm = 1; this.zone = 0; this.ctx = null; this.last = -1; this.notes = 0; }
  bus() {
    const { audio } = this;
    if (this.ctx === audio.ctx) return this.out;
    this.ctx = audio.ctx; this.out = this.ctx.createGain(); this.out.gain.value = 0; this.out.connect(audio.hall);
    return this.out;
  }
  rest(s = 10) { this.quiet = Math.max(this.quiet, s); this.wait = Math.max(this.wait, s + 4); }

  tone(W, hz, gain, wait = 0) {
    const { ctx } = this, t = ctx.currentTime + wait, [a, h, l] = W.env, end = t + a + h + l, f = ctx.createBiquadFilter(), e = ctx.createGain(), lfo = ctx.createOscillator(), deep = ctx.createGain(), all = [];
    f.type = W.band ? 'bandpass' : 'lowpass'; f.frequency.value = W.band ?? W.low; f.Q.value = W.q;
    lfo.frequency.value = W.breath[1]; deep.gain.value = W.breath[0]; lfo.connect(deep); deep.connect(f.frequency); all.push(lfo);
    e.gain.setValueAtTime(0.0001, t); e.gain.linearRampToValueAtTime(gain, t + a); e.gain.linearRampToValueAtTime(gain * 0.6, t + a + h); e.gain.setTargetAtTime(0, t + a + h, l / 4);
    for (const [type, cents, share] of W.wave) {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = hz; o.detune.value = cents + (W.detune ?? 0) + (Math.random() - 0.5) * 3; g.gain.value = share; o.connect(g); g.connect(f); all.push(o);
      if (W.fm) { const m = ctx.createOscillator(), d = ctx.createGain(); m.frequency.value = hz * W.fm[0]; d.gain.setValueAtTime(hz * W.fm[0] * W.fm[1], t); d.gain.linearRampToValueAtTime(hz * W.fm[0] * W.fm[2], t + a + h); m.connect(d); d.connect(o.frequency); all.push(m); }
    }
    f.connect(e);
    // (as if somebody far off held it: two bands of a throat)
    if (W.voice) for (const v of W.voice) { const b = ctx.createBiquadFilter(), g = ctx.createGain(); b.type = 'bandpass'; b.frequency.value = v; b.Q.value = 3; g.gain.value = 0.8; e.connect(b); b.connect(g); g.connect(this.bus()); }
    e.connect(this.bus());
    for (const o of all) { o.start(t); o.stop(end + 0.5); }
    this.notes++;
  }
  // a pipe somewhere takes up the tone
  pipe(gain) { const { ctx } = this, t = ctx.currentTime, hz = 110 * (0.9 + 0.3 * Math.random()), o = ctx.createOscillator(), m = ctx.createOscillator(), d = ctx.createGain(), e = this.audio.swell(gain, 0.004, 0, 4.5, t); o.frequency.value = hz; m.frequency.value = hz * 2.76; d.gain.setValueAtTime(hz * 2.76 * 1.4, t); d.gain.exponentialRampToValueAtTime(1, t + 1.6); m.connect(d); d.connect(o.frequency); o.connect(e); e.connect(this.bus()); for (const q of [o, m]) { q.start(t); q.stop(t + 4.8); } this.notes++; }
  release() { const W = { ...WORLDS[0], env: [3, 6, 9], low: 1100 }; this.quiet = 0; this.wait = 60; [130.8, 196, 246.9, 329.6, 293.7].forEach((hz, k) => this.tone(W, hz, 0.055, k * 0.35)); }

  update(dt, { zone = 0, calm = 1 } = {}) {
    if (!this.audio.ready || this.audio.ctx.state !== 'running') return;
    const out = this.bus(); this.quiet = Math.max(0, this.quiet - dt);
    if (zone !== this.zone) { this.zone = zone; this.wait = Math.max(this.wait, 12); }
    this.audio.ease(out.gain, this.quiet > 0 ? 0 : this.level * 1.6 * calm, 0.8, 0.002);
    if ((this.wait -= dt) > 0 || this.quiet > 0 || this.level <= 0) return;
    const W = WORLDS[Math.min(WORLDS.length - 1, zone)]; this.wait = span(W.every);
    if (W.pipe && Math.random() < W.pipe) { this.pipe(W.gain * 0.5); return; }
    let k = Math.floor(Math.random() * W.pairs.length); if (k === this.last) k = (k + 1) % W.pairs.length; this.last = k;
    const [a, b] = W.pairs[k]; this.tone(W, W.tones[a], W.gain);
    if (Math.random() < W.two) this.tone(W, W.tones[b], W.gain * 0.75, 1.5 + Math.random() * 2.5);
  }
}
