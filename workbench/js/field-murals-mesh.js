// STAGE 4, showing
// Draws what js/field-murals.js lays: all of an area in one mesh and one picture. It is lit, hazed and jointed as the tiles
// behind it are, and gives no light of its own.
//   const M = muralMesh(list, uniforms, LIGHT, ox, oz);  scene.add(M.mesh);  M.hideNear(x, z, r);  M.dispose();
import * as THREE from 'three';
import { ART as EVERY } from './field-art.js';
import { ART_EN } from './field-art-en.js';
import { EN } from './field-lang.js';

const ART = EVERY.filter((a) => a.group !== 'giant');   // (those are drawn by field-giants-mesh.js)
const HOW = { enamel: 0, mosaic: 1, paint: 2, chalk: 3, stain: 4, mould: 5 };
const SIDE = 2048, GAP = 6;

// where each picture lies on the sheet, the same on every machine; drawing them follows
function layOut() {
  for (let px = 420; ; px = Math.floor(px * 0.94)) {
    const at = new Map();
    let x = GAP, y = GAP, row = 0, fits = true;
    for (const a of [...ART].sort((p, q) => q.h - p.h || (p.name < q.name ? -1 : 1))) {
      const w = Math.round(a.w * px), h = Math.round(a.h * px);
      if (x + w + GAP > SIDE) { x = GAP; y += row + GAP; row = 0; }
      if (y + h + GAP > SIDE) { fits = false; break; }
      at.set(a.name, [x, y, w, h]); x += w + GAP; row = Math.max(row, h);
    }
    if (fits) return { at, px };
  }
}
let sheet = null;
function sheetOf() {
  if (sheet) return sheet;
  const { at } = layOut(), canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE;
  const g = canvas.getContext('2d'), texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4; texture.flipY = false;
  const ready = Promise.all(ART.map((a) => new Promise((done, fail) => {
    const img = new Image(), [x, y, w, h] = at.get(a.name);
    img.onload = () => { g.drawImage(img, x, y, w, h); done(); };
    img.onerror = () => fail(new Error('mark not drawn: ' + a.name));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent((EN && ART_EN[a.name]) || a.svg);
  }))).then(() => { texture.needsUpdate = true; });
  return (sheet = { at, texture, ready, canvas });
}

const VERT = `
  attribute vec2 aLocal; attribute vec4 aInfo;
  varying vec3 vWorld, vNormal; varying vec2 vUv, vLocal; varying vec4 vInfo;
  void main() {
    vWorld = position; vNormal = normal; vUv = uv; vLocal = aLocal; vInfo = aInfo;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (position - cameraPosition), 1.0);
  }`;
