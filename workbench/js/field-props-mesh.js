// STAGE 4, showing
// The things that stand about the pools: benches, loungers, plants and the like. Few, plain and old; lit and hazed as the tiles
// are, nothing of them shines by itself. One draw call for each kind (the shape and its variants are one geometry: a variant not
// wanted is shrunk to nothing by the vertex shader), and one more for the soft dark under all of them.
//   const G = propsMesh(list, uniforms, LIGHT, ox, oz);  scene.add(G.group);  as one walks: G.update(x, z);  G.dispose();
//   list: { kind, x, y, z, yaw, size, old, pick }: x z the middle of the foot, y the floor (clock: its middle), in the area;
//   yaw 0: the back is to -z, the front to +z
import * as THREE from 'three';

const FAR = 70, AGAIN = 8;   // metres: not drawn beyond; laid out anew when one has moved this far
// materials, as the fragment shader tells them apart
const TILE = 1, SLAT = 2, PLASTIC = 3, STEEL = 4, PAINT = 5, INSIDE = 6, LEAF = 7, SOIL = 8, POT = 9, DARK = 10, DIAL = 11, ENAMEL = 12, DRAIN = 13, TREAD = 14, FRAME = 15, CHAIR = 16, STRAP = 17;

const v = (x, y, z) => new THREE.Vector3(x, y, z);

// pieces gathered into one geometry: each vertex knows its material and in which variants it is there
function shape() {
  const pos = [], nor = [], part = [], show = [];
  const add = (g0, mat, lo = 0, hi = 9) => {
    const g = g0.index ? g0.toNonIndexed() : g0;
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
    for (let i = 0; i < g.attributes.position.count; i++) { part.push(mat); show.push(lo, hi); }
    g0.dispose(); if (g !== g0) g.dispose();
  };
  const box = (mat, w, h, d, x, y, z, lo, hi) => add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), mat, lo, hi);
  // a box with its edges taken off, so that they catch the light
  const slab = (w, h, d, r = 0.008) => {
    const s = new THREE.Shape(), a = w / 2 - r, b = d / 2 - r;
    s.moveTo(-a, -b); s.lineTo(a, -b); s.lineTo(a, b); s.lineTo(-a, b); s.closePath();
    return new THREE.ExtrudeGeometry(s, { depth: h - 2 * r, bevelThickness: r, bevelSize: r, bevelSegments: 1, curveSegments: 1 }).translate(0, 0, r - h / 2).rotateX(-Math.PI / 2);
  };
  // a pipe along points, its corners rounded
  const pipe = (mat, points, r, bend = 0.06, sides = 8, lo, hi) => {
    const path = new THREE.CurvePath(), P = points.map((p) => v(...p));
    let from = P[0];
    for (let i = 1; i < P.length - 1; i++) {
      const a = P[i].clone().sub(P[i - 1]), b = P[i + 1].clone().sub(P[i]), k = Math.min(bend, a.length() / 2, b.length() / 2);
      const p = P[i].clone().addScaledVector(a.normalize(), -k), q = P[i].clone().addScaledVector(b.normalize(), k);
      path.add(new THREE.LineCurve3(from, p)); path.add(new THREE.QuadraticBezierCurve3(p, P[i], q));
      from = q;
    }
    path.add(new THREE.LineCurve3(from, P[P.length - 1]));
    // (a straight run needs no more than its two ends, a bend a few)
    let n = 0;
    for (const c of path.curves) {
      const m = c.isLineCurve3 ? 1 : 4;
      if (c.getLength() > 1e-4) { add(new THREE.TubeGeometry(c, m, r, sides, false), mat, lo, hi); n++; }
    }
    return n;
  };
  // the soft dark where a thing meets the floor (or, stood up, the wall): noted here, all drawn together as flat patches
  const patches = [];
  const patch = (w, h, x, y, z, dark, flat) => patches.push({ w: w * 1.15, h: h * 1.15, x, y, z, dark, flat });
  const shade = (w, d, x, z, dark = 0.55, y = 0.004) => patch(w, d, x, y, z, dark, true);
  const wallShade = (w, h, x, y, z, dark = 0.4) => patch(w, h, x, y, z, dark, false);
  const done = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1)); g.setAttribute('aShow', new THREE.Float32BufferAttribute(show, 2));
    g.userData.patches = patches;
    return g;
  };
  return { add, box, slab, pipe, shade, wallShade, done };
}

