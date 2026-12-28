// STAGE 4, showing
// Draws what js/field-floats.js lays, and moves it: plastic and foam, lit and hazed as the tiles are, bobbing, pushed aside by
// whoever comes (to the eye only: nothing here collides). One draw call for each shape.
//   const G = floatsMesh(list, uniforms, LIGHT, ox, oz);  scene.add(G.group);  each frame: G.update(dt, t, x, y, z);  G.dispose();
import * as THREE from 'three';

const SHAPE = { ring: 'torus', buoy: 'torus', board: 'board', ball: 'ball', noodle: 'noodle', duck: 'duck', bead: 'bead' };
const TYPE = { ring: 0, board: 1, ball: 2, buoy: 3, noodle: 4, duck: 5, bead: 6 };
const RIDE = { ring: 0.045, buoy: 0.035, board: 0.012, ball: 0.12, noodle: 0.018, duck: 0.035, bead: 0.02 };
const BODY = { ring: 0.4, buoy: 0.42, board: 0.3, ball: 0.19, noodle: 0.3, duck: 0.14, bead: 0 };
const COLOURS = [0xc23a32, 0xe0a81c, 0x2a69b8, 0x2f9668, 0xd8d4c6];

// several shapes into one, each vertex knowing which part it is of
function merge(parts) {
  const pos = [], nor = [], part = [];
  for (const [g0, k] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
    for (let i = 0; i < g.attributes.position.count; i++) part.push(k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  return g;
}
function shapeOf(name) {
  if (name === 'torus') return merge([[new THREE.TorusGeometry(0.31, 0.11, 12, 32).rotateX(Math.PI / 2), 0]]);
  if (name === 'ball') return merge([[new THREE.SphereGeometry(0.18, 24, 16), 0]]);
  if (name === 'bead') return merge([[new THREE.CylinderGeometry(0.075, 0.075, 0.2, 14).rotateZ(Math.PI / 2), 0], [new THREE.CylinderGeometry(0.018, 0.018, 0.27, 6).rotateZ(Math.PI / 2), 1]]);
  if (name === 'board') {
    // a kickboard: square at the back, round at the front, its edges softened
    const s = new THREE.Shape();
    s.moveTo(-0.14, -0.22); s.lineTo(0.14, -0.22); s.quadraticCurveTo(0.16, -0.22, 0.16, -0.2); s.lineTo(0.16, 0.08);
    s.absarc(0, 0.08, 0.16, 0, Math.PI, false); s.lineTo(-0.16, -0.2); s.quadraticCurveTo(-0.16, -0.22, -0.14, -0.22);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 14 });
    return merge([[g.translate(0, 0, -0.015).rotateX(-Math.PI / 2), 0]]);
  }
  if (name === 'noodle') {
    const c = new THREE.CatmullRomCurve3([-0.65, -0.33, 0, 0.33, 0.65].map((x) => new THREE.Vector3(x, 0, 0.14 * (1 - (x / 0.65) ** 2))));
    const cap = (x) => new THREE.CircleGeometry(0.038, 12).rotateY(x < 0 ? -Math.PI / 2 : Math.PI / 2).translate(x, 0, 0);
    return merge([[new THREE.TubeGeometry(c, 28, 0.038, 10, false), 0], [cap(-0.65), 1], [cap(0.65), 1]]);
  }
  const ball = (r, x, y, z, sx = 1, sy = 1, sz = 1) => { const g = new THREE.SphereGeometry(r, 16, 12); g.scale(sx, sy, sz); return g.translate(x, y, z); };
  return merge([
    [ball(0.1, 0, 0.02, -0.01, 0.95, 0.75, 1.3), 0], [ball(0.045, 0, 0.06, -0.12, 0.8, 0.8, 1.2), 0], [ball(0.065, 0, 0.12, 0.06), 0],
    [new THREE.ConeGeometry(0.028, 0.06, 10).rotateX(Math.PI / 2).scale(1.3, 0.6, 1).translate(0, 0.108, 0.14), 1],
    [ball(0.011, 0.034, 0.14, 0.108), 2], [ball(0.011, -0.034, 0.14, 0.108), 2],
  ]);
}

const VERT = `
  attribute float aPart; attribute vec4 aLook, aMore;   // look: colour, type.  more: old, water height
  varying vec3 vWorld, vNormal, vOwn; varying float vPart, vOld, vWater; varying vec4 vLook;
  void main() {
    vec4 w = instanceMatrix * vec4(position, 1.0);
    vWorld = w.xyz; vNormal = normalize(mat3(instanceMatrix) * normal); vOwn = position; vPart = aPart; vLook = aLook; vOld = aMore.x; vWater = aMore.y;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (w.xyz - cameraPosition), 1.0);
  }`;
