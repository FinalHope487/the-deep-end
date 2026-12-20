import * as THREE from 'three';
import { parseRoom } from './room.js';
import { buildSurfaces } from './geometry.js';
import { CHUNK, WALL, SHALLOW, DEEP, FLOOR, FORM_CYL, DEEP_WATER } from '/v1js/tiles.js';

// Keep the K6 mesh (including its end cap and stream), but discard the demo room shell.
function pipeTemplate(room, surfaces, wet) {
  const pipe = room.pipes.find(p => (p.streamR > 0) === wet && p.side === 'N');
  const part = surfaces.marks.findIndex(([, object]) => object === pipe);
  if (!pipe || part < 0) throw new Error('Missing K6 north wall pipe');
  const positions = [], normals = [], colours = [];
  for (const i of surfaces.idx) {
    if (surfaces.part[i] !== part) continue;
    const [x, y, z] = surfaces.pos.slice(i * 3, i * 3 + 3);
    const stream = y < pipe.baseY - 0.001 || (wet && Math.abs(y - pipe.baseY) < 0.001 &&
      Math.abs(z - pipe.wall[1] - pipe.length + pipe.radius) <= pipe.streamR + 0.001);
    positions.push(x - pipe.wall[0], y - (wet ? pipe.floorY : pipe.baseY), z - pipe.wall[1]);
    const [nx, ny, nz] = surfaces.nor.slice(i * 3, i * 3 + 3);
    normals.push(nx, ny, nz);
    // The indirect term is uniform per prop. Keep the cylindrical profile in shadow.
    const shade = stream ? 0.25 + 0.7 * Math.pow(Math.max(0, nx * 0.5 + nz * 0.86), 6)
      : 0.48 + 0.36 * ny + 0.45 * Math.pow(Math.max(0, ny), 8);
    const colour = stream ? [0.42, 0.83, 0.91] : [0.23, 0.32, 0.35];
    colours.push(...colour.map(c => c * shade));
  }
  if (!positions.length) throw new Error('Empty K6 pipe mesh');
  return { positions, normals, colours };
}

export async function loadLandmarks(getJSON, loadPreset, material) {
  const [demo, pool, cream, dusk, teal, night] = await Promise.all([
    getJSON('/rooms/k6-demo.room.json'), getJSON('/rooms/pool12.room.json'),
    ...['cream-sun', 'sunset-glow', 'teal-glow', 'night-blue-lamps'].map(id => loadPreset('light', id)),
  ]);
  const room = parseRoom(JSON.stringify(demo));
  const surfaces = buildSurfaces(room, material);
  const pilot = pool.objects.find(o => o.type === 'lamp' && o.kind === 'point' && o.colour[0] > o.colour[1]);
  if (!pilot) throw new Error('Missing pool12 pilot light');
  return {
    wet: pipeTemplate(room, surfaces, true), dry: pipeTemplate(room, surfaces, false), pilot,
    // Borrow only the palette. Exposure, gain, shadows and sky stay under live control.
    colours: { z0: cream.skyTop, z1: dusk.skyHorizon, z2: teal.skyTop, z3: night.sunColor },
  };
}

export function addLandmarks(manager, group, L, ceil, look) {
  if (![0, 2, 3].includes(L.zone)) return;
  const { wet, dry, pilot } = manager.landmarks;
  const maze = L.zone === 2;
  let count = 0;
  for (let i = 0; i < L.tiles.length; i++) {
    if (L.tiles[i] !== WALL || L.form[i] & FORM_CYL || L.low[i]) continue;
    const x = i % CHUNK, z = Math.floor(i / CHUNK);
    if (!x || !z || x === CHUNK - 1 || z === CHUNK - 1) continue;
    const sides = [CHUNK, -CHUNK, 1, -1];
    // Isolated square pool piers only. In the maze use a flat wall above head height.
    if (!maze && sides.some(d => L.tiles[i + d] === WALL)) continue;
    for (const d of sides) {
      const j = i + d;
      if (L.tiles[j] !== (maze ? FLOOR : L.zone === 0 ? SHALLOW : DEEP) || L.low[j] || L.form[j]) continue;
      const dx = Math.abs(d) === 1 ? d : 0, dz = dx ? 0 : Math.sign(d);
      const wx = L.ox + x + 0.5 + dx * 0.5, wz = L.oz + z + 0.5 + dz * 0.5;
      if (L.zone === 3) {
        if (dz !== Math.sign(manager.world.zones[3].z - wz)) continue;
        if (look.lampGain <= 0) return;
        const g = new THREE.SphereGeometry(pilot.size[0], 12, 8);
        const rgb = pilot.colour.map(c => c * pilot.strength * look.lampGain);
        g.setAttribute('color', new THREE.Float32BufferAttribute(Array(g.attributes.position.count).fill(rgb).flat(), 3));
        const m = new THREE.Mesh(g, manager.mats.pilot);
        m.position.set(wx, L.baseY + pilot.pos[1], wz);
        group.add(m);
        return;
      }
      if ((L.ceilT?.[j] ?? ceil) < 2.55) continue;
      const { positions, normals, colours } = maze ? dry : wet;
      const g = new THREE.BufferGeometry();
      for (const [key, array] of [['position', positions], ['normal', normals], ['color', colours]]) {
        g.setAttribute(key, new THREE.Float32BufferAttribute(array, 3));
      }
      g.setAttribute('aInd', new THREE.BufferAttribute(new Float32Array(positions.length), 3));
      g.setAttribute('aSkyScale', new THREE.BufferAttribute(new Float32Array(positions.length / 3), 1));
      const m = new THREE.Mesh(g, manager.mats.prop);
      m.rotation.y = Math.atan2(dx, dz);
      m.position.set(wx, L.baseY + (maze ? 2.24 : DEEP_WATER), wz);
      m.userData.layout = L;
      manager.updateToyLight(m, manager.getLight());
      m.receiveShadow = true;
      group.add(m);
      if (!maze || ++count === 3) return;
      break;
    }
  }
}
