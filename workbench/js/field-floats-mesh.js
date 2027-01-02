// STAGE 4, showing
// Draws what js/field-floats.js lays, and moves it: plastic and foam, lit and hazed as the tiles are, bobbing. Whoever walks into one
// pushes it before him, as light as it is, and it drifts on a while; where it can go no further (a wall, another one) it is he who stops.
// A rope of floats gives way and swings back. What goes round on its own (orbit) finds back to its course.
//   const G = floatsMesh(list, uniforms, LIGHT, ox, oz, { wet, bump });  scene.add(G.group);  G.dispose();
//   wet(x, z, y): is there open water of height y at this place of the world;  bump(kind, speed): somebody ran into one
//   each frame: G.update(dt, t, p) -> null, or [dx, dz], how far what he ran into holds the walker back.   p: { x, y, z } his feet, { vx, vz } how fast he goes
import * as THREE from 'three';

const SHAPE = { ring: 'torus', buoy: 'torus', board: 'board', ball: 'ball', noodle: 'noodle', duck: 'duck', bead: 'bead', pearl: 'pearl', hoop: 'torus' };
const TYPE = { ring: 0, board: 1, ball: 2, buoy: 3, noodle: 4, duck: 5, bead: 6, pearl: 7, hoop: 8 };
const RIDE = { ring: 0.045, buoy: 0.035, board: 0.012, ball: 0.12, noodle: 0.018, duck: 0.035, bead: 0.02, pearl: 0.72, hoop: 0.045 };
// how far each reaches at the water, how heavy it is (the walker is 1), how many rows of it there are to run into
const BODY = { ring: 0.42, buoy: 0.44, board: 0.24, ball: 0.19, noodle: 0.34, duck: 0.15, bead: 0.1, pearl: 1.02, hoop: 0.42 };
const HEAVY = { ring: 0.05, buoy: 0.09, board: 0.03, ball: 0.03, noodle: 0.03, duck: 0.02, bead: 0.05, pearl: 1.6, hoop: 0.3 };
const WALKER = 0.3, CARRY = 1.12, DRAG = 0.85;   // m, his half width; how much faster than he a thing goes that he pushes; how fast the water stops it, a second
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
  if (name === 'pearl') return merge([[new THREE.SphereGeometry(1.1, 48, 32), 0]]);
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
    } else if (type == 7) {   // a great white ball, dull as frosted glass
      c = vec3(0.93, 0.94, 0.95); gloss = 0.16;
      seam = 0.35 * (1.0 - smoothstep(0.002, 0.006, abs(vOwn.y)));
    } else if (type == 8) {   // a swim ring, all black
      c = vec3(0.018, 0.02, 0.024); gloss = 0.35;
      seam = 1.0 - smoothstep(0.004, 0.009, abs(vOwn.y));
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

export function floatsMesh(list, shared, light, ox = 0, oz = 0, { wet = () => true, bump = () => {} } = {}) {
  const group = new THREE.Group();
  const material = new THREE.ShaderMaterial({ uniforms: { ...shared }, vertexShader: VERT, fragmentShader: FRAG(light), side: THREE.DoubleSide });
  const items = list.map((f) => ({ ...f, hx: f.x + ox, hz: f.z + oz, x: f.x + ox, z: f.z + oz, vx: 0, vz: 0, spin: 0, angle: f.yaw, off: 0, ...(f.orbit ? { orbit: { ...f.orbit, x: f.orbit.x + ox, z: f.orbit.z + oz }, px: 0, pz: 0 } : {}) }));
  const SIDES = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]);
  // may f be there? The water has to go on under the whole of it
  const fits = (f, x, z) => { const r = BODY[f.kind] * 0.9; return wet(x, z, f.y) && SIDES.every(([a, c]) => wet(x + a * r, z + c * r, f.y)); };
  const go = (f, dx, dz) => { let x = 0, z = 0; if (fits(f, f.x + dx, f.z + dz)) { x = dx; z = dz; } else if (fits(f, f.x + dx, f.z)) x = dx; else if (fits(f, f.x, f.z + dz)) z = dz; f.x += x; f.z += z; return [x, z]; };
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
    const wave = Math.sin(t * 1.25 + f.phase), tilt = f.kind === 'bead' || f.kind === 'pearl' ? 0 : f.kind === 'ball' || f.kind === 'duck' ? 0.07 : 0.028;
    dummy.position.set(f.x, f.y + RIDE[f.kind] + wave * 0.011, f.z);
    // (pushed, it lifts its near edge)
    const lean = f.kind === 'pearl' ? 0 : 0.11;
    dummy.rotation.set(Math.sin(t * 0.9 + f.phase * 1.7) * tilt + Math.max(-0.2, Math.min(0.2, f.vz * lean)), f.angle, Math.cos(t * 1.1 + f.phase) * tilt - Math.max(-0.2, Math.min(0.2, f.vx * lean)), 'YXZ');
    if (f.kind === 'ball') dummy.rotation.x += 0.35;
    dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
  };
  for (const { mesh, own } of meshes) {
    own.forEach((f, i) => place(mesh, f, i, 0));
    mesh.computeBoundingSphere(); mesh.boundingSphere.radius += 2;
  }
  return {
    group, items, calls: meshes.length,
    update(dt, t, p) {
      dt = Math.min(dt, 0.05);
      let back = null;
      for (const { mesh, own } of meshes) {
        const s = mesh.boundingSphere;
        if (Math.hypot(s.center.x - p.x, s.center.z - p.z) > s.radius + 60) continue;
        own.forEach((f, i) => {
          // where it would be by itself
          if (f.orbit) {
            const o = f.orbit, a = o.a + o.w * t, x = o.x + Math.cos(a) * o.r, z = o.z + Math.sin(a) * o.r;
            f.px += f.vx * dt; f.pz += f.vz * dt; const k = Math.exp(-dt * 0.25); f.px *= k; f.pz *= k; f.x = x + f.px; f.z = z + f.pz; f.angle = f.yaw - a;
          } else if (f.kind === 'bead') { f.vx += (f.hx - f.x) * 14 * dt; f.vz += (f.hz - f.z) * 14 * dt; f.x += f.vx * dt; f.z += f.vz * dt; }
          else if (f.room > 0) {
            go(f, (f.vx + Math.sin(t * 0.13 + f.phase) * 0.015) * dt, (f.vz + Math.cos(t * 0.11 + f.phase * 2) * 0.015) * dt);
            f.angle += (f.spin + Math.sin(t * 0.07 + f.phase) * 0.03) * dt;
          }
          const drag = Math.exp(-(f.kind === 'bead' ? 3.2 : DRAG) * dt); f.vx *= drag; f.vz *= drag; f.spin *= drag;
          // the walker: it cannot be where he is
          const dx = f.x - p.x, dz = f.z - p.z, d = Math.hypot(dx, dz), least = BODY[f.kind] + WALKER;
          const touches = d < least && d > 1e-4 && Math.abs(p.y - f.y) < 1.7 && p.y < f.y + 0.05;
          if (touches) {
            const nx = dx / d, nz = dz / d, give = least - d, heavy = HEAVY[f.kind], share = f.kind === 'bead' ? 0.5 : 1 / (1 + heavy), to = Math.max(0, p.vx * nx + p.vz * nz), had = f.vx * nx + f.vz * nz;
            let went = give * share;
            if (f.orbit) { f.px += nx * went; f.pz += nz * went; f.x += nx * went; f.z += nz * went; }
            else if (f.kind === 'bead') { f.x += nx * went; f.z += nz * went; }
            else { const [a, c] = go(f, nx * went, nz * went); went = Math.max(0, a * nx + c * nz); }
            // it takes his pace, and a little more, so that it goes before him
            const pace = to * CARRY * share;
            if (had < pace) { f.vx += nx * (pace - had); f.vz += nz * (pace - had); }
            // (struck beside its middle it turns)
            f.spin += (p.vx * nz - p.vz * nx) * 0.5 * dt * 8 * share;
            if (!f.on && to > 0.3) bump(f.kind, to);
            const left = give - went;
            if (left > 0.002 && f.kind !== 'bead') { back ??= [0, 0]; back[0] -= nx * left; back[1] -= nz * left; }
          }
          f.on = touches;
        });
        // and not where another is
        if (own[0].kind !== 'bead') for (let a = 0; a < own.length; a++) for (let b = a + 1; b < own.length; b++) {
          const f = own[a], g = own[b], dx = g.x - f.x, dz = g.z - f.z, d = Math.hypot(dx, dz), least = (BODY[f.kind] + BODY[g.kind]) * 0.96;
          if (d >= least || d < 1e-4 || f.orbit || g.orbit || Math.abs(f.y - g.y) > 0.3) continue;
          const nx = dx / d, nz = dz / d, give = (least - d) / 2; go(f, -nx * give, -nz * give); go(g, nx * give, nz * give);
          const v = (f.vx - g.vx) * nx + (f.vz - g.vz) * nz; if (v > 0) { f.vx -= v * 0.6 * nx; f.vz -= v * 0.6 * nz; g.vx += v * 0.6 * nx; g.vz += v * 0.6 * nz; }
        }
        own.forEach((f, i) => place(mesh, f, i, t));
        mesh.instanceMatrix.needsUpdate = true;
      }
      return back;
    },
    dispose() { group.removeFromParent(); for (const { mesh } of meshes) { mesh.geometry.dispose(); mesh.dispose(); } material.dispose(); },
  };
}