const FRAG = (light) => `${light}
  varying vec3 vWorld, vNormal, vOwn; varying float vPart, vOld, vWater; varying vec4 vLook;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.5453); }
  float grain(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
  void main() {
    int type = int(vLook.a + 0.5), part = int(vPart + 0.5);
    vec3 n = normalize(vNormal), ray = vWorld - cameraPosition, c = vLook.rgb;
    if (!gl_FrontFacing) n = -n;
    float dist = length(ray), turn = atan(vOwn.z, vOwn.x) / 6.2832 + 0.5, seam = 0.0, gloss = 0.5;
    vec3 white = vec3(0.86, 0.85, 0.8);
    if (type == 0) {          // a swim ring: two tones, a seam round its outer and inner edge, a valve
      if (mod(floor(turn * 8.0), 2.0) < 0.5) c = mix(c, white, 0.82);
      seam = 1.0 - smoothstep(0.004, 0.009, abs(vOwn.y));
      if (distance(vOwn, vec3(0.31, 0.11, 0.0)) < 0.022) c = white;
    } else if (type == 3) {   // a lifebuoy: orange red with four white bands and a rope's dark line
      c = mix(vec3(0.72, 0.16, 0.06), white, step(abs(fract(turn * 4.0) - 0.5), 0.12));
      seam = 1.0 - smoothstep(0.005, 0.012, abs(length(vOwn.xz) - 0.405));
      gloss = 0.3;
    } else if (type == 1) {   // a kickboard of foam, a stripe across it
      if (abs(vOwn.z - 0.02) < 0.045) c = white;
      c *= 1.0 + 0.16 * (grain(vOwn * 120.0) - 0.5);
      gloss = 0.08;
    } else if (type == 2) {   // a beach ball: six gores and two caps
      float g = mod(floor(turn * 6.0), 6.0);
      c = g < 0.5 ? vec3(0.76, 0.2, 0.16) : g < 2.5 && g > 1.5 ? vec3(0.16, 0.4, 0.72) : g > 3.5 && g < 4.5 ? vec3(0.88, 0.66, 0.1) : white;
      if (abs(vOwn.y) > 0.162) c = white;
      seam = 1.0 - smoothstep(0.02, 0.05, abs(fract(turn * 6.0 + 0.5) - 0.5));
      seam *= step(abs(vOwn.y), 0.162);
    } else if (type == 4) {   // a foam noodle
      c *= 1.0 + 0.12 * (grain(vOwn * 160.0) - 0.5);
      if (part == 1) c *= 0.45;
      gloss = 0.08;
    } else if (type == 5) {   // a rubber duck
      c = part == 1 ? vec3(0.9, 0.36, 0.05) : part == 2 ? vec3(0.02) : vec3(0.92, 0.7, 0.06);
      gloss = 0.7;
    } else {                  // the floats of a lane rope
      if (part == 1) c = vec3(0.2, 0.2, 0.19);
      seam = 1.0 - smoothstep(0.004, 0.01, abs(abs(vOwn.x) - 0.075));
    }
    // age: faded toward chalky, scuffed; wet and grimed about the water line
    float scuff = smoothstep(0.55, 0.85, grain(vOwn * 34.0));
    c = mix(c, vec3(dot(c, vec3(0.3, 0.55, 0.15))) * 1.1 + 0.12, vOld * 0.5);
    c = mix(c, vec3(0.62, 0.6, 0.53), scuff * vOld * 0.45);
    float over = vWorld.y - vWater;
    float wet = 1.0 - smoothstep(0.008, 0.03, over);
    c *= mix(1.0, 0.7, wet);
    c = mix(c, vec3(0.2, 0.24, 0.16), (1.0 - smoothstep(0.004, 0.012, abs(over - 0.03))) * vOld * 0.5);
    c *= 1.0 - 0.3 * seam;
    float facing = clamp(0.74 + 0.22 * n.y + 0.08 * n.x + 0.04 * n.z, 0.4, 1.0);
    vec3 L = lightAt(vWorld + vec3(n.x * 0.3, 0.35, n.z * 0.3));
    vec3 sight = vec3(0.022, 0.027, 0.030) * (1.0 - smoothstep(1.0, 9.0, dist));
    vec3 colour = tone(c * facing * (L + sight + 0.003));
    // the shine of plastic: what is above, along the rim and in a soft spot
    vec3 r = reflect(ray / dist, n);
    float fres = pow(1.0 - abs(dot(ray / dist, n)), 3.0), spot = pow(max(0.0, dot(r, normalize(vec3(0.25, 1.0, 0.18)))), 24.0);
    colour += (gloss + 0.35 * wet) * (0.10 * fres + 0.22 * spot) * (1.0 - 0.6 * vOld) * min(L * 2.0, vec3(1.0));
    gl_FragColor = vec4(dither(mix(colour, hazeColour(L, ray / dist, dist), hazeAmount(dist))), 1.0);
  }`;

