// STAGE 5, putting together (docs/project-rules.md〈模組邊界〉). Joins the parts and works out no shape of its own
// /field.html: the continuous pool world of js/field.js, as a game (field-game.js). With ?seed= straight into that world: &at=x,y,z,yaw,pitch (y: the floor) &shot=1
// (no mouse hint, one pixel per pixel). The world is built and lit by js/field-worker.js; chunks of 16 x 16 m are
// meshed here a few milliseconds a frame, nearest first (js/field-mesh.js).
import * as THREE from 'three';
import { Field } from '/v1js/field.js';
import { World } from '/v1js/field-world.js';
import { areaPlan, awayFrom, sideTo, PITCH, EXIT_MARK, markArea, HALLS, DEFAULT_HALLS, parseHalls, isDefaultHalls, hallKind } from '/v1js/field-areas.js';
import { Ride, mouthAt } from '/v1js/field-ride.js';
import { Walker } from '/v1js/field-walker.js';
import { Input } from '/v1js/input.js';
import { Signs } from '/v1js/field-signs.js';
import { beenIn } from './field-rounds.js';
import { Course } from '/v1js/field-course.js';
import { follow as followWay, spanId, ahead, reached } from '/v1js/field-ways.js';
import { clear } from '/v1js/field-sight.js';
import { HALF, EXIT_W, SIGN_H } from '/v1js/field-size.js';
import { FieldAudio } from './field-audio.js';
import { Music } from './field-music.js';
import { Sounds } from './field-sound.js';
import { boxAt, TOP, CELL_Y } from '/v1js/field-light.js';
import { giantMesh } from './field-giants-mesh.js';
import { muralMesh } from './field-murals-mesh.js';
import { floatsMesh } from './field-floats-mesh.js';
import { propsMesh } from './field-props-mesh.js';
import { bodiesOf, roomsOf } from '/v1js/field-props.js';
import { Dread, curve } from '/v1js/field-dread.js';
import { Anomalies } from './field-anomaly.js';
import { Finale } from './field-finale.js';
import { Figure, RULES as FIGURE } from './field-figure.js';
import { Post } from './field-post.js';
import { Lens } from './field-lens.js';
import { Arrivals } from './field-arrive.js';
import { fullscreen, shake, awake } from './field-phone.js';
import { follow as holdOff, gridOf, around } from '/v1js/field-eye.js';
import { settings } from './field-settings.js';
import { Pace, levelsFor } from './field-pace.js';
import { openGame } from './field-game.js';
import { startArea, worldVersion } from './field-start.js';
import { areaKey, keptArea, keepArea, shrink } from './field-kept.js';
import { Stock } from './field-stock.js';
import { Loading, Making, told } from './field-progress.js';
import { EN, t } from './field-lang.js';
import { groundOf } from './field-walk.js';
import { ALL } from '/v1js/styles/index.js';
import { meshMarks, meshBeams, meshHallWater, meshSigns, CHUNK, KIND } from './field-mesh.js';
import { JUTS } from '/v1js/field-shape.js';
import { WALL_SHADE, COVE } from './field-wall-shade.js';
import { MADE, WIDE } from './field-made.js';
import { LOOKS, ZONES, MARKED, zoneAt, sheetOf } from '/v1js/field-looks.js';
import { themeOf, PLAIN } from '/v1js/field-themes.js';
import { Tune } from './field-tune.js';

const query = new URLSearchParams(location.search);
const shot = query.get('shot') === '1';
// all the styles of open space there are; &styles=a,b (or none) in the address: only those, for checks
const styles = query.has('styles') ? query.get('styles').split(',').filter((id) => ALL.includes(id)) : ALL;
// five hall archetypes for the five main-line slots; &halls=core,inverted,broken,ring,abyss overrides the default order
const halls = query.has('halls') ? parseHalls(query.get('halls')) : DEFAULT_HALLS;
const hallsKey = isDefaultHalls(halls) ? null : halls;
const space = query.get('space');   // one of js/spaces/ alone
const game = query.has('at') || shot || space ? null : await openGame(query.has('seed') ? Number(query.get('seed')) >>> 0 : null);   // null: no title, one is there at once
let seed = game ? game.seed : Number(query.get('seed') ?? 28) >>> 0;
const touch = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
const RADIUS = Number(query.get('radius')) || (touch ? 72 : 110), KEEP = 24, BUDGET = 5, LAMPS = 5, PANES = 4;

const note = document.getElementById('note'), hud = document.getElementById('hud'), jump = document.getElementById('jump'), joyEl = document.getElementById('joy');

// ---------- picture ----------
// a graphics chip that is part of the processor
const shared = (gl) => {
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  return /Intel(?!.*\bArc\b)|Radeon(?!.*\bRX\b).*Graphics/i.test(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '');
};
// Smooth edges cost a graphics chip that shares the computer's memory up to half of a frame, and they are had or not from the start on:
// so such a one goes without, unless a quality is chosen
function smoothEdges() {
  const quality = settings.get('quality');
  if (shot || touch || quality !== 'auto') return quality !== 'low';
  const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' }), smooth = !shared(gl);
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return smooth;
}
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('view'), antialias: smoothEdges(), powerPreference: 'high-performance' });
renderer.setPixelRatio(shot ? 1 : Math.min(devicePixelRatio, touch ? 1.25 : 1.5));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, 1, 0.05, 400);
camera.rotation.order = 'YXZ';

const NEUTRAL = [0.16, 0.17, 0.17, 0.3];   // rgb and haze while there is no box for this place yet
const uniforms = {
  time: { value: 0 }, fogFar: { value: RADIUS * 1.02 }, expo: { value: 1.6 },
  volA: { value: null }, volB: { value: null }, wetA: { value: null }, wetB: { value: null }, mistK: { value: 1 }, atA: { value: new THREE.Vector3() }, atB: { value: new THREE.Vector3() }, volSize: { value: new THREE.Vector3(1, 1, 1) },
  volMix: { value: 0 }, volHave: { value: 0 },
  // how badly one sees by now (js/field-dread.js)
  farK: { value: 1 }, nearK: { value: 1 }, dim: { value: 0 }, cold: { value: 0 }, flicker: { value: 1 }, crawl: { value: 0 }, dead: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) }, deadK: { value: [0, 0, 0, 0] },
  gelLow: { value: new THREE.Vector3(1, 1, 1) }, gelHigh: { value: new THREE.Vector3(1, 1, 1) }, lampOwn: { value: 0.72 },   // the colour a place is seen in (js/field-themes.js)
  tuneContrast: { value: 1 }, tuneLeast: { value: 1 }, tuneGloss: { value: 1 }, tuneShine: { value: 1 }, tuneNet: { value: 1 }, tuneMurk: { value: 1 },   // how strong it is set to be (field-tune.js)
  gateAt: { value: new THREE.Vector4(0, 0, 0, 0) },   // the shining arch on the bed of the abyss, and how much of it comes up through the water (field-finale.js)
  invPool: { value: new THREE.Vector4(0, 0, 0, 0) },   // nearest inverted ceiling pool [cx, waterY, cz, radius] for floor caustics
  looks: { value: null },   // what the places are made of, as numbers (js/field-looks.js sheetOf)
  sunk: { value: 0 }, seaY: { value: 0 },   // is the eye under water, and how high that stands
  camLight: { value: new THREE.Vector3(...NEUTRAL) }, camHaze: { value: NEUTRAL[3] },
  lampAt: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) }, lampCount: { value: 0 },
  paneAt: { value: Array.from({ length: PANES }, () => new THREE.Vector4()) }, paneSize: { value: Array.from({ length: PANES }, () => new THREE.Vector2()) }, paneCount: { value: 0 },
};

