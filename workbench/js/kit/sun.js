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
  // The normal offset grows with the texel: a joined route (long-route, radius ~56 m) has texels five times wider than one room,
  // and a fixed 0.008 m left stripes across sunlit floors there (user, 2026-12-13). 1.5 texels was the smallest clean value.
  const texel = (2 * radius) / preset.shadowMapSize;
  sh.bias = -0.00015; sh.normalBias = 1.5 * texel;
  sh.radius = preset.shadowSoftness;
  // shadow-only lid above the wall tops: stops light creeping over the top of walls. A texel's depth is off by up to about a texel
  // along the slanted sun, so a lid at the ceiling plane let a jagged line of sun onto the top of lit walls; the lift is in texels for that reason.
  // With ceiling openings (item 17) the lid is built from strips that leave the openings out and is moved towards the sun along the sun ray,
  // so each hole edge stays on the ray through the opening's edge and the sunlit patch below does not move.
  const lift = Math.max(0.04, 2.5 * texel);
  const lidMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
  const lid = new THREE.Mesh(room.ceilingOpeningCells.size ? lidStrips(room) : new THREE.PlaneGeometry(W, D), lidMat);
  if (room.ceilingOpeningCells.size) lid.position.set(dir.y < -0.05 ? dir.x * lift / dir.y : 0, lift, dir.y < -0.05 ? dir.z * lift / dir.y : 0); // a sun near or below the horizon: no shift (it would run off the map)
  else { lid.rotation.x = Math.PI / 2; lid.position.set(W / 2, room.ceiling + lift, D / 2); }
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