const BUILD = {
  // two tiled piers and four slats across them
  bench(S) {
    S.shade(2.1, 0.66, 0, 0, 0.32);
    for (const x of [-0.66, 0.66]) { S.shade(0.42, 0.56, x, 0, 0.5, 0.006); S.add(S.slab(0.24, 0.39, 0.36, 0.01).translate(x, 0.195, 0), TILE); }
    for (let k = 0; k < 4; k++) S.add(S.slab(1.8, 0.042, 0.09, 0.012).translate(0, 0.427, -0.159 + 0.106 * k), SLAT);
    for (const x of [-0.66, 0.66]) S.box(DARK, 0.05, 0.016, 0.38, x, 0.398, 0);
  },
  // a white frame of slats, the head to -z; the back stands, or lies flat
  lounger(S) {
    S.shade(0.85, 2.05, 0, 0, 0.38);
    for (const x of [-0.29, 0.29]) {
      S.add(S.slab(0.055, 0.09, 1.86, 0.015).translate(x, 0.3, 0), PLASTIC);
      for (const z of [-0.62, 0.74]) { S.shade(0.16, 0.18, x, z, 0.5, 0.006); S.add(S.slab(0.055, 0.26, 0.09, 0.012).translate(x, 0.13, z), PLASTIC); }
    }
    for (let k = 0; k < 9; k++) S.add(S.slab(0.56, 0.028, 0.105, 0.008).translate(0, 0.34, -0.22 + 0.135 * k), STRAP);
    for (let k = 0; k < 5; k++) S.add(S.slab(0.56, 0.028, 0.105, 0.008).translate(0, 0.34, -0.83 + 0.135 * k), STRAP, 1, 1);
    const lean = 0.81;   // radians from flat
    for (let k = 0; k < 5; k++) {
      const s = 0.06 + 0.135 * k;
      S.add(S.slab(0.52, 0.028, 0.105, 0.008).rotateX(lean).translate(0, 0.345 + s * Math.sin(lean), -0.3 - s * Math.cos(lean)), STRAP, 0, 0);
    }
    for (const x of [-0.27, 0.27]) {
      S.pipe(PLASTIC, [[x, 0.33, -0.29], [x, 0.345 + 0.68 * Math.sin(lean), -0.3 - 0.68 * Math.cos(lean)]], 0.02, 0.02, 6, 0, 0);
      S.pipe(PLASTIC, [[x, 0.3, -0.76], [x, 0.66, -0.58]], 0.014, 0.02, 5, 0, 0);
    }
  },
  // a white or grey tub and broad leaves on long stalks
  plant(S) {
    S.shade(0.8, 0.8, 0, 0, 0.6);
    const tub = [[0.001, 0.005], [0.19, 0.005], [0.2, 0.03], [0.265, 0.46], [0.272, 0.5], [0.245, 0.5], [0.24, 0.45], [0.001, 0.44]].map(([r, y]) => new THREE.Vector2(r, y));
    S.add(new THREE.LatheGeometry(tub.slice(0, 7), 24), POT);
    S.add(new THREE.CircleGeometry(0.243, 24).rotateX(-Math.PI / 2).translate(0, 0.452, 0), SOIL);
    let s = 7;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 26; i++) {
      // (round the tub by the golden angle: young upright leaves in the middle, old ones arching out)
      const out = Math.sqrt((i + 0.5) / 26), a = i * 2.39996 + rnd() * 0.3, high = 1.3 - 0.52 * out + (rnd() - 0.5) * 0.14, far = 0.04 + 0.16 * out;
      const tip = v(Math.cos(a) * far, high, Math.sin(a) * far), mid = v(Math.cos(a) * far * 0.35, 0.45 + (high - 0.45) * 0.72, Math.sin(a) * far * 0.35);
      const stalk = new THREE.QuadraticBezierCurve3(v(Math.cos(a) * 0.05, 0.44, Math.sin(a) * 0.05), mid, tip);
      S.add(new THREE.TubeGeometry(stalk, 4, 0.007, 3, false), LEAF);
      S.add(leaf(0.22 + 0.09 * rnd(), 0.18 + 0.055 * rnd(), 0.15 + 1.0 * out).rotateY(Math.PI / 2 - a).translate(tip.x, tip.y - 0.02, tip.z), LEAF);
    }
  },
  // a ball of dull white, a metre across
  ball(S) {
    S.shade(1.0, 1.0, 0, 0, 0.62);
    S.add(new THREE.SphereGeometry(0.5, 32, 20).translate(0, 0.5, 0), PLASTIC);
  },
  // on the wall: a white face, black marks and two hands, stopped
  clock(S) {
    S.wallShade(0.74, 0.74, 0, -0.025, -0.038, 0.42);
    S.add(new THREE.CylinderGeometry(0.299, 0.3, 0.06, 40, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.01), FRAME);
    S.add(new THREE.RingGeometry(0.245, 0.299, 40).translate(0, 0, 0.02), FRAME);
    S.add(new THREE.CircleGeometry(0.25, 40).translate(0, 0, 0.014), DIAL);
  },
  // a steel pipe up the wall, a flat head, a round button and a drain underfoot
  shower(S) {
    const wall = -0.225, at = wall + 0.055;
    S.wallShade(0.3, 2.0, 0.025, 1.17, wall + 0.006, 0.28);
    S.shade(0.62, 0.45, 0, 0, 0.22);
    S.add(new THREE.CircleGeometry(0.1, 24).rotateX(-Math.PI / 2).translate(0, 0.008, 0.06), DRAIN);
    S.pipe(STEEL, [[0, 0.16, at], [0, 2.14, at], [0, 2.14, 0.075], [0, 2.07, 0.095]], 0.031, 0.09, 10);
    S.add(new THREE.CylinderGeometry(0.045, 0.125, 0.05, 24).translate(0, 2.045, 0.095), STEEL);
    S.add(new THREE.CircleGeometry(0.113, 24).rotateX(Math.PI / 2).translate(0, 2.019, 0.095), DARK);
    for (const y of [0.17, 1.1, 1.9]) S.add(new THREE.CylinderGeometry(0.045, 0.045, 0.018, 16).rotateX(Math.PI / 2).translate(0, y, wall + 0.009), STEEL), S.box(STEEL, 0.026, 0.026, 0.05, 0, y, wall + 0.035);
    S.add(S.slab(0.2, 0.34, 0.03, 0.01).translate(0, 1.1, wall + 0.05), STEEL);
    S.add(new THREE.CylinderGeometry(0.075, 0.08, 0.05, 24).rotateX(Math.PI / 2).translate(0, 1.1, at + 0.025), STEEL);
    S.add(new THREE.CylinderGeometry(0.03, 0.034, 0.035, 16).rotateX(Math.PI / 2).translate(0, 1.1, at + 0.065), STEEL);
  },
  // a tall steel locker on feet, vents and a small lock; now and then the door stands ajar on the dark inside
  locker(S) {
    const back = -0.25, front = 0.03, mid = (back + front) / 2, deep = front - back;
    S.shade(0.6, 0.48, 0, mid, 0.55);
    for (const x of [-0.17, 0.17]) for (const z of [back + 0.035, front - 0.035]) S.box(DARK, 0.035, 0.08, 0.035, x, 0.04, z);
    S.box(PAINT, 0.4, 1.82, 0.012, 0, 0.99, back + 0.006);
    for (const x of [-0.194, 0.194]) S.box(PAINT, 0.012, 1.82, deep, x, 0.99, mid);
    for (const y of [0.086, 1.894]) S.box(PAINT, 0.376, 0.012, deep, 0, y, mid);
    // inside: what one sees past an open door
    S.add(new THREE.PlaneGeometry(0.376, 1.8).translate(0, 0.99, back + 0.014), INSIDE, 1, 1);
    for (const x of [-1, 1]) S.add(new THREE.PlaneGeometry(deep - 0.02, 1.8).rotateY(-x * Math.PI / 2).translate(x * 0.187, 0.99, mid), INSIDE, 1, 1);
    S.box(INSIDE, 0.376, 0.012, deep - 0.03, 0, 1.55, mid, 1, 1);
    // the shadow line round a shut door
    S.add(new THREE.PlaneGeometry(0.376, 1.8).translate(0, 0.99, front + 0.001), INSIDE, 0, 0);
    for (const open of [0, 1]) {
      // the door and what is on it, hinged at its left edge
      const put = (g, mat) => S.add(g.translate(0.19, 0, 0).rotateY(open ? -0.59 : 0).translate(-0.19, 0, front + 0.008), mat, open, open);
      put(S.slab(0.356, 1.774, 0.016, 0.005).translate(0, 0.99, 0), PAINT);
      for (const y of [1.66, 0.34]) for (let k = 0; k < 5; k++) put(new THREE.BoxGeometry(0.2, 0.012, 0.004).translate(0, y + k * 0.032 - 0.064, 0.0095), DARK);
      put(new THREE.CylinderGeometry(0.022, 0.022, 0.014, 14).rotateX(Math.PI / 2).translate(0.13, 1.05, 0.014), STEEL);
      put(new THREE.BoxGeometry(0.006, 0.02, 0.004).translate(0.13, 1.05, 0.023), DARK);
      put(new THREE.BoxGeometry(0.07, 0.04, 0.004).translate(0, 1.5, 0.0095), STEEL);
    }
  },
  // a high chair of white tube with steps up its front
  guard(S) {
    S.shade(1.1, 1.3, 0, 0, 0.35);
    const foot = (x, z) => S.shade(0.17, 0.17, x, z, 0.55, 0.006);
    for (const x of [-1, 1]) {
      foot(x * 0.41, 0.5); foot(x * 0.41, -0.5);
      S.pipe(ENAMEL, [[x * 0.41, 0.008, 0.5], [x * 0.26, 1.5, 0.14], [x * 0.26, 1.86, 0.14]], 0.022);
      S.pipe(ENAMEL, [[x * 0.41, 0.008, -0.5], [x * 0.26, 1.5, -0.22], [x * 0.26, 2.0, -0.28]], 0.022);
      S.pipe(ENAMEL, [[x * 0.26, 1.86, 0.14], [x * 0.26, 1.84, -0.25]], 0.02);
      S.pipe(ENAMEL, [[x * 0.357, 0.54, 0.37], [x * 0.357, 0.54, -0.4]], 0.014);
    }
    for (let k = 1; k <= 4; k++) { const y = 0.3 * k, t = y / 1.5; S.add(S.slab((0.41 - 0.15 * t) * 2, 0.028, 0.09, 0.008).translate(0, y, 0.5 - 0.36 * t), ENAMEL); }
    S.pipe(ENAMEL, [[-0.357, 0.54, -0.4], [0.357, 0.54, -0.4]], 0.014);
    S.add(S.slab(0.52, 0.05, 0.44, 0.015).translate(0, 1.55, -0.04), PLASTIC);
    S.add(S.slab(0.46, 0.45, 0.045, 0.015).rotateX(-0.12).translate(0, 2.04, -0.28), PLASTIC);
  },
  // a starting block: the top falls a little toward the water (+z)
  block(S) {
    S.shade(0.82, 0.98, 0, 0, 0.55);
    const s = new THREE.Shape();   // the pedestal seen from the side, (z, y)
    s.moveTo(-0.26, 0); s.lineTo(0.17, 0); s.lineTo(0.09, 0.5); s.lineTo(0.16, 0.59); s.lineTo(-0.2, 0.63); s.lineTo(-0.18, 0.5); s.closePath();
    S.add(new THREE.ExtrudeGeometry(s, { depth: 0.36, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 1 }).rotateY(-Math.PI / 2).translate(0.18, 0.012, 0), ENAMEL);
    const tip = 0.13;
    S.add(S.slab(0.55, 0.06, 0.66, 0.015).rotateX(tip).translate(0, 0.646, 0), ENAMEL);
    S.add(new THREE.PlaneGeometry(0.45, 0.54).rotateX(-Math.PI / 2 + tip).translate(0, 0.678, 0.004), TREAD);
    S.pipe(STEEL, [[-0.2, 0.5, 0.11], [-0.2, 0.48, 0.3], [0.2, 0.48, 0.3], [0.2, 0.5, 0.11]], 0.016, 0.05, 8);
  },
  // the plastic chair of everywhere; some stand stacked
  chair(S) {
    S.shade(0.76, 0.76, 0, 0, 0.45);
    for (let n = 0; n < 5; n++) {
      const up = n * 0.09, at = (g) => S.add(g.translate(0, up, 0), CHAIR, n + 1, 9);
      for (const x of [-1, 1]) {
        for (const z of [-1, 1]) {
          // (a leg splayed: its foot further out than its top)
          const g = new THREE.BoxGeometry(0.04, 0.43, 0.035), p = g.attributes.position;
          for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setXYZ(i, p.getX(i) + x * 0.04, p.getY(i), p.getZ(i) + z * 0.035);
          at(g.translate(x * 0.215, 0.215, z * 0.21));
        }
        at(new THREE.BoxGeometry(0.05, 0.03, 0.4).translate(x * 0.255, 0.62, -0.005));
        at(new THREE.BoxGeometry(0.035, 0.2, 0.03).translate(x * 0.255, 0.53, 0.175));
        at(new THREE.BoxGeometry(0.045, 0.39, 0.03).rotateX(-0.15).translate(x * 0.2, 0.624, -0.228));
      }
      at(S.slab(0.48, 0.032, 0.47, 0.01).translate(0, 0.44, 0.005));
      at(new THREE.BoxGeometry(0.44, 0.075, 0.025).rotateX(-0.15).translate(0, 0.769, -0.249));
      for (const x of [-0.09, 0, 0.09]) at(new THREE.BoxGeometry(0.05, 0.28, 0.018).rotateX(-0.15).translate(x, 0.6, -0.224));
    }
  },
};