{
  const t = new THREE.DataTexture(sheetOf(), WIDE, LOOKS.length, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true; uniforms.looks.value = t;
}

// one light and one haze for walls, water and the background
const LIGHT = `
  precision highp sampler3D;
  uniform sampler3D volA, volB, wetA, wetB;
  uniform vec3 atA, atB, volSize, camLight, gelLow, gelHigh;
  uniform float lampOwn, tuneContrast, tuneLeast, tuneGloss, tuneShine, tuneNet, tuneMurk;
  uniform float sunk, seaY, mistK, volMix, volHave, camHaze, expo, fogFar, farK, nearK, dim, cold, flicker, time;
  uniform vec4 dead[4];
  uniform float deadK[4];
  // rgb: light in the cell; a: 1 well inside the box, 0 at its rim and beyond
  vec4 box(sampler3D vol, vec3 at, vec3 p) {
    vec3 u = (p - at) / volSize;
    vec4 t = textureLod(vol, u, 0.0);   // (plain texture() keeps the card from skipping what is not needed)
    t.rgb /= max(t.a, 0.004);
    vec2 rim = min(u.xz, 1.0 - u.xz) * volSize.xz;
    return vec4(t.rgb * t.rgb * ${TOP.toFixed(2)}, smoothstep(1.0, 10.0, min(rim.x, rim.y)));
  }
  // what is lit is lit and what is not falls away; the tint of the light is held back, so that white tiles stay white in it
  vec3 grade(vec3 c) {
    float l = dot(c, vec3(0.3, 0.55, 0.15));
    return mix(vec3(l), c, lampOwn) * pow(clamp(l * 5.0, 0.004, 3.0), 0.38 * tuneContrast);
  }
  // the share of the light that is left at p: all of it falls off with the eyes, and round a dead spot it is gone
  float left(vec3 p) {
    float k = flicker * (1.0 - 0.92 * dim);
    for (int i = 0; i < 4; i++) if (deadK[i] > 0.0) k *= 1.0 - deadK[i] * (1.0 - smoothstep(dead[i].w * 0.3, dead[i].w, distance(p, dead[i].xyz)));
    return k;
  }
  vec3 lightAt(vec3 p) {
    vec4 s = box(volA, atA, p);
    if (volMix > 0.0) s = mix(s, box(volB, atB, p), volMix);
    return grade(mix(camLight, s.rgb, s.a * volHave)) * left(p);
  }
  // exposed, and rolled off softly well below white: that is left to lamps, windows and what mirrors them
  vec3 tone(vec3 c) {
    c *= expo;
    const float knee = 0.52, most = 0.95;
    vec3 over = max(c - knee, 0.0);
    c = min(c, knee) + over * (most - knee) / (over + most - knee);
    // the filter of the place one is in, one for the whole picture. Lamps and windows do not come by here: they stay white
    // (what has a colour of its own keeps it: the green about the pools, the water, leaves)
    float most_ = max(c.r, max(c.g, c.b)), own = (most_ - min(c.r, min(c.g, c.b))) / max(most_, 0.001);
    vec3 gel = mix(gelLow, gelHigh, smoothstep(0.05, 0.62, dot(c, vec3(0.3, 0.55, 0.15))));
    return min(c * mix(gel, vec3(1.0), 0.8 * smoothstep(0.22, 0.5, own)), vec3(0.97));
  }
  vec3 hazeColour(vec3 there, vec3 dir, float dist) {
    float w = 0.5 * (1.0 - smoothstep(0.6, 0.95, dist / (fogFar * farK)));
    float low = mix(0.6, 1.0, smoothstep(-0.85, 0.12, dir.y));
    vec3 tint = mix(vec3(0.94, 1.0, 1.03), vec3(0.74, 0.87, 0.98), cold);
    float hold = mix(0.85, 0.66, cold);
    return tone(mix(grade(camLight) * flicker * (1.0 - 0.92 * dim), there, w) * tint * low * hold);
  }
  float hazeAmount(float dist) {
    float h = camHaze;
    float baseStart = mix(30.0, 8.0, h), baseEnd = max(baseStart + 4.0, fogFar * mix(1.0, 0.75, h));
    float edge = smoothstep(baseStart, baseEnd, dist);
    float start = baseStart * nearK, end = max(start + 6.0, baseEnd * farK);
    float close = smoothstep(start, end, dist) * 0.62;
    float deep = max(dist - start * 0.4, 0.0);
    float veil = 0.42 * h * h * deep / (deep + 18.0 * farK);
    float haze = max(edge, close);
    return 1.0 - (1.0 - haze) * (1.0 - veil);
  }
  // near water: x how much of its light gets there, y how much mist hangs there
  vec2 wetIn(sampler3D wet, sampler3D vol, vec3 at, vec3 p) {
    vec3 u = (p - at) / volSize;
    vec2 rim = min(u.xz, 1.0 - u.xz) * volSize.xz;
    return textureLod(wet, u, 0.0).rg / max(textureLod(vol, u, 0.0).a, 0.12) * smoothstep(1.0, 10.0, min(rim.x, rim.y));
  }
  vec2 wetAt(vec3 p) {
    vec2 w = wetIn(wetA, volA, atA, p);
    if (volMix > 0.0) w = mix(w, wetIn(wetB, volB, atB, p), volMix);
    return min(w, 1.0) * volHave;
  }
  // the net of light that ripples throw: bright threads that part and close again. sharp: narrow ones;
  // soft: how far each runs out into the light about it, or its middle would be a line as thin as a hair
  float net(vec2 p, float sharp, float soft) {
    float t = time * 0.6;
    vec2 w = p + 0.55 * vec2(sin(p.y * 1.31 + t) + sin(p.x * 0.67 - t * 0.8), sin(p.x * 1.13 - t * 0.9) + sin(p.y * 0.59 + t * 0.7));
    float a = abs(sin(w.x * 1.27 + 1.3 * sin(w.y * 0.83 + t * 0.7))), b = abs(sin(w.y * 1.41 + 1.3 * sin(w.x * 0.91 - t * 0.6))), c = abs(sin((w.x + w.y) * 0.97 + 1.1 * sin((w.x - w.y) * 0.71 + t)));
    vec3 near = pow(max(vec3(0.0), 1.0 - sqrt(vec3(a, b, c) * vec3(a, b, c) + soft)), vec3(sharp));
    return near.x + near.y + 0.8 * near.z;
  }
  // the same light on a wall or a ceiling, so far out of focus that it has no line and no edge: one only sees it stir.
  // It swings about 0.7; only what is over that is light
  float glimmer(vec2 p) {
    float t = time * 0.9;
    return 0.7 + 0.5 * sin(p.x * 2.1 + t + 1.3 * sin(p.y * 1.2 - t * 0.7)) * sin(p.y * 1.8 - t * 0.8 + 1.1 * sin(p.x * 0.9 + t * 0.5))
      + 0.3 * sin((p.x + p.y) * 1.3 - t * 1.4 + sin((p.x - p.y) * 1.1 + t));
  }
  // seen through water: red goes first, then all of it, and the water itself takes the light of where one is. shines: 0..1, it
  // gives light of its own and is seen farther off
  float shines = 0.0;
  vec3 drowned(vec3 colour, vec3 ray, float dist) {
    if (sunk <= 0.0) return colour;
    float up = ray.y, w = up > 0.001 ? min(1.0, (seaY - cameraPosition.y) / up) * dist : dist;
    vec3 body = tone(grade(camLight) * flicker * vec3(0.20, 0.62, 0.66)) * 0.8 + vec3(0.002, 0.010, 0.012);
    vec3 through = colour * (1.0 + 0.3 * shines) * exp(-w * mix(vec3(0.17, 0.045, 0.04), vec3(0.006, 0.006, 0.010), shines));
    return mix(colour, mix(body, through, exp(-w * mix(0.12, 0.016, shines))), sunk);
  }
  // the mist between the eye and what it sees, thicker and thinner as it drifts
  vec3 misted(vec3 colour, vec3 ray, float dist, vec3 there) {
    colour = drowned(colour, ray, dist);
    if (mistK <= 0.0 || volHave <= 0.0 || sunk > 0.5) return colour;
    float len = min(dist, 26.0), sum = 0.0, start = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    for (int i = 0; i < 4; i++) {
      vec3 p = cameraPosition + ray / dist * len * (float(i) + start) * 0.25;
      sum += wetAt(p).y * (0.5 + 0.5 * sin(p.x * 0.52 + time * 0.11 + 1.7 * sin(p.z * 0.37 - time * 0.07)) * sin(p.z * 0.61 - time * 0.09 + 1.3 * sin(p.y * 1.4 + p.x * 0.29)));
    }
    return mix(colour, tone(mix(grade(camLight) * flicker * (1.0 - 0.92 * dim), there, 0.35) * vec3(1.5, 1.55, 1.56) + 0.004), 0.75 * (1.0 - exp(-sum * 0.25 * len * 0.13)) * mistK);
  }
  uniform vec4 lampAt[${LAMPS}], paneAt[${PANES}];
  uniform vec2 paneSize[${PANES}];
  uniform int lampCount, paneCount;
  // is there solid at p? The box of light knows which cells hold air
  float airAt(vec3 p) {
    vec3 u = (p - atA) / volSize;
    return volHave > 0.0 && all(greaterThan(u, vec3(0.0))) && all(lessThan(u, vec3(1.0))) ? smoothstep(0.28, 0.6, textureLod(volA, u, 0.0).a) : 1.0;
  }
  // the light a little way along a look, or before the first wall that way: never that of the room behind it
  vec3 lightAlong(vec3 p, vec3 r, float len) {
    vec3 at = p;
    float open = 1.0;
    for (int i = 1; i <= 4; i++) { vec3 to = p + r * len * float(i) * 0.25; open *= airAt(to); at = mix(at, to, open); }
    return lightAt(at);
  }
  // how much of a lamp or a window is met by a look from p along r; blur widens its edge with the way there
  float glints(vec3 p, vec3 r, float blur) {
    float g = 0.0, len = 0.0;
    if (r.y > 0.03) {
      float k = 1.0 / r.y;
      vec2 go = r.xz * k;
      for (int i = 0; i < ${LAMPS}; i++) {
        if (i >= lampCount) break;
        float up = lampAt[i].y - p.y;
        vec2 o = p.xz + go * up - lampAt[i].xz;
        float size = abs(lampAt[i].w), soft = 0.1 + 2.0 * blur * up * k;
        float one = up > 0.0 ? clamp((size - sqrt(dot(o, o)) * 0.9) / soft + 0.5, 0.0, 1.0) * size / (size + 0.5 * soft) : 0.0;
        if (one > g) { g = one; len = up * k; }
      }
    }
    for (int i = 0; i < ${PANES}; i++) {
      if (i >= paneCount) break;
      vec4 w = paneAt[i];
      vec3 d = p - w.xyz;
      bool alongX = abs(w.w) > 1.5;   // w: 1 a pane facing along x, 2 along z, its sign the way it faces
      float to = alongX ? r.z : r.x, t = -(alongX ? d.z : d.x) / to;
      if (t < 0.03 || to * w.w > 0.0) continue;
      vec3 h = d + r * t;
      vec2 m = clamp((paneSize[i] - abs(vec2(alongX ? h.x : h.z, h.y))) / (0.1 + 2.0 * blur * t) + 0.5, 0.0, 1.0);
      float one = m.x * m.y / (1.0 + blur * t);
      if (one > g) { g = one; len = t; }
    }
    // it must be in sight of this very place, not only of the eye
    if (g > 0.01) {
      float n = min(9.0, ceil(len / 1.2)), open = 1.0;
      for (float i = 1.0; i < n && open > 0.02; i += 1.0) { float t = len * i / n; if (t > 0.7 && len - t > 0.9) open *= airAt(p + r * t); }
      g *= open;
    }
    return g * g * (3.0 - 2.0 * g);
  }
  vec3 dither(vec3 c) { return c + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0; }`;

const radiusOf = (code) => `((${code}) == 1 ? ${JUTS[1].toFixed(4)} : (${code}) == 2 ? ${JUTS[2].toFixed(4)} : ${JUTS[3].toFixed(4)})`;   // of a corner that juts out (JUTS)
const VERTEX = `
  attribute float aKind; attribute vec4 aAO, aEx; attribute vec3 aSkin;
  flat varying int vLook; flat varying vec2 vPart;   // the look; the height its walls are divided from, and which part of it this is
  varying vec3 vWorld, vNormal; varying vec2 vUv; varying float vKind; varying vec4 vAO, vEx;
  flat varying highp float vBits;   // vAO.z as it is: so many bits do not stand being worked out between three corners
  centroid varying vec2 vIn;   // the uv, never from outside the face: at its very edge that would be the next tile's
  void main() {
    vWorld = position; vNormal = normal; vUv = vIn = uv; vKind = aKind; vAO = aAO; vBits = aAO.z; vEx = aEx; vLook = int(aSkin.x + 0.5); vPart = aSkin.yz;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (position - cameraPosition), 1.0);
  }`;
// a skylight is a round hole in the ceiling: the same test in both passes
const SHAPE = `float shaped(vec2 p, vec3 e) { vec2 q = abs(p) - e.xy + e.z; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - e.z; }
  // falling water, x down along it: streaks that run, 0..1
  float falls(vec2 p, float t) { return 0.5 + 0.28 * sin(p.y * 7.0 + 1.6 * sin(p.x * 1.5 - t * 6.5)) + 0.22 * sin(p.y * 17.0 + 2.2 * sin(p.x * 3.3 - t * 11.0 + p.y * 2.0)); }`;
const HOLE = `if (int(vKind + 0.5) == ${KIND.pane} && shaped(vUv, vEx.xyz) > 0.0) discard; ` + `if (vEx.w > 2.5 && distance(vWorld.xz, vEx.xy) < vEx.z) discard; if (int(vKind + 0.5) == ${KIND.slide} && vEx.w > 0.25 && vEx.w < 0.4 && falls(vUv, time) < 0.45 + (vEx.w - 0.3) * 8.0) discard;`;

const solidMaterial = new THREE.ShaderMaterial({
  uniforms, vertexShader: VERTEX,
  fragmentShader: `
    ${LIGHT}
    varying vec3 vWorld, vNormal; varying vec2 vUv; varying float vKind; varying vec4 vAO, vEx;
    centroid varying vec2 vIn;
    flat varying highp float vBits;
    uniform float crawl;
    flat varying vec2 vPart;
    ${MADE}
    ${SHAPE}
    float near(float d, float r) { float k = 1.0 - clamp(d / r, 0.0, 1.0); return k * k; }
    bool has(int bits, int n) { return (bits >> n & 1) == 1; }
    // The straightened walls beside this floor or ceiling, two at a corner (field-mesh.js, beside): the way from the nearest of each to
    // here, how far that is, and how far past its end; 99 off where there is none
    vec2 wallWay(int line) { return line > 4 ? vec2(line == 5 ? 1.0 : line == 7 ? -1.0 : 0.0, line == 6 ? 1.0 : line == 8 ? -1.0 : 0.0) : vec2((line - 1 & 1) == 1 ? 0.70711 : -0.70711, (line - 1 & 2) == 2 ? 0.70711 : -0.70711); }
    vec4 slant(int line, int ends, float at, vec2 p) {   // (at and p from the same place)
      bool even = line > 4;   // (a straight one)
      vec2 away = even ? vec2(line == 5 ? 1.0 : line == 7 ? -1.0 : 0.0, line == 6 ? 1.0 : line == 8 ? -1.0 : 0.0) : vec2((line - 1 & 1) == 1 ? 1.0 : -1.0, (line - 1 & 2) == 2 ? 1.0 : -1.0), run = vec2(away.y, -away.x);
      float k = even ? 1.0 : 0.70711, off = (dot(away, p) - at) * k, t = dot(run, vWorld.xz - floor(vIn) - 0.5) * k * k;
      float past = (t - clamp(t, float((ends & 31) - 16) * 0.25, float((ends >> 5 & 31) - 16) * 0.25)) / k;
      if (past == 0.0) return vec4(away * k, off, 0.0);
      vec2 to = (away * off + run * past) * k;
      return vec4(to / max(length(to), 0.001), length(to), abs(past));
    }
    vec4 one = vec4(0.0, 0.0, 99.0, 0.0), two = vec4(0.0, 0.0, 99.0, 0.0);   // set once for each pixel, and only where there is such a wall
    void slants() {
      if (vAO.x < 0.0 || vAO.y < 0.5) return;
      int bits = int(vAO.x + 0.5) >> 8, line = int(vAO.y + 0.5);
      one = slant(line & 15, int(vBits + 0.5) >> 4, vAO.w, vWorld.xz);
      if (bits == 0) return;
      vec2 p = vWorld.xz - floor(vIn) - 0.5;
      float at = float((bits >> 4) - 16) * 0.5;
      two = slant(bits & 15, line >> 4, at, p);
      if (line >> 20 > 0) {
        // the second, a straight one, ends in a rounded corner that juts out: round its end one goes about the middle of that arc
        int turn = line >> 14 & 63; float r = ${radiusOf('turn >> 1')}, way = (turn & 1) == 1 ? 1.0 : -1.0;
        vec2 n = wallWay(bits & 15), run = vec2(n.y, -n.x) * way, q = vec2(dot(n, p) - at + r, dot(run, p) - way * float((line >> ((turn & 1) == 1 ? 9 : 4) & 31) - 16) * 0.25 + r);
        if (q.x > 0.0 && q.y > 0.0) { float l = length(q); two = vec4((n * q.x + run * q.y) / l, max(0.0, l - r), two.w); }
      } else if (line >> 14 > 0) {
        // The corner between the two is rounded: beyond where its arc begins on both, how far that is. n: the way each wall looks,
        // d: how far off its line is, e: the way along it to the corner, r: of the arc
        vec2 n = wallWay(line & 15), m = wallWay(bits & 15);
        float d = dot(n, vWorld.xz) - vAO.w * ((line & 15) > 4 ? 1.0 : 0.70711), g = dot(m, p) - at * ((bits & 15) > 4 ? 1.0 : 0.70711), c = dot(n, m), s = 1.0 - c * c, cut = float(line >> 14) * 0.01, r = cut * sqrt((1.0 + c) / (1.0 - c));
        vec2 e = (m - c * n) / sqrt(s), q = ((d - c * g) * n + (g - c * d) * m) / s + r * n + cut * e;
        if (dot(q, e) > 0.0 && dot(q, n - c * m) > 0.0) { float l = length(q); one = vec4(q / l, max(0.0, l - r), 0.0); two.z = 99.0; return; }
        // (behind one of them, by the other: the back of a narrow wedge)
        if (one.z < -0.02) one.z = 99.0;
        if (two.z < -0.02) two.z = 99.0;
      }
      // round the end of one only the nearest counts; within an angle both do
      if (one.w > 0.0 || two.w > 0.0) { if (one.z > two.z) one.z = 99.0; else two.z = 99.0; }
    }
    // At corner i of a tile, if the wall that juts out there is rounded (field-mesh.js, arcsOf) and this place looks to its arc: the
    // way from that to here and how far it is, and those walls without the one the arc stands for
    bool arcAt(int i, inout int walls, out vec3 arc) {
      int size = int(vBits + 0.5) >> 14 + 2 * i & 3;
      if (vAO.x < 0.0 || size == 0) return false;
      float r = ${radiusOf('size')};
      int a = i == 0 || i == 3 ? 0 : 2, b = i < 2 ? 1 : 3, own = has(walls, a) ? a : has(walls, b) ? b : has(walls, 4 + i) ? 4 + i : -1;
      vec2 at = vec2(a == 0 ? 1.0 : 0.0, b == 1 ? 1.0 : 0.0), way = at * 2.0 - 1.0;
      if (own == a) way.y = -way.y; else if (own == b) way.x = -way.x; else if (own < 0) way = -way;   // (-1: in the square of the jutting wall itself)
      vec2 q = fract(vIn) - at - way * r;
      if (q.x * way.x > 0.0 || q.y * way.y > 0.0) return false;
      float l = length(q);
      arc = vec3(q / l, max(0.0, l - r));
      if (own >= 0) walls &= ~(1 << own);
      return true;
    }
    // contact shadow of a floor or ceiling tile: walls and steps beside it, column feet
    // (tread: one of the fine steps of a flight, whose edge is a third of a tile from the next)
    float flatShade(bool floorFace, bool tread) {
      vec2 f = fract(vIn), g = tread ? fract(vIn * 3.0) / 3.0 : f;
      int walls = int(vAO.x + 0.5), nose = int(vBits + 0.5);
      float d[4] = float[4](1.0 - f.x, 1.0 - f.y, f.x, f.y), to = tread ? 1.0 / 3.0 : 1.0, front[4] = float[4](to - g.x, to - g.y, g.x, g.y);
      float strength = floorFace ? 0.46 : 0.36, s = 1.0;
      vec3 arc;
      for (int i = 0; i < 4; i++) if (arcAt(i, walls, arc)) s *= 1.0 - strength * near(arc.z, 0.75);
      for (int i = 0; i < 4; i++) {
        if (has(walls, i)) s *= 1.0 - strength * near(d[i], 0.75);
        // the edge of a tread: a darker band
        if (floorFace && has(nose, i) && front[i] < 0.085) s *= 0.74;
      }
      if (one.z < 0.75) s *= 1.0 - strength * near(max(0.0, one.z), 0.75);
      if (two.z < 0.75) s *= 1.0 - strength * near(max(0.0, two.z), 0.75);
      // a solid corner touching only diagonally
      for (int i = 0; i < 4; i++) {
        int a = i == 0 || i == 3 ? 0 : 2, b = i < 2 ? 1 : 3;
        if (has(walls, 4 + i) && !has(walls, a) && !has(walls, b)) s *= 1.0 - strength * near(length(vec2(d[a], d[b])), 0.75);
      }
      if (vEx.w > 0.5 && vEx.w < 2.5) {
        vec2 q = vWorld.xz - vEx.xy;
        float from = (vEx.w < 1.5 ? length(q) : max(abs(q.x), abs(q.y))) - vEx.z;
        s *= 1.0 - 0.52 * near(from, 0.55);
      } else if (vEx.w > 3.5) s *= 1.0 - strength;
      return s;
    }
    // Towards a wall the plaster of the ceiling is hollowed a little: it stays flat, only its light bends. What stands upright is tiled up
    // to the ceiling, all of it: no plaster comes down a wall (user 2026-12-29)
    const float COVE = ${COVE};
    vec3 coveOfCeiling() {   // as a slant away from the walls about the tile
      vec2 f = fract(vIn), to = vec2(0.0);
      int walls = int(vAO.x + 0.5);
      vec3 arc;
      for (int i = 0; i < 4; i++) if (arcAt(i, walls, arc)) to += arc.xy * (1.0 - clamp(arc.z / COVE, 0.0, 1.0));
      if (has(walls, 0)) to.x -= 1.0 - clamp((1.0 - f.x) / COVE, 0.0, 1.0);
      if (has(walls, 1)) to.y -= 1.0 - clamp((1.0 - f.y) / COVE, 0.0, 1.0);
      if (has(walls, 2)) to.x += 1.0 - clamp(f.x / COVE, 0.0, 1.0);
      if (has(walls, 3)) to.y += 1.0 - clamp(f.y / COVE, 0.0, 1.0);
      if (one.z < COVE) to += one.xy * (1.0 - clamp(one.z / COVE, 0.0, 1.0));
      if (two.z < COVE) to += two.xy * (1.0 - clamp(two.z / COVE, 0.0, 1.0));
      // round an upright corner of the wall, and in the piece outside its arc
      for (int i = 0; i < 4; i++) {
        int a = i == 0 || i == 3 ? 0 : 2, b = i < 2 ? 1 : 3;
        if (!has(walls, 4 + i) || has(walls, a) || has(walls, b)) continue;
        vec2 off = f - vec2(a == 0 ? 1.0 : 0.0, b == 1 ? 1.0 : 0.0); float l = length(off);
        to += off / max(l, 0.001) * (1.0 - clamp(l / COVE, 0.0, 1.0));
      }
      if (vEx.w > 3.5) to += normalize(vWorld.xz - vEx.xy);
      return vec3(to.x, 0.0, to.y);
    }
    ${WALL_SHADE}
    uniform vec4 invPool;
    void main() {
      ${HOLE}
      int kind = int(vKind + 0.5);
      vec3 n = normalize(vNormal);
      bool level = abs(n.y) > 0.7;
      // down in the way out all that is under water is green, whichever way it looks; vEx.y > 2.5 marks deep-teal glazed hall tiles
      bool darkTeal = vEx.y > 2.5 && vEx.w < 0.5 && (kind == ${KIND.wall} || kind == ${KIND.floor} || kind == ${KIND.round} || kind == ${KIND.step});
      bool sea = !darkTeal && vEx.y > 1.5 && vEx.w < 0.5 && vWorld.y < vEx.x && (kind == ${KIND.wall} || kind == ${KIND.floor} || kind == ${KIND.ceiling} || kind == ${KIND.step});
      if (level && (kind <= ${KIND.ceiling} || (kind == ${KIND.step} && vAO.x >= 0.0))) slants();
      bool plaster = !sea && kind == ${KIND.ceiling};
      if (plaster) n = normalize(n + coveOfCeiling());
      float facing = n.y > 0.7 ? 1.0 : mix(0.8 + 0.11 * n.x + 0.05 * n.z, 0.74, clamp(-n.y, 0.0, 1.0));
      vec3 ray = vWorld - cameraPosition;
      float dist = length(ray);
      vec3 L = lightAt(vWorld + n * vec3(0.55, 0.45, 0.55));
      // What it is made of. On level ground by where it is in the world, on walls by the metres along them
      vec2 q = level && kind != ${KIND.round} ? vWorld.xz : vUv;
      if (crawl > 0.0 && !level) q += crawl * 0.2 * vec2(sin(time * 0.13 + vWorld.y * 0.9), sin(time * 0.09 + vWorld.x * 0.6 + vWorld.z * 0.4));
      float above = vWorld.y - vPart.x; int part = int(vPart.y + 0.5);
      vec4 cut = row(20);   // where the upper wall begins, the band and its height, how high the foot is
      int face_ = kind == ${KIND.ceiling} ? 4 : kind == ${KIND.round} || darkTeal ? 3 : part == 2 && !level ? 3 : level || kind == ${KIND.step} || kind == ${KIND.paint} ? 2 : above > cut.x ? 1 : 0;
      Made m = madeOf(face_, q, dist);
      vec2 fw = fwidth(q);
      // plain white tiles, whatever lies about them
      if (part == 3) { vec2 e = abs(fract(q * 3.0 - 0.5) - 0.5), g = (1.0 - smoothstep(vec2(0.016), vec2(0.016) + fw * 4.0, e)) * clamp(1.35 - fw * 8.0, 0.0, 1.0); m.mean = vec3(0.93, 0.95, 0.94); m.near = vec3(1.0 - 0.2 * max(g.x, g.y)); m.gloss = 0.7; }
      // the edge of a floor one sees from the side: one course of stone
      if (part == 1) { m.mean = row(3).rgb; m.near = vec3(0.94 + 0.1 * cloud(q * 1.3)); m.gloss = 0.2; m.lean = vec2(0.0); }
      if (!level && part != 1 && part != 3 && !sea) {
        vec4 stripe = row(21), foot = row(22);
        // a band all round the place at one height
        if (above > cut.y && above < cut.y + cut.z && (stripe.a > 0.5) == (face_ == 3)) { vec2 e = abs(fract(q * 18.0 - 0.5) - 0.5), g = (1.0 - smoothstep(vec2(0.05), 0.05 + fw * 24.0, e)) * clamp(1.3 - fw * 40.0, 0.0, 1.0); m.mean = stripe.rgb; m.near = vec3((0.9 + 0.3 * rnd(floor(q * 18.0))) * (1.0 - 0.3 * max(g.x, g.y))); m.gloss = 0.75; }
        // the pools are lined with something darker; or damp has crept up from the water
        if (foot.a > 0.5) { if (above < -0.02 && face_ == 0) { vec2 g = floor(q * 18.0); m.mean = foot.rgb; m.near = vec3(0.8 + 0.4 * mix(0.5, rnd(g), clamp(1.3 - max(fw.x, fw.y) * 40.0, 0.0, 1.0))); } }
        else if (cut.w > 0.0 && vEx.y > 0.5 && face_ == 0) { float h = vWorld.y - vEx.x + 0.3, creep = (1.0 - smoothstep(0.1, cut.w, h + 0.35 * (cloud(vec2(q.x * 1.6, 3.0)) - 0.5))) * smoothstep(0.25, 0.75, cloud(q * vec2(2.1, 1.1)) + 0.2); m.near = mix(m.near, m.near * foot.rgb / max(m.mean, 0.05), 0.72 * creep); }
      } else if (level && row(22).a > 0.5 && above < -0.3 && face_ == 2) { vec2 g = floor(q * 18.0); m.mean = row(22).rgb; m.near = vec3(0.8 + 0.4 * mix(0.5, rnd(g), clamp(1.3 - max(fw.x, fw.y) * 40.0, 0.0, 1.0))); }
      float grout = m.joint; m.gloss = min(1.0, m.gloss * tuneGloss);
      // glaze: no two tiles are set quite alike, and each is rounded off at its edge
      vec3 along = level ? vec3(1.0, 0.0, 0.0) : normalize(vec3(n.z, 0.0, -n.x)), up = level ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
      vec2 bent = m.lean;
      // (far away the tiles run together: a soft light on the wall, not single squares lit or dark)
      float even = 1.0 - 0.85 * smoothstep(5.0, 16.0, dist);
      // the light water throws on the walls and the ceiling about it. It is a share of the light there: none where it is dark
      if (dist < 34.0 && n.y < 0.5 && (plaster || kind == ${KIND.wall} || kind == ${KIND.round})) {
        float off = wetAt(vWorld + n * 0.6).x * (1.0 - smoothstep(20.0, 34.0, dist));
        if (off > 0.01) {
          // (seen from two fixed sides and run together where a wall turns: laid along the wall itself it would whirl round every column)
          float side = n.x * n.x / max(n.x * n.x + n.z * n.z, 0.0001), glow = 0.0;
          if (level) glow = glimmer(vWorld.xz * 0.95);
          else {
            if (side > 0.02) glow += side * glimmer(vec2(vWorld.z, vWorld.y * 0.6 + 7.0) * 1.05);
            if (side < 0.98) glow += (1.0 - side) * glimmer(vec2(vWorld.x + 11.0, vWorld.y * 0.6) * 1.05);
          }
          // it comes and goes in patches
          float patchy = 0.5 + 0.5 * sin(vWorld.x * 0.31 + time * 0.13 + 1.4 * sin(vWorld.z * 0.23)) * sin(vWorld.z * 0.27 - time * 0.11 + vWorld.y * 0.4);
          // (water throws light up there and never takes any away: dark patches between would be shadows of nothing)
          float thrown = glow - 0.7; thrown = 0.5 * (thrown + sqrt(thrown * thrown + 0.03));
          L *= 1.0 + off * (0.06 + 0.2 * patchy) * thrown;
        }
      }
      // cool aqua caustics cast downward from an inverted ceiling pool onto the dry floor & hall walls
      if (invPool.w > 0.5 && vWorld.y < invPool.y - 4.0) {
        float pd = length(vWorld.xz - invPool.xz);
        if (pd < invPool.w * 1.85) {
          float pFall = 1.0 - smoothstep(invPool.w * 0.68, invPool.w * 1.75, pd);
          if (level && n.y > 0.7 && kind == ${KIND.floor}) {
            float cNet = net(vWorld.xz * 0.82, 3.2, 0.032);
            float cNet2 = net(vWorld.xz * 0.42 + vec2(3.1, -1.7), 2.4, 0.055);
            L *= 1.0 + pFall * (0.48 * cNet + 0.24 * cNet2) * vec3(0.55, 1.08, 1.32);
          } else if (!level && (kind == ${KIND.wall} || kind == ${KIND.round})) {
            float wFall = pFall * smoothstep(invPool.y - 26.0, invPool.y - 4.0, vWorld.y);
            float side = n.x * n.x / max(n.x * n.x + n.z * n.z, 0.0001);
            float wg = side * glimmer(vec2(vWorld.z, vWorld.y * 0.55 + 5.0) * 0.9) + (1.0 - side) * glimmer(vec2(vWorld.x + 9.0, vWorld.y * 0.55) * 0.9);
            float wt = max(0.0, wg - 0.68);
            L *= 1.0 + wFall * 0.28 * wt * vec3(0.68, 1.06, 1.24);
          }
        }
      }
      vec3 look = ray / dist, bump = normalize(n + (along * bent.x + up * bent.y) * even), thrown = reflect(look, bump);
      bool glazed = (!plaster || m.gloss > 0.3) && (kind == ${KIND.ceiling} || kind == ${KIND.step} || kind == ${KIND.floor} || kind == ${KIND.wall} || kind == ${KIND.round} || kind == ${KIND.paint} || sea);
      float band = 0.0;
      if (sea) band = 1.0; else if (!darkTeal && (kind == ${KIND.wall} || (kind == ${KIND.step} && !level)) && vEx.y > 0.5) band = step(vEx.x - 0.4, vWorld.y) * step(vWorld.y, vEx.x);

      float shade = facing;
      if (kind == ${KIND.floor} || kind == ${KIND.ceiling}) shade *= flatShade(kind == ${KIND.floor}, false);
      else if (kind == ${KIND.wall} || kind == ${KIND.round}) shade *= wallShade();
      else if (kind == ${KIND.step}) shade *= !level ? riserShade() : vAO.x < 0.0 ? 1.0 : flatShade(true, true);
      // (only a touch of it: what is dark is so because no lamp shines there, and a wide grey rim along every wall would look like dirt)
      shade = mix(facing, shade, 0.6);

      // the eye finds the floor at arm's length even where no light is
      vec3 sight = vec3(0.022, 0.027, 0.030) * (1.0 - smoothstep(1.0, 9.0, dist));
      vec3 tile = m.mean, surface3 = m.near;
      if (band > 0.0) {
        // mosaic: small stones, each of its own depth. Down in the way out it is green, in a pool the colour of its water
        vec2 g = floor(q * vec2(6.0, 5.0)); float own = rnd(g) - 0.5, seen = clamp(1.3 - max(fw.x, fw.y) * 12.0, 0.0, 1.0);
        vec2 e = abs(fract(q * vec2(6.0, 5.0) - 0.5) - 0.5), j = (1.0 - smoothstep(vec2(0.03), 0.03 + fw * 8.0, e)) * seen;
        tile = sea ? vec3(0.07, 0.36, 0.33) : mix(row(24).rgb, row(23).rgb, 0.3);
        surface3 = vec3((1.0 + 0.36 * own * seen) * (1.0 - 0.3 * max(j.x, j.y))); m.gloss = 0.75;
      }
      float surface = dot(surface3, vec3(0.3, 0.55, 0.15));
      // (joints and shadows after the exposure: they must not drown where it is bright)
      vec3 colour = tone(tile * mix(1.0, shade, 0.5) * (L + sight + 0.003)) * surface3 * (shade / mix(1.0, shade, 0.5));
      // Nobody is to walk where nothing can be made out: near the feet a floor is never darker than so much (js/field-looks.js least)
      if (level && n.y > 0.7 && (kind == ${KIND.floor} || kind == ${KIND.step})) { float l = dot(colour, vec3(0.3, 0.55, 0.15)), want = tuneLeast * row(25).a * (1.0 - 0.45 * smoothstep(7.0, 13.0, dist)) * (1.0 - smoothstep(14.0, 24.0, dist)) * (0.8 + 0.2 * shade) * (1.0 - dim) * flicker * min(1.0, 0.35 + surface * 0.65); if (l < want) colour = mix(colour * min(want / max(l, 0.001), 3.0), want * mix(vec3(0.95, 1.02, 1.05), tile / max(dot(tile, vec3(0.3, 0.55, 0.15)), 0.01), 0.5), 0.6); }
      float haze = hazeAmount(dist);
      if (kind == ${KIND.floor}) {
      } else if (kind == ${KIND.paint}) {
        // the way keeps a glow of its own whatever the light does
        vec3 clay = vec3(0.70, 0.31, 0.21) * surface;
        colour = max(tone(clay * (L + sight)), clay * 0.56);
        haze *= 0.5;
      } else if (kind == ${KIND.pane}) {
        // looking into the depth of the wall: one meets the glass (or dark tunnel void when vEx.w < -0.5), or the side of the hole first
        vec3 along2 = vec3(abs(n.z), 0.0, abs(n.x)), into = ray / dist;
        float inward = max(0.05, -dot(into, n));
        vec2 slide = vec2(dot(into, along2), into.y) / inward;
        if (vEx.w < -0.5) {
          // giant dark recessed opening in a tall shaft wall: 3D parallax tiled tunnel receding into pitch-black abyss
          float deep = 4.8;
          if (shaped(vUv + slide * deep, vEx.xyz) > 0.0) {
            float a = 0.0, b = deep;
            for (int i = 0; i < 8; i++) { float m = (a + b) * 0.5; if (shaped(vUv + slide * m, vEx.xyz) > 0.0) b = m; else a = m; }
            vec2 hit = vUv + slide * a;
            float sideHit = step(abs(hit.x) - vEx.x, abs(hit.y) - vEx.y);
            vec2 tuv = mix(vec2(a, hit.y), vec2(hit.x, a), sideHit) * vec2(3.0, 2.5);
            vec2 e = abs(fract(tuv - 0.5) - 0.5);
            float tLine = min(smoothstep(0.02, 0.08, e.x), smoothstep(0.02, 0.08, e.y));
            float fall = exp(-a * 0.85);
            colour = tone(vec3(0.58, 0.62, 0.65) * (L + sight * 0.25 + 0.002)) * (0.85 + 0.15 * tLine) * fall + vec3(0.002, 0.003, 0.005) * (1.0 - fall);
          } else {
            colour = vec3(0.002, 0.003, 0.005);
          }
          haze *= 0.2;
        } else {
          float deep = 0.34;
          vec3 white = mix(row(26).rgb, vec3(1.0, 0.96, 0.84), sunk);
          shines = sunk;   // (through water a window is seen farther than what it lights)
          colour = white;
          if (shaped(vUv + slide * deep, vEx.xyz) > 0.0) {
            float a = 0.0, b = deep;
            for (int i = 0; i < 6; i++) { float m = (a + b) * 0.5; if (shaped(vUv + slide * m, vEx.xyz) > 0.0) b = m; else a = m; }
            colour = mix(vec3(0.62, 0.65, 0.60), vec3(0.93, 0.95, 0.90), a / deep);
          } else if (vEx.w > 0.5 && abs(vUv.y + slide.y * deep) < 0.03) colour = vec3(0.45, 0.48, 0.46);
          haze *= 0.25;
        }
      } else if (kind == ${KIND.lamp}) {
        colour = min(vec3(1.0), mix(vec3(0.96), row(27).rgb, 0.6) * (0.72 + 0.28 * min(1.0, row(27).a)) + tone(L) * 0.12);
        haze *= 0.4;
      } else if (kind == ${KIND.trim}) {
        colour = tone(vec3(0.46, 0.52, 0.52) * facing * (L + sight + 0.002));
      } else if (kind == ${KIND.tube}) {
        // the shaft of a skylight (and its top pane, vEx.x > 0.5): lit from above, dimmed and hazed with the room
        // vEx.y > 0.5 marks bright hall skylights (skylight hall, core ring & well) that stay luminous white
        float up = clamp((vWorld.y - vAO.x) / max(vAO.y - vAO.x, 0.1), 0.0, 1.0);
        if (vEx.y > 0.5) {
          float hi = clamp(vEx.y, 0.0, 1.0);
          vec3 skyW = vec3(1.0, 1.0, 0.99);
          vec3 base = vEx.x > 0.5 ? skyW : mix(vec3(0.70, 0.76, 0.78), skyW, up) * mix(surface, 1.0, 0.55);
          colour = mix(mix(base, tone(base * (0.65 + 0.35 * L)), 0.45), base, hi) * flicker * (1.0 - 0.55 * dim);
          haze *= vEx.x > 0.5 ? 0.15 : 0.35;
          shines = vEx.x > 0.5 ? hi : 0.0;
        } else {
          vec3 base = vEx.x > 0.5 ? vec3(0.92, 0.95, 0.93) : mix(vec3(0.50, 0.57, 0.58), vec3(0.92, 0.95, 0.93), up * up) * surface;
          colour = mix(base, tone(base * (0.65 + 0.35 * L)), 0.45) * flicker * (1.0 - 0.55 * dim);
        }
      } else if (kind == ${KIND.door}) {
        if (vEx.w > 0.5) {
          // the line of light round the arch at the bottom of the abyss: it breathes slowly, and is seen from the board through all that water
          colour = vec3(0.30, 0.90, 0.95) * vEx.y * (0.82 + 0.18 * sin(time * 0.8 + vEx.x)) * flicker;
          haze *= 0.12; shines = 1.0;
        } else {
          colour = vec3(1.0, 0.93, 0.74) * (0.9 + 0.1 * sin(vWorld.y * 1.7 - time * 1.4));
          haze *= 0.3; shines = 1.0;
        }
      } else if (kind == ${KIND.sphere}) {
        float rim = 1.0 - abs(dot(n, ray / dist));
        colour = tone(vec3(0.95) * (0.7 + 0.3 * n.y) * (L * 1.3 + 0.16)) + 0.16 * rim * rim;
        haze *= 0.6;
      }
      if (kind == ${KIND.slide}) {
        // moulded plastic: deep in colour, a clear skin over it, and thin enough for light to come through
        bool within = vEx.w > 0.5;
        vec3 gel = vEx.rgb, look = ray / dist;
        // (never quite even, as moulded things are)
        vec3 bump = normalize(n + 0.028 * vec3(sin(vUv.x * 5.1 + vUv.y * 7.0), sin(vUv.x * 3.7 - vUv.y * 4.0), sin(vUv.x * 6.3 + vUv.y * 3.0)));
        vec3 air = lightAt(vWorld + n * (within ? -0.55 : 0.5));
        float joint = abs(fract(vUv.x / 1.4 + 0.5) - 0.5) * 1.4, seam = 1.0 - 0.5 * (1.0 - smoothstep(0.012, 0.012 + fwidth(vUv.x) * 1.5 + 0.004, joint));
        float under = 1.0 - smoothstep(0.10, 0.30, abs(vUv.y));   // where the water runs
        if (within) {
          float glow = 0.55 + 0.45 * max(-n.y, 0.0);   // what comes through from above
          colour = tone(gel * (air * glow * 0.85 + sight * 1.5 + 0.004)) * seam;
          // the skin and the film of water mirror the way ahead
          float edge = 1.0 - clamp(-dot(bump, look), 0.0, 1.0), run = 0.5 + 0.25 * sin(vUv.y * 46.0 + 1.1 * sin(vUv.x * 0.9 - time * 1.6)) + 0.25 * sin(vUv.y * 83.0 + 1.7 * sin(vUv.x * 1.7 - time * 2.9 + 1.3));
          vec3 ahead = tone(lightAt(vWorld + reflect(look, bump) * 1.2) * mix(vec3(1.0), gel * 2.0, 0.5));
          colour = mix(colour, ahead, min(0.75, 0.05 + 0.6 * pow(edge, 4.0) + under * 0.16 * run));
          colour += ahead * under * 0.16 * smoothstep(0.62, 0.98, run) * (0.6 + 0.4 * sin(vUv.x * 2.3 - time * 5.0 + vUv.y * 21.0)) * clamp(1.4 - fwidth(vUv.y) * 60.0, 0.0, 1.0);
        } else {
          vec3 thrown = reflect(look, bump);
          float edge = 1.0 - clamp(-dot(bump, look), 0.0, 1.0), f = 0.045 + 0.7 * pow(edge, 5.0), round = 0.62 + 0.38 * n.y;
          if (vEx.w > 0.1) { gel *= 0.62 + 0.55 * falls(vUv * vec2(1.0, 2.0), time); seam = 1.0; round = 0.9; }   // water, not plastic
          colour = tone(gel * (air * mix(round, 1.0, 0.35) * 1.15 + sight)) * seam;
          colour = mix(colour, tone(lightAlong(vWorld + n * 0.3, thrown, 2.6)), f);
          colour += (vec3(1.0, 0.99, 0.95) - colour) * min(0.95, glints(vWorld + n * 0.03, thrown, 0.02) * 1.0 + 0.35 * glints(vWorld + n * 0.03, thrown, 0.16)) * min(1.0, 0.25 + dot(air, vec3(1.3, 2.4, 0.6)));
        }
      }
      if (glazed && dist < 30.0) {
        // what the glaze throws back: the room's light, and lamps and windows broken up tile by tile
        float edge = 1.0 - clamp(-dot(bump, look), 0.0, 1.0), f = (0.05 + 0.6 * edge * edge * edge * edge * edge) * (0.2 + 1.1 * m.gloss);
        // (a dark place mirrored in a lit wall is no more than a breath on it, or a rounded corner beside a stairwell gets a black smear)
        if (f > 0.05 && dist < 30.0) colour = mix(colour, max(tone(lightAlong(vWorld + n * 0.6, thrown, 2.2)), colour * 0.82), f * (1.0 - 0.7 * grout) * 0.8 * (1.0 - smoothstep(18.0, 30.0, dist)));
        // floors are the duller glaze; out of reach of the eye the sparkle goes
        float reach = 1.0 - smoothstep(20.0, 30.0, dist);
        if (reach > 0.0) {
          float here = min(1.0, 0.25 + dot(L, vec3(1.3, 2.4, 0.6))), dull = mix(0.2, 0.045, m.gloss) + 0.10 * (1.0 - even);
          colour += (vec3(0.97, 0.98, 0.94) - colour) * min(0.9, glints(vWorld + n * 0.02, thrown, dull) * (kind == ${KIND.floor} ? 0.15 + 0.6 * m.gloss : 0.1 + 1.05 * m.gloss)) * (1.0 - 0.8 * grout) * here * reach;
        }
      } else if (kind == ${KIND.trim}) {
        vec3 r = reflect(look, n);
        // steel: bright where it looks up, a dark core below
        colour = tone(L * vec3(0.95, 1.0, 1.0)) * mix(0.34, 1.15, smoothstep(-0.3, 0.9, n.y)) + 0.5 * glints(vWorld, r, 0.12);
      }
      colour = mix(colour, hazeColour(L, look, dist), haze);
      gl_FragColor = vec4(dither(misted(colour, ray, dist, L)), 1.0);
    }`,
});

// the solids' depth alone, drawn first: the light is then worked out once a pixel, however much stands behind it
const depthMaterial = new THREE.ShaderMaterial({
  colorWrite: false, uniforms: { time: uniforms.time }, vertexShader: VERTEX,
  fragmentShader: `uniform float time; varying vec3 vWorld; varying vec4 vEx; varying vec2 vUv; varying float vKind; ${SHAPE} void main() { ${HOLE} gl_FragColor = vec4(0.0); }`,
});

const MURK = '0.85';   // of the water: what a metre of it takes of the look
const waterMaterial = new THREE.ShaderMaterial({
  uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  vertexShader: `
    attribute float aDepth, aLook; varying vec3 vWorld; varying float vDepth; flat varying int vLook;
    void main() { vWorld = position; vDepth = aDepth; vLook = int(aLook + 0.5); gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (position - cameraPosition), 1.0); }`,
  fragmentShader: `
    ${LIGHT}
    ${MADE}
    varying vec3 vWorld; varying float vDepth;
    uniform vec4 gateAt;
    void main() {
      vec4 nearBy = row(23) * vec4(1.0, 1.0, 1.0, tuneMurk), deepDown = row(24) * vec4(1.0, 1.0, 1.0, tuneShine), more = row(25) * vec4(tuneNet, 1.0, 1.0, 1.0);   // its colour where it is shallow, murk | where it is deep, shine | the net, a glow of its own
      // bent a little, so that the ripples never line up into a lattice of spots
      vec2 p = vWorld.xz + 0.7 * vec2(sin(vWorld.z * 0.73 + time * 0.31) + sin(vWorld.x * 0.29 + vWorld.z * 0.41), sin(vWorld.x * 0.61 - time * 0.27) + sin(vWorld.z * 0.23 - vWorld.x * 0.37));
      float gx = 0.046 * cos(p.x * 3.3 + p.y * 1.1 + time * 1.3) + 0.024 * cos(p.x * 1.7 - p.y * 5.3 - time * 1.9);
      float gz = 0.046 * cos(p.y * 3.7 - p.x * 0.9 + time * 1.1) + 0.024 * cos(p.y * 1.9 + p.x * 5.9 + time * 1.7);
      vec3 ray = vWorld - cameraPosition;
      float dist = length(ray);
      vec3 v = -ray / dist;
      float calm = 1.0 / (1.0 + dist * 0.04);
      vec3 n = normalize(vec3(gx * calm, 1.0, gz * calm));
      float fresnel = 0.03 + 0.97 * pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 4.0);
      vec3 L = lightAt(vWorld + vec3(0.0, 0.6, 0.0));
      // How much of the water one sees goes by the way a look has through it down to the bed (bent where it goes in): a shallow
      // pool beside a deep one is the same water, only clearer, and the deep takes the colour out of it
      float way = vDepth / sqrt(1.0 - (1.0 - v.y * v.y) / 1.77), thick = 0.28 + 3.4 * nearBy.a;
      // (straight down into the last pool one is to see the arches on its bed)
      float subWindow = smoothstep(0.42, 0.82, abs(dot(n, v))) * smoothstep(3.0, 4.2, vDepth) * (1.0 - smoothstep(6.5, 8.5, vDepth));
      float alpha = min(mix(0.97, 0.48, subWindow), 1.0 - exp(-way * thick));
      vec3 body = mix(nearBy.rgb, deepDown.rgb, 1.0 - exp(-way * (0.3 + 1.6 * nearBy.a)));
      vec3 colour = tone(body * (L * 0.95 + 0.002)) + deepDown.rgb * more.y * (0.75 + 0.15 * sin(time * 0.5 + p.x * 0.3));
      alpha = max(alpha, more.y * 0.6);
      // on the bed of shallow water the same net, where the look through the surface meets it
      float bed = (1.0 - smoothstep(12.0, 26.0, dist)) * smoothstep(0.04, 0.25, vDepth) * exp(-vDepth * 0.9);
      if (bed > 0.01) {
        float lines = net((vWorld.xz - v.xz / max(v.y, 0.3) * vDepth * 0.7) * 1.5, 3.5, 0.02) * bed;
        lines *= more.x; colour += tone(L * mix(vec3(0.85, 1.0, 0.96), nearBy.rgb + 0.25, 0.35)) * lines * 0.24; alpha = min(0.95, alpha + lines * 0.12);
      }
      vec3 r = reflect(-v, n);
      // the mirror takes its light from a way along the reflected look
      // (it stops where it meets a wall, or it would fetch the colour of the place behind)
      vec3 base = lightAt(vWorld + vec3(0.0, 1.2, 0.0)) * 0.8, above = base;
      float far = 1.6 / max(r.y, 0.25);
      for (int i = 1; i <= 4; i++) {
        vec3 at = vWorld + vec3(0.0, 0.3, 0.0) + r * far * float(i) * 0.25;
        if (textureLod(volA, (at - atA) / volSize, 0.0).a < 0.6) break;
        above = max(lightAt(at), base);
      }
      // (the room it mirrors has the colour of its walls)
      vec3 mirror = tone(above * mix(vec3(0.95, 1.06, 1.08), row(1).rgb, 0.8) + 0.002);
      // lamps and windows are drawn out into long bent streaks, less so far away
      float glow = glints(vWorld, reflect(-v, normalize(vec3(n.x * 0.75, n.y, n.z * 0.75))), 0.015);
      mirror = mix(mirror, vec3(0.96, 0.98, 0.95), glow * 0.95);
      float shine = deepDown.a, k = clamp(fresnel * (0.5 + 0.75 * shine) + 0.10 * shine * shine + glow * 0.5, 0.0, 1.0);
      colour = mix(colour, mirror, k);
      alpha = clamp(max(alpha, k) + smoothstep(0.075, 0.11, gx + gz) * 0.1 * calm, 0.0, 0.95);
      float f = hazeAmount(dist);
      // what shines on the bed of the abyss comes up through the black water, where the look through the surface meets it
      if (gateAt.w > 0.0 && v.y > 0.0) {
        vec3 d = refract(-v, n, 0.75), q = vWorld + d * ((gateAt.y - vWorld.y) / min(d.y, -0.1)) - gateAt.xyz;
        float g = exp(-dot(q.xz, q.xz) / 7.0) * gateAt.w * (0.85 + 0.15 * sin(time * 0.8)) * (1.0 - 0.6 * k);
        colour += vec3(0.13, 0.50, 0.55) * g; alpha = max(alpha, 0.9 * min(1.0, g));
      }
      gl_FragColor = vec4(dither(misted(mix(colour, hazeColour(L, -v, dist), f), ray, dist, L)), mix(alpha, 1.0, f));
    }`,
});

// the glow a window throws on the wall round it
const glowMaterial = new THREE.ShaderMaterial({
  uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: VERTEX,
  fragmentShader: `varying vec2 vUv; varying vec4 vEx; varying vec3 vWorld; ${SHAPE}
    void main() { float d = shaped(vUv, vEx.xyz); if (d < 0.0) discard; float g = clamp(1.0 - d / 1.1, 0.0, 1.0); gl_FragColor = vec4(vec3(1.0, 1.0, 0.94) * g * g * g * 0.34 / (1.0 + distance(vWorld, cameraPosition) * 0.03), 1.0); }`,
});

// faint static daylight column falling from a giant skylight to the pool below
const beamMaterial = new THREE.ShaderMaterial({
  uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  vertexShader: `varying vec3 vWorld, vNormal; varying vec2 vUv;
    void main() { vWorld = position; vNormal = normal; vUv = uv; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (position - cameraPosition), 1.0); }`,
  fragmentShader: `${LIGHT} varying vec3 vWorld, vNormal; varying vec2 vUv;
    void main() {
      vec3 ray = vWorld - cameraPosition;
      float dist = length(ray);
      vec3 V = -ray / max(dist, 0.001);
      vec2 nh = normalize(vNormal.xz + vec2(1e-5, 0.0));
      float hlen = length(V.xz);
      float horiz = hlen > 0.02 ? abs(dot(nh, V.xz / hlen)) : 0.5;
      float rim = pow(horiz, 2.0);
      float vert = smoothstep(0.0, 0.05, vUv.y) * mix(0.76, 1.18, vUv.y);
      float close = smoothstep(1.2, 4.0, dist);
      float rays = 0.90 + 0.10 * sin(atan(vNormal.z, vNormal.x) * 8.0 + 0.3);
      float a = vUv.x * rim * vert * close * rays * 0.132 * flicker * (1.0 - 0.8 * dim);
      vec3 col = vec3(0.97, 0.995, 1.0) * a * (1.0 - hazeAmount(dist) * 0.3);
      gl_FragColor = vec4(col, 1.0);
    }`,
});

// downward-facing translucent turquoise water surface of an inverted ceiling pool
const invertedWaterMaterial = new THREE.ShaderMaterial({
  uniforms: { ...uniforms, black: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  vertexShader: `
    attribute float aDepth; varying vec3 vWorld; varying float vDepth;
    void main() { vWorld = position; vDepth = aDepth; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (position - cameraPosition), 1.0); }`,
  fragmentShader: `
    ${LIGHT}
    uniform float black; varying vec3 vWorld; varying float vDepth;
    void main() {
      vec2 p = vWorld.xz + 0.65 * vec2(sin(vWorld.z * 0.71 + time * 0.34) + sin(vWorld.x * 0.31 + vWorld.z * 0.43), sin(vWorld.x * 0.59 - time * 0.29) + sin(vWorld.z * 0.25 - vWorld.x * 0.39));
      float gx = 0.055 * cos(p.x * 3.1 + p.y * 1.1 + time * 1.35) + 0.028 * cos(p.x * 1.6 - p.y * 5.1 - time * 1.85);
      float gz = 0.055 * cos(p.y * 3.5 - p.x * 0.9 + time * 1.15) + 0.028 * cos(p.y * 1.8 + p.x * 5.7 + time * 1.65);
      vec3 ray = vWorld - cameraPosition;
      float dist = length(ray);
      vec3 v = -ray / max(dist, 0.001);
      float calm = 1.0 / (1.0 + dist * 0.025);
      vec3 n = normalize(vec3(gx * calm, -1.0, gz * calm));
      float ndv = clamp(abs(dot(n, v)), 0.0, 1.0);
      float fresnel = 0.08 + 0.82 * pow(1.0 - ndv, 3.2);
      vec3 L = lightAt(vWorld + vec3(0.0, 0.9, 0.0));
      float caust = net(vWorld.xz * 1.45, 3.8, 0.024);
      vec3 body = tone(vec3(0.07, 0.54, 0.66) * (L * 1.1 + 0.12)) + vec3(0.10, 0.25, 0.30) * caust * 0.32;
      vec3 sheen = tone(vec3(0.66, 0.93, 1.02) * (L * 1.0 + 0.16));
      vec3 colour = mix(body, sheen, fresnel * 0.62) + vec3(0.24, 0.38, 0.44) * smoothstep(0.068, 0.11, gx + gz) * calm;
      float alpha = clamp(0.38 + 0.34 * fresnel + 0.06 * caust, 0.34, 0.80);
      colour = mix(colour, tone(vec3(0.012, 0.03, 0.042)) + sheen * 0.1 * fresnel, black); alpha = mix(alpha, 0.93, black);
      float f = hazeAmount(dist) * 0.45;
      gl_FragColor = vec4(dither(mix(colour, hazeColour(L, -v, dist), f)), mix(alpha, 0.92, f));
    }`,
});

const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 24, 16), new THREE.ShaderMaterial({
  uniforms, side: THREE.BackSide, depthWrite: false,
  vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0); }',
  fragmentShader: `${LIGHT} varying vec3 vDir; void main() { gl_FragColor = vec4(dither(hazeColour(camLight, normalize(vDir), 1000.0)), 1.0); }`,
}));
sky.renderOrder = 1; sky.frustumCulled = false;   // after the solids, into what they left open
scene.add(sky);

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---------- the world ----------
const secs = () => performance.now() / 1000, began = performance.now();
// what is being loaded, and how far on it is: on the title, in the dark one is set down out of, or on the bare page
const loading = new Loading();
function showLoading() {
  const at = loading.read(secs());
  if (!at) return;
  if (game) game.title.loading(told(at, t), at.share); else note.textContent = `${told(at, t)}…`;
}
setInterval(showLoading, 100);
function fail(why) {
  loading.end();
  note.hidden = false;
  note.textContent = t('載入失敗，詳見主控台');
  game?.title.failed(t('載入失敗，請重新整理'));
  console.error('field:', why);
}
// ?areas=...: the world without end, one area after another, each made when one comes near it; else one closed square
const ENDLESS = Boolean(game) || query.has('areas');
let worker = null;
// the area a world begins in, from a new worker: made before if it is one of those a new game begins in, else made now
// (or on this machine before, or once more where neither is so). then: called as soon as the worker has been asked, with whether it is there already
async function firstArea(then = null) {
  worker?.terminate();
  loading.begin('fetch', secs());
  const made = ENDLESS && !space, before = made && String(styles) === String(ALL) && !hallsKey ? await startArea(seed) : null;
  const key = made && !before ? areaKey(await worldVersion(), seed, 0, 0, styles, hallsKey) : null, frozen = before ?? await keptArea(key), own = new Worker(new URL('./field-worker.js', import.meta.url), { type: 'module' }), making = new Making(secs());
  worker = own;
  if (!frozen) loading.begin('make', secs(), making);
  return new Promise((resolve) => {
    own.onerror = (e) => fail(e.message || 'worker error');
    own.onmessage = ({ data: m }) => { if (own !== worker) return; if (m.box) receive(m.box); else if (m.mesh) arrived.push(m); else if (m.bytes) keep(m); else if (m.to) making.step(m.from, m.to, secs()); else if (m.data) resolve(m); else fail(m.error); };
    own.postMessage({ seed, area: ENDLESS ? areaPlan(0, 0, halls) : null, styles, halls, keep: true, frozen, key, ...(space ? { space, vary: Number(query.get('vary')) || 0 } : {}) }, frozen ? [frozen] : []);
    then?.(Boolean(frozen));
  });
}
const keep = async (m) => keepArea(m.key, await shrink(m.bytes), facts());
// The shaders take seconds to be made ready, and whoever draws with one that is not waits for it, page and all. So they are asked for
// early, those of the walls and the water before there is a world, and nothing is drawn until they are there
let painted = false;
async function paint(...more) {
  painted = false;
  await Promise.race([Promise.all([[scene, camera], ...more].map(([what, by]) => renderer.compileAsync(what, by))), new Promise((done) => { setTimeout(done, 20000); })]);
  painted = true;
}
{
  const some = new THREE.Group(), none = new THREE.BufferGeometry();
  for (const m of [solidMaterial, depthMaterial, waterMaterial, invertedWaterMaterial, glowMaterial, beamMaterial]) some.add(new THREE.Mesh(none, m));
  renderer.compile(some, camera, scene); renderer.compile(sky, camera, scene);
}
const F = new World(), ground = groundOf(F);   // ground: as it is drawn, for the feet
// read: seconds it takes to read an area that is made, as last seen; made: how many have come, gone: how many were let go
const next = { read: 2, hitch: 0, made: 1, gone: 0, last: null };
let begin = null;
const begun = new Promise((done) => { begin = done; });   // the page is there, and the first area in it: others can be taken in
// One goes on far from the start: that area is asked for right away and not only when all is laid at the start. Two made at the same time
// take twice the room, though, and a phone may not have it: there the first has to be there before
const SPARE = !touch && navigator.hardwareConcurrency >= 4;
let stock = stockUp();
const first = await firstArea((there) => { if (game?.far && String(game.far) !== '0,0' && (there || SPARE)) stock.want(...game.far); });

