// Web Audio: CC0 loops and one-shots, a tiled-room reverb, and a directional guide sound.
const AUDIO_BASE = 'audio/';
const AUDIO_TIMEOUT_MS = 15000;
const AUDIO_FILES = {
  drip: 'amb_drip.mp3', drone: 'amb_drone.mp3', music: 'guide_musicbox.mp3', sad: 'guide_sad.mp3',
  flow: 'water_flow.mp3', pickup: 'pickup.mp3',
  step0: 'step_0.mp3', step1: 'step_1.mp3', step2: 'step_2.mp3', step3: 'step_3.mp3', step4: 'step_4.mp3',
  splash1: 'splash_1.mp3', splash3: 'splash_3.mp3', splash4: 'splash_4.mp3',
};

// what lamps, pools, vents and the rest of a place sound of: only for who asks for it (AudioSys.places, workbench/js/field-sound.js)
const PLACE_FILES = {
  hum: 'amb_hum.mp3', drain: 'amb_drain.mp3', vent: 'amb_vent.mp3', pump: 'amb_pump.mp3',
  far1: 'far_splash_1.mp3', far2: 'far_splash_2.mp3', far3: 'far_splash_3.mp3', far4: 'far_splash_4.mp3', door: 'far_door.mp3',
};

export const DRIP_GAP = [2, 6], FLOW_GAP = [5, 16];   // seconds between drips / guide water-flow sounds
export const DRIP_SD = 1, FLOW_SD = 2.5;
const DRIP_LEN = 0.6;
// a bell curve round the middle of [lo, hi] (Box-Muller), redrawn when it falls outside
function gaussIn([lo, hi], sd, rnd) {
  for (;;) {
    const x = (lo + hi) / 2 + sd * Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
    if (x >= lo && x <= hi) return x;
  }
}
export const dripGap = (rnd = Math.random) => gaussIn(DRIP_GAP, DRIP_SD, rnd);
export const flowGap = (rnd = Math.random) => gaussIn(FLOW_GAP, FLOW_SD, rnd);

// start times (s) of the single drips in a recorded drip bed: 10 ms RMS windows well above the room tone that jump
// from the window before; anything inside 0.3 s of a drip is its echo
export function findDrips(data, rate) {
  const w = Math.max(1, Math.round(rate * 0.01)), env = [];
  for (let i = 0; i + w <= data.length; i += w) { let s = 0; for (let j = 0; j < w; j++) s += data[i + j] * data[i + j]; env.push(Math.sqrt(s / w)); }
  const floor = [...env].sort((a, b) => a - b)[env.length >> 1];
  const starts = [];
  for (let i = 1; i < env.length; i++) {
    const t = i * 0.01;
    if (env[i] > floor * 5 && env[i] > env[i - 1] * 1.5 && (!starts.length || t - starts[starts.length - 1] > 0.3)) starts.push(t);
  }
  return starts.map((t) => Math.max(0, t - 0.03)).filter((t) => t + DRIP_LEN <= data.length / rate);
}

function makeImpulse(ctx, seconds, decay) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

// the ring of a tiled place of another size: high tones die first, the more the longer it rings
function tiled(ctx, seconds, decay, dull) {
  const buf = makeImpulse(ctx, seconds, decay);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0, last = 0; i < d.length; i++) d[i] = last += (d[i] - last) * (1 - dull * Math.sqrt(i / d.length));
  }
  return buf;
}
// 0 in a narrow way .. 1 in a hall, from how far it is to the walls, how wide across and how high (m)
export function roomSize({ open, across, high }) {
  const side = Math.cbrt(Math.min(across, 30) * Math.min(open * 2, 40) * Math.min(high, 20));
  return Math.min(1, Math.max(0, Math.log(side / 3) / Math.log(26 / 3)));
}
// the shares of the short, the middle and the long ring; together always 1
export function ringOf(size) {
  const up = (a, b) => { const t = Math.min(1, Math.max(0, (size - a) / (b - a))); return t * t * (3 - 2 * t); };
  const short = 1 - up(0.05, 0.45), long = up(0.55, 0.95);
  return { short, mid: 1 - short - long, long };
}

