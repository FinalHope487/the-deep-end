// STAGE 4, showing
// Things that are wrong with the place, spaced by how far gone the player is (js/field-dread.js). They never touch geometry,
// collision or the player, and keep away from the places the caller says mark the way on (keep).
//
//   const a = new Anomalies(seed, dread, { light: (x, y, z) => 0..1, reach });
//   every frame, after dread.apply(view):  a.update(dt, { player, camera, scene, F, view, keep: [{ x, y, z }] })
// F is the world: F.column / F.look give a cell's air from low to high, F.blockedBy a column or the like in it.
//
// update() adds to view: dead spheres (lamps, row) and a lower flicker (brownout). The rest are meshes, one draw call each.
import * as THREE from 'three';

export const KINDS = ['lamps', 'brownout', 'figure', 'ripples', 'pale', 'footprints', 'row'];
const WEIGHT = { lamps: 3, brownout: 2, figure: 2, ripples: 2, pale: 2, footprints: 2, row: 1 };
export const NONE_UNDER = 0.2;
export const interval = (D) => (D < 0.4 ? 75 - ((D - NONE_UNDER) / 0.2) * 20 : Math.max(20, 55 - ((D - 0.4) / 0.5) * 35));   // mean s between events
const CLEAR = 3.2;          // nothing this close to what marks the way (m)
const MAX_DEAD = 4;
const EYE = 1.6;

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (v) => { const t = clamp(v); return t * t * (3 - 2 * t); };
// rises over `up`, holds for `hold`, falls over `down`
const envelope = (t, up, hold, down) => smooth(t / up) * smooth((up + hold + down - t) / down);
function random(seed) {   // mulberry32; inlined so this file imports nothing by a path only one of browser and node has
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// a white picture whose alpha is drawn by a function of (u, v) in 0..1, v up
function picture(w, h, alpha) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([255, 255, 255, Math.round(255 * clamp(alpha((x + 0.5) / w, (y + 0.5) / h)))], (y * w + x) * 4);
  const t = new THREE.DataTexture(data, w, h);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
// signed distances in pixels
const capsule = (x, y, ax, ay, bx, by, r) => { const dx = bx - ax, dy = by - ay, k = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)); return Math.hypot(x - ax - dx * k, y - ay - dy * k) - r; };
// head, trunk, two arms, two legs, on a 64 x 128 sheet with y from the top (the shape of js/textures.js's silhouette)
const figureShape = (u, v) => {
  const x = u * 64, y = (1 - v) * 128;
  const d = Math.min(capsule(x, y, 32, 15, 32, 19, 8.5), capsule(x, y, 32, 38, 32, 66, 11), capsule(x, y, 24, 36, 40, 36, 7),
    capsule(x, y, 20, 38, 18, 72, 3.2), capsule(x, y, 44, 38, 46, 72, 3.2), capsule(x, y, 27, 68, 26, 118, 4.4), capsule(x, y, 37, 68, 38, 118, 4.4));
  return 0.5 - d / 4;
};
// a bare wet sole: heel, ball and five toes
const soleShape = (u, v) => {
  const x = u * 32, y = v * 64;
  const d = Math.min(capsule(x, y, 16, 12, 15, 17, 7), capsule(x, y, 12, 18, 13, 34, 4), capsule(x, y, 14, 40, 18, 42, 8.5),
    ...[[8, 55, 3.6], [15, 57, 2.6], [20.5, 55.5, 2.3], [24.5, 53, 2.1], [27.5, 49.5, 1.9]].map(([cx, cy, r]) => Math.hypot(x - cx, y - cy) - r));
  return 0.5 - d / 2.5;
};