// (the bodies are the same in every area: worked out once, and their buffers shared)
const bodies = new Map();
function bodyOf(name) {
  if (!bodies.has(name)) bodies.set(name, shapeOf(name));
  const from = bodies.get(name), g = new THREE.BufferGeometry();
  g.setIndex(from.index);
  for (const [key, a] of Object.entries(from.attributes)) g.setAttribute(key, a);
  return g;
}

export function floatsMesh(list, shared, light, ox = 0, oz = 0) {
  const group = new THREE.Group();
  const material = new THREE.ShaderMaterial({ uniforms: { ...shared }, vertexShader: VERT, fragmentShader: FRAG(light), side: THREE.DoubleSide });
  const items = list.map((f) => ({ ...f, hx: f.x + ox, hz: f.z + oz, x: f.x + ox, z: f.z + oz, vx: 0, vz: 0, spin: 0, angle: f.yaw }));
  const meshes = [], dummy = new THREE.Object3D(), tint = new THREE.Color();
  for (const name of new Set(items.map((f) => SHAPE[f.kind]))) {
    const own = items.filter((f) => SHAPE[f.kind] === name), g = bodyOf(name), look = [], more = [];
    for (const f of own) {
      const hex = f.kind === 'bead' ? [0xc23a32, 0x2a69b8, 0xd8d4c6][f.colour] : COLOURS[f.colour % COLOURS.length];
      tint.setHex(hex, THREE.LinearSRGBColorSpace);
      look.push(tint.r, tint.g, tint.b, TYPE[f.kind]); more.push(f.old, f.y);
    }
    g.setAttribute('aLook', new THREE.InstancedBufferAttribute(new Float32Array(look), 4));
    g.setAttribute('aMore', new THREE.InstancedBufferAttribute(new Float32Array(more), 2));
    const mesh = new THREE.InstancedMesh(g, material, own.length);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    meshes.push({ mesh, own }); group.add(mesh);
  }
  const place = (mesh, f, i, t) => {
    const wave = Math.sin(t * 1.25 + f.phase), tilt = f.kind === 'bead' ? 0 : f.kind === 'ball' || f.kind === 'duck' ? 0.07 : 0.028;
    dummy.position.set(f.x, f.y + RIDE[f.kind] + wave * 0.011, f.z);
    dummy.rotation.set(Math.sin(t * 0.9 + f.phase * 1.7) * tilt, f.angle, Math.cos(t * 1.1 + f.phase) * tilt);
    if (f.kind === 'ball') dummy.rotation.x += 0.35;
    dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
  };
  for (const { mesh, own } of meshes) {
    own.forEach((f, i) => place(mesh, f, i, 0));
    mesh.computeBoundingSphere(); mesh.boundingSphere.radius += 2;
  }
  return {
    group, items, calls: meshes.length,
    // (px, py, pz): where the walker's feet are
    update(dt, t, px, py, pz) {
      dt = Math.min(dt, 0.05);
      for (const { mesh, own } of meshes) {
        const s = mesh.boundingSphere;
        if (Math.hypot(s.center.x - px, s.center.z - pz) > s.radius + 60) continue;
        own.forEach((f, i) => {
          if (f.room > 0) {
            const dx = f.x - px, dz = f.z - pz, d = Math.hypot(dx, dz), touch = BODY[f.kind] + 0.4;
            if (d < touch && d > 0.001 && Math.abs(py - f.y) < 1.8) {
              const push = (touch - d) * 9 * dt;
              f.vx += (dx / d) * push; f.vz += (dz / d) * push; f.spin += (Math.sin(f.phase * 3) || 0.5) * push;
            }
            const drag = Math.exp(-1.6 * dt);
            f.vx *= drag; f.vz *= drag; f.spin *= drag;
            // a slow wander, and never out of the room it was given
            f.x += (f.vx + Math.sin(t * 0.13 + f.phase) * 0.015) * dt; f.z += (f.vz + Math.cos(t * 0.11 + f.phase * 2) * 0.015) * dt;
            f.angle += (f.spin + Math.sin(t * 0.07 + f.phase) * 0.03) * dt;
            const ax = f.x - f.hx, az = f.z - f.hz, a = Math.hypot(ax, az);
            if (a > f.room) { f.x = f.hx + (ax / a) * f.room; f.z = f.hz + (az / a) * f.room; f.vx *= -0.3; f.vz *= -0.3; }
          }
          place(mesh, f, i, t);
        });
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() { group.removeFromParent(); for (const { mesh } of meshes) { mesh.geometry.dispose(); mesh.dispose(); } material.dispose(); },
  };
}
