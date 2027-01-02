// STAGE 4, showing
// Draws what js/field-giants.js lays: words as high as a door, made of whatever that world writes with (an enamelled plate, yellowed
// acrylic, paint sprayed through a stencil, rust, letters that glow by themselves), and the large pictures. Lit and hazed as the wall is.
//   const G = giantMesh(list, uniforms, LIGHT, ox, oz);  scene.add(G.group);  G.update(dt, { x, y, z, ahead: [x, y, z] }, sees);  G.dispose();
//     y: of the eyes; sees(x, y, z): is the line from the eyes to there free. True when one has just changed
// Some are not the same when one looks again: read for a moment, then lost from sight altogether, and only then changed.
import * as THREE from 'three';
import { TYPE as TYPE_ZH, SHEET as SHEET_ZH } from './field-type.js';
import { TYPE_EN, SHEET_EN } from './field-type-en.js';
import { ART } from './field-art.js';
import { ART_EN } from './field-art-en.js';
import { EN } from './field-lang.js';
import * as ZH from '/v1js/field-words.js';
import { BANS_EN, NOTICE_EN, SETS_EN, SIDES_EN, SIGNS, TALLEST } from '/v1js/field-words-en.js';

// In which language they are written is settled here and nowhere before: a sign has a name and a size, and the words are set into it as it is drawn
const { RULER, longOf, setOut } = ZH, [TYPE, SHEET] = EN ? [TYPE_EN, SHEET_EN] : [TYPE_ZH, SHEET_ZH], { BANS, NOTICE, SIDES } = EN ? { BANS: BANS_EN, NOTICE: NOTICE_EN, SIDES: SIDES_EN } : ZH;

const READ = 1.2, GONE = 1.5, NEAR = 18, IN = Math.cos(0.42), OUT = Math.cos(1.92);   // s looked at, s out of sight, metres; the angles that count as seen and as turned away from
const ART_OF = { hands: 'many-hands', tally: 'tally', swimmer: 'giant-swimmer' };
const PLATE = 0, LETTER = 1, BAR = 2, DRIP = 3, EYES = 4, PICTURE = 5, HOLES = 6, SMALL = 7, ARROW = 8, FOOT = 9;
// how each world writes: plate, ink on a pale wall and on a dark one, how much it shines by itself
const hex = (h) => [(h >> 16) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const WAYS = [
  { plate: hex(0xe6eae6), ink: hex(0x1a3d5c), glow: 0, back: 0.03 },
  { plate: hex(0xd8c394), ink: hex(0x7a1c18), glow: 0.16, back: 0.14 },
  { plate: null, dark: hex(0x9a2a1e), pale: hex(0xe2e8ea), glow: 0.36 },   // (on a pale wall red, which one still reads when the lamps are out)
  { plate: hex(0x36413e), ink: hex(0xe4e6d4), glow: 0.38, back: 0.07 },
  { plate: null, dark: hex(0x10151a), pale: hex(0xd2e4ee), glow: 0.62 },
];
const index = {}; { let n = 0; for (const [font, letters] of Object.entries(TYPE.letters)) { index[font] = new Map(); for (const c of letters) index[font].set(c, n++); } }

const SETS = EN ? SETS_EN.map((s) => ({ ...s, widths: new Map([...index[s.font]].map(([c, i]) => [c, TYPE.wide[i]])) })) : ZH.SETS;
const saidBy = (g, then = false) => (EN && SIGNS[g.id] ? (then ? SIGNS[g.id].then : SIGNS[g.id].lines) : then ? g.then : g.lines);

let type = null, blank = null;
const typeSheet = () => { if (type) return type; type = new THREE.TextureLoader().load(SHEET); type.flipY = false; type.anisotropy = 8; return type; };
const nothing = () => (blank ??= new THREE.DataTexture(new Uint8Array(4), 1, 1));
const pictures = new Map();
function pictureOf(name) {
  if (pictures.has(name)) return pictures.get(name);
  const a = ART.find((q) => q.name === name), canvas = document.createElement('canvas'), t = new THREE.CanvasTexture(canvas), img = new Image();
  canvas.width = 1024; canvas.height = Math.round((1024 * a.h) / a.w); t.flipY = false; t.anisotropy = 8;
  img.onload = () => { canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height); t.needsUpdate = true; };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent((EN && ART_EN[a.name]) || a.svg);
  pictures.set(name, t);
  return t;
}