// ---------- the box of light ----------
// One box is shown (old), a newer one fades in over it (next). Boxes are asked of the worker one at a time
const VN = touch ? 96 : 128, VY = touch ? 48 : 56;
const light = { old: null, next: null, coming: null, mix: 0, have: 0, pending: false, seen: null, adapted: null };
uniforms.volSize.value.set(VN, VY * CELL_Y, VN);
const off = (b, p) => [Math.max(Math.abs(p.x - b.x - VN / 2), Math.abs(p.z - b.z - VN / 2)), Math.abs(p.y - b.y - (VY * CELL_Y) / 2)];
const covers = (b, p) => { const [h, v] = off(b, p); return h < 30 && v < 16; };

function texture(box, data = box.data) {
  const t = new THREE.Data3DTexture(data, box.n, box.ny, box.n);
  if (data === box.wet) t.format = THREE.RGFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}
function show(slot, b) {
  const [vol, at, wet] = slot === 'old' ? ['volA', 'atA', 'wetA'] : ['volB', 'atB', 'wetB'];
  light[slot] = b;
  uniforms[vol].value = b?.tex ?? null; uniforms[wet].value = b?.damp ?? null;
  if (b) uniforms[at].value.set(b.x, b.y, b.z);
}
// A whole box at once holds the graphics card up for longer than a frame. So the textures of the box before last are used again and
// filled a few slices at a time (coming); only then the box is shown. Where there is no light yet it goes in at once
const spare = [], SLICES = 8, slab = new THREE.Box3();
const retire = (b) => { if (b) spare.push([b.tex, b.damp]); };
function receive(box) {
  light.pending = false;
  if (!covers(box, camera.position)) return;   // jumped away while it was made
  const pair = spare.pop();
  if (!pair) { settle({ ...box, tex: texture(box), damp: texture(box, box.wet) }); return; }
  const b = { ...box, tex: pair[0], damp: pair[1] };
  b.tex.image.data = box.data; b.damp.image.data = box.wet;
  if (!shot && light.old && covers(light.old, camera.position)) { light.coming = b; b.filled = 0; return; }
  b.tex.needsUpdate = b.damp.needsUpdate = true;
  settle(b);
}
function fill() {
  const b = light.coming, to = Math.min(b.n, b.filled + SLICES);
  slab.min.set(0, 0, b.filled); slab.max.set(b.n, b.ny, to);
  for (const t of [b.tex, b.damp]) renderer.copyTextureToTexture(t, t, slab, slab.min);
  b.filled = to;
  if (to < b.n) return;
  light.coming = null;
  if (covers(b, camera.position)) settle(b); else retire(b);
}
function settle(b) {
  const p = camera.position;
  if (light.old && covers(light.old, p)) { show('next', b); light.mix = 0; return; }
  retire(light.old); retire(light.next);
  show('next', null); show('old', b);
  light.mix = 0; light.have = shot ? 1 : Math.min(light.have, 0.001);
}
function ask() {
  const p = camera.position;
  if (light.pending || light.coming || light.next) return;
  if (light.old && !light.stale && covers(light.old, p)) { const [h, v] = off(light.old, p); if (h <= 10 && v <= 4) return; }
  const box = boxAt(p.x, p.y, p.z, VN, VY);
  if (light.old && !light.stale && box.x === light.old.x && box.y === light.old.y && box.z === light.old.z) return;
  light.pending = true; light.stale = false;
  worker.postMessage({ box, n: VN, ny: VY });
}