function decodeBase64Audio(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

export class AudioSys {
  constructor() {
    this.ctx = null;
    this.buf = {};
    this.volume = 0.8;
    this.stepTimer = 0;
    this.flowTimer = 4;
    this.dripTimer = 1;
    this.drips = [];
    this.guideName = '';
    this.ready = false;
    this.failed = 0;
    this.stood = 0;     // how long the clock of the context has not moved
    this.lost = 0;      // times the sound device was lost
    this.water = 1;     // how loud drips, steps in water and landing in it are
    this.wades = false; // whether a step in water sounds as deep as it is
    this.places = false; // whether the sounds of places are wanted, too
    this.ring = null;   // the shares of three rings, once setRoom has been asked for
  }

  // must be called from a user gesture (mobile autoplay rules)
  unlock() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    ctx.onerror = () => this.restart(ctx);
    this.stood = 0; this.clock = -1;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume * 0.7;
    // limiter: stacked splashes + reverb used to clip into harsh distortion
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 12; comp.ratio.value = 6; comp.attack.value = 0.005; comp.release.value = 0.2;
    this.master.connect(comp); comp.connect(ctx.destination); this.limit = comp; this.thick = null;
    this.verb = ctx.createConvolver();
    this.verb.buffer = makeImpulse(ctx, 1.8, 2.6);
    this.verbSend = ctx.createGain();
    this.verbSend.gain.value = 0.3;
    this.verbSend.connect(this.verb);
    this.verb.connect(this.master);
    this.dry = ctx.createGain();
    this.dry.connect(this.master);
    this.dry.connect(this.verbSend);
    this.guidePan = ctx.createPanner();
    this.guidePan.panningModel = 'equalpower';
    this.guidePan.distanceModel = 'linear';
    this.guidePan.refDistance = 1; this.guidePan.maxDistance = 10000; this.guidePan.rolloffFactor = 0;
    this.guideGain = ctx.createGain();
    this.guideGain.gain.value = 0;
    this.guidePan.connect(this.guideGain);
    this.guideGain.connect(this.dry);
    this.dripGain = ctx.createGain(); this.dripGain.gain.value = 0.4; this.dripGain.connect(this.dry);
    this.droneGain = ctx.createGain(); this.droneGain.gain.value = 0; this.droneGain.connect(this.dry);
    ctx.resume();
    this.ready = true;
    this.load();
  }

  // The sound device is gone (unplugged, taken, or its driver failed). The clock of the context stands still then, and all
  // one asks of it piles up unheard. So this one is let go, and after a while a new one is made; the decoded sounds are kept
  restart(ctx) {
    if (!ctx || ctx !== this.ctx) return;
    this.ready = false; this.ctx = null; this.master = null; this.thick = null; this.ring = null; this.guideSrc = null; this.guideName = '';
    ctx.onerror = null;
    ctx.close().catch(() => {});
    if (this.lost++ < 5) setTimeout(() => this.unlock(), 2000 * this.lost);
  }

  // towards a value, but only when it is another one: what is asked of a parameter every frame is a long list for it to keep
  ease(param, value, slow, least = 0.004) {
    if (Math.abs((param.goal ?? Infinity) - value) < least) return;
    param.goal = value;
    param.setTargetAtTime(value, this.ctx.currentTime, slow);
  }

  // every file is usable as soon as it decodes; one slow or missing file never silences the rest
  load() {
    const embedded = globalThis.__DEEPEND_ASSETS__?.audio;
    for (const [k, f] of Object.entries(this.places ? { ...AUDIO_FILES, ...PLACE_FILES } : AUDIO_FILES)) {
      if (this.buf[k]) { if (k === 'drone') this.loop('drone', this.droneGain); continue; }   // (kept from before)
      const loadBuffer = async () => {
        if (embedded) {
          if (!Object.hasOwn(embedded, f)) throw new Error('missing embedded audio: ' + f);
          return decodeBase64Audio(embedded[f]);
        }
        const abort = new AbortController();
        const timer = setTimeout(() => abort.abort(), AUDIO_TIMEOUT_MS);
        try {
          const res = await fetch(AUDIO_BASE + f, { signal: abort.signal });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return await res.arrayBuffer();
        } finally {
          clearTimeout(timer);
        }
      };
      loadBuffer()
        .then((data) => new Promise((ok, bad) => { if (this.ctx) this.ctx.decodeAudioData(data, ok, bad); else bad(new Error('no sound device')); }))
        .then((b) => {
          this.buf[k] = b;
          if (k === 'drip') this.drips = findDrips(b.getChannelData(0), b.sampleRate);
          if (k === 'drone' && this.ctx) this.loop('drone', this.droneGain);
        })
        .catch((error) => {
          this.failed++;
          console.warn('Audio unavailable: ' + f, error);
        });
    }
  }

  loop(name, g) {
    const b = this.buf[name];
    const s = this.ctx.createBufferSource();
    s.buffer = b; s.loop = true;
    s.loopStart = Math.min(0.05, b.duration / 4); s.loopEnd = b.duration - Math.min(0.05, b.duration / 4);
    s.connect(g);
    s.start();
  }

  play(name, gain = 1, rate = 1, dest = this.dry) {
    const b = this.buf[name];
    if (!this.ctx || !b) return;
    const s = this.ctx.createBufferSource();
    s.buffer = b;
    s.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    s.connect(g); g.connect(dest);
    s.start();
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(v * 0.7, this.ctx.currentTime, 0.05);
  }

  // the size of the place one is in: a narrow way answers short and close, a hall for seconds. Goes over slowly from one to the other
  // k 0..1: how far the ears are under water. Everything goes through it, so nothing is put in the way before it is first needed
  setUnder(k) {
    if (!this.master || (!k && !this.thick)) return;
    if (!this.thick) {
      this.thick = this.ctx.createBiquadFilter(); this.thick.type = 'lowpass'; this.thick.frequency.value = 20000; this.thick.Q.value = 0.4;
      this.master.disconnect(); this.master.connect(this.thick); this.thick.connect(this.limit);
    }
    this.thick.frequency.setTargetAtTime(20000 * (420 / 20000) ** k, this.ctx.currentTime, 0.09);
  }
  setRoom(room) {
    if (!this.ready) return;
    if (!this.ring) {
      this.ring = {};
      for (const [name, seconds, decay, dull] of [['short', 0.55, 2.2, 0.45], ['long', 5.2, 3.2, 0.88]]) {
        const verb = this.ctx.createConvolver(), send = this.ctx.createGain();
        verb.buffer = tiled(this.ctx, seconds, decay, dull); send.gain.value = 0;
        this.dry.connect(send); send.connect(verb); verb.connect(this.master); this.ring[name] = send;
      }
    }
    this.ring.now = ringOf(roomSize(room));
  }

  // one step in water of this depth (m): a patter over wet tiles, a splash, or the slow shove of someone wading
  wade(depth) {
    const splash = 'splash' + [1, 3, 4][(Math.random() * 3) | 0], off = Math.random() * 0.1;
    if (depth < 0.2) { this.play('step' + ((Math.random() * 5) | 0), 0.28 * this.water, 0.95 + off); this.play(splash, 0.05 * this.water, 1.35 + off); return; }
    const deep = Math.min(1, (depth - 0.2) / 0.9);
    this.play(splash, (0.3 + 0.12 * deep) * this.water, 1.05 - 0.4 * deep + off);
  }

  suspend() { this.ctx?.suspend(); }
  resume() { this.ctx?.resume(); }

  // one drip cut from the bed, somewhere left or right, pitch a little off
  drip() {
    const b = this.buf.drip, t = this.ctx.currentTime;
    if (!b || !this.drips.length) return;
    const s = this.ctx.createBufferSource();
    s.buffer = b; s.playbackRate.value = 0.9 + Math.random() * 0.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(1, t); g.gain.setTargetAtTime(0, t + DRIP_LEN * 0.6, DRIP_LEN * 0.12);
    const pan = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    if (pan) { pan.pan.value = Math.random() * 1.6 - 0.8; s.connect(g); g.connect(pan); pan.connect(this.dripGain); } else { s.connect(g); g.connect(this.dripGain); }
    s.start(t, this.drips[(Math.random() * this.drips.length) | 0], DRIP_LEN);
  }

  pickup() { this.play('pickup', 0.7); }
  splash() { this.play('splash' + [1, 3, 4][(Math.random() * 3) | 0], 0.4 * this.water, 0.95 + Math.random() * 0.1); }

  setGuide(name, rate) {
    const key = name + ':' + rate;
    if (!this.ready || key === this.guideName || (name && !this.buf[name])) return;   // retried once the file arrives
    this.guideName = key;
    const old = this.guideSrc;
    if (old) { try { old.stop(this.ctx.currentTime + 0.5); } catch { /* already stopped */ } }
    if (!name || !this.buf[name]) { this.guideSrc = null; return; }
    const s = this.ctx.createBufferSource();
    s.buffer = this.buf[name]; s.loop = true; s.playbackRate.value = rate;
    s.connect(this.guidePan);
    s.start();
    this.guideSrc = s;
  }

  // player: {x,z,yaw,moving,running,inWater}; target: {x,z,zone} | null
  update(dt, player, tension, target) {
    if (!this.ready || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    this.stood = t === this.clock ? this.stood + dt : 0;
    this.clock = t;
    if (this.stood > 0.5) { if (this.stood > 3) this.restart(this.ctx); return; }
    this.ease(this.dripGain.gain, (0.45 * (1 - tension) + 0.08) * this.water, 0.5);
    this.ease(this.droneGain.gain, 0.65 * tension, 0.5);
    const ring = 0.3 + 0.5 * tension, now = this.ring?.now;
    this.ease(this.verbSend.gain, ring * (now?.mid ?? 1), 0.5);
    if (now) { this.ease(this.ring.short.gain, ring * 1.1 * now.short, 0.5); this.ease(this.ring.long.gain, ring * 1.5 * now.long, 0.5); }
    this.dripTimer -= dt;
    if (this.dripTimer <= 0) { this.dripTimer = dripGap(); this.drip(); }

    if (target) {
      const dx = target.x - player.x, dz = target.z - player.z;
      const dist = Math.hypot(dx, dz) || 1;
      const s = Math.sin(player.yaw), c = Math.cos(player.yaw);
      // listener-local: right = (c, -s), forward = (-s, -c)
      const lx = (dx * c - dz * s) / dist, lf = (-dx * s - dz * c) / dist;
      const p = this.guidePan;
      const ly = Math.max(-3, Math.min(3, ((target.y ?? player.floorH) - player.floorH) * 0.5));   // the floor the way on is on
      if (p.positionX) { this.ease(p.positionX, lx * 3, 0.03, 0.05); this.ease(p.positionY, ly, 0.03, 0.05); this.ease(p.positionZ, -lf * 3, 0.03, 0.05); }
      else p.setPosition(lx * 3, ly, -lf * 3);
      const near = Math.max(0.12, Math.min(1, 1 - dist / 220));
      this.ease(this.guideGain.gain, 0.55 * near, 0.4);
      if (target.zone >= 2 || target.zone < 0) {
        this.flowTimer -= dt;
        if (this.flowTimer <= 0) { this.flowTimer = flowGap(); this.play('flow', 0.2 * near, 0.85, this.guidePan); }
      }
    } else this.ease(this.guideGain.gain, 0, 0.4);

    if (player.moving) {
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        this.stepTimer = (player.running ? 1.76 : 1.5) / Math.max(0.5, player.speed || 3);   // one stride (1.5 m walking, 1.76 m running) at the pace the body really moves
        if (player.inWater && this.wades) this.wade(player.waterDepth);
        else if (player.inWater) this.play('splash' + [1, 3, 4][(Math.random() * 3) | 0], 0.12, 1 + Math.random() * 0.1);
        else this.play('step' + ((Math.random() * 5) | 0), 0.5, 0.9 + Math.random() * 0.2);
      }
    } else this.stepTimer = 0.1;
  }
}
