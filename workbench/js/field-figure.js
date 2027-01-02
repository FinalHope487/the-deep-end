// STAGE 4, showing
// The one who stands there. A body, not a picture: two metres eighteen, narrow, the arms too long, the head a little to one side.
//
//   const f = new Figure(seed, anomalies, { uniforms, LIGHT, calm, on });   anomalies: who knows what can be seen from where (field-anomaly.js)
//   every frame, after the anomalies: f.update(dt, { player, camera, scene, F, view, zone, keep, rest })
//   on(what, k): 'hush' k 0..1, how far the sounds sink while one looks at it; 'blink' the lamps go out for a moment; 'gone'; 'sink'
//
// What it does, and never does:
//   It is there when one turns to it or comes round a corner; nobody ever sees it come. Where it stands there is something bright behind it.
//   Looked at it does not move. After a while only the head leans a little further.
//   It never fades and never walks. It is gone while it cannot be seen: behind a pillar, behind one's back, or while the lamps blink,
//   which they do when one has looked too long or come too near. Three wet prints are left.
//   In the last two worlds it is nearer after the first blink, and gone after the second. In deep water it goes straight down.
import * as THREE from 'three';

// by world: how far off (m), how long one can look (s), the pause between two (s), how near one may come (m), how bright it must be behind it (0..1)
export const RULES = [{ d: [20, 26], stare: 2, pause: 90, near: 11, back: 0.3 }, { d: [17, 24], stare: 2, pause: 75, near: 11, back: 0.28 }, { d: [15, 24], stare: 2.6, pause: 65, near: 11, back: 0.2 }, { d: [13, 21], stare: 2.2, pause: 52, near: 9, back: 0.12 }, { d: [13, 22], stare: 2.2, pause: 45, near: 9, back: 0.1 }];
const FIRST = 70, WAIT = 14, GAZE = 0.31, AWAY = 1.13, DARK = 0.16;   // s before the first; s it waits to be seen; rad: looked at, out of sight; s the lamps are out
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v)), smooth = (v) => { const t = clamp(v); return t * t * (3 - 2 * t); };

// ---------- the body ----------
// limbs: from a to b, thick at a and at b; wide: so many times as broad as deep
function limb(out, a, b, ra, rb, round = 9, wide = 1) {
  const d = [0, 1, 2].map((k) => b[k] - a[k]), l = Math.hypot(...d), t = d.map((v) => v / l), side = Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  let u = cross(t, side); const ul = Math.hypot(...u); u = u.map((v) => v / ul); const v = cross(t, u), first = out.pos.length / 3, rings = [];
  for (const q of [-1, -0.6, 0]) rings.push([a, ra, q]);
  for (const q of [0, 0.6, 1]) rings.push([b, rb, q]);
  for (const [c, r, q] of rings) for (let k = 0; k <= round; k++) { const w = Math.sqrt(1 - q * q), x = (k / round) * Math.PI * 2, n = [0, 1, 2].map((i) => w * (Math.cos(x) * u[i] + Math.sin(x) * v[i]) + q * t[i]); out.nor.push(...n); out.pos.push(...n.map((m, i) => c[i] + m * r * (i ? 1 : wide))); }
  for (let j = 0; j + 1 < rings.length; j++) for (let k = 0; k < round; k++) { const p = first + j * (round + 1) + k, q = p + round + 1; out.idx.push(p, p + 1, q, p + 1, q + 1, q); }
}
const geometryOf = (o) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(o.nor, 3)); g.setIndex(o.idx); return g; };
const NECK = [0, 1.7, 0];
// stand: arms hanging; lean: half out from behind something; rail: one hand on a railing, looking down
function bodyOf(pose) {
  const o = { pos: [], nor: [], idx: [] }, off = pose === 'lean' ? 0.16 : 0, S = (x, y, z) => [x + off * smooth((y - 0.9) / 0.8), y, z];
  for (const s of [-1, 1]) {
    // the legs close together, the arms close to the body: from afar it is one narrow upright thing
    limb(o, [s * 0.072, 1.0, 0], [s * 0.066, 0.53, 0.02], 0.084, 0.052); limb(o, [s * 0.066, 0.53, 0.02], [s * 0.064, 0.08, -0.015], 0.054, 0.032); limb(o, [s * 0.066, 0.045, -0.03], [s * 0.092, 0.03, 0.15], 0.036, 0.028, 7);
    const up = pose === 'rail' && s > 0, sh = S(s * 0.165, 1.6, 0), el = up ? S(0.25, 1.32, 0.2) : S(s * 0.196, 1.16, -0.03), wr = up ? S(0.22, 1.13, 0.5) : S(s * 0.176, 0.72, 0.04), tip = up ? [0.02, -0.05, 0.2] : [s * 0.006, -0.3, 0.02];
    limb(o, sh, el, 0.053, 0.036); limb(o, el, wr, 0.037, 0.023);
    for (const k of [-1, 0, 1]) limb(o, wr, wr.map((v, i) => v + tip[i] * (1 - 0.1 * Math.abs(k)) + (i === (up ? 0 : 2) ? k * 0.032 : 0)), 0.014, 0.007, 5);
  }
  limb(o, S(0, 0.99, 0), S(0, 1.3, 0.005), 0.102, 0.086, 13, 1.5); limb(o, S(0, 1.28, 0.005), S(0, 1.55, -0.012), 0.088, 0.108, 13, 1.5); limb(o, S(-0.15, 1.595, -0.01), S(0.15, 1.595, -0.01), 0.056, 0.056);
  // the shoulders slope from the neck, and that is too long
  for (const s of [-1, 1]) limb(o, S(s * 0.03, 1.7, -0.008), S(s * 0.16, 1.61, -0.008), 0.04, 0.046, 7);
  limb(o, S(0, 1.6, -0.01), S(0, 1.95, 0.012), 0.054, 0.05);
  return geometryOf(o);
}
function headOf() { const o = { pos: [], nor: [], idx: [] }; limb(o, [0, 0.235, 0.024], [0, 0.375, 0.004], 0.066, 0.094, 13); limb(o, [0, 0.4, -0.02], [0, 0.2, -0.05], 0.088, 0.07, 11, 1.08); return geometryOf(o); }