const VERT = `
  attribute vec2 aLocal; attribute vec4 aInk; attribute float aPart;
  varying vec3 vWorld, vNormal; varying vec2 vUv, vLocal; varying vec4 vInk; varying float vPart;
  void main() {
    vWorld = position; vNormal = normal; vUv = uv; vLocal = aLocal; vInk = aInk; vPart = aPart;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (position - cameraPosition), 1.0);
  }`;
const FRAG = (light) => `${light}
  uniform sampler2D type_, picture;
  uniform vec2 size; uniform vec4 gaze; uniform float way, spent, feather;   // metres wide and tall; where the one they look at is (right, up, out; w: do they), which world's; spent: one has been there
  varying vec3 vWorld, vNormal; varying vec2 vUv, vLocal; varying vec4 vInk; varying float vPart;   // vLocal: metres from the lower left corner; ink.a: its own shine
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float grain(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  void main() {
    int part = int(vPart + 0.5);
    vec3 n = normalize(vNormal), ray = vWorld - cameraPosition, c = vInk.rgb;
    float dist = length(ray), alpha = 1.0, shine = vInk.a, gloss = 0.0;
    vec2 m = vLocal, from = vec2(min(m.x, size.x - m.x), min(m.y, size.y - m.y));
    float edge = min(from.x, from.y), damp = grain(m * vec2(7.0, 1.1) + 3.0);
    if (part == ${PLATE}) {
      // rounded corners, a lip, a rivet near each corner, what has run down it
      vec2 q = max(vec2(0.0), 0.07 - from); if (length(q) > 0.07) discard;
      gloss = way < 0.5 ? 1.0 : way < 1.5 ? 0.6 : 0.3;
      c *= 1.0 - 0.08 * smoothstep(0.45, 0.8, damp) * smoothstep(0.0, 1.0, 1.0 - m.y / size.y);
      // (an office frames a rule twice, and the damp climbs into it from below)
      float line = way < 0.5 ? max(smoothstep(0.004, 0.0, abs(edge - 0.07) - 0.02), smoothstep(0.004, 0.0, abs(edge - 0.125) - 0.005)) : smoothstep(0.004, 0.0, abs(edge - 0.075) - 0.008);
      if (way < 0.5) { float up = smoothstep(0.42, 0.0, m.y / size.y + 0.22 * (grain(m * 3.0) - 0.5)); c = mix(c, c * vec3(0.74, 0.77, 0.69), up * (0.55 + 0.45 * grain(m * 14.0))); }
      if (way < 1.5) c = mix(c, way < 0.5 ? vec3(0.1, 0.24, 0.36) : vec3(0.43, 0.1, 0.09), line * 0.9);
      if (way > 0.5 && way < 1.5) { float b = grain(m * 9.0) * 0.6 + grain(m * 31.0) * 0.4; c *= 1.0 - 0.3 * smoothstep(0.66, 0.8, b) * (0.4 + 0.6 * smoothstep(0.5, 0.0, edge)); c = mix(c, c * vec3(0.93, 0.82, 0.58), smoothstep(0.35, 0.0, edge)); float mould = smoothstep(0.7, 0.82, grain(m * 26.0) * 0.5 + grain(m * 6.0) * 0.35 + 0.35 * smoothstep(0.5, 0.0, length(from))); c = mix(c, vec3(0.16, 0.15, 0.1), mould * 0.7); }
      if (way > 2.5) { float r = grain(m * 4.0) * 0.55 + grain(m * 19.0) * 0.45; c = mix(c, vec3(0.3, 0.13, 0.06) * (0.6 + 0.8 * grain(m * 60.0)), smoothstep(0.62, 0.72, r + 0.42 * smoothstep(0.3, 0.0, edge) + 0.1 * damp)); }
      vec2 rv = from - 0.14; float rivet = length(rv);
      if (rivet < 0.032) { c = vec3(0.5, 0.52, 0.52) * (0.75 + 0.5 * smoothstep(-0.02, 0.02, rv.y * (m.y > size.y * 0.5 ? -1.0 : 1.0))); } else c *= 1.0 - 0.35 * smoothstep(0.055, 0.03, rivet);
      if (rivet > 0.03 && abs(rv.x) < 0.02 * (1.0 + grain(m * 30.0)) && m.y < size.y - 0.14) c = mix(c, vec3(0.34, 0.19, 0.1), 0.35 * smoothstep(0.5, 0.0, mod(size.y - 0.14 - m.y, size.y - 0.28)));
      c *= 0.8 + 0.2 * smoothstep(0.0, 0.02, edge);
    } else if (part == ${LETTER}) {
      // the distance to the edge of the stroke: a clean edge at any size, and a dirty one where it is paint
      float v = texture2D(type_, vUv).r, w = clamp(fwidth(v) * 0.75, 0.004, 0.5);
      float worn = way < 1.5 ? 0.0 : (grain(m * 42.0) - 0.5) * 0.14 + (grain(m * 130.0) - 0.5) * 0.08;
      alpha = smoothstep(0.5 - w, 0.5 + w, v + worn);
      if (way > 1.5 && way < 2.5) { alpha *= 0.94 - 0.5 * smoothstep(0.62, 0.8, grain(m * 11.0) * 0.6 + grain(m * 57.0) * 0.4); alpha = max(alpha, 0.2 * smoothstep(0.02, 0.5, v) * (0.5 + grain(m * 90.0))); }
      else if (way > 2.5 && way < 3.5) alpha *= 1.0 - 0.75 * smoothstep(0.66, 0.76, grain(m * 8.0) * 0.6 + grain(m * 37.0) * 0.4);
      else if (way > 3.5) { shine *= 0.85 + 0.3 * smoothstep(0.5, 0.75, v); alpha = max(alpha, 0.1 * smoothstep(0.0, 0.5, v)); }
      else gloss = 0.5;
    } else if (part == ${BAR}) alpha = 0.95 - 0.5 * smoothstep(0.6, 0.8, grain(m * 30.0));
    else if (part == ${DRIP}) {
      // it has run: thinner the further down, and it stops in a bead
      float x = abs(vUv.x - 0.5) * 2.0, y = vUv.y;
      alpha = smoothstep(1.0, 0.5, x * (1.0 + 0.9 * y)) * smoothstep(1.0, 0.93, y) * (0.75 - 0.45 * y);
    } else if (part == ${EYES}) {
      // thrown over the wall, small ones and large; each lies in a hollow of its own
      vec2 cell = vec2(0.5, 0.36), g = m / cell; alpha = 0.0; c = vec3(0.03, 0.05, 0.055);
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        vec2 id = floor(g) + vec2(i, j), mid = (id + 0.5 + 0.5 * vec2(mod(id.y, 2.0) - 0.5, 0.0) + (vec2(hash(id + 1.0), hash(id + 9.0)) - 0.5) * vec2(0.55, 0.6)) * cell;
        float k = mix(0.3, 1.15, pow(hash(id + 3.0), 1.3)); if (min(min(mid.x, size.x - mid.x) - 0.24 * k, min(mid.y, size.y - mid.y) - 0.16 * k) < 0.12 || hash(id + 11.0) < 0.1) continue;
        float a = (hash(id + 5.0) - 0.5) * 0.49, sa = sin(a), ca = cos(a); mat2 turn = mat2(ca, sa, -sa, ca);
        vec2 p = turn * (m - mid) / k; if (abs(p.x) > 0.34 || abs(p.y) > 0.24) continue;
        const float HALF_W = 0.2, HALF_H = 0.092, R = (HALF_W * HALF_W + HALF_H * HALF_H) / (2.0 * HALF_H), C = R - HALF_H;
        float w = length(fwidth(m)) / k + 0.001, e = max(length(p + vec2(0.0, C)), length(p - vec2(0.0, C))) - R;
        float socket = (1.0 - smoothstep(0.55, 1.0, length(p / vec2(0.32, 0.22)))) * 0.72; c = mix(c, vec3(0.03, 0.05, 0.055), socket); alpha = max(alpha, socket);
        vec3 to = gaze.w > 0.5 ? normalize(vec3(gaze.xy - mid, max(0.4, gaze.z))) : normalize(vec3(gaze.x, gaze.y, 0.45));
        vec2 at = turn * to.xy * vec2(0.095, 0.034); float in_ = smoothstep(w, -w, e), iris = length(p - at);
        vec3 ball = vec3(0.72, 0.745, 0.71) * (0.55 + 0.45 * smoothstep(0.1, -0.05, p.y)) * (1.0 - 0.35 * smoothstep(0.1, 0.2, abs(p.x)));
        ball = mix(ball, vec3(0.42, 0.2, 0.17), 0.35 * smoothstep(0.1, 0.19, abs(p.x)) * step(0.55, grain(p * 90.0)));
        ball = mix(ball, vec3(0.16, 0.19, 0.19), smoothstep(w, -w, iris - 0.072)); ball = mix(ball, vec3(0.005), smoothstep(w, -w, iris - 0.056)); ball = mix(ball, vec3(0.9, 0.97, 1.0), smoothstep(w, -w, length(p - at - vec2(0.02, 0.024)) - 0.007));
        c = mix(c, ball, in_); alpha = max(alpha, in_);
        float lid = smoothstep(w, 0.0, abs(e) - 0.006) * step(-0.02, p.y), crease = 0.6 * smoothstep(w, 0.0, abs(length(p + vec2(0.0, C + 0.006)) - R - 0.026) - 0.002) * step(abs(p.x), 0.15) * step(0.0, p.y);
        c = mix(c, vec3(0.01), max(lid, crease)); alpha = max(alpha, max(lid, crease));
      }
      alpha *= 0.96 - 0.25 * smoothstep(0.6, 0.8, grain(m * 20.0));
    } else if (part == ${PICTURE}) {
      vec4 t = texture2D(picture, vUv); alpha = t.a;
      // (hands reach out of the dark: no edge to where they stop)
      if (feather > 0.5) { vec2 f = abs(vUv - 0.5) * 2.0; alpha *= 1.0 - smoothstep(0.55, 1.0, length(f) + 0.22 * (grain(m * 3.0) - 0.5)); }
      if (vInk.r >= 0.0) alpha *= 0.72 + 0.28 * grain(m * 12.0); else { c = t.rgb; gloss = 0.8; c *= 1.0 - 0.12 * smoothstep(0.4, 0.8, damp); }
    } else if (part == ${SMALL}) {
      float f = smoothstep(0.003, 0.0, abs(edge - 0.022) - 0.004); vec2 q = max(vec2(0.0), 0.025 - from); if (length(q) > 0.025) discard;
      c = mix(c, c.b > c.r ? vec3(0.43, 0.54, 0.65) : vec3(0.85, 0.72, 0.36), f); c *= 0.86 + 0.14 * smoothstep(0.0, 0.012, edge) - 0.12 * smoothstep(0.55, 0.8, damp); gloss = 0.7;
    } else if (part == ${ARROW}) {
      vec2 p = (vUv - 0.5) * 2.0; float w = fwidth(p.x) + fwidth(p.y), shaft = max(abs(p.x) - 0.12, max(-p.y - 0.8, p.y - 0.5)), head = max(max(abs(p.x) * 0.72 + p.y * 0.72 - 0.58, -p.y * 0.72 - abs(p.x) * 0.72 + 0.16), p.y - 0.85);
      alpha = smoothstep(w, 0.0, min(shaft, head));
    } else if (part == ${FOOT}) {
      // a bare sole: heel, ball, five toes
      vec2 p = vec2(vUv.x * 32.0, vUv.y * 64.0); float d = min(length((p - vec2(15.5, 14.5)) * vec2(1.0, 0.8)) - 7.5, min(length((p - vec2(12.5, 27.0)) * vec2(1.0, 0.42)) - 4.4, length((p - vec2(16.0, 41.0)) * vec2(0.82, 1.0)) - 8.6));
      d = min(d, min(length(p - vec2(8.0, 55.0)) - 3.6, min(length(p - vec2(15.0, 57.0)) - 2.6, min(length(p - vec2(20.5, 55.5)) - 2.3, min(length(p - vec2(24.5, 53.0)) - 2.1, length(p - vec2(27.5, 49.5)) - 1.9)))));
      alpha = smoothstep(1.6, -1.2, d) * (0.78 - 0.2 * grain(p * 0.4)) * vInk.a; shine = 0.0;
    } else {
      // a hundred round holes, and what has run out of them
      vec2 many = floor(size / 0.27), g = m / size * many, cell = size / many; alpha = 0.0; c = vec3(0.0);
      for (int j = 0; j <= 2; j++) for (int i = -1; i <= 1; i++) {
        vec2 id = floor(g) + vec2(i, j); if (id.x < 0.0 || id.y < 0.0 || id.x >= many.x || id.y >= many.y) continue;
        vec2 mid = (id + 0.5 + (vec2(hash(id + 1.0), hash(id + 7.0)) - 0.5) * 0.55) * cell, far = (mid / size - 0.5) * 2.0;
        float r = mix(0.018, 0.062, pow(hash(id + 4.0), 1.6)) * step(length(far * vec2(0.95, 1.0)) + 0.45 * (hash(id + 2.0) - 0.5), 1.0); if (r < 0.001) continue;
        vec2 p = m - mid; float d = length(p), w = fwidth(d) + 0.0005, run = smoothstep(r * 0.8, 0.0, abs(p.x + 0.006 * sin(p.y * 40.0))) * smoothstep(-0.16 - 4.0 * r * hash(id + 6.0), 0.0, p.y) * step(p.y, 0.0) * 0.35;
        alpha = max(alpha, run * (1.0 - smoothstep(r + w, r, d)));
        float in_ = smoothstep(r + w, r - w, d); alpha = max(alpha, in_);
        c = mix(c, vec3(0.34) * smoothstep(0.35, 1.0, -p.y / r) * smoothstep(r * 0.72, r, d), in_);   // (the lower lip of it catches the light)
      }
    }
    if (alpha < 0.02) discard;
    c *= 1.0 - 0.3 * spent; shine *= 1.0 - spent;
    vec3 L = lightAt(vWorld + n * 0.55);
    float shade = abs(n.y) > 0.5 ? (n.y > 0.0 ? 0.95 : 0.72) : 0.8 + 0.11 * n.x + 0.05 * n.z;
    vec3 sight = vec3(0.022, 0.027, 0.030) * (1.0 - smoothstep(1.0, 9.0, dist)), colour = tone(c * c * 0.9 * shade * (L + sight + 0.003) + c * c * shine);
    colour += vec3(0.06) * gloss * pow(max(0.0, 1.0 - abs(dot(ray / dist, n))), 3.0) * L;
    gl_FragColor = vec4(dither(mix(colour, hazeColour(L, ray / dist, dist), hazeAmount(dist))), alpha);
  }`;