const FRAG = (light) => `${light}
  uniform sampler2D sheet;
  varying vec3 vWorld, vNormal; varying vec2 vUv, vLocal; varying vec4 vInfo;   // info: how, wear, metres wide, metres tall
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float grain(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  void main() {
    int how = int(vInfo.x + 0.5);
    float wear = vInfo.y;
    vec3 n = normalize(vNormal), ray = vWorld - cameraPosition;
    float dist = length(ray);
    // the joints of the wall behind: three tiles to a metre along it, two and a half up it (as js/field-scene.js has them)
    float along = abs(n.x) > 0.5 ? vWorld.z : vWorld.x;
    vec2 q = vec2(along * 3.0, vWorld.y * 2.5), fw = fwidth(q), edge = abs(fract(q - 0.5) - 0.5);
    float share = min(1.0, 0.045 / max(fw.x, fw.y)), fade = clamp(1.35 - max(fw.x, fw.y) * 2.6, 0.0, 1.0);
    vec2 line = smoothstep(vec2(0.016), vec2(0.016) + fw * 1.3, edge);
    float grout = fade * share * (1.0 - min(line.x, line.y));
    vec2 metre = vLocal * vInfo.zw, place = vec2(along, vWorld.y);
    vec4 t = texture2D(sheet, vUv);
    float soft = 1.0, lift = 0.0, spot = 0.0;
    if (how == 1) {
      // small stones of a centimetre and a half: each takes the colour under its middle
      vec2 s = q * 24.0, mid = (floor(s) + 0.5) / 24.0;
      vec2 off = (mid - q) / vec2(3.0, 2.5);   // metres
      float dirx = abs(n.x) > 0.5 ? -sign(n.x) : sign(n.z);   // which way along the wall the picture runs
      t = textureGrad(sheet, vUv + vec2(off.x * dirx * dFdu.x, -off.y * dFdu.y), dFdx(vUv), dFdy(vUv));
      vec2 st = abs(fract(s) - 0.5), sw = fwidth(s);
      float gap = max(smoothstep(0.42 - sw.x, 0.42 + sw.x, st.x), smoothstep(0.42 - sw.y, 0.42 + sw.y, st.y)) * clamp(1.4 - max(sw.x, sw.y) * 1.6, 0.0, 1.0);
      t.a = step(0.5, t.a) * (1.0 - 0.5 * gap);
      t.rgb *= 1.0 + 0.11 * (hash(floor(s)) - 0.5);
      soft = step(wear * 0.05, hash(floor(s) + 7.0));   // a few stones are gone
    } else if (how == 2) {
      // paint: worn through in patches, thinned in the joints
      float peel = grain(place * 23.0) * 0.65 + grain(place * 71.0) * 0.35;
      soft = smoothstep(wear * 0.55 - 0.04, wear * 0.55 + 0.04, peel) * (1.0 - 0.6 * grout) * 0.93;
    } else if (how == 3) {
      // chalk: a dry grain, lost in the joints
      soft = smoothstep(0.04, 0.5, grain(place * 140.0) * 0.6 + grain(place * 17.0) * 0.55) * (1.0 - 0.75 * grout) * (0.95 - 0.3 * wear);
    } else if (how == 4) {
      soft = (0.62 + 0.3 * grain(place * 9.0)) * (1.0 - 0.3 * grout);
    } else if (how == 5) {
      // the picture is read a few centimetres askew, so no round edge of it shows
      vec2 warp = vec2(grain(place * 11.0), grain(place * 11.0 + 31.0)) - 0.5 + 0.5 * (vec2(grain(place * 37.0), grain(place * 37.0 + 17.0)) - 0.5);
      t = textureGrad(sheet, vUv + warp * 0.11 * dFdu, dFdx(vUv), dFdy(vUv));
      // damp: the picture says how foul each place is. It takes the joints first, wider where it is worse, then spreads
      // over the glaze in specks with a thin film between; no outline of the picture's own is ever seen
      float wet = smoothstep(0.02, 0.9, t.a) * (0.45 + 1.1 * grain(place * 7.0));
      // in the joints it is patchy, fat here and gone there, and bleeds a little onto the glaze
      float reach = 0.012 + 0.07 * wet * grain(place * 23.0) * grain(place * 61.0) * 2.0;
      float near_ = 1.0 - smoothstep(reach * 0.4, reach + max(fw.x, fw.y), min(edge.x, edge.y));
      float joint = near_ * smoothstep(0.34, 0.72, grain(place * 29.0) * 0.6 + grain(place * 90.0) * 0.2 + wet * 0.4) * smoothstep(0.06, 0.4, wet);
      float fine = mix(0.5, grain(place * 130.0), clamp(1.4 - fwidth(place.x * 130.0), 0.0, 1.0));
      float speck = smoothstep(0.98 - 0.55 * wet, 1.14 - 0.55 * wet, grain(place * 41.0) * 0.6 + fine * 0.55) * smoothstep(0.04, 0.3, wet);
      float film = wet * 0.55 * (0.35 + 0.65 * grain(place * 16.0));
      float foul = max(joint, speck);
      t.rgb *= 1.0 - 0.24 * foul;
      t.a = 1.0;
      soft = clamp(max(joint * 0.72, speck * 0.74) + film * (1.0 - foul * 0.6), 0.0, 0.85);
    } else {
      // enamel: a pale lip round the plate, a nail in each corner, rust creeping from them
      vec2 half_ = vInfo.zw * 0.5, p = abs(metre - half_);
      float in_ = min(half_.x - p.x, half_.y - p.y);
      lift = 0.16 * (1.0 - smoothstep(0.004, 0.012, in_)) * (vLocal.y < 0.5 ? 1.0 : -0.6);
      // rust creeps in from the edge and out of the screw holes, two or three centimetres, never over the words; the rest
      // of the plate only pales a little with age
      float nail = length(p - (half_ - 0.028));
      float from = max(1.0 - smoothstep(0.006, 0.026, in_), 1.0 - smoothstep(0.01, 0.028, nail));
      float rust = from * smoothstep(0.35, 0.75, grain(place * 46.0) * 0.6 + wear * 0.6);
      t.rgb = mix(t.rgb, vec3(dot(t.rgb, vec3(0.3, 0.55, 0.15))) * 0.6 + 0.38, wear * 0.18 * smoothstep(0.4, 0.75, grain(place * 11.0)));
      t.rgb = mix(t.rgb, vec3(0.36, 0.19, 0.09), rust * 0.8);
      if (nail < 0.009) { t.rgb = vec3(0.3, 0.29, 0.27) * (1.0 + 0.5 * (metre.y > vInfo.w * 0.5 ? 1.0 : -1.0) * step(0.003, nail)); t.a = 1.0; }
      spot = 1.0;
    }
    float alpha = t.a * soft;
    if (alpha < 0.02) discard;
    float facing = mix(0.8 + 0.11 * n.x + 0.05 * n.z, 0.74, clamp(-n.y, 0.0, 1.0)), shade = facing;
    if (abs(n.y) > 0.5) shade = 0.7;
    vec3 L = lightAt(vWorld + normalize(vec3(n.x, 0.0, n.z) + vec3(0.0, 0.001, 0.0)) * 0.55);
    vec3 sight = vec3(0.022, 0.027, 0.030) * (1.0 - smoothstep(1.0, 9.0, dist));
    vec3 albedo = t.rgb * t.rgb * (1.0 + lift) * (1.0 - mix(0.14, 0.05, spot) * wear * grain(place * 6.0));
    vec3 colour = tone(albedo * 0.9 * mix(1.0, shade, 0.5) * (L + sight + 0.003)) * (shade / mix(1.0, shade, 0.5));
    if (how == 0) colour += vec3(0.06) * pow(max(0.0, 1.0 - abs(dot(ray / dist, n))), 3.0) * L;   // glazed
    else if (how != 5) colour *= 1.0 - (how == 1 ? 0.12 : 0.17) * grout;
    float haze = hazeAmount(dist);
    gl_FragColor = vec4(dither(mix(colour, hazeColour(L, ray / dist, dist), haze)), alpha);
  }`;