// a broad leaf from the origin along +z: folded at the midrib, drooping by `droop`, pointed at the end
function leaf(long, wide, droop) {
  const N = 9, pos = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, w = (wide / 2) * Math.sin(Math.PI * Math.min(0.97, t * 0.86 + 0.1)) ** 0.8 * (1 - t ** 4);
    const y = 0.07 * Math.sin(t * 1.6) - droop * long * 0.55 * t * t, z = long * t * (1 - 0.18 * droop * t);
    pos.push(-w, y + w * 0.3, z, 0, y, z, w, y + w * 0.3, z);
    if (i < N) { const a = i * 3; for (const k of [0, 1]) idx.push(a + k, a + k + 3, a + k + 1, a + k + 1, a + k + 3, a + k + 4); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// which of a kind's shapes this one is
const variant = (kind, pick) => (kind === 'lounger' ? +(pick > 0.7) : kind === 'locker' ? +(pick > 0.9) : kind === 'chair' ? (pick > 0.85 ? Math.min(5, 3 + Math.floor((pick - 0.85) / 0.05)) : 1) : 0);

const VERT = `
  attribute float aPart; attribute vec2 aShow; attribute vec3 aInst;   // inst: old, variant, pick
  varying vec3 vWorld, vNormal, vOwn, vRaw; varying float vPart; varying vec3 vInst;
  void main() {
    vec4 w = instanceMatrix * vec4(position, 1.0);
    vWorld = w.xyz; vNormal = normalize(mat3(instanceMatrix) * normal); vOwn = position; vRaw = normal; vPart = aPart; vInst = aInst;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (w.xyz - cameraPosition), 1.0);
    if (aInst.y < aShow.x - 0.5 || aInst.y > aShow.y + 0.5) gl_Position = vec4(0.0);
  }`;
const FRAG = (light) => `${light}
  varying vec3 vWorld, vNormal, vOwn, vRaw; varying float vPart; varying vec3 vInst;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.5453); }
  float grain(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
  float mark(float d, float w) { float e = fwidth(d) + 1e-5; return 1.0 - smoothstep(w - e, w + e, d); }
  // a hand of the clock: from the middle, at this turn (0 up, clockwise)
  float hand(vec2 p, float turn, float reach, float wide) { vec2 u = vec2(sin(turn * 6.2832), cos(turn * 6.2832)); float t = clamp(dot(p, u), -0.03, reach); return mark(length(p - u * t), wide); }
  void main() {
    int part = int(vPart + 0.5);
    vec3 ray = vWorld - cameraPosition; float dist = length(ray);
    float old = vInst.x, pick = vInst.z;
    vec3 n = normalize(vNormal);
    if (!gl_FrontFacing) n = -n;
    vec3 c = vec3(0.8, 0.8, 0.77); float gloss = 0.4, metal = 0.0;
    if (part == 1) {          // glazed white tiles of 10 cm, grey joints
      c = vec3(0.79, 0.81, 0.8); gloss = 0.7;
      vec3 g = abs(fract(vOwn * 10.0 + vec3(0.5, 0.1, 0.2)) - 0.5) / 10.0, an = abs(vRaw);
      float joint = max(max(mark(0.05 - g.x, 0.0035) * step(an.x, 0.7), mark(0.05 - g.y, 0.0035) * step(an.y, 0.7)), mark(0.05 - g.z, 0.0035) * step(an.z, 0.7));
      c = mix(c, vec3(0.42, 0.42, 0.4), joint);
    } else if (part == 2) {   // slats: pale bleached wood, or white plastic
      if (pick < 0.55) { float g = grain(vec3(vOwn.x * 5.0, vOwn.y * 90.0, vOwn.z * 90.0)); c = vec3(0.6, 0.52, 0.4) * (0.86 + 0.26 * g); gloss = 0.12; }
    } else if (part == 3) {   // white plastic
      gloss = 0.45;
    } else if (part == 4) {   // brushed stainless steel
      c = vec3(0.34, 0.37, 0.39) * (0.94 + 0.12 * grain(vOwn * vec3(300.0, 20.0, 300.0))); gloss = 1.0; metal = 1.0;
    } else if (part == 5) {   // pale painted metal
      c = pick < 0.5 ? vec3(0.56, 0.64, 0.64) : vec3(0.7, 0.71, 0.67); gloss = 0.35;
    } else if (part == 6) {   // inside, where no light gets
      c = vec3(0.025); gloss = 0.0;
    } else if (part == 7) {   // a leaf: deep green, a paler midrib
      c = mix(vec3(0.045, 0.13, 0.075), vec3(0.11, 0.21, 0.1), grain(vOwn * 9.0)); gloss = 0.3;
    } else if (part == 8) {
      c = vec3(0.09, 0.075, 0.06) * (0.6 + 0.8 * grain(vOwn * 60.0)); gloss = 0.0;
    } else if (part == 9) {   // the tub: white, some grey
      c = pick > 0.6 ? vec3(0.42, 0.43, 0.43) : vec3(0.82, 0.82, 0.79); gloss = 0.35;
    } else if (part == 10) {
      c = vec3(0.075, 0.085, 0.09); gloss = 0.15;
    } else if (part == 11) {  // the dial
      vec2 p = vOwn.xy; float r = length(p), turn = fract(atan(p.x, p.y) / 6.2832);
      float ticks = mark(abs(fract(turn * 12.0 + 0.5) - 0.5) * r * 0.5236, 0.01) * step(0.185, r) * step(r, 0.228);
      float time = pick * 12.0;
      float hands = max(hand(p, time / 12.0, 0.125, 0.019), hand(p, fract(time), 0.2, 0.013));
      c = mix(vec3(0.84, 0.84, 0.8), vec3(0.03), max(max(ticks, hands), mark(r, 0.028))); gloss = 0.3;
    } else if (part == 12) {  // white enamel on steel
      c = vec3(0.8, 0.82, 0.8); gloss = 0.7;
    } else if (part == 14) {  // the grit one stands on
      c = vec3(0.34, 0.36, 0.36) * (0.85 + 0.3 * grain(vOwn * 140.0)); gloss = 0.08;
    } else if (part == 15) {  // the rim of the clock
      c = vec3(0.07, 0.075, 0.08); gloss = 0.35;
    } else if (part == 16) {  // the chair: plastic that was once deep green, blue or brown
      int k = int(fract(pick * 7.31) * 3.0);
      c = k == 0 ? vec3(0.16, 0.23, 0.22) : k == 1 ? vec3(0.23, 0.28, 0.35) : vec3(0.28, 0.22, 0.18);
      c = mix(c, vec3(dot(c, vec3(0.3, 0.55, 0.15))) + 0.06, old * 0.35); gloss = 0.4;
    } else if (part == 17) {  // the straps of the lounger, bleached blue
      c = vec3(0.34, 0.45, 0.53) * (0.94 + 0.12 * grain(vOwn * 120.0)); gloss = 0.15;
    } else {                  // the drain: a steel disc with slots
      vec2 p = vOwn.xz - vec2(0.0, 0.06);
      c = vec3(0.45, 0.46, 0.45); gloss = 0.8; metal = 1.0;
      c *= 1.0 - 0.85 * mark(abs(fract(p.x * 45.0) - 0.5) / 45.0, 0.004) * step(length(p), 0.075);
    }
    // age: yellowed and dulled, blotched, grimy low down; rust where steel has stood wet
    if (part != 6 && part != 7) {
      float blot = smoothstep(0.5, 0.85, grain(vOwn * 7.0 + pick * 31.0) * 0.6 + grain(vOwn * 31.0 + pick * 17.0) * 0.4);
      c *= mix(vec3(1.0), vec3(0.96, 0.93, 0.83), old * 0.8);
      c = mix(c, vec3(0.34, 0.31, 0.25), blot * old * (0.35 + 0.45 * (1.0 - smoothstep(0.0, 0.35, vOwn.y))));
      if (metal > 0.5) c = mix(c, vec3(0.34, 0.18, 0.08), smoothstep(0.66, 0.84, grain(vOwn * 55.0 + pick * 7.0)) * old * 0.6);
      gloss *= 1.0 - 0.6 * old;
    }
    // darker where it comes down to the floor (not the clock: its middle is at 0)
    if (part != 11 && part != 4 && part != 15) c *= mix(0.66, 1.0, smoothstep(0.0, 0.22, vOwn.y));
    float facing = clamp(0.72 + 0.26 * n.y + 0.09 * n.x + 0.04 * n.z, 0.38, 1.0);
    vec3 L = lightAt(vWorld + vec3(n.x * 0.3, 0.2, n.z * 0.3));
    vec3 sight = vec3(0.022, 0.027, 0.030) * (1.0 - smoothstep(1.0, 9.0, dist));
    vec3 r = reflect(ray / dist, n);
    // steel has no colour of its own: it shows what is above and below it
    if (metal > 0.5) c *= 0.55 + 0.75 * smoothstep(-0.5, 0.8, r.y);
    vec3 colour = tone(c * facing * (L + sight + 0.003));
    float fres = pow(1.0 - abs(dot(ray / dist, n)), 3.0), spot = pow(max(0.0, dot(r, normalize(vec3(0.25, 1.0, 0.18)))), mix(24.0, 60.0, metal));
    colour += gloss * (0.08 * fres + (0.16 + 0.3 * metal) * spot) * min(L * 2.0, vec3(1.0));
    gl_FragColor = vec4(dither(mix(colour, hazeColour(L, ray / dist, dist), hazeAmount(dist))), 1.0);
  }`;

// the dark under them: a square of one metre, laid and stretched for each patch; it fades to nothing before its edges
const SHADE_VERT = `
  attribute float aDark;
  varying vec2 vAt; varying float vDark; varying vec3 vWorld;
  void main() {
    vec4 w = instanceMatrix * vec4(position, 1.0);
    vWorld = w.xyz; vAt = position.xy * 2.0; vDark = aDark;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (w.xyz - cameraPosition), 1.0);
  }`;
const SHADE_FRAG = (light) => `${light}
  varying vec2 vAt; varying float vDark; varying vec3 vWorld;
  void main() {
    vec2 q = vAt * vAt;
    float a = vDark * (1.0 - smoothstep(0.1, 1.0, sqrt(sqrt(dot(q, q))))) * (1.0 - hazeAmount(distance(vWorld, cameraPosition)));
    gl_FragColor = vec4(0.0, 0.004, 0.006, a);
  }`;

// (the shapes are the same in every area: worked out once, and their buffers shared)
const bodies = new Map();
function bodyOf(kind) {
  if (!bodies.has(kind)) { const S = shape(); BUILD[kind](S); bodies.set(kind, S.done()); }
  const from = bodies.get(kind), g = new THREE.BufferGeometry();
  for (const [key, a] of Object.entries(from.attributes)) g.setAttribute(key, a);
  g.userData.patches = from.userData.patches;
  return g;
}

export const KINDS = Object.keys(BUILD);

export function propsMesh(list, shared, light, ox = 0, oz = 0) {
  const group = new THREE.Group();
  const material = new THREE.ShaderMaterial({ uniforms: { ...shared }, vertexShader: VERT, fragmentShader: FRAG(light), side: THREE.DoubleSide });
  const items = list.filter((f) => BUILD[f.kind]).map((f) => ({ ...f, x: f.x + ox, z: f.z + oz, size: f.size ?? 1, old: f.old ?? 0, pick: f.pick ?? 0, yaw: f.yaw ?? 0 }));
  const meshes = [], dummy = new THREE.Object3D();
  for (const kind of new Set(items.map((f) => f.kind))) {
    const own = items.filter((f) => f.kind === kind), g = bodyOf(kind);
    const inst = new THREE.InstancedBufferAttribute(new Float32Array(own.length * 3), 3);
    g.setAttribute('aInst', inst);
    const mesh = new THREE.InstancedMesh(g, material, own.length);
    mesh.name = `prop-${kind}`;
    meshes.push({ mesh, own, inst, patches: g.userData.patches }); group.add(mesh);
  }
  // It writes no depth: what is added over the floor afterwards (a window's glow) must not be cut to the shape of a patch. It is
  // held a little before the floor, so that it does not flicker; drawn before the water and the glow
  let shades = null;
  const count = meshes.reduce((n, m) => n + m.own.length * m.patches.length, 0);
  if (count) {
    const g = new THREE.PlaneGeometry(1, 1), dark = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    g.setAttribute('aDark', dark);
    const mat = new THREE.ShaderMaterial({ uniforms: { ...shared }, vertexShader: SHADE_VERT, fragmentShader: SHADE_FRAG(light), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
    const mesh = new THREE.InstancedMesh(g, mat, count);
    mesh.name = 'prop-shadows'; mesh.renderOrder = 1;
    group.add(mesh);
    shades = { mesh, dark };
  }
  const flat = new THREE.Object3D(), both = new THREE.Matrix4();
  // only what is near enough is handed to the card
  function lay(x, z) {
    let s = 0;
    for (const { mesh, own, inst, patches } of meshes) {
      let n = 0;
      for (const f of own) {
        if (x !== undefined && Math.hypot(f.x - x, f.z - z) > FAR) continue;
        dummy.position.set(f.x, f.y, f.z); dummy.rotation.set(0, f.yaw, 0); dummy.scale.setScalar(f.size); dummy.updateMatrix();
        mesh.setMatrixAt(n, dummy.matrix); inst.setXYZ(n, f.old, variant(f.kind, f.pick), f.pick); n++;
        for (const p of patches) {
          flat.position.set(p.x, p.y, p.z); flat.rotation.set(p.flat ? -Math.PI / 2 : 0, 0, 0); flat.scale.set(p.w, p.h, 1); flat.updateMatrix();
          shades.mesh.setMatrixAt(s, both.multiplyMatrices(dummy.matrix, flat.matrix)); shades.dark.setX(s, p.dark); s++;
        }
      }
      mesh.count = n; mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true; inst.needsUpdate = true;
      if (n) mesh.computeBoundingSphere();
    }
    if (!shades) return;
    shades.mesh.count = s; shades.mesh.visible = s > 0;
    shades.mesh.instanceMatrix.needsUpdate = true; shades.dark.needsUpdate = true;
    if (s) shades.mesh.computeBoundingSphere();
  }
  lay();
  let last = null;
  return {
    group, items, calls: meshes.length + (shades ? 1 : 0),
    // (x, z): where the walker is
    update(x, z) {
      if (last && Math.hypot(x - last[0], z - last[1]) <= AGAIN) return;
      last = [x, z];
      lay(x, z);
    },
    dispose() {
      group.removeFromParent();
      for (const { mesh } of meshes) { mesh.geometry.dispose(); mesh.dispose(); }
      if (shades) { shades.mesh.geometry.dispose(); shades.mesh.material.dispose(); shades.mesh.dispose(); }
      material.dispose();
    },
  };
}
