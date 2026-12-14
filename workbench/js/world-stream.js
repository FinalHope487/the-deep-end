// The endless world in the viewer (?world=<seed>): which window of rooms to build, and how the player moves when the window changes.
// Pure: no DOM, no three.js. main.js owns the swap itself (bake in the worker, then build).
// The world is a pure function of the seed (js/world-gen.js); only the rooms within `reach` hops of the player's room are built.

// Measured on the PC (2026-12-14, seed 1): a reach 2 window bakes in about the time of a reach 1 window (m1 13-14 s, m2 full 17-22 s against
// 13-21 s) with the same swap hitch and frame time, and it keeps the next room but one built: a body that crosses a short room before the
// bake ends still finds the doorway open, where with reach 1 it would meet a wall until the swap.
export const DEFAULT_REACH = 2;

// the world gen, the start window and the world's sun. readRoom(id) gives the text of a room file.
export async function openWorld(seed, sheet, readRoom, reach) {
  const { loadWorldCatalogue, createWorldGen } = await import('./world-gen.js');
  const catalogue = await loadWorldCatalogue(sheet, readRoom), gen = createWorldGen(seed, catalogue);
  const current = 0; // the start room
  return { gen, current, win: gen.window(current, reach), sun: worldSun(catalogue.rooms.map((r) => r.room)) };
}

// The sun of the catalogue's rooms, given to every window: a window without the room that declares it is lit by the same sun.
// Rooms that declare different suns cannot share a window (joinRooms refuses them), so they are refused here at once.
export function worldSun(rooms) {
  const dirs = [...new Set(rooms.flatMap((r) => r.sources.filter((s) => s.type === 'sun').map((s) => JSON.stringify(s.dir))))];
  if (dirs.length > 1) throw new Error('world: the rooms of the catalogue declare different suns');
  return dirs.length ? JSON.parse(dirs[0]) : null;
}
// what loadSheetRoom and the bake worker read for a window
export const windowSheet = (win, sun) => ({ assembly: sun ? { ...win.assembly, sun } : win.assembly });

const sorted = (a) => [...a].sort((x, y) => x - y).join();
export const sameMembers = (a, b) => !!a && !!b && sorted(a) === sorted(b);

// local (window) metres -> world metres, and back
export const toWorld = (x, z, origin, unit) => [x + origin[0] * unit, z + origin[1] * unit];
// how far the player moves in the new window's coordinates: (old origin - new origin) cells
export const shiftOf = (from, to, unit) => [(from[0] - to[0]) * unit, (from[1] - to[1]) * unit];

// What the stream should do with the player at local (x, z):
//   { room, act: 'none' }                         nothing changes
//   { room, act: 'swap', win }                    start a swap to win (cancels an older pending one)
//   { room, act: 'cancel' }                       the player came back: the built window fits again, drop the pending swap
// state: { gen, reach, origin, unit, current, members, pendingMembers }
export function decide(state, x, z) {
  const [wx, wz] = toWorld(x, z, state.origin, state.unit);
  const room = state.gen.roomAt(wx, wz);
  if (room < 0) return { room: state.current, act: 'none' };
  // no shortcut for "same room as last tick": after a swap that failed the room is the same but the window is still the old one
  const win = state.gen.window(room, state.reach);
  if (sameMembers(win.members, state.members)) return { room, act: state.pendingMembers ? 'cancel' : 'none' };
  if (sameMembers(win.members, state.pendingMembers)) return { room, act: 'none' };
  return { room, act: 'swap', win };
}

// the camera of the window that stands in room `index` (cameras are named "<assembly room id>-<name>"); null if none does
export function cameraIn(room, gen, index, origin) {
  const own = Object.entries(room.cameras).filter(([name]) => name.endsWith('-main'));
  for (const [, cam] of own) if (gen.roomAt(...toWorld(cam.pos[0], cam.pos[2], origin, room.unit)) === index) return cam;
  return room.cameras.main ?? null;
}
