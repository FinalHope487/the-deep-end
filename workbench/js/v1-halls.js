// plan=1 in the page: loads the authored rooms, cuts the v1 chunk geometry out of a room's footprint, and draws the
// room itself from its own surfaces and water. Rooms are built when near and released when left.
import * as THREE from 'three';
import { buildSurfaces, FACE } from './geometry.js';
import { COMPONENT_DEFAULTS } from './component-finishes.js';
import { waterLevelAt } from './room.js';
import { prepareRoom, createRoomPack, MAIN_ROOMS } from './v1-room-adapter.js';
import { PLAN_CELL, COMPOSITIONS } from '/v1js/pool-plan.js';
import { CHUNK } from '/v1js/tiles.js';

const CLOSE = 12, NEAR = 56, FAR = 80;   // a room is built within NEAR metres of its footprint and dropped beyond FAR

// `asked`: a room's file key; `askedHall`: a composition's name
export async function loadHalls(getJSON, getText, asked, askedHall) {
  const comp = askedHall && COMPOSITIONS[askedHall];
  if (askedHall && !comp) throw new Error(`hall=${askedHall}: one of ${Object.keys(COMPOSITIONS).join(', ')}`);
  const index = await getJSON('/room-index.json');
  const wanted = index.filter((r) => !r.error && MAIN_ROOMS.includes(r.key));
  if (asked && !wanted.some((r) => r.key === asked)) throw new Error(`room=${asked}: no such room with an entrance`);
  const pack = createRoomPack(), failed = [];
  await Promise.all(wanted.map(async (r) => {
    try { pack.add(r.key, prepareRoom(await getText(`/rooms/${r.key}.room.json`))); } catch (e) { failed.push(`${r.key}: ${e.message}`); }
  }));
  if (failed.length) console.warn('rooms left out:', failed.join('; '));
  const sized = (key) => { const P = pack.rooms.get(key); return { id: key, w: P.w, d: P.d }; };
  const plan = {
    rooms: MAIN_ROOMS.filter((k) => pack.rooms.has(k)).map(sized),
    door: (h) => pack.rooms.get(h.id).door,
    room: asked ? sized(asked) : comp ? { kind: 'comp', id: askedHall, w: comp.w, d: comp.d } : null,
  };
  return { pack, plan, compositions: COMPOSITIONS };
}

// drop the triangles of chunk geometry `geo` that lie in a room's footprint
export function cutRooms(geo, halls) {
  if (!geo?.index || !halls.length) return;
  const pos = geo.attributes.position, src = geo.index.array, keep = [];
  for (let k = 0; k < src.length; k += 3) {
    const x = (pos.getX(src[k]) + pos.getX(src[k + 1]) + pos.getX(src[k + 2])) / 3;
    const z = (pos.getZ(src[k]) + pos.getZ(src[k + 1]) + pos.getZ(src[k + 2])) / 3;
    // strictly inside: the faces on the edge belong to the wall ring and to the steps between ceilings, and stay
    const inside = halls.some((h) => x > h.ix + 0.02 && x < h.ix + Math.ceil(h.w) - 0.02 && z > h.iz + 0.02 && z < h.iz + Math.ceil(h.d) - 0.02);
    if (!inside) keep.push(src[k], src[k + 1], src[k + 2]);
  }
  if (keep.length !== src.length) geo.setIndex(keep);
}

// a face over the entrance, from the door head up to the ceiling outside, seen from outside: a room lower than the
// floor around it would otherwise show the void above its own ceiling
function closeAboveDoor(surf, P, world, h) {
  const tiles = [...P.door].map((s) => s.split(',').map(Number));
  const [u, v] = tiles[0];
  const L = world.layout(Math.floor((h.ix + u) / CHUNK), Math.floor((h.iz + v) / CHUNK));
  const top = (L.ceilT?.[((h.iz + v) - L.oz) * CHUNK + (h.ix + u) - L.ox] ?? 0) + (L.baseY || 0) + 0.05;
  const head = Math.min(2.6, P.room.ceiling - P.T);
  if (!(top > head)) return;
  const [nx, nz] = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] }[P.side];
  const along = tiles.map((t) => (nz ? t[0] : t[1])), a = Math.min(...along), b = Math.max(...along) + 1;
  const plane = P.side === 'S' ? Math.ceil(P.d) : P.side === 'E' ? Math.ceil(P.w) : 0;
  // left and right as seen from outside
  const [from, to] = nz > 0 || nx < 0 ? [a, b] : [b, a];
  const at = (t, y) => (nz ? [t, y, plane] : [plane, y, t]);
  const base = surf.pos.length / 3;
  for (const [t, y] of [[from, head], [to, head], [to, top], [from, top]]) {
    surf.pos.push(...at(t, y + P.T));
    surf.nor.push(nx, 0, nz);
    surf.uv.push(t, y);
    surf.cls.push(FACE.wall);
  }
  surf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