// the light [r, g, b, haze] of a box at a point, read between its cells as the shader does
function read(b, x, y, z) {
  const clamp = (v, n) => Math.min(n - 1, Math.max(0, v)), out = [0, 0, 0, 0];
  let w0 = 0;
  const u = x - b.x - 0.5, v = (y - b.y) / CELL_Y - 0.5, w = z - b.z - 0.5, i = Math.floor(u), j = Math.floor(v), k = Math.floor(w);
  for (let c = 0; c < 8; c++) {
    const a = c & 1, d = (c >> 1) & 1, e = c >> 2;
    const share = (a ? u - i : 1 - u + i) * (d ? v - j : 1 - v + j) * (e ? w - k : 1 - w + k);
    const at = (clamp(k + e, b.n) * b.ny + clamp(j + d, b.ny)) * b.n + clamp(i + a, b.n);
    for (let q = 0; q < 3; q++) out[q] += share * (b.data[at * 4 + q] / 255);
    out[3] += share * (b.haze[at] / 255);
    w0 += share * (b.data[at * 4 + 3] / 255);
  }
  const f = TOP / Math.max(w0, 0.004) ** 2;
  return [out[0] * out[0] * f, out[1] * out[1] * f, out[2] * out[2] * f, out[3] / Math.max(w0, 0.004)];
}

// How strong the filters and the light are (field-tune.js). ?panel=1: the panel in which they are set; shown: as far on as it is to look there, null as far as one is
const tune = new Tune(), TUNES = [['tuneContrast', 'contrast'], ['tuneLeast', 'least'], ['tuneGloss', 'gloss'], ['tuneShine', 'shine'], ['tuneNet', 'net'], ['tuneMurk', 'murk']];
let shown = null, letGo_ = false;
if (query.get('panel') === '1' && !shot) import('./field-tune-panel.js').then(({ openPanel }) => openPanel({ tune, names: ZONES.map((z) => t(z.name)), at: () => here.zone, progress: { get: () => dread?.D ?? 0, set: (v) => { shown = v; } }, free() { if (document.pointerLockElement) { letGo_ = true; input.exitLock(); } } }));

// how bright the picture is, as the player likes it: a phone starts brighter
let bright;
settings.watch('bright', (v) => { bright = v; });
// the light where the eye is: the haze follows it quickly, the eye's opening slowly
const luma = (c) => 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2];
const follow = (from, to, dt, tau) => from + (to - from) * (1 - Math.exp(-dt / tau));
function relight(dt) {
  const p = camera.position;
  ask();
  if (light.coming) fill();
  if (light.next) {
    light.mix = shot ? 1 : Math.min(1, light.mix + dt);
    if (light.mix >= 1) { retire(light.old); const b = light.next; show('next', null); show('old', b); light.mix = 0; }
  }
  if (light.old && covers(light.old, p)) light.have = Math.min(1, light.have + dt / 0.4);
  else light.have = 0;
  uniforms.volMix.value = light.mix;
  uniforms.volHave.value = light.have;
  if (!light.old || !covers(light.old, p)) return;
  let s = read(light.old, p.x, p.y, p.z);
  if (light.next) { const t = read(light.next, p.x, p.y, p.z); s = s.map((v, q) => v + (t[q] - v) * light.mix); }
  // the eye has just arrived somewhere: it is used to the place at once
  if (!light.seen) { light.seen = s.slice(); light.adapted = luma(s); }
  light.seen = light.seen.map((v, q) => follow(v, s[q], dt, 0.7));
  light.adapted = follow(light.adapted, luma(s), dt, 2.5);
  uniforms.camLight.value.set(light.seen[0], light.seen[1], light.seen[2]);
  uniforms.camHaze.value = Math.min(1, light.seen[3]);
  // (in a bright place the eye closes, more readily than it opens in a dark one: else all of it is white, and no lamp is seen to light anything)
  const wide = 0.72 / Math.max(0.02, light.adapted);
  uniforms.expo.value = bright * tune.of('expo') * Math.min(3, Math.max(0.3, wide ** (wide < 1 ? 0.95 : 0.75)));
}
const lit = () => Boolean(light.old && !light.next && !light.coming && light.have >= 1 && covers(light.old, camera.position));

// ---------- chunks ----------
const built = new Map();   // key -> { cx, cz, meshes, tris }
// Chunks are meshed beside the page, a few at a time, and only put into the scene here: one alone takes longer than a frame
let wanted = [], streamedAt = null, ready = false, whole = false, still = false;   // ready: all close by is there, whole: all in sight; still: there is no world
const arrived = [];
const asked = new Map(), buildTimes = [];   // asked: key -> how many areas had come