export class Anomalies {
  // opts: { light: (x, y, z) => 0..1, how lit a place is (default 0.5); reach: where the haze ends at view.far 1 (m) }
  constructor(seed, dread, { light = () => 0.5, reach = 60 } = {}) {
    this.dread = dread; this.light = light; this.reach = reach;
    this.rng = random(Math.imul((seed >>> 0) + 0x51f7, 0x9e3779b1));
    this.list = [];          // { time, kind, x, y, z, end (null while live), forced }
    this.live = [];          // { entry, t, step(dt, ctx) -> false when over, drop() }
    this.time = 0; this.acc = 0.5; this.need = 1; this.retry = 0; this.last = null;
    this.seen = []; this.seenIn = 0;
    this.queued = []; this.ctx = null;
    this.textures = { figure: picture(64, 128, figureShape), sole: picture(32, 64, soleShape) };
    this._v = new THREE.Vector3();
  }

  update(dt, ctx) {
    this.ctx = ctx;
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.25);
    this.time += dt;
    this.remember(dt, ctx);
    for (const kind of this.queued.splice(0)) this.start(kind, ctx, true);
    if (!ctx.rest) this.schedule(dt, ctx);   // (rest: a while without anything new)
    for (let i = this.live.length - 1; i >= 0; i--) {
      const e = this.live[i];
      e.t += dt;
      if (e.step(dt, ctx) === false) { e.drop?.(); e.entry.end = this.time; this.live.splice(i, 1); }
    }
  }

  schedule(dt, ctx) {
    const D = this.dread.D;
    if (D < NONE_UNDER) return;
    this.acc += dt / interval(D);
    if (this.acc < this.need || (this.retry -= dt) > 0) return;
    const pool = KINDS.filter((k) => k !== this.last && !this.live.some((e) => e.entry.kind === k));
    while (pool.length) {
      let t = this.rng() * pool.reduce((n, k) => n + WEIGHT[k], 0), i = 0;
      while (i < pool.length - 1 && (t -= WEIGHT[pool[i]]) >= 0) i++;
      if (this.start(pool[i], ctx, false)) return;
      pool.splice(i, 1);   // no room for it here: try another
    }
    this.retry = 3;
  }

  // start an event of this kind now (at the next update if there has been none yet). Returns its list entry, or null if
  // there is no place for it here
  force(kind) {
    if (!KINDS.includes(kind)) throw new Error(`unknown anomaly ${kind}`);
    if (!this.ctx) { this.queued.push(kind); return null; }
    return this.start(kind, this.ctx, true);
  }

  start(kind, ctx, forced) {
    const made = this[kind](ctx);
    if (!made) return null;
    const { x, y, z } = made.at, entry = { time: this.time, kind, x, y, z, end: null, forced, ...made.more };
    this.live.push({ entry, t: 0, step: made.step, drop: made.drop });
    this.list.push(entry);
    this.last = kind; this.acc = 0; this.need = 0.8 + this.rng() * 0.4;
    return entry;
  }

  clear() {
    for (const e of this.live) { e.drop?.(); e.entry.end = this.time; }
    this.live.length = 0; this.queued.length = 0; this.seen.length = 0;
    for (const t of Object.values(this.textures)) t.dispose();
  }

  // ---------- the world, as far as anomalies ask ----------
  // the floor to stand something on at (x, z) within `dh` of height h, or null
  floor(F, x, z, h, dh = 2.5) {
    let best = null;
    for (const s of F.column(Math.floor(x), Math.floor(z))) {
      if (s.k === 2 || s.hi - s.lo < 1.9 || Math.abs(s.lo - h) > dh || F.blockedBy(x, z, s.lo, 0)) continue;
      if (!best || Math.abs(s.lo - h) < Math.abs(best.lo - h)) best = s;
    }
    return best;
  }

  // whether nothing stands between two points
  sees(F, ax, ay, az, bx, by, bz) {
    const n = Math.ceil(Math.hypot(bx - ax, by - ay, bz - az) / 0.4);
    for (let i = 1; i <= n; i++) {
      const x = ax + ((bx - ax) * i) / n, y = ay + ((by - ay) * i) / n, z = az + ((bz - az) * i) / n;
      if (!F.look(Math.floor(x), Math.floor(z)).some((s) => s.lo <= y + 0.01 && y <= s.hi) || F.blockedBy(x, z, y - 1, 0)) return false;
    }
    return true;
  }

  // whether (x, z) at floor height y is at least `gap` from everything that marks the way
  awayFromWay({ keep = [] }, x, y, z, gap = CLEAR) {
    return keep.every((k) => Math.abs(k.y - y) > 4 || Math.hypot(x - k.x, z - k.z) >= gap);
  }

  // angle between where the camera looks and a point
  off(camera, x, y, z) {
    const d = camera.getWorldDirection(this._v), p = camera.position, X = x - p.x, Y = y - p.y, Z = z - p.z;
    return Math.acos(clamp((d.x * X + d.y * Y + d.z * Z) / (Math.hypot(X, Y, Z) || 1), -1, 1));
  }
  halfWide(camera) { return Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect); }
  // whether a point of size `r` can be on screen now
  inView({ camera, F }, x, y, z, r = 0.5) {
    const v = Math.tan((camera.fov * Math.PI) / 360), p = camera.position, d = Math.hypot(x - p.x, y - p.y, z - p.z);
    if (this.off(camera, x, y, z) > Math.atan(v * Math.hypot(1, camera.aspect)) + Math.atan(r / (d || 1)) + 0.1) return false;
    return d < 2 || this.sees(F, p.x, p.y, p.z, x, y, z);
  }

  // a floor at distance d0..d1 and angle a0..a1 (to either side of the look), passing `ok`
  spot({ player, F }, d0, d1, a0, a1, ok, tries = 40, dh = 2.5) {
    for (let i = 0; i < tries; i++) {
      const a = player.yaw + (this.rng() < 0.5 ? -1 : 1) * (a0 + this.rng() * (a1 - a0)), d = d0 + this.rng() * (d1 - d0);
      const x = Math.floor(player.x - Math.sin(a) * d) + 0.5, z = Math.floor(player.z - Math.cos(a) * d) + 0.5;
      const s = this.floor(F, x, z, player.floorH, dh);
      if (s && ok(s, x, z, d)) return { x, y: s.lo, z, s, d };
    }
    return null;
  }

  // floors the player has had in front of them lately: where something can later be that was not
  remember(dt, { player, F }) {
    if ((this.seenIn -= dt) > 0) return;
    this.seenIn = 1;
    for (const a of [-0.3, 0, 0.3]) for (const d of [5, 9, 13]) {
      const x = Math.floor(player.x - Math.sin(player.yaw + a) * d) + 0.5, z = Math.floor(player.z - Math.cos(player.yaw + a) * d) + 0.5;
      const s = this.floor(F, x, z, player.floorH);
      if (s && this.sees(F, player.x, player.y, player.z, x, s.lo + 0.4, z)) this.seen.push({ x, z, h: s.lo, t: this.time });
    }
    if (this.seen.length > 90) this.seen.splice(0, this.seen.length - 90);
  }

  // how lit a place is now, lamps that are out and the brown-out included
  lit(view, x, y, z) {
    let k = this.light(x, y, z) * view.flicker;
    for (const d of view.dead ?? []) k *= 1 - d.k * smooth((d.r - Math.hypot(x - d.x, y - d.y, z - d.z)) / (d.r * 0.3));
    return k;
  }
  // how much of something at this distance the haze leaves
  clearness(view, d) { return 1 - smooth((d - 18 * view.near) / (this.reach * view.far - 18 * view.near)); }

  add(scene, geometry, parameters) {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, opacity: 0, ...parameters }));
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { mesh, drop: () => { scene.remove(mesh); geometry.dispose(); mesh.material.dispose(); } };
  }

  // ---------- the events: each returns null, or { at, step(dt, ctx), drop?, more? } ----------
  // a place ahead where a sphere of dead light keeps clear of the way's openings
  dark(ctx, d0, d1, radii) {
    for (const r of radii) {
      const p = this.spot(ctx, d0, d1, 0, 0.6, (s, x, z) => this.awayFromWay(ctx, x, s.lo, z, r + 1), 24, 5);
      if (p) return { x: p.x, y: p.y + 2.5, z: p.z, r, s: p.s };
    }
    return null;
  }

  lamps(ctx) {
    if ((ctx.view.dead?.length ?? 0) >= MAX_DEAD) return null;
    const p = this.dark(ctx, 14, 28, [6 + this.rng() * 4, 6]);
    if (!p) return null;
    const born = this.time, hold = 8 + this.rng() * 12, { x, y, z, r } = p;
    return { at: p, more: { r }, step: (dt, { view }) => {
      const t = this.time - born;
      if (view.dead.length < MAX_DEAD) view.dead.push({ x, y, z, r, k: 0.92 * envelope(t, 2.5, hold, 6) });
      return t < 2.5 + hold + 6;
    } };
  }

  // lamps going out one after another, away from the player
  row(ctx) {
    const { player, F } = ctx;
    for (let tries = 0; tries < 6; tries++) {
      const a = player.yaw + (this.rng() - 0.5) * 1.2, r = 4.5, at = [];
      for (let n = 0; n < 3; n++) {
        const d = 14 + n * 8, x = player.x - Math.sin(a) * d, z = player.z - Math.cos(a) * d, s = this.floor(F, x, z, player.floorH, 5);
        if (!s || !this.awayFromWay(ctx, x, s.lo, z, r + 1)) break;
        at.push({ x, y: s.lo + 2.5, z, r });
      }
      if (at.length < 3) continue;
      const born = this.time, hold = 5 + this.rng() * 5;
      return { at: at[0], more: { r, spheres: at }, step: (dt, { view }) => {
        const t = this.time - born;
        at.forEach((p, n) => { if (view.dead.length < MAX_DEAD) view.dead.push({ ...p, k: 0.9 * envelope(t - n * 1.5, 1.4, hold, 3) }); });
        return t < 3 + 1.4 + hold + 3;
      } };
    }
    return null;
  }

  brownout({ player }) {
    const born = this.time, depth = 0.4 + this.rng() * 0.25, hold = 0.5 + this.rng() * 2;
    return { at: { x: player.x, y: player.floorH, z: player.z }, step: (dt, { view }) => {
      const t = this.time - born;
      view.flicker *= 1 - depth * envelope(t, 1.2, hold, 3);
      return t < 1.2 + hold + 3;
    } };
  }

  // a dark figure standing far off: on this floor, or on the rim across a well
  figure(ctx) {
    const { player, F, camera, scene, view } = ctx;
    const reach = this.reach * (view.far ?? 1), far = clamp(0.95 * reach, 22, 32), half = this.halfWide(camera);
    const ok = (s, x, z, d) => d >= 18 && this.awayFromWay(ctx, x, s.lo, z) && this.sees(F, player.x, player.y, player.z, x, s.lo + 1.5, z) && this.sees(F, player.x, player.y, player.z, x, s.lo + 0.9, z);
    const p = this.spot(ctx, 18.5, far, 0.3 * half, 0.95 * half, ok, 60) ?? this.spot(ctx, 18.5, far, 0, 1.3, ok, 60);
    if (!p) return null;
    const { mesh, drop } = this.add(scene, new THREE.PlaneGeometry(0.92, 1.85), { map: this.textures.figure, color: 0x05080a });
    mesh.position.set(p.x, p.y + 0.92, p.z);
    let fade = 0, going = 0, stare = 0, life = 0;
    return { at: p, drop, step: (dt, now) => {
      const d = Math.hypot(p.x - now.player.x, p.z - now.player.z);
      life += dt;
      if (this.off(now.camera, p.x, p.y + 1.2, p.z) < 0.17 && this.sees(now.F, now.player.x, now.player.y, now.player.z, p.x, p.y + 1.2, p.z)) stare += dt;
      if (!going) going = d < 8 ? 2.5 : stare >= 3 ? 1 : life > 25 ? 0.6 : 0;   // the rate it fades at
      fade = clamp(fade + dt * (going ? -going : 0.6));
      mesh.material.opacity = 0.92 * smooth(fade) * (0.3 + 0.7 * this.clearness(now.view, d));
      mesh.rotation.y = Math.atan2(now.player.x - p.x, now.player.z - p.z);
      return !(going && fade <= 0);
    } };
  }

  // rings spreading on water with nobody there
  ripples(ctx) {
    const { F, player, scene } = ctx;
    const p = this.spot(ctx, 5, 15, 0, 0.8, (s, x, z) => s.wl === s.wl && s.wl > s.lo && this.awayFromWay(ctx, x, s.lo, z) && this.sees(F, player.x, player.y, player.z, x, s.wl + 0.05, z), 80, 3.5);
    if (!p) return null;
    const RINGS = 3, N = 40, wl = p.s.wl, wet = new Map();
    const water = (x, z) => {
      const X = Math.floor(x), Z = Math.floor(z), key = `${X},${Z}`;
      let v = wet.get(key);
      if (v === undefined) { v = F.column(X, Z).some((s) => Math.abs(s.wl - wl) < 0.02 && !F.blockedBy(X + 0.5, Z + 0.5, s.lo, 0)); wet.set(key, v); }
      return v;
    };
    const g = new THREE.BufferGeometry(), pos = new Float32Array(RINGS * (N + 1) * 6), col = new Float32Array(RINGS * (N + 1) * 8), idx = [];
    for (let k = 0; k < RINGS; k++) for (let i = 0; i < N; i++) { const a = (k * (N + 1) + i) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 4));
    g.setIndex(idx);
    const { mesh, drop } = this.add(scene, g, { vertexColors: true, opacity: 1 });
    const born = this.time;
    return { at: { x: p.x, y: wl, z: p.z }, drop, step: (dt, { view }) => {
      const t = this.time - born, k0 = clamp(0.35 + this.lit(view, p.x, wl, p.z)), seen = this.clearness(view, p.d);
      for (let k = 0; k < RINGS; k++) {
        const u = clamp((t - k * 1.1) / 5.5), r = 0.1 + u * 2.2, alpha = envelope(u * 5.5, 0.8, 1, 3.7) * 0.6 * seen;
        for (let i = 0; i <= N; i++) {
          const a = (i / N) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), v = k * (N + 1) + i;
          const show = water(p.x + c * (r + 0.1), p.z + s * (r + 0.1)) && water(p.x + c * r, p.z + s * r) ? alpha : 0;
          pos.set([p.x + c * r, wl + 0.012, p.z + s * r, p.x + c * (r + 0.07), wl + 0.012, p.z + s * (r + 0.07)], v * 6);
          col.set([k0, k0, k0, show, k0, k0, k0, show], v * 8);
        }
      }
      g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true;
      return t < (RINGS - 1) * 1.1 + 5.5;
    } };
  }

  // something small and pale where nothing was when last looked at: made out of view, removed out of view
  pale(ctx) {
    const { F, player, scene } = ctx;
    const good = (x, z, s) => { const y = (s.wl === s.wl && s.wl > s.lo ? s.wl : s.lo) + 0.22, d = Math.hypot(x - player.x, z - player.z); return d > 4 && d < 18 && this.awayFromWay(ctx, x, s.lo, z) && !this.inView(ctx, x, y, z) && this.sees(F, player.x, player.y, player.z, x, y, z) ? { x, y, z, s } : null; };
    let p = null;
    const old = this.seen.filter((q) => this.time - q.t > 2 && this.time - q.t < 60);
    for (let i = 0; i < 30 && !p && old.length; i++) {
      const q = old[Math.floor(this.rng() * old.length)], s = this.floor(F, q.x, q.z, q.h, 0.3);
      if (s) p = good(q.x, q.z, s);
    }
    if (!p) { const q = this.spot(ctx, 5, 14, 1.2, Math.PI, (s, x, z) => good(x, z, s) !== null, 60); if (q) p = good(q.x, q.z, q.s); }
    if (!p) return null;
    const afloat = p.s.wl === p.s.wl && p.s.wl > p.s.lo, geometry = new THREE.SphereGeometry(0.17, 12, 8);
    geometry.scale(1, afloat ? 0.8 : 1.45, 1);
    const { mesh, drop } = this.add(scene, geometry, { opacity: 1, side: THREE.FrontSide, depthWrite: true });
    const base = afloat ? p.s.wl + 0.05 : p.s.lo + 0.24, born = this.time, stay = 30 + this.rng() * 30, at = { x: p.x, y: base, z: p.z };
    mesh.position.set(p.x, base, p.z);
    return { at, drop, step: (dt, now) => {
      const t = this.time - born, d = Math.hypot(p.x - now.player.x, p.z - now.player.z), k = clamp(0.2 + 0.9 * this.lit(now.view, p.x, base, p.z));
      if (afloat) mesh.position.y = base + 0.025 * Math.sin(t * 1.4);
      mesh.material.color.setRGB(0.84 * k, 0.83 * k, 0.76 * k);
      mesh.material.opacity = this.clearness(now.view, d);
      return !((t > stay || d > 40) && !this.inView(now, p.x, mesh.position.y, p.z, 0.3));
    } };
  }

  // another walker's wet footprints on a dry floor: a few metres, then no more
  footprints(ctx) {
    const { F, player, scene } = ctx;
    const dry = (x, z, h) => { const s = this.floor(F, x, z, h, 0.05); return s && s.k === 0 && !(s.wl === s.wl) && this.awayFromWay(ctx, x, s.lo, z) ? s : null; };
    let steps = null;
    for (let tries = 0; tries < 30 && !steps; tries++) {
      const p = this.spot(ctx, 4, 11, 0, 0.8, (s, x, z) => Boolean(dry(x, z, s.lo)) && this.sees(F, player.x, player.y, player.z, x, s.lo + 0.1, z), 20, 2);
      if (!p) return null;
      let a = this.rng() * Math.PI * 2, x = p.x, z = p.z;
      const turn = (this.rng() - 0.5) * 0.12, want = 7 + Math.floor(this.rng() * 7), out = [];
      for (let n = 0; n < want; n++, a += turn) {
        const side = n % 2 ? 1 : -1, fx = Math.sin(a), fz = Math.cos(a), X = x + fz * 0.11 * side, Z = z - fx * 0.11 * side;
        // all of the sole on the floor
        if (![-0.13, 0.13].every((k) => dry(X + fx * k, Z + fz * k, p.y))) break;
        out.push({ x: X, z: Z, fx, fz, side });
        x += fx * 0.55; z += fz * 0.55;
      }
      if (out.length >= 6) steps = { out, y: p.y, d: p.d };
    }
    if (!steps) return null;
    const { out, y } = steps, pos = [], uv = [], col = new Float32Array(out.length * 16), idx = [];
    out.forEach((s, n) => {
      // the sole's long axis runs along the way walked; the other foot is its mirror
      for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const across = (u - 0.5) * 0.14 * s.side, along = (v - 0.5) * 0.28;
        pos.push(s.x + s.fz * across + s.fx * along, y + 0.02, s.z - s.fx * across + s.fz * along);
        uv.push(u, v);
      }
      idx.push(n * 4, n * 4 + 1, n * 4 + 2, n * 4 + 1, n * 4 + 3, n * 4 + 2);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 4));
    g.setIndex(idx);
    const { mesh, drop } = this.add(scene, g, { map: this.textures.sole, vertexColors: true, opacity: 1 });
    mesh.material.polygonOffset = true; mesh.material.polygonOffsetFactor = -2; mesh.material.polygonOffsetUnits = -8;
    const born = this.time, walk = out.length * 0.6;
    return { at: { x: out[0].x, y, z: out[0].z }, drop, more: { steps: out.map((s) => ({ x: s.x, z: s.z })) }, step: (dt, { view }) => {
      const t = this.time - born, l = clamp(this.lit(view, out[0].x, y, out[0].z)), seen = this.clearness(view, steps.d);
      out.forEach((s, n) => {
        const alpha = 0.55 * smooth((t - n * 0.6) / 0.3) * smooth((walk + 34 - t) / 8) * seen;
        for (let v = 0; v < 4; v++) col.set([0.03 * l, 0.06 * l, 0.07 * l, alpha], (n * 4 + v) * 4);
      });
      g.attributes.color.needsUpdate = true;
      return t < walk + 34;
    } };
  }
}