export class Figure {
  constructor(seed, tools, { uniforms, LIGHT, calm = false, on = () => {} }) {
    Object.assign(this, { tools, calm, on }); this.rng = tools.rng;
    this.wait = FIRST; this.now = null; this.prints = []; this.list = []; this.dark = 0; this.hush = 0; this.forced = false; this.zone = 0; this.count = 0;
    this.bodies = new Map(); this.head = headOf();
    this.material = new THREE.ShaderMaterial({ uniforms: { ...uniforms, cut: { value: -1e9 } }, vertexShader: 'varying vec3 vWorld, vNormal; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; vNormal = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * w; }',
      // wet and black: no light comes back from it but a thin cold line along its edge
      fragmentShader: `${LIGHT} varying vec3 vWorld, vNormal; uniform float cut;
        void main() {
          if (vWorld.y < cut) discard;
          vec3 ray = vWorld - cameraPosition; float dist = length(ray); vec3 v = ray / dist, n = normalize(vNormal), L = lightAt(vWorld + n * 0.3);
          float edge = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 4.5);
          vec3 colour = vec3(0.0235, 0.0314, 0.0431) * min(1.0, 0.4 + dot(L, vec3(0.5))) + vec3(0.227, 0.302, 0.345) * 0.55 * edge * min(1.0, 0.25 + dot(tone(L), vec3(0.33)));
          gl_FragColor = vec4(dither(mix(colour, hazeColour(L, v, dist), 0.55 * hazeAmount(dist))), 1.0);
        }` });
    this.eyes = new THREE.MeshBasicMaterial({ color: 0x9bb4bd });
  }
  get live() { return Boolean(this.now); }
  force() { this.forced = true; }

  update(dt, ctx) {
    dt = Math.min(dt, 0.1); this.zone = ctx.zone;
    const R = RULES[ctx.zone];
    // the lamps are out, and what happens meanwhile nobody sees
    if (this.dark > 0) {
      this.dark -= dt; ctx.view.flicker *= this.calm ? 0.45 : 0.03;
      if (this.dark <= DARK / 2 && this.then) { const f = this.then; this.then = null; f(ctx); }
    }
    for (let i = this.prints.length - 1; i >= 0; i--) { const p = this.prints[i]; p.t += dt; p.mesh.material.opacity = 0.5 * smooth((40 - p.t) / 12); if (p.t > 40) { p.drop(); this.prints.splice(i, 1); } }
    if (this.now) this.watch(dt, ctx, R);
    else {
      if (!ctx.rest || this.forced) this.wait -= dt;
      if (this.wait <= 0 || this.forced) { if (this.appear(ctx, R)) { this.wait = R.pause * (0.8 + 0.4 * this.rng()); this.forced = false; } else this.wait = 1.5; }
    }
    this.hush += ((this.now?.held > 0.25 ? 1 : 0) - this.hush) * (1 - Math.exp(-dt / 0.35));
    this.on('hush', this.hush);
  }

