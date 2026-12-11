// Item 2: the three.js objects of a sheet's lamps (the pure functions are in lamp-math.js).
import * as THREE from 'three';
import { CONE, unit, tangents } from './lamp-math.js';

// the live lights of these samples; with shadowOptions ({ size }) each one casts a shadow (item 25, method 1), without them none does
export function liveLamps(samples, shadowOptions = null) {
  const group = new THREE.Group();
  for (const s of samples) {
    const colour = new THREE.Color(...s.colour);
    const light = s.dir ? new THREE.SpotLight(colour, s.strength, s.range, CONE, 1, 2) : new THREE.PointLight(colour, s.strength, s.range, 2);
    light.position.set(...s.pos);
    if (s.dir) { light.target.position.set(s.pos[0] + s.dir[0], s.pos[1] + s.dir[1], s.pos[2] + s.dir[2]); group.add(light.target); }
    if (shadowOptions) {
      light.castShadow = true;
      light.shadow.mapSize.set(shadowOptions.size, shadowOptions.size);
      light.shadow.camera.near = Math.min(0.01, s.range / 100);
      light.shadow.camera.far = s.range;
      light.shadow.bias = -0.001; light.shadow.normalBias = 0.02; // not the sun's values: with near at 1 cm they left stripes on walls
    }
    group.add(light);
  }
  return group;
}

// the glowing shape of each lamp (the same in every method; reflected in the water)
export function lampMarks(lamps) {
  const group = new THREE.Group();
  for (const l of lamps) {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(...l.colour).multiplyScalar(l.glow ?? 2.5), side: THREE.DoubleSide });
    const geo = l.type === 'rect' ? new THREE.PlaneGeometry(l.size[0], l.size[1]) : new THREE.SphereGeometry((l.size?.[0] ?? 0.1) / 2, 12, 8);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...l.pos);
    if (l.type === 'rect') { const [a, b] = tangents(unit(l.dir)); m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...a), new THREE.Vector3(...b), new THREE.Vector3(...unit(l.dir)))); }
    group.add(m);
  }
  return group;
}