function geometry(B, names) {
  const g = new THREE.BufferGeometry();
  for (const [name, key, size] of names) g.setAttribute(name, new THREE.BufferAttribute(B[key], size));
  g.setIndex(new THREE.BufferAttribute(B.idx, 1));
  g.computeBoundingSphere();
  return g;
}
const SOLID = [['position', 'pos', 3], ['normal', 'nor', 3], ['uv', 'uv', 2], ['aKind', 'kind', 1], ['aAO', 'ao', 4], ['aEx', 'ex', 4], ['aSkin', 'skin', 3]];
const WATER = [['position', 'pos', 3], ['aDepth', 'depth', 1]], POOL = [...WATER, ['aLook', 'look', 1]];

function addMesh(g, material, order = 0) {
  const mesh = new THREE.Mesh(g, material);
  mesh.matrixAutoUpdate = false; mesh.renderOrder = order;
  scene.add(mesh);
  return mesh;
}
function addSolid(B) {
  const g = geometry(B, SOLID);
  return [addMesh(g, solidMaterial), addMesh(g, depthMaterial, -1)];
}
const hard = [], beams = [];   // the landmarks (for the eye to keep off) and their static daylight beams
const BEAM = [['position', 'pos', 3], ['normal', 'nor', 3], ['uv', 'uv', 2]];
const addMark = (B, A) => { if (B.idx.length) hard.push({ of: A, meshes: addSolid(B), grid: gridOf(B.pos, B.idx), pos: B.pos, idx: B.idx }); };
const addBeams = (B, A) => { if (B.idx.length) beams.push({ of: A, meshes: [addMesh(geometry(B, BEAM), beamMaterial, 3)] }); };
const addHallWater = (B, A) => { if (B.idx.length) beams.push({ of: A, meshes: [addMesh(geometry(B, WATER), (A.hung ?? []).some((q) => q.hall?.black) ? blackHung : invertedWaterMaterial, 2)] }); };
// (now and then what hangs up there is black: js/styles/hung-pool.js)
const blackHung = invertedWaterMaterial.clone(); Object.assign(blackHung.uniforms, uniforms, { black: { value: 1 } });

// ---------- the signs ----------
// painted plates, lit as the tiles are: an arrow, with a stair by it where it goes up or down. Those to the way out are green and say so.
// They grow ahead of the player (js/field-signs.js)
// parts: for each area { A, net, ways, signs }
const EXIT = EXIT_MARK, way = { parts: [], goal: 0, shown: new Map() }, course = new Course(), SHEET = [6, 8], PIC = 384, PIC_H = Math.round((PIC * SIGN_H) / EXIT_W);
const partOf = ({ net, ways }, A) => way.parts.push({ A, net, ways, signs: Object.assign(new Signs(A, net), { pace: 2 }) });
const wayOf = ({ A, ways }) => ways[course.key(A, way.goal)] ?? ways[way.goal] ?? (A.area ? ways[sideTo(A.area.i, A.area.j, way.goal)] : undefined);
const pictureOf = (s) => { const c = (s.goal === EXIT ? 3 : 0) + s.climb + 1, [w, h] = SHEET; return [c / w, 1 - (s.turn + 1) / h, (c + 1) / w, 1 - s.turn / h]; };
function signSheet() {
  const c = document.createElement('canvas'), g = c.getContext('2d'), W = PIC, H = PIC_H;
  c.width = W * SHEET[0]; c.height = H * SHEET[1];
  for (let n = 0; n < SHEET[0]; n++) for (let turn = 0; turn < SHEET[1]; turn++) {
    const out = n > 2, climb = (n % 3) - 1, right = turn < 4, side = right ? 1 : -1, ax = out ? W / 2 + side * (W / 2 - 46) : W / 2 + (climb ? side * 48 : 0);
    g.save(); g.translate(n * W, turn * H); g.beginPath(); g.rect(0, 0, W, H); g.clip();
    g.fillStyle = out ? '#1f6b4e' : '#e9ece3'; g.fillRect(0, 0, W, H);
    g.fillStyle = g.strokeStyle = out ? '#f4f7f1' : '#1d4a42'; g.lineCap = 'square'; g.lineJoin = 'miter';
    g.save(); g.translate(ax, H / 2); g.rotate((turn * Math.PI) / 4); g.lineWidth = 11;
    g.beginPath(); g.moveTo(0, 32); g.lineTo(0, -28); g.moveTo(-24, -6); g.lineTo(0, -31); g.lineTo(24, -6); g.stroke();
    g.restore();
    if (climb) {
      g.save(); g.translate(ax - side * (out ? 82 : 92), H / 2); g.lineWidth = 7; g.beginPath(); g.moveTo(-30 * side, 25 * climb);
      for (let k = 0; k < 3; k++) { const y = (25 - (k + 1) * 17) * climb; g.lineTo((k * 20 - 30) * side, y); g.lineTo((k * 20 - 10) * side, y); }
      g.stroke(); g.restore();
    }
    if (out) {
      const tx = W / 2 - side * (W / 2 - 24);
      g.textAlign = right ? 'left' : 'right'; g.textBaseline = 'middle';
      if (EN) { g.font = '700 62px Barlow, "DIN Alternate", Bahnschrift, Arial, sans-serif'; g.letterSpacing = '8px'; g.fillText('EXIT', tx, H / 2 + 3, W / 2 - 30); g.letterSpacing = '0px'; } else {
        g.font = '600 62px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif'; g.fillText('出口', tx, H / 2 - 12);
        g.font = '600 20px Arial, sans-serif'; g.fillText('EXIT', tx, H / 2 + 38);
      }
    }
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}
const signMaterial = new THREE.ShaderMaterial({
  uniforms: { ...uniforms, sheet: { value: signSheet() }, out_: { value: 0 } },
  vertexShader: 'varying vec3 vWorld; varying vec2 vUv; void main() { vWorld = position; vUv = uv; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (position - cameraPosition), 1.0); }',
  fragmentShader: `${LIGHT} uniform sampler2D sheet; uniform float out_; varying vec3 vWorld; varying vec2 vUv;
    void main() {
      vec3 ray = vWorld - cameraPosition; float dist = length(ray);
      // painted plates in the same light as the tiles; in full darkness just a trace of them is left
      vec3 L = lightAt(vWorld - ray / dist * 0.35), c = mix(texture2D(sheet, vUv).rgb, vec3(0.045, 0.05, 0.052), out_);
      gl_FragColor = vec4(dither(mix(tone(c * 0.8 * (L + 0.04)), hazeColour(L, ray / dist, dist), hazeAmount(dist))), 1.0);
    }`,
});
// Where one is led has changed: a sign that still says the old way goes out there and then, if it is before one's eyes, and is taken away
// when it is not (js/field-signs.js). So at no time two of them that can be read say two things
const signOut = signMaterial.clone(); Object.assign(signOut.uniforms, uniforms, { sheet: signMaterial.uniforms.sheet, out_: { value: 1 } });
const putOut = (s) => { const q = way.shown.get(s); if (!q || q.out) return; q.out = true; for (const m of q.meshes) if (m.material === signMaterial) m.material = signOut; };
const eye = new THREE.Vector3();
const inView = (s) => { eye.set(s.x, s.y, s.z).project(camera); return eye.z < 1 && Math.abs(eye.x) < 1.15 && Math.abs(eye.y) < 1.15 && clear(F, player.x, player.floorH + 1.6, player.z, s.x + s.nx * 0.12, s.y, s.z + s.nz * 0.12); };
const dressed = new Map();   // area -> { murals, giants, floats }
const facingTo = new THREE.Vector3(), eyeTo = (x, y, z) => clear(F, player.x, player.floorH + 1.6, player.z, x, y, z);
const chores = [];   // what may wait: one a frame
function plant(s, A) {
  const w = { ...s, x: s.x + A.ox, z: s.z + A.oz }, [casing, faces] = meshSigns([w], pictureOf, EXIT), g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(faces.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(faces.uv, 2)); g.setIndex(faces.idx); g.computeBoundingSphere();
  for (const d of dressed.values()) d.murals.hideNear(w.x, w.z, 6);   // nothing else hangs beside a sign
  way.shown.set(s, { w, meshes: [...addSolid(casing), addMesh(g, signMaterial)] });
  if (s.how === 'post') F.stand(w.bodies = [{ x: w.x, z: w.z, r: 0.04, y0: w.foot, y1: w.y }], s);   // (one cannot walk through a post)
}
// under water there is one way and it shines: no office has put up a sign there
const deepSign = (s, A) => A.column(Math.floor(s.x), Math.floor(s.z)).some((q) => q.dive && q.lo < s.y && q.hi > s.y);
function pull(s) {
  if (!way.shown.has(s)) return;
  const { w, meshes } = way.shown.get(s);
  for (const m of meshes) { scene.remove(m); m.geometry.dispose(); }
  if (w.bodies) F.leave(w.bodies, s);
  way.shown.delete(s);
}
function signpost() {
  const under = way.parts.find((p) => p.A === F.areaAt(Math.floor(player.x), Math.floor(player.z)));
  if (under) course.update(under, way.goal, player.x - under.A.ox, player.z - under.A.oz, player.floorH);
  way.on = followWay(way.parts.includes(way.on) ? way.on : null, under, player.x, player.z, player.floorH, wayOf);
  for (const p of way.parts) {
    if (p === under && p !== way.on) continue;
    if (p.A.area && awayFrom(p.A.area.i, p.A.area.j, player.x, player.z) > 70) continue;
    const { A, signs } = p, local = (s) => ({ ...s, x: s.x + A.ox, z: s.z + A.oz }), to = wayOf(p), goal = course.number(A, way.goal);
    if (!to) continue;
    const { made, gone } = signs.update({ x: player.x - A.ox, z: player.z - A.oz, y: player.floorH }, goal, to, ready && !way.fresh ? (s) => inView(local(s)) : undefined);
    signs.pace = way.fresh ? Infinity : 2;
    gone.forEach(pull);
    for (const s of signs.all) if (s.goal !== goal) putOut(s);
    if (made) { way.fresh = false; if (!deepSign(made, A)) plant(made, A); }
    // beyond the border too the first one is there before one gets to it
    if (signs.all.length || F.areaAt(Math.floor(player.x), Math.floor(player.z)) === A) continue;
    const G = A.gates.find((g) => Math.hypot(player.x - A.ox - g.x, player.z - A.oz - g.z) < 45), q = G && A.column(G.x, G.z)[0], s = q && signs.seed(G.x, G.z, q.lo, goal, to);
    if (s && !deepSign(s, A)) plant(s, A);
  }
}

// ---------- sound ----------
// what the place sounds of, and the long tones that swell up in it now and then. A browser wants a touch first
const audio = new FieldAudio(), sounds = new Sounds(audio, seed), music = sounds.music = new Music(audio);
settings.watch('music', () => { music.level = settings.get('music'); }); music.level = settings.get('music');
const hear = () => { const v = settings.get('sound') ? settings.get('volume') : 0; if (audio.master) audio.setVolume(v); else audio.volume = v; };
settings.watch('sound', hear);
settings.watch('volume', hear);
// (a phone stays silent until something has been played inside the touch itself: one empty sample does it)
function wake() {
  hear(); audio.unlock();
  const c = audio.ctx;
  if (!c || c.state === 'running') return;
  const s = c.createBufferSource();
  s.buffer = c.createBuffer(1, 1, c.sampleRate); s.connect(c.destination); s.start();
}
if (!shot) for (const e of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(e, wake, { passive: true });
document.addEventListener('visibilitychange', () => { if (document.hidden) audio.suspend(); else audio.resume(); });
const ROOM_TONE = [0.05, 0.06, 0.12, 0.2, 0.24];   // how much there is of the low tone of the building, world by world
function listen(dt) {
  if (!audio.ready) return;
  if (glass.room) audio.setRoom(glass.room, dt);
  const zone = zoneAt(player.x);
  audio.ground = here.look.step; audio.update(dt, player, ROOM_TONE[zone], null);
  sounds.still = arrivals.still;
  sounds.update(dt, { player, F, view, D: (dread?.D ?? 0) * (1 - arrivals.relief), anomalies, watched: sounds.watched });
  music.update(dt, { zone, calm: (1 - 0.5 * (sounds.watched ?? 0)) * (deepDown ? 1 : arrivals.still) });
}
// who has got to a landmark is led to the next
function lead() { const m = F.marks.find((q) => q.n === way.goal); if (m && way.goal < EXIT && reached(m, player.x, player.z)) { arrivals.mark(way.goal); way.goal = ENDLESS ? way.goal + 1 : F.marks.find((q) => q.n > way.goal)?.n ?? EXIT; } }
// the name of a place, for a few seconds
const placeEl = document.getElementById('place');
let unsaid = 0;
function say(name, sub) {
  if (shot || !settings.get('names')) return false;
  placeEl.firstElementChild.textContent = name; placeEl.lastElementChild.textContent = sub;
  placeEl.classList.add('on');
  clearTimeout(unsaid);
  unsaid = setTimeout(() => placeEl.classList.remove('on'), sub ? 5200 : 3600);
  return true;
}
// what one hears on coming in: long and deep for a landmark, barely there for an area
function ring(rate, full) {
  if (!audio.ready) return;
  // (a great hall answers by itself; over a border there is one low breath of it)
  audio.resonate(65.4 * (full ? rate / 0.55 : 1.5), full ? 0.2 : 0.05); music.rest(full ? 11 : 6);
}
const arrivals = new Arrivals(seed, { say, ring, shake, calm: matchMedia('(prefers-reduced-motion: reduce)').matches, halls, t });
settings.watch('names', (v) => { if (!v) placeEl.classList.remove('on'); });
function leadFrom(share) { way.goal = F.marks.find((m) => m.step > share * (F.line.length - 1) + 3)?.n ?? Math.min(EXIT, (F.marks.at(-1)?.n ?? -1) + 1); course.clear(); for (const p of way.parts) p.signs.goal = -1; way.fresh = true; }   // set down somewhere: its signs are there already

// ---------- areas come and go ----------
// They are made beside the page long before one gets there (field-stock.js), and put into the world once one is near. What was built
// along the border before is built again. One that is far behind is let go: read again it is the same. Only where one stands and
// the area of the next goal stay in memory
const SEEN = RADIUS + 15, LINGER = 70;
// how near is near: what one runs while two areas are read has to be left when it comes in sight
const reach = () => Math.min(170, SEEN + next.read * 6 * 2);
function facts() { return F.areas.filter((A) => A.area).map((A) => [A.area.i, A.area.j]); }
// (asked for before the lines above are run: the first one is made while the page is still being put together)
function stockUp() {
  const to = { seed, styles, halls, here: facts, link: (port) => worker.postMessage({ port }, [port]), fail,
    arrive: (m) => begun.then(() => { if (stock === own && !own.over) takeIn(m); }) }, own = new Stock(to);
  return own;
}
function areasAbout() {
  const { x, z } = game && !game.playing ? soon : player, l = next.last ?? { x, z, dx: 0, dz: 0 }, step = Math.hypot(x - l.x, z - l.z);
  // the way one has been heading for the last metres
  if (step > 30) next.last = { x, z, dx: 0, dz: 0 }; else if (step > 3) next.last = { x, z, dx: l.dx * 0.6 + ((x - l.x) / step) * 0.4, dz: l.dz * 0.6 + ((z - l.z) / step) * 0.4 }; else if (!next.last) next.last = l;
  const here = F.areaAt(Math.floor(x), Math.floor(z))?.area, at = F.areaAt(Math.floor(player.x), Math.floor(player.z))?.area;
  const kept = new Set([`${here ? here.i : Math.round(x / PITCH)},${here ? here.j : Math.round(z / PITCH)}`, markArea(way.goal).join(',')]);
  if (at) kept.add(`${at.i},${at.j}`);
  for (const A of [...F.areas]) if (!kept.has(`${A.area.i},${A.area.j}`) && awayFrom(A.area.i, A.area.j, x, z) > reach() + LINGER) letGo(A);
  stock.tend(x, z, next.last.dx, next.last.dz, way.goal, reach());
}
// Somebody was quicker than that after all: where the way over the border is still shut it says so
let shut = false;
function saySo() {
  const A = F.areaAt(Math.floor(player.x), Math.floor(player.z)), g = A?.area && A.gates.find((q) => Math.hypot(player.x - A.ox - q.x, player.z - A.oz - q.z) < 12 && !F.get(A.area.i + q.dir[0], A.area.j + q.dir[1]));
  if (!g && !shut) return;
  shut = Boolean(g); note.classList.toggle('shut', shut); note.hidden = !shut || shot;
  if (!shut) return;
  clearTimeout(hintOff);
  const to = [A.area.i + g.dir[0], A.area.j + g.dir[1]], on = String(stock.making) === String(to) && stock.on?.read(secs());
  note.textContent = on ? told({ text: '前方還在生成', ...on }, t) : t('前方還在生成');
}
const gap = (b, { area }) => Math.hypot(Math.max(0, Math.abs((b.cx + 0.5) * CHUNK - area.i * PITCH) - (PITCH + CHUNK) / 2), Math.max(0, Math.abs((b.cz + 0.5) * CHUNK - area.j * PITCH) - (PITCH + CHUNK) / 2));
// what hangs on the walls and floats on the water of an area (field-worker.js works out what and where)
function dress(A, what) {
  if (!what) return;
  A.props = roomsOf(what.props); A.giants = what.giants;   // (the signs keep clear of them)
  F.stand(bodiesOf(what.props, A.ox, A.oz), A);   // (at once: before anybody can walk there)
  // (an area is far off when it comes: each of the two in a frame of its own, that no frame is a long one)
  chores.push(() => {
    if (!F.areas.includes(A)) return;
    const murals = muralMesh(what.murals, uniforms, LIGHT, A.ox, A.oz);
    const giants = giantMesh(what.giants ?? [], uniforms, LIGHT, A.ox, A.oz);
    scene.add(murals.mesh, giants.group); dressed.set(A, { what, murals, giants, floats: null });
    for (const { w } of way.shown.values()) murals.hideNear(w.x, w.z, 6);
  }, () => {
    const d = dressed.get(A);
    if (d) scene.add((d.floats = floatsMesh(what.floats, uniforms, LIGHT, A.ox, A.oz, { wet: openWater, bump: (kind, v) => { if (audio.ready) sounds.bump?.(kind, v); } })).group);
  }, () => {
    const d = dressed.get(A);
    if (d) scene.add((d.props = propsMesh(what.props, uniforms, LIGHT, A.ox, A.oz)).group);
  });
}
function undress(A) {
  const d = dressed.get(A);
  if (!d) return;
  scene.remove(d.murals.mesh); d.murals.dispose(); d.giants.dispose(); dressed.delete(A);
  if (d.floats) { scene.remove(d.floats.group); d.floats.dispose(); }
  if (d.props) { scene.remove(d.props.group); d.props.dispose(); }
}
// the area a world begins in is there: all that hangs on it at once
function found(m) {
  const A = Field.from(m.data);
  F.add(A); ground.forget();
  const mine = F.marks.filter((q) => q.of === A), pools = [...mine, ...F.hung.filter((q) => q.of === A)];
  for (const B of meshMarks(F, pools)) addMark(B, A);
  addBeams(meshBeams(F, mine), A);
  addHallWater(meshHallWater(F, pools), A);
  partOf(m, A); dress(A, m.dress);
  while (chores.length) chores.shift()();
  // (most go that way, and until one can go it is half done)
  if (ENDLESS && SPARE && !stock.making) stock.make([1, 0]);
}
found(first);
// another world in the place of this one, on the same page: nothing of the old one is left, and both workers begin anew
async function renew(to) {
  still = true;
  seed = to;
  stock.end();
  const coming = firstArea();
  stock = stockUp();
  Object.assign(next, { made: 1, gone: 0, last: null });
  for (const s of [...way.shown.keys()]) pull(s);
  for (const A of [...dressed.keys()]) undress(A);
  for (const b of built.values()) remove(b);
  for (const m of hard) remove(m);
  for (const b of beams) remove(b);
  for (const list of [chores, hard, beams, arrived, wanted, way.parts]) list.length = 0;
  built.clear(); asked.clear();
  Object.assign(way, { goal: 0, on: null, sound: null, fresh: true });
  for (const b of [light.old, light.next, light.coming]) retire(b);
  show('old', null); show('next', null);
  Object.assign(light, { coming: null, mix: 0, have: 0, pending: false, stale: false, seen: null, adapted: null });
  figure?.clear(scene); anomalies?.clear(); anomalies = figure = dread = null;
  for (const [name, u] of Object.entries({ farK: 1, nearK: 1, dim: 0, cold: 0, flicker: 1, crawl: 0 })) uniforms[name].value = u;
  uniforms.deadK.value.fill(0);
  for (const k of Object.keys(view)) delete view[k];
  ride = null; places.found = null; soon = null; ready = whole = false; gel.x = NaN; gel.theme = null;
  sounds.seed = arrivals.seed = seed; arrivals.begin();
  Object.assign(F, new World());
  const m = await coming;
  found(m);
  paint();
  still = false;
  fillMenu();
}
function takeIn(m) {
  const t = performance.now(), A = Field.from(m.data);
  F.add(A); ground.forget(); partOf(m, A); dress(A, m.dress);
  const mine = F.marks.filter((q) => q.of === A), pools = [...mine, ...F.hung.filter((q) => q.of === A)];
  if (pools.length) { for (const B of meshMarks(F, pools)) addMark(B, A); addBeams(meshBeams(F, mine), A); addHallWater(meshHallWater(F, pools), A); }
  if (mine.length || A.forms?.some((q) => MARKED[q.form])) fillMenu();
  // the old ones stand until the new ones are there
  for (const b of built.values()) if (gap(b, A) < 40) b.stale = true;
  next.made++; if (!m.anew) next.read = m.seconds;
  stream(true); light.stale = true; next.hitch = performance.now() - t;
}
function letGo(A) {
  const k = way.parts.findIndex((p) => p.A === A), [part] = way.parts.splice(k, 1);
  part.signs.all.forEach(pull); undress(A);
  for (let i = hard.length - 1; i >= 0; i--) if (hard[i].of === A) { remove(hard[i]); hard.splice(i, 1); }
  for (let i = beams.length - 1; i >= 0; i--) if (beams[i].of === A) { remove(beams[i]); beams.splice(i, 1); }
  F.drop(A); ground.forget();
  if (A.marks.length) fillMenu();
  worker.postMessage({ drop: [A.area.i, A.area.j] });
  for (const [key, b] of built) if (gap(b, A) === 0) { remove(b); built.delete(key); }
  next.gone++;
}

const remove = (b) => { for (const m of b.meshes) { scene.remove(m); m.geometry.dispose(); } };
function build({ mesh: [cx, cz], areas, made }) {
  const t = performance.now(), key = `${cx},${cz}`, meshes = [];
  if (asked.get(key) === areas) asked.delete(key);
  if (tooFar(cx, cz)) return;
  if (made.solid.idx.length) meshes.push(...addSolid(made.solid));
  if (made.glow.idx.length) meshes.push(addMesh(geometry(made.glow, SOLID), glowMaterial, 3));
  if (made.water.idx.length) meshes.push(addMesh(geometry(made.water, POOL), waterMaterial, 2));
  const was = built.get(key);
  if (was) remove(was);
  // asked for before an area came that reaches here: it will be made once more
  built.set(key, { cx, cz, meshes, near: { grid: made.near, pos: made.solid.pos, idx: made.solid.idx }, stale: areas < next.made && F.areas.slice(1).some((A) => gap({ cx, cz }, A) < 40), tris: (made.solid.idx.length + made.water.idx.length) / 3 });
  buildTimes.push(performance.now() - t);
}

const chunkDistance = (cx, cz, x, z) => Math.hypot(Math.max(cx * CHUNK - x, 0, x - (cx + 1) * CHUNK), Math.max(cz * CHUNK - z, 0, z - (cz + 1) * CHUNK));
// One can go as soon as the tiles close by are laid. The haze stands where they end and draws back as more are: so nobody sees them come
const NEAR = game ? Math.min(48, RADIUS) : RADIUS;
let soon = null, sight = RADIUS;   // soon: where one will be set down next: what is close to that is laid after all that is in sight
const tooFar = (cx, cz) => chunkDistance(cx, cz, player.x, player.z) > RADIUS + KEEP && !(soon && chunkDistance(cx, cz, soon.x, soon.z) <= NEAR);
function squaresAbout(x, z, r) {
  const n = Math.ceil(r / CHUNK) + 1, px = Math.floor(x / CHUNK), pz = Math.floor(z / CHUNK), list = [];
  for (let cz = pz - n; cz <= pz + n; cz++) for (let cx = px - n; cx <= px + n; cx++) { const d = chunkDistance(cx, cz, x, z); if (d <= r) list.push([d, cx, cz]); }
  return list.sort((a, b) => a[0] - b[0]);
}
// how many of the squares close by are there, and how far one may see before the first that is not
function laid() {
  const near = squaresAbout(player.x, player.z, NEAR), there = near.filter(([, cx, cz]) => built.has(`${cx},${cz}`)).length;
  return [there, near.length];
}
function openUp(dt) {
  if (whole) sight = Math.min(RADIUS, sight + dt * 40);
  else if (ready) {
    const gapAt = squaresAbout(player.x, player.z, RADIUS).find(([, cx, cz]) => !built.has(`${cx},${cz}`))?.[0] ?? RADIUS;
    sight += (Math.max(Math.min(sight, NEAR), gapAt) - sight) * Math.min(1, dt * 1.5);
  } else sight = NEAR;
  uniforms.fogFar.value = sight * 1.02;
}
function stream(force) {
  if (!force && streamedAt && Math.hypot(player.x - streamedAt[0], player.z - streamedAt[1]) < 4) return;
  streamedAt = [player.x, player.z];
  const list = squaresAbout(player.x, player.z, RADIUS);
  if (soon) list.push(...squaresAbout(soon.x, soon.z, NEAR).filter(([, cx, cz]) => chunkDistance(cx, cz, player.x, player.z) > RADIUS));
  wanted = list.filter(([, cx, cz]) => missing(cx, cz));
  for (const [key, b] of built) {
    if (!tooFar(b.cx, b.cz)) continue;
    remove(b);
    built.delete(key);
  }
}
const missing = (cx, cz) => (built.get(`${cx},${cz}`)?.stale ?? true) && asked.get(`${cx},${cz}`) !== next.made;
function work(budget) {
  const until = performance.now() + budget;
  // one in a frame while one walks: the graphics card takes its time over each as well
  for (let n = 0; arrived.length && (ready ? n < 1 : performance.now() < until); n++) build(arrived.shift());
  while (wanted.length && asked.size < (ready ? 2 : 6)) {
    const [, cx, cz] = wanted.shift();
    if (missing(cx, cz)) { asked.set(`${cx},${cz}`, next.made); worker.postMessage({ mesh: [cx, cz], areas: next.made }); }
  }
  return !wanted.length && !asked.size && !arrived.length;
}

// ---------- the player ----------
const player = new Walker();
player.on = (what) => { if (audio.ready) sounds.body(what, player.inWater); };
const TEST = query.has('test') || query.get('panel') === '1';   // (the test version: with a jump, and what is set by hand)

// ---------- the slides ----------
let ride = null;
const aside = [0, 0];   // how far one looks away from where the slide leads
// walking into the mouth of a slide is enough to go down it, by key or by thumb alike
function board(move) {
  if (!move.x && !move.z) return;
  const s = Math.sin(player.yaw), c = Math.cos(player.yaw), l = Math.hypot(move.x, move.z), on = mouthAt(F.slides, player.x, player.z, player.floorH, (-s * move.z + c * move.x) / l, (-c * move.z - s * move.x) / l);
  if (!on) return;
  ride = new Ride(on, player.yaw, player.pitch); aside[0] = aside[1] = 0;
  ride.from = [player.x, player.y, player.z];
}
function glide(dt, lx, ly) {
  aside[0] = Math.max(-1.5, Math.min(1.5, (aside[0] - lx) * Math.exp(-dt * 0.7))); aside[1] = Math.max(-0.9, Math.min(0.9, (aside[1] - ly) * Math.exp(-dt * 0.7)));
  ride.step(dt);
  // from standing at the mouth to lying in it
  const k = Math.min(1, ride.s / 1.3), w = k * k * (3 - 2 * k);
  [player.x, player.y, player.z] = ride.at.map((v, i) => ride.from[i] + (v - ride.from[i]) * w);
  player.yaw = ride.yaw + aside[0]; player.pitch = Math.max(-1.3, Math.min(1.3, ride.pitch + aside[1])); player.floorH = ride.at[1] - ride.slide.r; lift = 0;
  player.moving = false; player.inWater = false;
  if (!ride.done) return;
  const { land } = ride.slide, y = player.y;
  ride = null;
  player.teleport(ground, land.x, land.z, player.yaw, land.y); player.y = y;
  if (land.wl > land.y) audio.splash();
  shake(40);
  if (game) game.slides++;
}

// the body climbs by whole steps; the eye goes by the finer ones it sees
let lift = 0;
function climbSmoothly(dt) {
  const x = Math.floor(player.x), z = Math.floor(player.z), y = player.floorH, near = (a, b, h) => F.column(a, b).some((s) => Math.abs(s.lo - h) < 0.05);
  let to = 0;
  for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) if (near(x + dx, z + dz, y + 0.4) && (near(x + 2 * dx, z + 2 * dz, y + 0.8) || near(x - dx, z - dz, y - 0.4))) { const t = dx ? (dx > 0 ? player.x - x : 1 - player.x + x) : dz > 0 ? player.z - z : 1 - player.z + z; to = Math.max(to, 0.4 * Math.max(0, t - 0.15)); }
  lift += (to - lift) * Math.min(1, dt * 12);
}
// the eye goes where the body is, but never into or behind anything that is drawn
let lens = [0, -1e6, 0];
function touching(x, y, z, r, fn) {
  const has = ({ grid: g }) => x + r > g.x0 * 2 && x - r < (g.x0 + g.w) * 2 && z + r > g.z0 * 2 && z - r < (g.z0 + g.h) * 2;
  for (const b of built.values()) if (has(b.near)) around(b.near, x, y, z, r, fn);
  for (const m of hard) if (has(m)) around(m, x, y, z, r, fn);
}
function aim() {
  const to = [player.x, player.y + lift, player.z];
  lens = ride ? to : holdOff(lens, to, touching);
  camera.position.set(...lens);
  camera.rotation.set(player.pitch, player.yaw, ride ? ride.roll : 0);
}
// the lamps the water may mirror: those whose air reaches down to the eye's level
// is the air clear between the eye and the plumb line under a lamp? (what a wall hides must not shine in the water)
function plain(x, z) {
  const n = Math.ceil(Math.hypot(x - player.x, z - player.z)) || 1;
  for (let k = 1; k < n; k++) { const t = k / n; if (!F.column(Math.floor(player.x + (x - player.x) * t), Math.floor(player.z + (z - player.z) * t)).some((q) => q.lo < player.y && q.hi > player.y)) return false; }
  return true;
}
function mirrorLamps() {
  const I = [], about = [];
  for (const l of F.lamps) {
    const d = Math.hypot(l.x - player.x, l.z - player.z);
    if (d <= 45) about.push([d, l]);
  }
  about.sort((a, b) => a[0] - b[0]);
  // (nearest first, and no farther than there is room for: to look whether the air is clear takes long)
  for (const [d, l] of about) {
    if (I.length === LAMPS) break;
    const s = F.column(Math.floor(l.x), Math.floor(l.z)).find((q) => q.lo <= player.y && q.hi >= player.y);
    if (s && s.hi >= l.y - 0.5 && plain(l.x, l.z)) I.push([d, l.x, l.kind === 'sky' ? s.hi : l.y, l.z, l.kind === 'sky' ? -l.r : l.r]);
  }
  uniforms.lampCount.value = I.length;
  for (let i = 0; i < uniforms.lampCount.value; i++) uniforms.lampAt.value[i].set(I[i][1], I[i][2], I[i][3], I[i][4]);
  // and the windows, each a pane facing into the air it stands in
  const P = [];
  for (const w of F.windows) {
    const cx = w.x + (w.dx ? (w.dx > 0 ? 0 : 1) : w.w / 2), cz = w.z + (w.dz ? (w.dz > 0 ? 0 : 1) : w.w / 2), cy = (w.y0 + w.y1) / 2, d = Math.hypot(cx - player.x, cz - player.z, (cy - player.y) * 1.5);
    if (d < 45 && F.column(w.x, w.z).some((q) => q.lo <= player.y && q.hi >= player.y) && plain(w.x + 0.5, w.z + 0.5)) P.push([d, cx, cy, cz, w.dx ? w.dx : w.dz * 2, w.wide / 2, (w.y1 - w.y0) / 2]);
  }
  P.sort((a, b) => a[0] - b[0]);
  uniforms.paneCount.value = Math.min(PANES, P.length);
  for (let i = 0; i < uniforms.paneCount.value; i++) { uniforms.paneAt.value[i].set(P[i][1], P[i][2], P[i][3], P[i][4]); uniforms.paneSize.value[i].set(P[i][5], P[i][6]); }
}

function place(x, y, z, yaw = 0, pitch = 0) {
  ride = null;   // (who was on a slide is so no longer)
  [x, z] = ground.setDown(x, z, y);
  const h = ground.surfaceNear(x, z, y)?.h ?? y;
  player.reset(x, z, yaw, h);
  player.pitch = pitch;
  player.teleport(ground, x, z, yaw, h);
  leadFrom(progress());
  streamedAt = null;
  stream(true);
  ready = whole = false; sight = NEAR;
  aim();
  mirrorLamps();
  if (light.old && !covers(light.old, camera.position)) light.have = 0;
  light.seen = null;
  if (!hud.hidden) report();
}

// ---------- places worth a look ----------
const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
const stepTo = (x, z, s, d) => F.column(x + d[0], z + d[1]).find((t) => t.lo - s.lo <= 0.45 && s.lo - t.lo <= 0.7 && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) >= 1.9);
const reachable = (s) => s.far < 9999 && s.hi - s.lo >= 1.9;   // 9999: no way to the line
function* everySpan() { for (let z = -HALF; z < HALF; z++) for (let x = -HALF; x < HALF; x++) for (const s of F.column(x, z)) yield [x, z, s]; }
// how far one sees over floor of about this height
function reachOf(x, z, s, d, most = 48) {
  let k = 0, at = s;
  while (k < most) { at = stepTo(x + d[0] * k, z + d[1] * k, at, d); if (!at || F.blockedBy(x + d[0] * (k + 1) + 0.5, z + d[1] * (k + 1) + 0.5, at.lo)) break; k++; }
  return k;
}
const spot = (x, z, s, yaw, pitch = 0) => ({ x: x + 0.5, y: s.lo, z: z + 0.5, yaw, pitch });
const longest = (x, z, s) => D4.map((d) => [reachOf(x, z, s, d), d]).sort((a, b) => b[0] - a[0])[0][1];

