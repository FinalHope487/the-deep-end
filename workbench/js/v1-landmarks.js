import * as THREE from 'three';
import { parseRoom } from './room.js';
import { buildSurfaces } from './geometry.js';
import { CHUNK, WALL, SHALLOW, FLOOR, FORM_CYL, DEEP_WATER } from '/v1js/tiles.js';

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

export async function loadPipes(getJSON, material) {
  const room = parseRoom(JSON.stringify(await getJSON('/rooms/k6-demo.room.json')));
  const surfaces = buildSurfaces(room, material);
  return { wet: pipeTemplate(room, surfaces, true), dry: pipeTemplate(room, surfaces, false) };
}

// Running pipes on the shallow hall's piers, dry ones above head height in the pipe maze. Decoration only.
export function addPipes(manager, group, L, ceil) {
  if (!manager.pipes || (L.zone !== 0 && L.zone !== 2)) return;
  const maze = L.zone === 2;
  let count = 0;
  for (let i = 0; i < L.tiles.length; i++) {
    if (L.tiles[i] !== WALL || L.form[i] & FORM_CYL || L.low[i]) continue;
    const x = i % CHUNK, z = Math.floor(i / CHUNK);
    if (!x || !z || x === CHUNK - 1 || z === CHUNK - 1) continue;
    const sides = [CHUNK, -CHUNK, 1, -1];
    // Isolated square pool piers only. In the maze use a flat wall above head height.
    if (!maze && sides.some((d) => L.tiles[i + d] === WALL)) continue;
    for (const d of sides) {
      const j = i + d;
      if (L.tiles[j] !== (maze ? FLOOR : SHALLOW) || L.low[j] || L.form[j] || (L.ceilT?.[j] ?? ceil) < 2.55) continue;
      const dx = Math.abs(d) === 1 ? d : 0, dz = dx ? 0 : Math.sign(d);
      const wx = L.ox + x + 0.5 + dx * 0.5, wz = L.oz + z + 0.5 + dz * 0.5;
      const { positions, normals, colours } = maze ? manager.pipes.dry : manager.pipes.wet;
      const level = manager.mats.lightLevel(wx + dx * 0.3, wz + dz * 0.3);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(colours.map((c) => c * level), 3));
      const m = new THREE.Mesh(g, manager.mats.pipe);
      m.rotation.y = Math.atan2(dx, dz);
      m.position.set(wx, L.baseY + (maze ? 2.24 : DEEP_WATER), wz);
      group.add(m);
      if (!maze || ++count === 3) return;
      break;
    }
  }
}