  // how well it would stand out there: how bright what is behind it is, as one sees it from p. 0 if it cannot be seen from there
  stands(F, p, x, y, z) {
    const T = this.tools;
    for (const h of [2.0, 1.4, 0.5]) if (!T.sees(F, p.x, p.y, p.z, x, y + h, z)) return 0;
    const d = Math.hypot(x - p.x, z - p.z), ux = (x - p.x) / d, uz = (z - p.z) / d, slope = (y + 1.5 - p.y) / d;
    let k = 1; while (k < 14 && F.look(Math.floor(x + ux * k), Math.floor(z + uz * k)).some((s) => s.lo <= y + 1.5 + slope * k && s.hi >= y + 1.5 + slope * k)) k += 0.5;
    if (k < 1.5) return 0;
    return T.light(x + ux * (k - 0.6), y + 1.5 + slope * (k - 0.6), z + uz * (k - 0.6)) * (k < 14 ? 1 : 0.6);
  }

  // somewhere one does not see now but will in a moment: round the corner one is coming to, or just beside where one looks
  appear(ctx, R, d = R.d, more = {}) {
    const { player, F, camera } = ctx, T = this.tools, half = T.halfWide(camera), eye = { x: player.x, y: player.y, z: player.z }, fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), ahead = [];
    for (const k of [3, 6]) { const s = T.floor(F, player.x + fx * k, player.z + fz * k, player.floorH, 1); if (s) ahead.push({ x: player.x + fx * k, y: s.lo + player.y - player.floorH, z: player.z + fz * k }); else break; }
    let best = null;
    for (let i = 0; i < 46; i++) {
      const wide = this.rng() < 0.6 ? this.rng() * half * 0.9 : half + 0.12 + this.rng() * 0.8, a = player.yaw + (this.rng() < 0.5 ? -1 : 1) * wide, r = d[0] + this.rng() * (d[1] - d[0]), x = Math.floor(player.x - Math.sin(a) * r) + 0.5, z = Math.floor(player.z - Math.cos(a) * r) + 0.5;
      const s = T.floor(F, x, z, player.floorH, 7);
      if (!s || s.hi - s.lo < 2.5 || !T.awayFromWay(ctx, x, s.lo, z)) continue;
      const wet = s.wl > s.lo, deep = wet && s.wl - s.lo > 1.2, y = deep ? s.wl - 1.5 : s.lo;
      if (T.inView(ctx, x, y + 1.9, z, 0.4) || T.inView(ctx, x, y + 1, z, 0.4)) continue;
      const score = Math.max(0, ...(wide < half ? ahead : [eye]).map((p) => this.stands(F, p, x, y, z)));
      if (score >= R.back && (!best || score > best.score)) best = { score, x, y, z, s, deep, r };
    }
    return best ? this.stand(ctx, best, more) : false;
  }
  stand(ctx, p, { blinks = 0 } = {}) {
    const { player, scene, F } = ctx, high = p.y > player.floorH + 2.5, beside = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, c]) => !this.tools.floor(F, p.x + a, p.z + c, p.y, 1));
    const pose = high ? 'rail' : p.deep ? 'stand' : beside && this.rng() < 0.6 ? 'lean' : 'stand';
    if (!this.bodies.has(pose)) this.bodies.set(pose, bodyOf(pose));
    const group = new THREE.Group(), body = new THREE.Mesh(this.bodies.get(pose), this.material), head = new THREE.Mesh(this.head, this.material), side = this.rng() < 0.5 ? -1 : 1;
    head.position.set(NECK[0] + (pose === 'lean' ? 0.16 : 0), NECK[1], NECK[2]); body.frustumCulled = head.frustumCulled = false;
    group.add(body, head); group.position.set(p.x, p.y, p.z); group.rotation.y = Math.atan2(player.x - p.x, player.z - p.z); scene.add(group);
    this.material.uniforms.cut.value = p.deep ? p.s.wl : -1e9;
    let eyes = null;
    if (ctx.zone >= 3 && !p.deep && this.rng() < 0.3 && this.tools.light(p.x, p.y + 1.8, p.z) < 0.35) { eyes = new THREE.Group(); for (const e of [-1, 1]) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 8, 6), this.eyes); m.position.set(e * 0.041, 0.315, 0.1); eyes.add(m); } head.add(eyes); }
    this.now = { ...p, group, head, eyes, pose, side, blinks, t: 0, held: 0, hidden: 0, away: 0, seen: false, sinking: 0 }; this.turn(0);
    this.list.push({ x: p.x, y: p.y, z: p.z, zone: ctx.zone, pose, score: p.score, at: this.tools.time, seen: false, how: null }); this.count++;
    return true;
  }
  // put there on purpose (field-finale.js), while the lamps blink: then it stays until it is sent away
  stage(ctx, p) { if (this.now) this.leave(ctx, 'hidden', false); this.dark = DARK; this.on('blink'); this.then = (now) => { this.stand(now, p, {}); this.now.fixed = true; }; }
  turnAway() { if (!this.now?.fixed) return; this.dark = DARK; this.on('blink'); this.then = () => { const q = this.now; if (q) { q.group.rotation.y += Math.PI; q.back = true; } }; }
  // the head: to one side always, further the longer one looks; down where it looks down on one
  turn(k) { const q = this.now; q.head.rotation.set(q.pose === 'rail' ? 0.45 : q.deep ? -0.16 : 0.08, 0, q.side * (0.192 + 0.105 * k)); }

  watch(dt, ctx, R) {
    const q = this.now, { player: p, camera, F } = ctx, T = this.tools, d = Math.hypot(q.x - p.x, q.z - p.z), off = T.off(camera, q.x, q.y + 1.6, q.z), clear = T.sees(F, p.x, p.y, p.z, q.x, q.y + 2.0, q.z) || T.sees(F, p.x, p.y, p.z, q.x, q.y + 1.3, q.z), framed = off < T.halfWide(camera);
    q.t += dt;
    if (q.fixed) { if (off < GAZE) q.held += dt; if (!q.back) { q.group.rotation.y = Math.atan2(p.x - q.x, p.z - q.z); this.turn(smooth((q.held - 0.8) / 0.45)); } return; }
    if (q.sinking) { q.sinking += dt; q.group.position.y = q.y - 1.1 * smooth(q.sinking / 0.9) * 0.9; if (q.sinking > 0.9) this.leave(ctx, 'sink', false); return; }
    if (clear && framed && !this.dark) { q.seen = true; this.list.at(-1).seen = true; }
    if (!q.seen) { if (q.t > WAIT || d > 42) this.leave(ctx, 'unseen', false); return; }
    q.hidden = clear ? 0 : q.hidden + dt; q.away = off > AWAY ? q.away + dt : 0;
    if (clear && off < GAZE) q.held += dt;
    this.turn(smooth((q.held - 0.8) / 0.45));
    if (q.eyes && q.held > 0.6) q.eyes.visible = false;
    if (this.dark > 0) return;
    // behind something, or behind one's back: gone. Sometimes, later on, it is at the next pillar already
    if (q.hidden >= 0.15 || q.away >= 0.35) { const closer = ctx.zone >= 2 && this.rng() < (q.hidden ? 0.35 : 0.25) && d > R.near + 7; this.leave(ctx, 'hidden'); if (closer) this.appear(ctx, R, [d - 7, d - 4], { blinks: 1 }); return; }
    if (q.deep && q.held > 1) { q.sinking = dt; this.on('sink'); return; }
    if (q.held >= R.stare || d < R.near) this.blink(ctx, d >= R.near && ctx.zone >= 3 && !q.blinks && this.nearer(ctx, 5));
  }
  // five metres nearer on the same line of sight, if it can stand there
  nearer({ player: p, F }, by) { const q = this.now, d = Math.hypot(q.x - p.x, q.z - p.z), k = (d - by) / d, x = Math.floor(p.x + (q.x - p.x) * k) + 0.5, z = Math.floor(p.z + (q.z - p.z) * k) + 0.5, s = this.tools.floor(F, x, z, q.y, 0.9); return s && !(s.wl > s.lo + 0.6) ? { x, y: s.lo, z, s, deep: false, r: d - by, score: 0 } : null; }
  blink(ctx, to) {
    this.dark = DARK; this.on('blink');
    this.then = (now) => { this.leave(now, 'blink', !to); if (to) { this.stand(now, to, { blinks: 1 }); this.now.seen = true; this.now.held = 0.4; } };
  }
  leave({ scene }, how, prints = true) {
    const q = this.now; scene.remove(q.group); q.eyes?.children.forEach((m) => m.geometry.dispose()); this.list.at(-1).how = how; this.now = null;
    if (how !== 'unseen') this.on('gone');
    if (!prints || q.deep || q.s.wl > q.s.lo) return;
    const a = q.group.rotation.y + Math.PI, fx = Math.sin(a), fz = Math.cos(a), pos = [], uv = [], idx = [];
    for (let n = 0; n < 3; n++) { const s = n % 2 ? 1 : -1, x = q.x + fx * (0.1 + n * 0.62) + fz * 0.11 * s, z = q.z + fz * (0.1 + n * 0.62) - fx * 0.11 * s; if (!this.tools.floor(this.tools.ctx.F, x, z, q.y, 0.05)) break; for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const c = (u - 0.5) * 0.15 * s, l = (v - 0.5) * 0.34; pos.push(x + fz * c + fx * l, q.y + 0.02, z - fx * c + fz * l); uv.push(u, v); } idx.push(n * 4, n * 4 + 1, n * 4 + 2, n * 4 + 1, n * 4 + 3, n * 4 + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const { mesh, drop } = this.tools.add(scene, g, { map: this.tools.textures.sole, color: 0x0b1113, opacity: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }); this.prints.push({ mesh, drop, t: 0 });
  }
  clear(scene) { if (this.now) this.leave({ scene }, 'over', false); for (const p of this.prints.splice(0)) p.drop(); this.then = null; this.dark = 0; }
}