// where to look up and down a well of air: up under the skylight of the way out, down from the best edge of any well
function atria() {
  let atrium = null, balcony = null;
  const exit = F.marks.find((m) => m.n === EXIT);
  F.shafts.forEach((w) => {
    const cx = w.x + w.w / 2, cz = w.z + w.w / 2;
    let foot = null, edge = null;
    for (let z = w.z - 2; z < w.z + w.w + 2; z++) for (let x = w.x - 2; x < w.x + w.w + 2; x++) for (const s of F.column(x, z)) {
      if (!reachable(s)) continue;
      const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
      // from below: off the middle, under open air
      if (s.hi >= w.top - 3 && s.lo < w.y + 3 && !F.blockedBy(x + 0.5, z + 0.5, s.lo) && (!foot || Math.abs(d - 10) < foot.off)) foot = { x, z, s, off: Math.abs(d - 10) };
      // from above: an edge that falls away towards the middle
      for (const e of D4) {
        if (stepTo(x, z, s, e) || e[0] * (cx - x) + e[1] * (cz - z) < 4) continue;
        let open = 0;
        while (open < 14 && F.column(x + e[0] * (open + 1), z + e[1] * (open + 1)).some((q) => q.lo < s.lo - 4 && q.hi > s.lo)) open++;
        const score = open * Math.min(16, s.lo - w.y);
        if (open > 2 && (!edge || score > edge.score)) edge = { x, z, s, e, score };
      }
    }
    if (foot && exit && Math.abs(cx - exit.x) < 1 && Math.abs(cz - exit.z) < 1) atrium = { ...foot, yaw: yawTo(cx - foot.x - 0.5, cz - foot.z - 0.5) };
    if (edge && (!balcony || edge.score > balcony.score)) balcony = edge;
  });
  return { atrium, balcony };
}

