// Layer 2 (pure): fixed-step simulation of one body. No three.js, no DOM.
// step(state, intent, feel, world, dt) -> new state. advance(...) runs step on a fixed time step with an accumulator.
export const FIXED_DT = 1 / 120;
const G = 9.8, PITCH_MAX = 1.45;
const WET = 1e-4; // m; floor heights are Float32, so dry ground can show a depth of about 1e-8
const RUN = 1.8; // walk speed factor while running (Shift)
export const FEEL_KEYS = ['walkSpeed', 'accel', 'decel', 'radius', 'eyeHeight', 'stepHeight', 'stepSmooth', 'lookSensitivity', 'bobAmp', 'bobFreq', 'ledgeStop'];

export function checkFeel(feel) {
  for (const k of FEEL_KEYS) if (!Number.isFinite(feel[k])) throw new Error(`feel preset: key "${k}" is missing or not a number`);
  return feel;
}

// M4 hook (K13 wade/swim slowdown): the only place that turns water depth into a speed factor. M2: no slowdown.
function speedScale(depth, feel) { return 1; }

// The walk start when (x, z) is in water: the centre of the nearest dry floor cell where the body fits (user 2026-12-16), or null.
export function dryStart(world, w, d, x, z, feel, eyeY) {
  if (world.waterDepth(x, z, eyeY) <= 0) return null;
  const u = world.unit;
  let best = null, bd = Infinity;
  for (let cz = 0; cz < d; cz++) for (let cx = 0; cx < w; cx++) {
    if (!world.isFloor(cx, cz)) continue;
    const px = (cx + 0.5) * u, pz = (cz + 0.5) * u, g = world.groundHeight(px, pz), dd = (px - x) ** 2 + (pz - z) ** 2;
    if (dd >= bd || world.waterDepth(px, pz) > 0 || world.blocked(px, pz, g, feel.radius, feel.stepHeight, feel.eyeHeight)) continue;
    best = [px, pz]; bd = dd;
  }
  return best;
}

export function initialState(world, x, z, eyeY, yaw, pitch) {
  const y = world.groundHeight(x, z, eyeY);
  const wd = Math.max(0, world.waterLevelAt(x, z) - y);
  return { x, z, y, vx: 0, vz: 0, speed: 0, vy: 0, yaw, pitch, grounded: true, eye: eyeY, bob: 0, bobPhase: 0, waterDepth: wd, waterDepthPrev: wd, underwater: eyeY < world.waterLevelAt(x, z) };
}