export function createRoomLayer(scene, material, waterSys, pack, shade) {
  const built = new Map();   // hall cell -> { mesh, key }
  const drop = (id) => {
    const b = built.get(id);
    scene.remove(b.mesh); b.mesh.geometry.dispose();
    for (const w of b.water) waterSys.removeChunk(w.key);
    built.delete(id);
  };
  const build = (world, h, id, mat) => {
    const P = pack.rooms.get(h.id), room = P.room;
    const white = [1, 1, 1];
    const surf = buildSurfaces(room, {
      tileSize: 1, wall: white, ceiling: white, floor: white, groutWidth: mat.groutWidth, groutColor: white,
      finishes: Object.fromEntries(Object.entries({ ...COMPONENT_DEFAULTS, ...mat.finishes }).map(([n, f]) => [n, { ...f, colour: white, ...(f.groutColour ? { groutColour: white } : null) }])),
    });
    closeAboveDoor(surf, P, world, h);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(surf.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(surf.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(surf.uv, 2));
    geo.setIndex(surf.idx);
    geo.translate(h.ix, -P.T, h.iz);
    shade(geo, surf.cls, FACE, world, h);
    const mesh = new THREE.Mesh(geo, material());
    mesh.receiveShadow = mesh.castShadow = true;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    // water: a 1 m cell is wet when any of the room's own cells under it is; the dry parts of it lie under their deck
    const levels = new Map();
    const step = Math.min(1, room.unit);
    for (let z = 0; z < Math.ceil(P.d); z++) for (let x = 0; x < Math.ceil(P.w); x++) {
      let level = -Infinity;
      for (let b = step / 2; b < 1; b += step) for (let a = step / 2; a < 1; a += step) level = Math.max(level, waterLevelAt(room, x + a, z + b));
      if (level === -Infinity) continue;
      if (!levels.has(level)) levels.set(level, []);
      levels.get(level).push({ x: h.ix + x, z: h.iz + z, depth: Math.max(0.15, level - (room.floorStep ?? 0)) });
    }
    const water = [...levels].map(([level, cells], n) => ({ key: `room:${id}:${n}`, level: level - P.T, cells }));
    built.set(id, { mesh, water });
  };
  return {
    update(world, x, z, mat) {
      const near = world.hallsIn(x - NEAR, z - NEAR, x + NEAR, z + NEAR).filter((h) => h.kind === 'room' && pack.rooms.has(h.id));
      // what is close is built at once; the rest nearest first, one a frame, so dense ground does not stall a step
      const gap = (h) => Math.hypot(Math.max(h.x - x, 0, x - h.x - h.W), Math.max(h.z - z, 0, z - h.z - h.D));
      const missing = near.filter((h) => !built.has(h.cell.join())).sort((a, b) => gap(a) - gap(b));
      for (const [n, h] of missing.entries()) if (n === 0 || gap(h) < CLOSE) build(world, h, h.cell.join(), mat);
      for (const b of built.values()) {
        b.mesh.material = material();   // the look panel swaps the chunk material
        for (const w of b.water) if (!waterSys.has(w.key)) waterSys.setCells(w.key, w.level, w.cells);   // a chunk reset cleared all water
      }
      for (const id of [...built.keys()]) {
        const [i, j] = id.split(',').map(Number);
        if (Math.hypot((i + 0.5) * PLAN_CELL - x, (j + 0.5) * PLAN_CELL - z) > FAR + PLAN_CELL) drop(id);
      }
    },
    clear() { for (const id of [...built.keys()]) drop(id); },
  };
}