function places() {
  if (places.found) return places.found;
  let stair = null, deep = null, high = null, hall = null;   // stair: the longest climb, the darker ones counted short
  for (const [x, z, s] of everySpan()) {
    if (s.wl === s.wl && s.hi - s.lo > 1.9 && s.wl !== F.areas[0].vast?.wl && !s.dive && (!deep || s.wl - s.lo > deep.depth)) deep = { x, z, s, depth: s.wl - s.lo };
    if (!reachable(s)) continue;
    if (!high || s.lo > high.s.lo + 0.01 || (Math.abs(s.lo - high.s.lo) < 0.01 && s.far < high.s.far)) high = { x, z, s };
    // a straight flight: from a foot, up while each tile is no lower than the last
    if (s.k === 3) for (const d of D4) {
      const behind = F.column(x - d[0], z - d[1]).find((t) => Math.abs(t.lo - s.lo) < 0.05);
      const first = F.column(x + d[0], z + d[1]).find((t) => t.k === 3 && t.lo - s.lo > 0.3 && t.lo - s.lo < 0.45);
      if (!behind || !first) continue;
      let at = s, flat = 0;
      for (let k = 1; k < 90 && flat < 5; k++) {
        const t = F.column(x + d[0] * k, z + d[1] * k).find((q) => q.lo - at.lo > -0.05 && q.lo - at.lo < 0.45);
        if (!t) break;
        flat = t.lo - at.lo < 0.05 ? flat + 1 : 0;
        at = t;
      }
      const rise = at.lo - s.lo;
      const worth = rise * (0.25 + F.mood(x, z, s.lo, s.far).level);
      if (!stair || worth > stair.worth) stair = { worth, x: x - d[0] * 2, z: z - d[1] * 2, s: F.column(x - d[0] * 2, z - d[1] * 2).find((t) => Math.abs(t.lo - s.lo) < 0.05) ?? s, d };
    }
    if (x % 4 === 0 && z % 4 === 0 && !(s.wl === s.wl) && !F.blockedBy(x + 0.5, z + 0.5, s.lo)) {
      const around = D4.map((d) => reachOf(x, z, s, d));
      const score = (around[0] + around[2]) * (around[1] + around[3]) * Math.min(14, s.hi - s.lo);
      if (!hall || score > hall.score) hall = { x, z, s, score };
    }
  }
  const { atrium, balcony } = atria();
  const out = [];
  if (stair) out.push({ id: 'stair', name: '長樓梯', ...spot(stair.x, stair.z, stair.s, yawTo(...stair.d), 0.3) });
  if (deep) {
    // the nearest dry floor at the pool's rim, looking back at the deep
    const wl = deep.s.wl;
    let rim = null;
    for (let dz = -24; dz <= 24; dz++) for (let dx = -24; dx <= 24; dx++) {
      const d = Math.hypot(dx, dz), x = deep.x + dx, z = deep.z + dz;
      if (d < 3 || (rim && d >= rim.d)) continue;
      const s = F.column(x, z).find((q) => !(q.wl === q.wl) && q.lo > wl - 0.1 && q.lo < wl + 1 && q.hi - q.lo >= 1.9);
      if (s && !F.blockedBy(x + 0.5, z + 0.5, s.lo)) rim = { x, z, s, d };
    }
    if (rim) out.push({ id: 'water', name: '最深的水', ...spot(rim.x, rim.z, rim.s, yawTo(deep.x - rim.x, deep.z - rim.z), -0.4) });
  }
  if (high) out.push({ id: 'high', name: '最高的地板', ...spot(high.x, high.z, high.s, yawTo(...longest(high.x, high.z, high.s)), -0.15) });
  const room = [...F.chambers].sort((a, b) => (b.x1 - b.x0) * (b.z1 - b.z0) - (a.x1 - a.x0) * (a.z1 - a.z0))[0];
  if (room) {
    const D = room.door, x = D.x - D.dx, z = D.z - D.dz, s = F.column(x, z)[0];
    if (s) out.push({ id: 'chamber', name: '岩體深處', ...spot(x, z, s, yawTo(-D.dx, -D.dz), -0.05) });
  }
  if (hall) out.push({ id: 'hall', name: '最開闊處', ...spot(hall.x, hall.z, hall.s, yawTo(...longest(hall.x, hall.z, hall.s))) });
  if (atrium) out.push({ id: 'atrium', name: '天井仰望', ...spot(atrium.x, atrium.z, atrium.s, atrium.yaw, 0.9) });
  // stood close to the parapet, to see over it
  if (balcony) out.push({ id: 'balcony', name: '俯瞰天井', ...spot(balcony.x + balcony.e[0] * 0.2, balcony.z + balcony.e[1] * 0.2, balcony.s, yawTo(...balcony.e), -0.7) });
  // the largest window that can be seen from a way off, with no beam or ledge in front of it
  for (const pane of [...F.windows].sort((a, b) => b.w * (b.y1 - b.y0) - a.w * (a.y1 - a.y0))) {
    const mx = pane.x + (pane.dz ? pane.w >> 1 : 0), mz = pane.z + (pane.dx ? pane.w >> 1 : 0), foot = F.column(mx, mz)[0];
    if (!foot) continue;
    let k = 0;
    while (k < 10) { const t = F.column(mx + pane.dx * (k + 1), mz + pane.dz * (k + 1))[0]; if (!t || t.lo !== foot.lo || t.hi < pane.y1) break; k++; }
    const x = mx + pane.dx * k, z = mz + pane.dz * k, s = F.column(x, z)[0];
    if (k < 7 || F.blockedBy(x + 0.5, z + 0.5, s.lo)) continue;
    out.push({ id: 'window', name: '大窗', ...spot(x, z, s, yawTo(-pane.dx, -pane.dz), Math.min(0.45, Math.atan2((pane.y0 + pane.y1) / 2 - s.lo - 1.6, k))) });
    break;
  }
  places.found = out;
  return out;
}

function startPlace() {
  const [x, z] = F.start, s = F.column(x, z)[0], H = F.hall, way = H ? [H.axis ? 0 : H.dir, H.axis ? H.dir : 0] : F.face ?? [0, 1];
  return { x: x + 0.5, y: s.lo, z: z + 0.5, yaw: yawTo(...way), pitch: 0 };
}
function markPlace(n) {
  const m = F.marks.find((q) => q.n === n);
  if (!m) return startPlace();
  const [x, y, z] = m.at, foot = m.out ? y - 6 : F.column(m.x, m.z)[0]?.lo ?? y;
  let px = x, pz = z;
  // where the line's end is right under the thing, a few steps back along the line
  if (Math.hypot(m.x - x, m.z - z) < 6) for (let k = m.step; k >= 0; k--) {
    const p = F.line[k];
    px = p.x; pz = p.z;
    if (Math.abs(p.y - y) > 0.05 || Math.hypot(p.x - m.x, p.z - m.z) >= 11) { if (Math.abs(p.y - y) > 0.05) { px = F.line[k + 1].x; pz = F.line[k + 1].z; } break; }
  }
  const pitch = Math.max(-0.22, Math.min(0.42, Math.atan2(foot + 7 - (y + 1.6), Math.hypot(m.x - px, m.z - pz))));
  return { x: px + 0.5, y, z: pz + 0.5, yaw: yawTo(m.x - px, m.z - pz), pitch };
}
// before a gate to the next area, some way off, looking through it
function gatePlace(n, back = false) {
  const O = F.areas[0], from = O.gates[n], B = back ? F.get(O.area.i + from.dir[0], O.area.j + from.dir[1]) : O;
  if (!B) return null;
  const A = B, net = way.parts.find((p) => p.A === A).net, g = A.gates.find((q) => q.x + A.ox === from.x + O.ox && q.z + A.oz === from.z + O.oz), [dx, dz] = back ? from.dir.map((v) => -v) : from.dir;
  let best = null;
  for (let q = 0; q < net.tile.length; q++) { const i = net.tile[q], x = (i % (HALF * 2)) - HALF, z = Math.floor(i / (HALF * 2)) - HALF, far = Math.hypot(x - g.x, z - g.z); if (far < 9 || far > 26 || A.foreign[i]) continue; const s = A.column(x, z).find((t) => Math.abs(t.lo - net.lo[q]) < 0.05), y = A.column(g.x, g.z)[0].lo; if (!s || s.k !== 0 || s.wl - s.lo > 0.5 || Math.abs(s.lo - y) > 2.6 || !clear(A, x + 0.5, s.lo + 1.6, z + 0.5, g.x + 0.5, y + 1.4, g.z + 0.5) || A.blockedBy(x + 0.5, z + 0.5, s.lo)) continue; const v = -Math.abs(far - 16); if (!best || v > best.v) best = { v, x, z, s }; }
  if (!best) best = { x: g.x, z: g.z, s: A.column(g.x, g.z)[0] };
  return { x: best.x + A.ox + 0.5, y: best.s.lo, z: best.z + A.oz + 0.5, yaw: best.x === g.x && best.z === g.z ? yawTo(dx, dz) : yawTo(g.x - best.x, g.z - best.z), pitch: 0 };
}
const go = (p) => place(p.x, p.y, p.z, p.yaw, p.pitch);

// ---------- interface ----------
const MARK_NUMS = ['一', '二', '三', '四', '五'];
const markLabel = (n) => (n === EXIT ? t('出口') : t('地標{n}：{name}', { n: EN ? n + 1 : (MARK_NUMS[n] ?? n + 1), name: t(HALLS[hallKind(n, halls)]?.name ?? '') }));
const facing = (dx, dz) => Math.atan2(-dx, -dz);
function slidePlace(n) { const e = F.slides[n].entry; return { x: e.x - e.dx * 2, z: e.z - e.dz * 2, y: e.y, yaw: facing(e.dx, e.dz), pitch: -0.1 }; }
// before the widest opening of the hall
function hallPlace() {
  const S = F.areas[0].vast.sills.reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a)), m = S.from + ((S.to - S.from) % 4 >> 1) + 2.5 + 4 * Math.floor((S.to - S.from) / 8), d = S.axis ? [0, S.dir] : [S.dir, 0], { ox, oz } = F.areas[0];
  return { x: (S.axis ? m : S.p + 0.5) - d[0] * 1.6 + ox, z: (S.axis ? S.p + 0.5 : m) - d[1] * 1.6 + oz, y: S.y, yaw: facing(...d), pitch: -0.05 };
}
// the places with a name (js/field-looks.js MARKED), and where to stand to see one whole: on its floor, some way off, with nothing between
const namedPlaces = () => F.areas.flatMap((A) => (A.forms ?? []).filter((q) => MARKED[q.form]).map((q) => ({ form: q.form, y: q.y, x: q.see[0] + A.ox, z: q.see[1] + A.oz, off: q.off ?? 9, tilt: q.tilt ?? 0, along: q.along, eye: q.eye && [q.eye[0] + A.ox, q.eye[1] + A.oz] })));
function viewNamed(q) {
  const on = (x, z) => F.column(Math.floor(x), Math.floor(z)).some((s) => Math.abs(s.lo - q.y) < 0.05 && !(s.wl > s.lo)) && !F.blockedBy(x, z, q.y, 0.4);
  if (q.eye) return { x: q.eye[0], y: q.y, z: q.eye[1], yaw: yawTo(q.x - q.eye[0], q.z - q.eye[1]), pitch: q.tilt };
  let best = null;
  for (let k = 0; k < 32; k++) for (let r = q.off - 3; r <= q.off + 7; r++) {
    const a = (k / 32) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a), x = q.x + dx * r, z = q.z + dz * r;
    if (!on(x, z)) continue;
    let open = true; for (let t = 1; t < r && open; t++) open = F.column(Math.floor(q.x + dx * t), Math.floor(q.z + dz * t)).some((s) => s.lo < q.y + 1.6 && s.hi > q.y + 1.8);
    const far = -Math.abs(r - q.off) - (open ? 0 : 20) + (q.along === undefined ? 0 : 6 * Math.abs(q.along ? dz : dx));
    if (!best || far > best.far) best = { far, x, z };
  }
  return best ? { x: best.x, y: q.y, z: best.z, yaw: yawTo(q.x - best.x, q.z - best.z), pitch: q.tilt } : { x: q.x, y: q.y, z: q.z, yaw: 0, pitch: 0 };
}
function fillMenu() {
  if (document.getElementById('dev').hidden) return;   // (looking for the places takes a while)
  jump.replaceChildren();
  for (const [value, label] of [['', t('跳到…')], ['start', t('起點')], ...F.marks.map((m) => [`mark:${m.n}`, markLabel(m.n)]), ...namedPlaces().map((q, k) => [`named:${k}`, t('第 {n} 區：{name}', { n: zoneAt(q.x) + 1, name: t(MARKED[q.form].name) })]), ...[['1,0', '東'], ['0,1', '南'], ['-1,0', '西'], ['0,-1', '北']].flatMap(([d, name]) => { const n = F.areas[0].gates.findIndex((g) => String(g.dir) === d); return n < 0 ? [] : [[`gate:${n}`, t('往{name}的交界', { name: t(name) })]]; }), ...F.slides.flatMap((q, n) => (q.entry ? [`slide:${n}`] : [])).map((v, n) => [v, t('滑梯 {n}', { n: n + 1 })]), ...(F.areas[0].vast?.sills.length ? [['hall', t('只能看的大廳')]] : []), ...places().map((p) => [`place:${p.id}`, t(p.name)])]) jump.add(new Option(label, value));
}
jump.addEventListener('change', () => {
  const [kind, arg] = jump.value.split(':');
  if (kind === 'start') go(startPlace());
  else if (kind === 'slide') go(slidePlace(Number(arg)));
  else if (kind === 'hall') go(hallPlace());
  else if (kind === 'gate') go(gatePlace(Number(arg)));
  else if (kind === 'mark') go(markPlace(Number(arg)));
  else if (kind === 'named') go(viewNamed(namedPlaces()[Number(arg)]));
  else if (kind === 'place') go(places().find((p) => p.id === arg));
  jump.value = '';
  settings.show(false);
});
addEventListener('keydown', (e) => { if (e.code === 'KeyH' && !e.repeat) settings.set('info', !settings.get('info')); });

const canvas = renderer.domElement;
const input = new Input(canvas, {
  onJoy(joy) {
    joyEl.hidden = !joy;
    if (!joy) return;
    joyEl.style.left = `${joy.ox}px`; joyEl.style.top = `${joy.oy}px`;
    joyEl.firstElementChild.style.transform = `translate(${joy.x * 40}px, ${joy.y * 40}px)`;
  },
  onTap() {}, onInteract() {},
  // Esc opens and shuts the settings; while the pointer is held, the browser's Esc only lets it go: that opens them too
  onPauseKey() { if (game && !game.playing && !settings.open) return; if (performance.now() - letGoAt > 300) settings.show(!settings.open); },
  onLockLost() { if (letGo_) { letGo_ = false; return; } if (game && !game.playing) return; letGoAt = performance.now(); settings.show(true); },
  onClickCanvas: () => input.requestLock(),
});
if (navigator.webdriver) input.requestLock = () => {};   // a test never takes the mouse of whoever sits at the machine
let letGoAt = -1e9, held = false;
// while the settings are open nothing moves, and the mouse is free
settings.onOpen((open, clicked) => {
  if (open) { held = held || Boolean(document.pointerLockElement) || performance.now() - letGoAt < 100; input.setEnabled(false); input.exitLock(); input.consumeLook(); return; }
  if (game && !game.playing) { held = false; return; }   // (the title is behind it)
  input.setEnabled(true);
  if (clicked) fullscreen();
  if (held && clicked) input.requestLock();
  held = false;
});
// a jump, in the test version only: Space, or a button under the thumb (js/field-walker.js: where it may bring one)
if (TEST && !shot) {
  const hop = () => { if (input.enabled && !ride) player.jump(ground); };
  addEventListener('keydown', (e) => { if (e.code === 'Space' && !e.repeat) hop(); });
  if (touch) { const b = Object.assign(document.createElement('button'), { id: 'hop', type: 'button', textContent: t('跳') }); b.addEventListener('pointerdown', (e) => { e.preventDefault(); hop(); }); document.body.append(b); }
}
// (outside the frame loop: it asks the input how far one looked)
const looked = input.consumeLook.bind(input);
input.consumeLook = () => looked().map((v) => v * settings.get('sense'));
// How fine the picture is: as chosen, or as fine as this machine draws it smoothly (field-pace.js)
const levels = levelsFor(devicePixelRatio, touch), pace = new Pace(levels, levels.findLastIndex((l) => l.ratio <= Math.min(devicePixelRatio, touch ? 1.25 : 1.5) + 0.01));
function sharpen() {
  const q = settings.get('quality'), level = q === 'auto' ? pace.levels[pace.at] : { ratio: { high: levels.at(-1).ratio, mid: 1, low: 0.7 }[q], glow: true };
  glass.spare = !level.glow;   // (the costly part of the lens goes, and the mist)
  renderer.setPixelRatio(level.ratio); resize();
}

// the hint comes by itself the first time only; ticked, it comes every time
const HINT = t(touch ? '左半邊拖曳移動，右半邊拖曳環顧' : '點一下畫面用滑鼠環顧 · WASD 移動 · Shift 跑步 · Esc 設定');
let hintOff = 0, hinted = false;
// said once, from when one can move: not while the title is there
function hintOnce() {
  if (hintOnce.done) return;
  hintOnce.done = true;
  note.textContent = HINT; note.hidden = shot;
  hintOff = setTimeout(() => { note.hidden = true; }, 6000);
  if (settings.get('hint') === 'first') keepSeen();
}
settings.watch('hint', (v) => {
  document.body.classList.toggle('nohint', v === 'off' || v === 'seen');
  if (v === 'on' && hinted && ready) { note.textContent = HINT; note.hidden = false; clearTimeout(hintOff); hintOff = setTimeout(() => { note.hidden = true; }, 6000); }
  hinted = true;
});

function progress() {
  let best = 0, bd = Infinity;
  F.line.forEach((p, i) => { const d = Math.hypot(p.x + 0.5 - player.x, p.z + 0.5 - player.z, (p.y - player.floorH) * 3); if (d < bd) { bd = d; best = i; } });
  return best / Math.max(1, F.line.length - 1);
}
const stats = { fps: 0, frameMs: 0, triangles: 0, chunks: 0, radius: RADIUS, buildTimes, buildSeconds: 0 };
function report() {
  hud.textContent = `${t('高度')} ${player.floorH.toFixed(1)} m · ${t('路線')} ${Math.round(progress() * 100)}%\n${stats.fps} fps · ${(stats.triangles / 1000).toFixed(1)}k ${t('三角形')}　${t('(H 隱藏)')}${ENDLESS ? `\n${t('{n} 區在記憶體 · 釋放過 {gone}', { n: F.areas.length, gone: next.gone })}${stock.making ? t(' · 背景生成中 {n} 秒', { n: (secs() - stock.began).toFixed(0) }) : ''}` : ''}`;
}

// the hint has had its one time: the next visit is without it (this one keeps it until it fades)
const keepSeen = () => { try { if (!shot) localStorage.setItem('field-hint', 'seen'); } catch { /* nothing is kept */ } };

