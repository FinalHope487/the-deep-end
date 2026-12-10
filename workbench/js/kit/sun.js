// K3: sun with shadows. Direction comes from the room's `source: sun` line, colour and strength from the light preset.
import * as THREE from 'three';
import { lidTriangles } from './lid.js';

export function addSun(scene, room, preset) {
  const src = room.sources.find((s) => s.type === 'sun');
  if (!src) return null;
  const dir = new THREE.Vector3(...src.dir).normalize();
  const W = room.w * room.unit, D = room.d * room.unit;
  const low = Math.min(0, ...[...(room.floorOpeningCells?.values() ?? [])].map((o) => o.bottomY ?? 0)); // item 19: the shadow map covers the shafts
  const center = new THREE.Vector3(W / 2, (room.ceiling + low) / 2, D / 2);
  const radius = Math.hypot(W, D, room.ceiling - low) / 2 + 2;
  const light = new THREE.DirectionalLight(new THREE.Color().setRGB(...preset.sunColor, THREE.SRGBColorSpace), preset.sunStrength);
  light.position.copy(center).addScaledVector(dir, -radius * 2);
  light.target.position.copy(center);
  light.castShadow = true;
  const sh = light.shadow;
  sh.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
  sh.camera.left = -radius; sh.camera.right = radius; sh.camera.top = radius; sh.camera.bottom = -radius;
  sh.camera.near = radius * 0.9; sh.camera.far = radius * 3.2;
  sh.bias = -0.00015; sh.normalBias = 0.008;
  sh.radius = preset.shadowSoftness;
  // shadow-only lid just above the wall tops: stops light creeping over the top 1-2 cm of walls
  // With ceiling openings (item 17) the lid is built from strips that leave the openings out, at the ceiling plane itself so that an oblique ray is not shifted past the edge.
  const lidMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
  const lid = new THREE.Mesh(room.ceilingOpeningCells.size ? lidStrips(room) : new THREE.PlaneGeometry(W, D), lidMat);
  if (room.ceilingOpeningCells.size) lid.position.set(0, 0, 0); else { lid.rotation.x = Math.PI / 2; lid.position.set(W / 2, room.ceiling + 0.04, D / 2); }
  lid.castShadow = true; lid.renderOrder = -2;
  scene.add(light, light.target, lid);
  light.userData.lid = lid; // so that the caller can remove the lid together with the light
  return light;
}

function lidStrips(room) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(lidTriangles(room), 3));
  return g;
}