export function muralMesh(list, shared, light, ox = 0, oz = 0) {
  const { at, texture, ready } = sheetOf();
  const pos = [], nor = [], uv = [], local = [], info = [], idx = [], ranges = [];
  let dFdu = null;
  const quad = (pts, n, uvs, ls, inf) => {
    const k = pos.length / 3;
    for (let i = 0; i < 4; i++) { pos.push(...pts[i]); nor.push(...n); uv.push(...uvs[i]); local.push(...ls[i]); info.push(...inf); }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  for (const m of list) {
    const [px, py, pw, ph] = at.get(m.art), how = HOW[m.how], raised = how === 0 ? 0.016 : 0.004, x = m.x + ox, z = m.z + oz;
    const rx = m.nz, rz = -m.nx;   // to the right, seen from before it
    const u0 = px / SIDE, u1 = (px + pw) / SIDE, v0 = py / SIDE, v1 = (py + ph) / SIDE, inf = [how, m.wear, m.w, m.h], from = pos.length / 3;
    dFdu ??= [pw / SIDE / m.w, ph / SIDE / m.h];   // the sheet has one scale throughout: so much of it to a metre
    const P = (s, t, out) => [x + rx * s * m.w / 2 + m.nx * out, m.y + t * m.h / 2, z + rz * s * m.w / 2 + m.nz * out];
    quad([P(-1, -1, raised), P(1, -1, raised), P(1, 1, raised), P(-1, 1, raised)], [m.nx, 0, m.nz], [[u0, v1], [u1, v1], [u1, v0], [u0, v0]], [[0, 0], [1, 0], [1, 1], [0, 1]], inf);
    if (how === 0) {
      // the thickness of the plate: its four edges
      const e = [u0 + 3 / SIDE, (v0 + v1) / 2], flat = [e, e, e, e], l = [[0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]];
      quad([P(1, -1, raised), P(1, -1, 0), P(1, 1, 0), P(1, 1, raised)], [rx, 0, rz], flat, l, inf);
      quad([P(-1, -1, 0), P(-1, -1, raised), P(-1, 1, raised), P(-1, 1, 0)], [-rx, 0, -rz], flat, l, inf);
      quad([P(-1, 1, raised), P(1, 1, raised), P(1, 1, 0), P(-1, 1, 0)], [0, 1, 0], flat, l, inf);
      quad([P(-1, -1, 0), P(1, -1, 0), P(1, -1, raised), P(-1, -1, raised)], [0, -1, 0], flat, l, inf);
    }
    ranges.push({ x, z, from, to: pos.length / 3 });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aLocal', new THREE.Float32BufferAttribute(local, 2));
  g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 4)); g.setIndex(idx); g.computeBoundingSphere();
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, sheet: { value: texture }, dFdu: { value: new THREE.Vector2(...(dFdu ?? [0, 0])) } },
    vertexShader: VERT, fragmentShader: 'uniform vec2 dFdu;\n' + FRAG(light),
    // blended, yet drawn with the solid things: the water comes over it as over the wall
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.matrixAutoUpdate = false; mesh.renderOrder = 1;
  return {
    mesh, ready, list,
    // put away what hangs within r of a place (a way sign has come to hang there)
    hideNear(x, z, r = 6) {
      const p = g.attributes.position;
      for (const q of ranges) if (Math.hypot(q.x - x, q.z - z) < r) for (let i = q.from; i < q.to; i++) p.setXYZ(i, q.x, -999, q.z);
      p.needsUpdate = true;
    },
    dispose() { mesh.removeFromParent(); g.dispose(); material.dispose(); },
  };
}
export const muralSheet = () => sheetOf();