// one sign: its quads in the order they are laid over one another
function build(g, lines, ox, oz) {
  const bed = g.n[1] > 0, way = ['swimmer', 'ruler', 'side', 'ban', 'feet'].includes(g.kind) ? 0 : bed ? (g.zone > 1 ? 4 : 2) : g.zone, style = WAYS[way], pos = [], nor = [], uv = [], local = [], ink = [], part = [], idx = [];
  const at = (a, b, out) => [g.x + ox + g.r[0] * (a - g.w / 2) + g.u[0] * (b - g.h / 2) + g.n[0] * out, g.y + g.r[1] * (a - g.w / 2) + g.u[1] * (b - g.h / 2) + g.n[1] * out, g.z + oz + g.r[2] * (a - g.w / 2) + g.u[2] * (b - g.h / 2) + g.n[2] * out];
  const quad = (p, a0, b0, a1, b1, c, [u0, v0, u1, v1] = [0, 1, 1, 0], out = 0.012, turn = 0) => {
    const k = pos.length / 3, am = (a0 + a1) / 2, bm = (b0 + b1) / 2, ca = Math.cos(turn), sa = Math.sin(turn);   // (turn: to the right)
    for (const [p0, q0, u, v] of [[a0, b0, u0, v0], [a1, b0, u1, v0], [a1, b1, u1, v1], [a0, b1, u0, v1]]) {
      const a = am + (p0 - am) * ca + (q0 - bm) * sa, b = bm - (p0 - am) * sa + (q0 - bm) * ca; pos.push(...at(a, b, out)); nor.push(...g.n); uv.push(u, v); local.push(a, b); ink.push(...c); part.push(p); }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  const colour = bed && g.zone < 2 ? [0.02, 0.1, 0.16, 0] : [...(style.ink && style.plate ? style.ink : style[g.ink]), g.ink === 'pale' || style.plate ? style.glow : 0], alone = g.ink === 'pale' ? [0.78, 0.83, 0.83, 0.07] : [0.1, 0.11, 0.12, 0];
  const words = SETS[g.zone], write = (text, x, y, em, c, drips, set = SETS[3], from = 0.5, tall = 1) => {   // from: which part of it stands at x; tall: how far it is drawn out upwards
    const at_ = index[set.font], wide = [...text].map((ch) => (ch === ' ' ? 0.28 * set.wide : TYPE.wide[at_.get(ch)])).reduce((a, b) => a + b + set.gap, -set.gap), cell = (em * TYPE.cell) / TYPE.em; let a = x - wide * em * from;
    [...text].forEach((ch, n) => {
      const i = at_.get(ch), w = (ch === ' ' ? 0.28 * set.wide : TYPE.wide[i]) * em;
      if (ch !== ' ') {
        const u = ((i % TYPE.across) * TYPE.cell) / TYPE.w, v = (Math.floor(i / TYPE.across) * TYPE.cell) / TYPE.h, e = 0.5 / TYPE.w, f = 0.5 / TYPE.h, x0 = a + w / 2 - cell / 2;
        quad(LETTER, x0, y - (cell * tall) / 2, x0 + cell, y + (cell * tall) / 2, c, [u + e, v + TYPE.cell / TYPE.h - f, u + TYPE.cell / TYPE.w - e, v + f], 0.016);
        if (drips) for (const k of [0.3, 0.68]) { const h = Math.abs(Math.sin((n + 1) * 12.9898 + k * 78.2 + y * 3)) % 1; if (h > 0.45) quad(DRIP, a + w * k - em * 0.035, y - em * 0.38 - em * (0.5 + 1.6 * h), a + w * k + em * 0.035, y - em * 0.38, c, [0, 1, 1, 0], 0.015); }
      }
      a += w + set.gap * em;
    });
  };
  if (g.kind === 'words') {
    const S = setOut(lines, g.w, g.h, words), tall = EN ? Math.min(TALLEST, (g.h - S.em * 0.5) / S.h) : 1;
    if (style.plate) quad(PLATE, 0, 0, g.w, g.h, [...style.plate, style.back]);
    for (const row of S.rows) write(row.text, g.w / 2, g.h / 2 + (row.y - S.h / 2) * tall, row.em * 0.94, colour, g.zone === 3 && g.n[1] === 0, words, 0.5, tall);
    if (!g.zone && g.n[1] === 0) write(NOTICE, g.w - 0.17, g.h - 0.16 - S.em * 0.1, Math.min(0.16, S.em * 0.26), colour, false, words, 1);
  } else if (g.kind === 'ruler') {
    const step = (g.h - 0.3) / (RULER.length - 0.4);
    quad(PLATE, 0, 0, g.w, g.h, [0.86, 0.89, 0.87, 0.02]);
    const blue = [0.11, 0.33, 0.47, 0.01], black = [0.05, 0.06, 0.07, 0];
    RULER.forEach((t, k) => { const y = 0.34 + k * step, wrong = k < 3; quad(BAR, 0.08, y - 0.03, 0.36, y + 0.03, wrong ? black : blue, undefined, 0.015); for (let q = 1; q < 5 && k < RULER.length - 1; q++) quad(BAR, 0.08, y + (q * step) / 5 - 0.012, 0.22, y + (q * step) / 5 + 0.012, wrong ? black : blue, undefined, 0.015); write(t, 0.74, y, 0.3, wrong ? black : blue, wrong); });
  } else if (g.kind === 'side') {
    const gold = [...hex(0xf2e2b8), 0.42], [code, name] = SIDES[g.id], K = g.w / 0.72, H = g.h / K, on = (p, a0, b0, a1, b1, c, out, turn) => quad(p, a0 * K, b0 * K, a1 * K, b1 * K, c, undefined, out, turn), say = (t, x, y, em, c, from) => write(t, x * K, y * K, em * K, c, false, SETS[3], from);
    quad(SMALL, 0, 0, g.w, g.h, [...hex(0x1d3a58), 0.14]); on(BAR, 0.045, H - 0.135, 0.19, H - 0.05, [...hex(0xd4bc88), 0.2], 0.014); say(code, 0.1175, H - 0.0925, 0.05, [...hex(0x132333), 0], 0.5);
    say(name, 0.21, H - 0.0925, EN ? Math.min(0.1, (g.w / K - 0.25) / longOf(name, SETS[3])) : Math.min(0.088, 0.47 / [...name].length), gold, 0); on(ARROW, 0.09, 0.055, 0.26, 0.225, gold, 0.014, g.turn); say(EN ? `${g.far} M` : `${g.far} 公尺`, 0.33, 0.14, 0.105, gold, 0);
  } else if (g.kind === 'ban') {
    const rows = BANS[g.id], pale = [...hex(0xe8d6a0), 0.14]; quad(SMALL, 0, 0, g.w, g.h, [...hex(0x571313), 0.05]);
    rows.forEach((t, k) => write(t, g.w / 2, g.h - 0.16 - k * (rows.length > 2 ? 0.17 : 0.26), EN ? Math.min(k ? 0.13 : 0.18, (g.w - 0.24) / longOf(t, SETS[3])) : k ? 0.1 : 0.15, pale, false));
  } else if (g.kind === 'feet') {
    for (const [x, z, yaw, left] of g.pts) { const a = x - g.x + g.w / 2, b = -(z - g.z) + g.h / 2; quad(FOOT, a - 0.07, b - 0.16, a + 0.07, b + 0.16, [0.02, 0.025, 0.03, 1 - 0.04 * g.pts.findIndex((q) => q[0] === x && q[1] === z)], left > 0 ? [0, 0, 1, 1] : [1, 0, 0, 1], 0.006, Math.PI - yaw); }
  } else if (g.kind === 'eyes') quad(EYES, 0, 0, g.w, g.h, alone);
  else if (g.kind === 'holes') quad(HOLES, 0, 0, g.w, g.h, [0, 0, 0, 0]);
  else quad(PICTURE, 0, 0, g.w, g.h, g.kind === 'swimmer' ? [-1, 0, 0, 0.02] : g.kind === 'hands' && g.ink === 'pale' ? [0.8, 0.86, 0.84, 0.3] : g.kind === 'tally' ? (g.ink === 'pale' ? [0.85, 0.34, 0.26, 0.1] : [0.36, 0.1, 0.08, 0]) : alone);
  const q = new THREE.BufferGeometry(), put = (name, list, n) => q.setAttribute(name, new THREE.Float32BufferAttribute(list, n));
  put('position', pos, 3); put('normal', nor, 3); put('uv', uv, 2); put('aLocal', local, 2); put('aInk', ink, 4); put('aPart', part, 1); q.setIndex(idx); q.computeBoundingSphere();
  return { geometry: q, way };
}

export function giantMesh(list, shared, light, ox = 0, oz = 0) {
  const group = new THREE.Group(), all = list.map((g) => {
    const { geometry, way } = build(g, saidBy(g), ox, oz), art = ART_OF[g.kind];
    const material = new THREE.ShaderMaterial({
      uniforms: { ...shared, type_: { value: typeSheet() }, picture: { value: art ? pictureOf(art) : nothing() }, size: { value: new THREE.Vector2(g.w, g.h) }, gaze: { value: new THREE.Vector4(1, -0.1, 1, 0) }, way: { value: way }, spent: { value: 0 }, feather: { value: g.kind === 'hands' ? 1 : 0 } }, vertexShader: VERT, fragmentShader: FRAG(light),
      // blended, yet drawn with the solid things: the water comes over it as over the wall
      blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(geometry, material); mesh.matrixAutoUpdate = false; mesh.renderOrder = 1; group.add(mesh);
    return { g, mesh, x: g.x + ox, y: g.y, z: g.z + oz, read: 0, gone: 0, changed: false, seen: false };
  });
  let clock = 0;
  return {
    group, list, all,
    update(dt, P, sees) {
      if ((clock += dt) < 0.15) return false;
      const step = clock; let news = false; clock = 0;
      for (const q of all) {
        // (a place one has been to: its plate goes dim, while one does not look)
        if (q.g.to && !q.been && Math.hypot(q.g.to[0] + ox - P.x, q.g.to[1] + oz - P.z) < 12) { q.been = true; q.mesh.material.uniforms.spent.value = 1; }
        if (!(q.g.then || q.g.kind === 'eyes') || (q.changed && q.g.kind !== 'eyes')) continue;
        const dx = q.x - P.x, dy = q.y - P.y, dz = q.z - P.z, d = Math.hypot(dx, dy, dz) || 1;
        if (d > 60 && !q.read) continue;
        const look = (dx * P.ahead[0] + dy * P.ahead[1] + dz * P.ahead[2]) / d, open = d < 60 && sees(q.x + q.g.n[0] * 0.3, q.y + q.g.n[1] * 0.3, q.z + q.g.n[2] * 0.3);
        q.seen = open && look > OUT;
        if (open && look > IN && d < NEAR) q.read += step;
        q.gone = q.seen ? 0 : q.gone + step;
        if (q.read < READ || q.gone < GONE) continue;
        if (q.g.then) { q.mesh.geometry.dispose(); q.mesh.geometry = build(q.g, saidBy(q.g, true), ox, oz).geometry; } else {
          // (they look at where one is, but never while one sees them move)
          const { r, u, n } = q.g, v = [-dx, -dy, -dz], dot = (a) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
          q.mesh.material.uniforms.gaze.value.set(dot(r) + q.g.w / 2, dot(u) + q.g.h / 2, Math.abs(dot(n)), 1);
        }
        news ||= !q.changed; q.changed = true;
      }
      return news;
    },
    dispose() { group.removeFromParent(); for (const q of all) { q.mesh.geometry.dispose(); q.mesh.material.dispose(); } },
  };
}
