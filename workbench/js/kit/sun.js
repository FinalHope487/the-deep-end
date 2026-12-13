// K3: sun with shadows. Direction comes from the room's `source: sun` line, colour and strength from the light preset.
import * as THREE from 'three';
import { lidTriangles } from './lid.js';

// The sun's shadow camera fitted to the room (shadow plan B, user 2026-12-13): an orthographic box along the sun that holds every cell that is not
// solid wall, and every wall cell a window or niche is cut into (those stay '#' in the plan and can be several cells deep), grown by one cell (the
// shadow-only shell sits up to 0.3 m inside the walls) and by `margin` m up and down (the shafts and wells).
// A joined route is mostly solid fill, so this box is much smaller than the old sphere round the whole plan and its texels are smaller.
// Returns the light position and target, and the camera's left/right/top/bottom/near/far in the light's own frame (the frame three.js gives it).
export function sunShadowBox(room, dirIn, margin = 1) {
  const dir = new THREE.Vector3(...dirIn).normalize(), u = room.unit;
  const low = Math.min(0, ...[...(room.floorOpeningCells?.values() ?? [])].map((o) => o.bottomY ?? 0)) - margin; // item 19: the shafts
  const high = Math.max(room.ceiling, ...[...(room.ceilingOpeningCells?.values() ?? [])].map((o) => o.topY ?? room.ceiling)) + margin; // light wells
  const tiles = [];
  for (let z = 0; z < room.d; z++) for (let x = 0; x < room.w; x++) if (room.plan[z][x] !== '#' || room.windowCells?.has(z * room.w + x)) tiles.push([x, z]);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of tiles) { x0 = Math.min(x0, x - 1); x1 = Math.max(x1, x + 2); z0 = Math.min(z0, z - 1); z1 = Math.max(z1, z + 2); }
  if (x0 === Infinity) { x0 = 0; x1 = room.w; z0 = 0; z1 = room.d; }
  const center = new THREE.Vector3((x0 + x1) * u / 2, (low + high) / 2, (z0 + z1) * u / 2);
  const reach = Math.hypot((x1 - x0) * u, (z1 - z0) * u, high - low);
  const position = center.clone().addScaledVector(dir, -reach);
  // the same frame as DirectionalLightShadow.updateMatrices: a camera at the light looking at the target
  const view = new THREE.Matrix4().lookAt(position, center, new THREE.Vector3(0, 1, 0)).setPosition(position).invert();
  const box = { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity, near: Infinity, far: -Infinity };
  const p = new THREE.Vector3();
  if (!tiles.length) tiles.push([x0 + 1, z0 + 1]);
  for (const [cx, cz] of tiles) for (const gx of [cx - 1, cx + 2]) for (const gz of [cz - 1, cz + 2]) for (const y of [low, high]) {
    p.set(gx * u, y, gz * u).applyMatrix4(view);
    box.left = Math.min(box.left, p.x); box.right = Math.max(box.right, p.x); box.bottom = Math.min(box.bottom, p.y); box.top = Math.max(box.top, p.y);
    box.near = Math.min(box.near, -p.z); box.far = Math.max(box.far, -p.z);
  }
  return { position, target: center, ...box, near: Math.max(0.01, box.near - margin), far: box.far + margin };
}

export function addSun(scene, room, preset) {
  const src = room.sources.find((s) => s.type === 'sun');
  if (!src) return null;
  const dir = new THREE.Vector3(...src.dir).normalize();
  const W = room.w * room.unit, D = room.d * room.unit;
  const light = new THREE.DirectionalLight(new THREE.Color().setRGB(...preset.sunColor, THREE.SRGBColorSpace), preset.sunStrength);
  const fit = sunShadowBox(room, src.dir);
  light.position.copy(fit.position);
  light.target.position.copy(fit.target);
  light.castShadow = true;
  const sh = light.shadow;
  sh.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
  sh.camera.left = fit.left; sh.camera.right = fit.right; sh.camera.top = fit.top; sh.camera.bottom = fit.bottom;
  sh.camera.near = fit.near; sh.camera.far = fit.far;
  // The offsets grow with the texel (the wider side of the box): a joined route has wide texels, and a fixed 0.008 m normal offset left stripes across
  // sunlit floors there (user, 2026-12-13). 1.5 texels was the smallest clean value. The depth bias is a third of a texel in metres (the old constant
// gave that at 2048), set below once the near plane is final.
  const texel = Math.max(fit.right - fit.left, fit.top - fit.bottom) / preset.shadowMapSize;
  sh.normalBias = 1.5 * texel;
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
  // the lid sits `lift` above the ceiling and, with openings, lift / |dir.y| towards the sun along the ray (up to 20 lifts at a low sun); a lift can be
  // more than the box's margin (a wide room at 512). Its depth in the light's frame is what moves, so the near plane moves by that much.
  lid.userData.offset = room.ceilingOpeningCells.size ? lid.position.clone() : new THREE.Vector3(0, lift, 0);
  sh.camera.near = fit.near - Math.max(0, -lid.userData.offset.dot(dir));
  sh.bias = -0.35 * texel / (sh.camera.far - sh.camera.near);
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