export function step(s, intent, feel, world, dt) {
  const yaw = s.yaw - intent.lookDX * feel.lookSensitivity;
  const pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, s.pitch - intent.lookDY * feel.lookSensitivity));
  // wish velocity
  let mx = intent.moveX, mz = intent.moveZ;
  const ml = Math.hypot(mx, mz);
  if (ml > 1) { mx /= ml; mz /= ml; }
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  const sp = feel.walkSpeed * speedScale(s.waterDepth, feel) * (intent.run ? RUN : 1);
  const wx = (-sy * mz + cy * mx) * sp, wz = (-cy * mz - sy * mx) * sp;
  // The direction is the wish at once (no momentum: a drift after a key change feels wrong); only the speed ramps, by accel or decel.
  // `speed` is the commanded speed, kept apart from the velocity so that a wall does not slow the slide along it.
  let vx = s.vx, vz = s.vz;
  const target = Math.hypot(wx, wz), maxd = (ml > 0 ? feel.accel : feel.decel) * dt;
  const from = target > 0 ? s.speed : Math.min(s.speed, Math.hypot(vx, vz)); // braking starts from the speed it really has (a wall may have taken most of it)
  const speed = from + Math.max(-maxd, Math.min(maxd, target - from));
  if (target > 0) { vx = (wx / target) * speed; vz = (wz / target) * speed; }
  else { // braking: along the way it was going
    const l = Math.hypot(vx, vz), k = l ? Math.min(l, speed) / l : 0;
    vx *= k; vz *= k;
  }
  // move, then push out of walls, too-high steps and doorways whose top is lower than the body (nominal eyeHeight, not the bobbing camera);
  // keep the velocity part that does not go into a wall
  const r = world.resolve(s.x + vx * dt, s.z + vz * dt, s.y, feel.radius, feel.stepHeight, feel.eyeHeight);
  for (const [nx, nz] of r.normals) {
    const dot = vx * nx + vz * nz;
    if (dot < 0) { vx -= dot * nx; vz -= dot * nz; }
  }
  // ledgeStop: a grounded body does not walk off a drop higher than stepHeight, so every edge it can walk down it can walk back up
  // (user 2026-12-16). It slides along the edge on the axis that stays safe; the velocity into the edge is dropped.
  if (feel.ledgeStop && s.grounded) {
    const drop = (x, z) => s.y - world.groundHeight(x, z, s.y + feel.stepHeight) <= feel.stepHeight + 1e-6; // resolve already cleared (r.x, r.z); the mixed points are checked for walls too
    const safe = (x, z) => drop(x, z) && !world.blocked?.(x, z, s.y, feel.radius, feel.stepHeight, feel.eyeHeight);
    if (!drop(r.x, r.z)) {
      if (safe(r.x, s.z)) { r.z = s.z; vz = 0; } else if (safe(s.x, r.z)) { r.x = s.x; vx = 0; } else { r.x = s.x; r.z = s.z; vx = 0; vz = 0; }
    }
  }
  // ground follow
  const g = world.groundHeight(r.x, r.z, s.y + feel.stepHeight);
  let y = s.y, vy = s.vy, grounded;
  if (g >= y) { y = g; vy = 0; grounded = true; }
  else if (s.grounded && y - g <= feel.stepHeight) { y = g; vy = 0; grounded = true; }
  else { vy -= G * dt; y += vy * dt; if (y <= g) { y = g; vy = 0; grounded = true; } else grounded = false; }
  // eye follows the feet with smoothing, so steps and ramps do not jolt
  const eyeTarget = y + feel.eyeHeight;
  const eye = feel.stepSmooth > 0 ? s.eye + (eyeTarget - s.eye) * (1 - Math.exp(-dt / feel.stepSmooth)) : eyeTarget;
  const frac = Math.min(1, Math.hypot(vx, vz) / feel.walkSpeed);
  const bobPhase = s.bobPhase + (grounded ? dt * feel.bobFreq * 2 * Math.PI * frac : 0);
  const bob = grounded ? feel.bobAmp * Math.sin(bobPhase) * frac : s.bob * 0.9;
  const waterDepth = Math.max(0, world.waterLevelAt(r.x, r.z) - y);
  return { x: r.x, z: r.z, y, vx, vz, speed, vy, yaw, pitch, grounded, eye, bob, bobPhase, waterDepth, waterDepthPrev: s.waterDepth, underwater: eye + bob < world.waterLevelAt(r.x, r.z) };
}

// sim = { state, acc, frame }. Runs whole FIXED_DT steps; the look delta goes into the first step only.
// sim.frame is reset on every call and covers ALL steps of it (state.waterDepthPrev only means "one step before"):
// { steps, depthBefore, depthAfter, enteredWater, leftWater }. Each flag is true when that change happened in one or more steps,
// so a dry-wet-dry crossing inside one frame sets both. No step: both false. The object is frozen; the shell reads it, never writes.
// Returns the look delta that was not used (no full step this frame); the shell keeps it for the next frame.
const IDLE = (depth) => Object.freeze({ steps: 0, depthBefore: depth, depthAfter: depth, enteredWater: false, leftWater: false });
export function createSim(state) { return { state, acc: 0, frame: IDLE(state.waterDepth) }; }
export function advance(sim, intent, feel, world, frameDt) {
  sim.acc += Math.min(frameDt, 0.1);
  const depthBefore = sim.state.waterDepth;
  let wet = depthBefore > WET, enteredWater = false, leftWater = false, steps = 0;
  while (sim.acc >= FIXED_DT) {
    sim.state = step(sim.state, { moveX: intent.moveX, moveZ: intent.moveZ, lookDX: steps ? 0 : intent.lookDX, lookDY: steps ? 0 : intent.lookDY, run: intent.run }, feel, world, FIXED_DT);
    sim.acc -= FIXED_DT; steps++;
    const nowWet = sim.state.waterDepth > WET;
    if (nowWet && !wet) enteredWater = true;
    else if (!nowWet && wet) leftWater = true;
    wet = nowWet;
  }
  sim.frame = steps ? Object.freeze({ steps, depthBefore, depthAfter: sim.state.waterDepth, enteredWater, leftWater }) : IDLE(depthBefore);
  return steps ? { lookDX: 0, lookDY: 0 } : { lookDX: intent.lookDX, lookDY: intent.lookDY };
}