// ---------- loop ----------
let last = performance.now(), frames = 0, since = last, watched = false, lampClock = 0;
const paces = [];   // frames a second while one played, every half second of the last thirty
// ---------- failing eyes ----------
// Driven by landmark progress with time as a bounded helper (js/field-dread.js, field-anomaly.js).
// ?dread=0..1 sets D directly; > 1 keeps the old seconds form (for checks).
const view = {}, post = new Post(renderer), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const glass = new Lens(calm);
addEventListener('visibilitychange', () => { watched = false; });
if (!shot) settings.watch('quality', sharpen);
let dread = null, anomalies = null, figure = null, finale = null, went = 0, waking = 0;
// what the one who stands there does to the sounds
const onFigure = (what, k) => { if (what === 'hush') sounds.watched = k; else if (audio.ready) sounds.figure?.(what); };
function unease(at, wells, forcedD = null) {
  figure?.clear(scene); anomalies?.clear();
  waking = 0;
  dread = new Dread(seed, { at, wells, D: forcedD, calm });
  const lit = (x, y, z) => Math.min(1, (light.old ? luma(read(light.old, x, y, z)) : 0.5) * uniforms.expo.value) * (1 - 0.92 * (view.dim ?? 0));
  anomalies = new Anomalies(seed, dread, { light: lit, reach: RADIUS * 0.85 });
  figure = new Figure(seed, anomalies, { uniforms, LIGHT, calm, on: onFigure });
  uniforms.gateAt.value.set(0, 0, 0, 0);
  finale = new Finale({ figure, calm, gate: uniforms.gateAt.value, on: (what, k) => { if (audio.ready) sounds.finale?.(what, k); } });
  went = player.distance;
}
if (query.has('dread')) {
  const raw = Number(query.get('dread'));
  const d = Number.isFinite(raw) ? (raw > 1 ? curve(raw) : Math.max(0, raw)) : 0;
  unease(0, 0, d);
}
// nothing strange comes near what shows the way
const keepOff = () => [...F.line.filter((q) => Math.hypot(q.x - player.x, q.z - player.z) < 40), ...way.parts.flatMap((p) => p.signs.all.map((s) => ({ x: s.x + p.A.ox, y: s.y, z: s.z + p.A.oz })))];
let keepIn = 0, kept = [];
function stepsLeft() {
  const part = way.parts.includes(way.on) ? way.on : null;
  if (!part) return { left: null, toMark: true, area: null };
  const { A, net, ways } = part, w = wayOf(part);
  const toMark = Boolean(ways[way.goal]), area = A.area ? `${A.area.i},${A.area.j}` : '0,0';
  if (!w) return { left: null, toMark, area };
  const X = Math.floor(player.x) - A.ox, Z = Math.floor(player.z) - A.oz;
  const a = A.inside(X, Z) ? spanId(A, net, X, Z, player.floorH) : -1;
  const raw = a < 0 ? 65535 : toMark ? course.left(part, way.goal, a) : w.left[a];
  return { left: raw < 65535 ? raw : null, toMark, area };
}
function wakeTarget() {
  if (!player.dive) return 0;
  const o = F.marks.find((q) => q.n === EXIT)?.out;
  if (!o) return 0;
  const dist = Math.hypot(player.x - (o.x + 0.5), player.z - (o.z + 0.5), player.floorH - o.y);
  if (dist >= 16) return 0;
  if (dist >= 4 && !clear(F, player.x, player.y, player.z, o.x + 0.5, o.y + 2.5, o.z + 0.5)) return 0;
  const t = Math.min(1, Math.max(0, (16 - dist) / (16 - 2.5)));
  return t * t * (3 - 2 * t);
}
// the window behind him who waits at the end of the board (field-finale.js): nothing but light, and a little of it round the frame
let lastPane = null;
function whiteWindow(w) {
  if (!w?.k) { if (lastPane) lastPane.visible = false; return; }
  if (!lastPane) {
    lastPane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { size: { value: new THREE.Vector2() }, k: { value: 0 } },
      vertexShader: 'varying vec2 vAt; uniform vec2 size; void main() { vAt = position.xy * size; gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy * size, 0.0, 1.0); }',
      fragmentShader: 'varying vec2 vAt; uniform vec2 size; uniform float k; void main() { vec2 d = abs(vAt) - (size - 1.4); float out_ = length(max(d, 0.0)), in_ = step(max(d.x, d.y), 0.0), bar = in_ * step(min(abs(vAt.x), abs(vAt.y - 0.5)), 0.045); gl_FragColor = vec4(vec3(0.62, 0.68, 0.74) * k * (in_ * (1.0 - 0.92 * bar) + (1.0 - in_) * 0.3 * exp(-out_ * 2.6) * smoothstep(1.4, 0.9, out_)), 1.0); }' }));
    lastPane.frustumCulled = false; lastPane.renderOrder = -1; scene.add(lastPane);
  }
  lastPane.visible = true; lastPane.material.uniforms.k.value = w.k; lastPane.material.uniforms.size.value.set(w.w / 2 + 1.4, w.h / 2 + 1.4);
  lastPane.position.set(w.x, w.y + w.h / 2, w.z); lastPane.rotation.y = Math.atan2(w.nx, w.nz);
}
function worsen(dt) {
  tune.update(dt, here.zone);
  for (const [u, id] of TUNES) uniforms[u].value = tune.of(id);
  if (!dread) return;
  const moved = Math.max(0, player.distance - went);
  went = player.distance;
  if ((keepIn -= dt) <= 0) { keepIn = 0.5; kept = keepOff(); }
  dread.update(dt, { moved, wells: way.goal, ...stepsLeft() });
  dread.apply(view, shown ?? dread.D);
  const now = { player, camera, scene, F, view, zone: here.zone, keep: kept, rest: arrivals.rest || player.dive || finale.active };
  anomalies.update(dt, now); finale.update(dt, now); whiteWindow(finale.pane); figure.update(dt, now);
  arrivals.apply(view);
  waking += (wakeTarget() - waking) * (1 - Math.exp(-dt / 0.6));
  if (waking > 0.001) {
    for (const k of ['far', 'near']) view[k] += (1 - view[k]) * waking;
    for (const k of ['dim', 'drain', 'cold', 'vignette', 'grain', 'sway', 'blur', 'crawl', 'warp', 'double']) view[k] *= 1 - waking;
  }
  tune.apply(view, 'dread');
  uniforms.farK.value = view.far; uniforms.nearK.value = view.near; uniforms.dim.value = view.dim; uniforms.cold.value = view.cold; uniforms.flicker.value = view.flicker; uniforms.crawl.value = view.crawl;
  for (let i = 0; i < 4; i++) { const d = view.dead[i]; uniforms.deadK.value[i] = d?.k ?? 0; if (d) uniforms.dead.value[i].set(d.x, d.y, d.z, d.r); }
}
// the eye goes under where the floor leads down into the water (js/field-exit.js), and comes up again
let deepDown = 0;
function under() {
  const [, y] = lens, is = player.dive && y < player.wl ? 1 : 0;
  uniforms.sunk.value = is; uniforms.seaY.value = player.wl === player.wl ? player.wl : 0;
  if (is !== deepDown) { deepDown = is; if (audio.ready) { audio.setUnder(is); audio.play('splash1', 0.3, is ? 0.5 : 0.8); } if (!is) glass.wet = 1; }
  else if (is && audio.ready && !audio.thick) audio.setUnder(1);   // (the sound was begun, or begun again, down there)
  return is;
}
// Where one is: the look of the place (js/field-looks.js), for the eye, the ear and whoever asks what may happen here. In a neck it is
// that of the side one stands on. zone: which of the five worlds; of a place unlike its surroundings, that of these
const here = { look: LOOKS[0], n: 0, zone: 0 };
function whereabouts() {
  const { x, z } = player, A = F.areaAt(Math.floor(x), Math.floor(z));
  if (!A) return;
  const s = F.column(Math.floor(x), Math.floor(z)).find((q) => Math.abs(q.lo - player.floorH) < 0.5);
  if (s) { [here.n] = F.skin(Math.floor(x), Math.floor(z), s); here.look = LOOKS[here.n]; }
  here.zone = here.look.zone < 0 ? zoneAt(x) : here.look.zone;
}
// what it is called where one is: by what one sees about one
let noted = null;   // the last place put down in the record of the rounds
const calledHere = () => (here.look.name ? { id: `${here.look.id}@${Math.round(player.x / 60)},${Math.round(player.z / 60)}`, name: here.look.name, sub: '' } : { id: `zone${here.zone}`, name: ZONES[here.zone].name, sub: ZONES[here.zone].about });
// The colour of the place one is in comes over the picture (js/field-themes.js), as much of it as is set (field-tune.js)
const gel = { low: [1, 1, 1], high: [1, 1, 1], x: NaN, z: NaN, theme: null };
function themeHere() {
  const { x, z } = player, A = F.areaAt(x, z);
  if (!A) return gel.theme;
  const i = A.at(Math.floor(x - A.ox), Math.floor(z - A.oz)), s = A.column(Math.floor(x - A.ox), Math.floor(z - A.oz)).find((q) => Math.abs(q.lo - player.floorH) < 0.3), L = s && s.k >= 4 ? A.lands[s.k - 4] : A, R = L.reaches[L.own[i]];
  return R ? themeOf(F.seed, R.x + A.ox, R.z + A.oz) : gel.theme;
}
const CORE_GEL = { high: [0.97, 1.0, 1.03], low: [0.91, 0.98, 1.05] };
const INVERTED_GEL = { high: [0.89, 0.99, 1.07], low: [0.78, 0.95, 1.08] };
const BROKEN_GEL = { high: [0.81, 0.85, 0.90], low: [0.71, 0.77, 0.83] };
const RING_GEL = { high: [0.78, 0.88, 0.97], low: [0.54, 0.66, 0.76] };
const ABYSS_GEL = { high: [0.75, 0.87, 0.92], low: [0.56, 0.72, 0.78] };
const mixGel = (a, b, t) => ({ high: a.high.map((v, q) => v + (b.high[q] - v) * t), low: a.low.map((v, q) => v + (b.low[q] - v) * t) });
function hallGel(base) {
  let out = base;
  for (const m of F.marks) {
    if (m.kind !== 'skylight' && m.kind !== 'core' && m.kind !== 'inverted' && m.kind !== 'broken' && m.kind !== 'ring' && m.kind !== 'abyss') continue;
    const d = Math.hypot(player.x - m.x, player.z - m.z);
    if (d >= 22) continue;
    const t = Math.min(1, Math.max(0, (22 - d) / 8)), w = t * t * (3 - 2 * t);
    const tgt = m.kind === 'skylight' ? PLAIN : m.kind === 'inverted' ? INVERTED_GEL : m.kind === 'broken' ? BROKEN_GEL : m.kind === 'ring' ? RING_GEL : m.kind === 'abyss' ? ABYSS_GEL : CORE_GEL;
    out = mixGel(out, tgt, w);
  }
  return out;
}
function colourIn(dt) {
  const on = settings.get('gel') && !gel.off, much = on ? tune.of('gel') : 0;
  const { x, z } = player, set = !(Math.hypot(x - gel.x, z - gel.z) < 40);
  gel.x = x; gel.z = z; gel.theme = themeHere(); whereabouts();
  const inv = [...F.marks, ...F.hung].find((m) => m.kind === 'inverted' && m.hall && Math.hypot(x - m.x, z - m.z) < 32);
  if (inv) uniforms.invPool.value.set(inv.x, inv.hall.waterY, inv.z, Math.max(inv.hall.poolHx, inv.hall.poolHz)); else uniforms.invPool.value.set(0, 0, 0, 0);
  // (the lamps' own tints step back, or a cool place under a yellow lamp turns green)
  uniforms.lampOwn.value = Math.min(1, (0.72 - 0.44 * Math.min(1, much)) * tune.of('lamp'));
  // (a place unlike all about it, or one with a name, is known by its own colours, as the great halls are)
  const own = here.look.rare || here.look.marked ? 0.7 : 0, to = deepDown || !on ? PLAIN : mixGel(hallGel(gel.theme ?? PLAIN), PLAIN, own), k = set || gel.off ? 1 : 1 - Math.exp(-dt / 2.2);
  for (const [name, u] of [['low', uniforms.gelLow], ['high', uniforms.gelHigh]]) { gel[name] = gel[name].map((v, q) => v + (to[name][q] - v) * k); u.value.set(...gel[name].map((v) => Math.max(0.2, 1 + (v - 1) * much))); }
}
// (?lens=0: none, for checks that read the picture)
function look(dt) {
  glass.update(dt, { F, player, light: light.adapted ?? 0.3, speed: ride ? ride.v : 0, zone: here.zone });
  glass.apply(view, settings.get('lens') && query.get('lens') !== '0');
  tune.apply(view, 'lens');
  // under water: soft and swimming, and dark towards the edges; approaching the exit window clears it like waking up
  const k = under(), uw = k * (1 - waking);
  if (k > 0) { view.swim = Math.max(view.swim ?? 0, uw); view.soft = (view.soft ?? 0) + 0.5 * uw; view.bloom = (view.bloom ?? 0) + 0.8 * k; view.vignette = Math.min(0.55, (view.vignette ?? 0) + 0.3 * uw); view.wet = 0; }
  // (it is dark enough down there: failing eyes do not take what little is left)
  if (k > 0) { uniforms.dim.value = (view.dim ?? 0) * (1 - 0.75 * k); uniforms.farK.value = Math.max(uniforms.farK.value, 0.7 + 0.3 * waking); }
  uniforms.mistK.value = glass.spare || settings.get('quality') === 'low' ? 0 : 1;
}
// what floats: pushed by whoever walks into it, and where it cannot give way it holds him
const gait = { x: NaN, z: NaN, vx: 0, vz: 0 };
function openWater(x, z, y) { return ground.spansAt(x, z).some((s) => Math.abs(s.wl - y) < 0.04 && s.hi > y + 0.5) && !F.blockedBy(x, z, y - 0.2, 0.02); }
function drift(dt, t) {
  const dx = player.x - gait.x, dz = player.z - gait.z, far = !(Math.hypot(dx, dz) < 1);   // (set down somewhere else)
  gait.vx = far || !dt ? 0 : dx / dt; gait.vz = far || !dt ? 0 : dz / dt;
  const p = { x: player.x, y: ride || player.air ? 1e6 : player.floorH, z: player.z, vx: gait.vx, vz: gait.vz };
  camera.getWorldDirection(facingTo);
  for (const d of dressed.values()) if (d.giants.update(dt, { x: player.x, y: player.floorH + 1.6, z: player.z, ahead: facingTo.toArray() }, eyeTo)) music.rest(10);
  for (const d of dressed.values()) { const back = d.floats?.update(dt, t, p); if (back) player.tryMove(ground, player.x + back[0], player.z + back[1], true); }
  gait.x = player.x; gait.z = player.z;
}
function draw() {
  aim();
  if (dread) camera.rotation.z += view.sway ?? 0;
  post.render(scene, camera, view, performance.now() / 1000);
}
let drew = 0;
// resolves once the GPU is done with what it was given, so that a place does not stand still when it comes out of the dark
async function drawn() {
  const gl = renderer.getContext(), until = performance.now() + 5000, pause = (ms) => new Promise((done) => { setTimeout(done, ms); });
  for (let n = 0; n < 2; n++) {
    await pause(120);
    const mark = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!mark) return;
    gl.flush();
    while (gl.getSyncParameter(mark, gl.SYNC_STATUS) !== gl.SIGNALED && performance.now() < until) await pause(16);
    gl.deleteSync(mark);
  }
}
function frame(now) {
  requestAnimationFrame(frame);   // (first of all: should something in here break once, the next frame still comes)
  if (still) { last = now; return; }   // (between two worlds, in the dark)
  const took = now - last, dt = Math.min(0.05, Math.max(0, took / 1000));
  last = now;
  const started = performance.now();
  const [lx, ly] = input.consumeLook();
  const move = input.move();
  player.moving = player.running = false;   // only an update says one walks: else the footsteps never stop
  if (game && !game.playing) { game.idle(dt); player.settle(ground, dt); } else if (ride) glide(dt, lx, ly); else {
    player.look(lx, ly);
    if (move.x || move.z || player.air) player.update(ground, dt, move); else player.settle(ground, dt);
    if (!player.air) board(move);
  }
  if (game?.playing && here.look !== noted) { noted = here.look; beenIn(noted.id); }
  if (!game || game.playing) { lead(); arrivals.update(dt, calledHere()); game?.step(dt); }
  if (ENDLESS && !game?.dark && (!game || game.playing || soon)) areasAbout();
  signpost();
  climbSmoothly(dt);
  stream(false);
  // while something is missing from the view it may take more of the frame
  const all = work(ready ? BUDGET : 14);
  if (!whole) whole = all;
  if (!ready) {
    const [there, of] = laid();
    loading.laid(there, of);
    if (there === of || whole) { ready = true; note.classList.remove('loading'); note.hidden = true; if (!game) { loading.end(); hintOnce(); } }
  }
  openUp(dt);
  uniforms.time.value = now / 1000;
  aim();
  listen(dt);
  if ((lampClock += dt) > 0.4) { lampClock = 0; mirrorLamps(); if (ready && (!game || game.playing)) saySo(); }
  relight(dt);
  if (!game || game.playing) worsen(dt);
  else if (arrivals.now) { arrivals.begin(); uniforms.flicker.value = view.flicker = 1; }   // (back to the title in the middle of it)
  awake(Boolean(game?.playing) && !settings.open);
  look(dt);
  chores.shift()?.();
  drift(dt, now / 1000);
  for (const d of dressed.values()) d.props?.update(player.x, player.z);
  colourIn(dt);
  // (behind the dark nobody sees it, and a picture that is not shown is not held to the pace of the screen: it would only pile up)
  if (painted && (!game?.dark || now - drew > 100)) { drew = now; draw(); }
  stats.frameMs += (performance.now() - started - stats.frameMs) * 0.05;
  stats.triangles = renderer.info.render.triangles;
  stats.chunks = built.size;
  frames++;
  // (never judged while a place is still loading, nor by the first frame after something that is not play)
  const playing = whole && !shot && !document.hidden && !settings.open && (!game || game.playing) && settings.get('quality') === 'auto';
  if (!playing) pace.clear(); else if (watched && pace.frame(took)) sharpen();
  watched = playing;   // (and see below: a page that was hidden comes back with one very long frame)
  if (now - since >= 500) {
    stats.fps = Math.round((frames * 1000) / (now - since));
    if (whole && !document.hidden && !settings.open && (!game || game.playing)) { paces.push(stats.fps); if (paces.length > 60) paces.shift(); }
    frames = 0; since = now;
    if (!hud.hidden) report();
  }
}

// renders n times, then waits for the GPU once: the cost of a frame without vsync
function bench(n = 60) {
  const gl = renderer.getContext(), pixel = new Uint8Array(4), sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  draw(); sync();
  const t = performance.now();
  for (let i = 0; i < n; i++) draw();
  sync();
  return (performance.now() - t) / n;
}

// How to have the browser use another graphics card (Windows only): in the settings, which are the pause too, when four of the last
// thirty seconds of play were slow on a chip that is part of the processor. A page cannot tell whether there is another card
const mayHaveBetter = /Windows/.test(navigator.userAgent) && shared(renderer.getContext());
settings.onOpen((open) => {
  if (!open) return;
  const card = document.getElementById('card');
  card.hidden = !mayHaveBetter || paces.filter((fps) => fps < 28).length < 8;
  if (!card.hidden) card.parentElement.scrollTop = 0;   // (the settings open as far down as they were left)
});
settings.watch('info', (v) => { hud.hidden = !v || shot; if (v) report(); });
stats.buildSeconds = (performance.now() - began) / 1000;
const at = query.get('at')?.split(',').map(Number);
if (at && at.length >= 3 && at.every(Number.isFinite)) place(at[0], at[1], at[2], at[3] ?? 0, at[4] ?? 0);
else if (!game) go(startPlace());
note.hidden = false;
fillMenu();
// (told of on the title until the first picture is lit, and by the game whenever it sets one down)
const load = (plan, at) => { if (!plan) loading.end(); else { loading.begin(plan === 'area' ? 'make' : plan, secs(), plan === 'area' ? stock.progress(...at) : null); showLoading(); } };
game?.attach({ player, input, way, F, make: (i, j) => stock.want(i, j), behind: (i, j) => stock.behind(i, j), load, renew, soon: (p) => { soon = p; stream(true); }, go, settled: () => ready && painted && lit(), start: startPlace, view: () => (F.areas[0].vast?.sills.length ? hallPlace() : startPlace()), riding: () => ride, touch, hint: hintOnce, unease, drawn, begin: () => arrivals.begin(), out: () => arrivals.mark(EXIT) });

window.__field = { named: { list: namedPlaces, view: viewNamed }, LIGHT, pace, gel, here, tune, arrivals, dressed, unease, view, glass, get dread() { return dread; }, get anomalies() { return anomalies; }, get figure() { return figure; }, get finale() { return finale; }, figureRules: FIGURE, game, audio, sounds, next, get stock() { return stock; }, gatePlace, reach, way, F, player, camera, renderer, scene, uniforms, light, stats, built, bench, draw, place, places, startPlace, markPlace, slidePlace, hallPlace, go, get ride() { return ride; }, get ready() { return whole && painted; }, get near() { return ready; }, get lightReady() { return lit(); } };
paint([post.quad, post.camera]);
begin();
requestAnimationFrame(frame);
