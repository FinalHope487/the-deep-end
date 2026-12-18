// Layer 4 (shell): joins intent, mover (fixed step) and the camera. All movement rules live in js/move/.
import { createWorld } from './move/world.js';
import { createIntent } from './move/intent.js';
import { createSim, advance, initialState, checkFeel, dryStart } from './move/mover.js';

export function createWalker(camera, canvas, room, feel) {
  checkFeel(feel);
  let world = createWorld(room), dims = [room.w, room.d]; // replaced by setRoom (the endless world's window)
  const intent = createIntent(canvas);
  let sim = null;

  function lookFrom(p, t) {
    const dx = t[0] - p[0], dz = t[2] - p[2], dy = t[1] - p[1];
    const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
    camera.position.set(p[0], p[1], p[2]);
    camera.rotation.order = 'YXZ'; camera.rotation.set(pitch, yaw, 0);
    const dry = dryStart(world, dims[0], dims[1], p[0], p[2], feel, p[1]); // never start the walk in water: the camera view stays, walking begins on dry floor
    sim = createSim(dry ? initialState(world, dry[0], dry[1], world.groundHeight(dry[0], dry[1]) + feel.eyeHeight, yaw, pitch) : initialState(world, p[0], p[2], p[1], yaw, pitch));
  }
  return {
    lookFrom,
    get world() { return world; },
    get state() { return sim.state; },
    // the endless world: a new window of rooms; the body moves by (dx, dz) metres into its coordinates and keeps velocity, look and height
    setRoom(next, dx, dz, made = createWorld(next)) {
      world = made; dims = [next.w, next.d];
      sim.state = { ...sim.state, x: sim.state.x + dx, z: sim.state.z + dz };
      camera.position.x += dx; camera.position.z += dz;
    },
    // test hook: stand the body at (x, z) of the current room, on its floor, with the look it has
    place(x, z) {
      const s = sim.state, y = world.groundHeight(x, z);
      sim = createSim({ ...initialState(world, x, z, y + feel.eyeHeight, s.yaw, s.pitch) });
      camera.position.set(x, y + feel.eyeHeight, z);
    },
    // water change over the last update's fixed steps: { steps, depthBefore, depthAfter, enteredWater, leftWater } (read-only)
    get frame() { return sim.frame; },
    enable() { intent.enable(); },
    disable() { intent.disable(); },
    update(dt) {
      if (!intent.enabled) return;
      intent.unread(advance(sim, intent.read(), feel, world, dt));
      const s = sim.state;
      camera.position.set(s.x, s.eye + s.bob, s.z);
      camera.rotation.set(s.pitch, s.yaw, 0);
    },
  };
}
