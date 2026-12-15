import fs from 'node:fs';
import path from 'node:path';
import { parseRoom } from '../js/room.js';
import { createWorld } from '../js/move/world.js';
import { createWalker } from '../js/walk.js';
import { buildSurfaces, makeSolid, FACE } from '../js/geometry.js';
import { step, advance, createSim, initialState, FIXED_DT } from '../js/move/mover.js';
import { here, feelRoom, presets, EAST, WEST, SOUTH, NONE, FWD, near } from './fixtures.mjs';

function eachPreset(check) {
  const room = feelRoom();
  const world = createWorld(room);
  const start = (x, z, yaw) => initialState(world, x, z, world.groundHeight(x, z) + 1.6, yaw, 0);

  // run fixed steps; `onStep(state, i)` may stop the run by returning true
  function run(feel, s, intent, seconds, onStep) {
    const n = Math.round(seconds / FIXED_DT);
    for (let i = 0; i < n; i++) {
      s = step(s, intent, feel, world, FIXED_DT);
      if (onStep && onStep(s, i)) break;
    }
    return s;
  }
  for (const [name, feel] of presets()) {
    const r = feel.radius, y0 = world.groundHeight(5, 3);
    check({ name, feel, world, start, run, r, y0 });
  }
}

export default [
  ['turn', (report) => {
    eachPreset(({ name, feel, world, start, run, r, y0 }) => {
      // 1. no NaN, never inside a wall: a long run that turns all the time
      {
        let s = start(4.6, 3.0, EAST), bad = null;
        const intent = { moveX: 0.3, moveZ: 1, lookDX: 0.004, lookDY: 0 };
        s = run(feel, s, intent, 60, (t) => {
          if (![t.x, t.y, t.z, t.vx, t.vz, t.vy, t.eye, t.bob].every(Number.isFinite)) { bad = 'NaN'; return true; }
          if (world.blocked(t.x, t.z, t.y, r - 1e-4, 1e9, feel.eyeHeight)) { bad = `in a wall at ${t.x.toFixed(2)},${t.z.toFixed(2)}`; return true; }
          return false;
        });
        report(name, 'no NaN and never inside a wall (60 s turning run)', !bad, bad || `end ${s.x.toFixed(2)},${s.z.toFixed(2)}`);
      }
    });
  }],

  ['slide', (report) => {
    eachPreset(({ name, feel, world, start, run, r, y0 }) => {
      // 2. 45 degree run into the east wall keeps more than half of the speed along the wall
      {
        let s = start(10.4, 2.0, -3 * Math.PI / 4), touched = false, along = 0, ok = true;
        s = run(feel, s, FWD, 3, (t) => {
          if (!touched && t.x + r >= 12.25 - 0.02) touched = true;
          if (touched && t.z + r < 5.25 - 0.1) along = Math.max(along, Math.abs(t.vz));
          return t.z + r >= 5.25 - 0.1;
        });
        report(name, 'wall at 45 degrees keeps > half of the speed along the wall', touched && along > 0.5 * feel.walkSpeed, `along ${along.toFixed(2)} m/s of ${feel.walkSpeed}`);
      }
    });
  }],

  ['stop', (report) => {
    eachPreset(({ name, feel, world, start, run, r, y0 }) => {
      // 2b. no gliding (user, 2026-12-12): the body goes where the keys point within 1/20 s
      {
        const ahead = run(feel, start(4.6, 2.0, EAST), FWD, 0.2, null); // facing east: forward is +x, right is +z
        const turned = run(feel, ahead, { ...NONE, moveX: 1 }, 0.05, null), stopped = run(feel, ahead, NONE, 0.05, null);
        report(name, 'forward then right: within 0.05 s no forward drift and full speed to the right', ahead.vx > 0.9 * feel.walkSpeed && Math.abs(turned.vx) < 1e-6 && turned.vz > 0.9 * feel.walkSpeed, `v ${turned.vx.toFixed(2)},${turned.vz.toFixed(2)} of ${feel.walkSpeed}`);
        const tick = run(feel, ahead, { ...NONE, moveX: 1 }, 1 / 120, null), back = run(feel, ahead, { ...NONE, moveZ: -1 }, 1 / 120, null);
        report(name, 'the first tick after a turn already goes the new way, also in reverse', Math.abs(tick.vx) < 1e-6 && tick.vz > 0 && Math.abs(tick.x - ahead.x) < 1e-9 && back.vx < 0, `${tick.vx.toFixed(3)} ${back.vx.toFixed(3)}`);
        { const slowed = { ...ahead, vx: 1, vz: 0 }, braked = run(feel, slowed, NONE, 0.01, null); // a wall took most of the speed
          report(name, 'letting go after a wall took the speed brakes from the speed it really has, at once', Math.hypot(braked.vx, braked.vz) < 1 - 1e-3, Math.hypot(braked.vx, braked.vz).toFixed(3)); }
        report(name, 'releasing the keys stops the body within 0.05 s', Math.hypot(stopped.vx, stopped.vz) < 1e-6, Math.hypot(stopped.vx, stopped.vz).toFixed(2));
      }
    });
  }],

  ['steps', (report) => {
    eachPreset(({ name, feel, world, start, run, r, y0 }) => {
      // 3. a low step is climbed; a high block stops the body
      {
        const s1 = run(feel, start(4.4, 3.2, EAST), FWD, 2, (t) => t.x >= 6.0); // stop when the centre is on the step
        report(name, 'step of 0.15 m is climbed', near(s1.y, y0 + 0.15, 1e-3) && s1.x >= 6.0, `y ${s1.y.toFixed(3)} x ${s1.x.toFixed(2)}`);
        const s2 = run(feel, start(7.2, 3.2, EAST), FWD, 2, null);
        report(name, 'block of 0.45 m blocks', near(s2.y, y0, 1e-3) && s2.x <= 7.75 - r + 1e-3, `y ${s2.y.toFixed(3)} x ${s2.x.toFixed(2)}`);
      }
    });
  }],

  ['ramp', (report) => {
    eachPreset(({ name, feel, world, start, run, r, y0 }) => {
      // 4. the ramp is climbed to the platform
      {
        const s = run(feel, start(8.5, 0.75, EAST), FWD, 5, null);
        report(name, 'ramp is climbed', near(s.y, 1.35, 1e-3) && s.x > 11.3, `y ${s.y.toFixed(3)} x ${s.x.toFixed(2)}`);
      }
    });
  }],

  ['doorway', (report) => {
    eachPreset(({ name, feel, world, start, run, r, y0 }) => {
      // 5. the 0.75 m door is passed
      {
        const s = run(feel, start(7.6, 4.6, SOUTH), FWD, 3, null);
        report(name, 'narrow door (0.75 m) is passed', s.z > 5.5 + r, `z ${s.z.toFixed(2)}`);
      }
    });
  }],

  ['pool', (report) => {
    eachPreset(({ name, feel, world, start, run, r, y0 }) => {
      // 6. ledgeStop 0: walking off the pool edge ends with the feet on the pool floor, for each depth
      const off = { ...feel, ledgeStop: 0 };
      for (const [label, z, depth] of [['0.3 m', 1.75, 0.3], ['0.6 m', 4.25, 0.6], ['0.9 m', 6.75, 0.9]]) {
        const s = run(off, start(4.6, z, WEST), FWD, 3, null);
        const floor = world.groundHeight(s.x, s.z);
        report(name, `ledgeStop 0: pool edge into ${label} water ends on the pool floor`, s.x < 3.5 && s.grounded && near(s.y, floor, 1e-6) && near(s.waterDepth, depth, 1e-3), `y ${s.y.toFixed(3)} depth ${s.waterDepth.toFixed(3)}`);
      }
      // 6b. ledgeStop 1 (user 2026-12-16): a drop deeper than stepHeight stops the body on the edge; one within stepHeight is walked down, and back up
      for (const [label, z, depth] of [['0.3 m', 1.75, 0.3], ['0.6 m', 4.25, 0.6], ['0.9 m', 6.75, 0.9]]) {
        const s = run(feel, start(4.6, z, WEST), FWD, 3, null);
        if (depth <= feel.stepHeight) {
          const back = run(feel, s, { moveX: 0, moveZ: -1, lookDX: 0, lookDY: 0 }, 3, null);
          report(name, `ledgeStop 1: ${label} drop (within step ${feel.stepHeight}) is walked down and back up`, near(s.waterDepth, depth, 1e-3) && near(back.y, y0, 1e-6), `depth ${s.waterDepth.toFixed(3)}, back y ${back.y.toFixed(3)}`);
        } else report(name, `ledgeStop 1: ${label} drop (over step ${feel.stepHeight}) stops on the edge`, s.grounded && near(s.y, y0, 1e-6) && s.x < 4.6, `y ${s.y.toFixed(3)} x ${s.x.toFixed(2)}`);
      }
    });
  }],

  ['frame-rate', (report) => {
    eachPreset(({ name, feel, world, start, run, r, y0 }) => {
      // 7. same result at frame times 1/30 and 1/120
      {
        const sim = (frameDt) => {
          const m = createSim(start(4.6, 6.75, EAST));
          const n = Math.round(4 / frameDt);
          for (let i = 0; i < n; i++) advance(m, { moveX: 0, moveZ: 1, lookDX: i === Math.round(1 / frameDt) ? 0.5 : 0, lookDY: 0 }, feel, world, frameDt);
          return m.state;
        };
        const a = sim(1 / 30), b = sim(1 / 120);
        const dist = Math.hypot(a.x - b.x, a.z - b.z);
        report(name, 'same result at frame time 1/30 and 1/120', dist < 0.15 && near(a.yaw, b.yaw, 1e-9), `distance ${dist.toFixed(3)} m`);
      }
    });
  }],

  ['water-events', (report) => {
    eachPreset(({ name, feel, world, start, run, r, y0 }) => {
      // 8. water entry and exit are reported once per frame run, at any frame time (sim.frame, not waterDepthPrev)
      {
        const count = (frameDt, from, yaw, f, seconds) => {
          const m = createSim(start(from[0], from[1], yaw));
          let entered = 0, left = 0, naive = 0;
          for (let i = 0; i < Math.round(seconds / frameDt); i++) {
            advance(m, FWD, f, world, frameDt);
            if (m.frame?.enteredWater) entered++;
            if (m.frame?.leftWater) left++;
            if (m.state.waterDepthPrev === 0 && m.state.waterDepth > 0) naive++; // what the shell would read from the state alone
          }
          return { entered, left, naive };
        };
        const off = { ...feel, ledgeStop: 0 }, a = count(1 / 30, [4.6, 1.75], WEST, off, 3), b = count(1 / 120, [4.6, 1.75], WEST, off, 3); // ledgeStop 0: heavy's step is lower than this pool
        report(name, 'walking into the pool gives exactly one enteredWater at 1/30 and at 1/120', a.entered === 1 && b.entered === 1, `1/30: ${a.entered} (state-only read: ${a.naive}), 1/120: ${b.entered}`);
        const idle = createSim(start(4.6, 1.75, WEST));
        advance(idle, FWD, feel, world, 1e-4);
        report(name, 'a frame with no step reports no water event', !!idle.frame && idle.frame.steps === 0 && !idle.frame.enteredWater && !idle.frame.leftWater, `steps ${idle.frame?.steps}`);
        // leave the pool: a step-out of 0.3 m needs stepHeight >= 0.3, so use a copy of the preset with 0.4
        const out = count(1 / 30, [1.75, 1.75], EAST, { ...feel, stepHeight: 0.4 }, 3);
        report(name, 'walking out of the pool gives exactly one leftWater', out.left === 1 && out.entered === 0, `left ${out.left} entered ${out.entered}`);
      }
    });
  }],

  ['water-crossing', (report) => {
    eachPreset(({ name, feel, world, start, run, r, y0 }) => {
      // 9. dry -> water -> dry inside ONE frame reports both events (a 0.1 m strip, crossed in one 0.1 s frame)
      {
        const strip = {
          waterLevel: 0.9, waterLevelAt: () => 0.9, ceiling: 3,
          groundHeight: (x) => (x >= 1.0 && x < 1.1 ? 0.6 : 0.9),
          resolve: (x, z) => ({ x, z, normals: [] }),
        };
        const quick = { ...feel, walkSpeed: 2, accel: 1000, decel: 1000, stepHeight: 0.25, ledgeStop: 0 };
        const m = createSim(initialState(strip, 0.98, 0, 2.5, EAST, 0));
        advance(m, FWD, quick, strip, 0.1);
        const f = m.frame;
        report(name, 'dry-water-dry inside one frame reports both enteredWater and leftWater', f.enteredWater && f.leftWater && f.depthBefore <= 1e-4 && f.depthAfter <= 1e-4 && m.state.x > 1.1, `entered ${f.enteredWater} left ${f.leftWater} end x ${m.state.x.toFixed(2)} steps ${f.steps}`);
      }
    });
  }],

  ['walker', (report) => {
    const room = feelRoom();
    const feels = presets();
    // 10. the walker gives the shell a read-only frame (no browser: stub camera, no events enabled)
    const cam = { position: { set() {} }, rotation: { set() {} } };
    const w = createWalker(cam, null, room, feels[0][1]);
    w.lookFrom([4.6, 1.6, 3], [4, 1.6, 3]);
    const d = Object.getOwnPropertyDescriptor(w, 'frame');
    report('all', 'walker.frame is a read-only getter that returns sim.frame', !!d && typeof d.get === 'function' && !d.set && w.frame?.steps === 0 && w.frame.enteredWater === false && w.frame.leftWater === false, `frame ${JSON.stringify(w.frame)}`);
  }],

  ['door', (report) => {
    const feels = presets();
    // 12. doorway object: real opening (walk through), real jambs (stopped), carved cells with a door height, parser errors
    const text = fs.readFileSync(path.join(here, 'rooms', 'pool15-doorways.room.json'), 'utf8');
    let dr = null, err = '';
    try { dr = parseRoom(text); } catch (e) { err = e.message; }
    report('doorway', 'the pool15-doorways room loads', !!dr, err || `${dr.w}x${dr.d}, ${dr.doorways.length} doorways`);
    if (dr) {
      const dw = createWorld(dr);
      const mid = feels.find(([n]) => n === 'mid')[1];
      const go = (x, z) => { let s = initialState(dw, x, z, 1.6, -Math.PI / 2, 0); for (let i = 0; i < 6 * 120; i++) s = step(s, FWD, mid, dw, FIXED_DT); return s; };
      const through = go(5.0, 4.0), jamb = go(5.0, 2.25);
      report('doorway', 'walking through the opening passes the 1 m thick wall', through.x > 8.0, `end x ${through.x.toFixed(2)} (wall x 7 to 8)`);
      report('doorway', 'walking into the jamb stops at the wall', jamb.x <= 7.0 - mid.radius + 1e-3 && jamb.x > 6.0, `end x ${jamb.x.toFixed(2)} (wall starts at x 7)`);
      report('doorway', 'every doorway cell is floor and has a door height (8 doorways x 4 x 2 cells)', dr.doorHeights.size === 64 && [...dr.doorHeights.values()].every((h) => h === 2.6) && dr.plan[6][14] === '.' && dr.plan[5][14] === '#', `${dr.doorHeights.size} cells`);
      const water = dw.waterDepth(7.5, 4.0);
      report('doorway', 'the opening floor is floor (water covers it)', Number.isFinite(dw.groundHeight(7.5, 4.0)) && water > 0, `depth ${water.toFixed(2)} m`);
    }
    const bad = (name, edit, ...needles) => {
      const r = JSON.parse(text); edit(r);
      let msg = null; try { parseRoom(JSON.stringify(r)); } catch (e) { msg = e.message; }
      report('doorway', name, !!msg && needles.every((n) => msg.includes(n)), msg || 'no error');
    };
    const di = (r) => r.objects.findIndex((o) => o.type === 'doorway');
    bad('doorway width that is not a whole number of cells fails', (r) => { r.objects[di(r)].width = 1.2; }, 'doorway', 'width');
    bad('doorway on a floor cell fails', (r) => { r.objects[di(r)].cell = [10, 6]; }, 'doorway', 'not a wall');
    bad('doorway with a missing necessary field fails', (r) => { delete r.objects[di(r)].height; }, 'doorway', 'height');
  }],

  ['gallery', (report) => {
    const feels = presets();
    // 15. component gallery (components-plan item 6): the evidence room behaves the same dry and in water
    let gr = null, err = '';
    try { gr = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'component-gallery.room.json'), 'utf8')); } catch (e) { err = e.message; }
    report('gallery', 'the component-gallery room loads', !!gr, err || `${gr.w}x${gr.d}`);
    if (gr) {
      const gw = createWorld(gr);
      const mid = feels.find(([n]) => n === 'mid')[1];
      const NORTH = 0;
      const walk = (x, z, yaw, seconds, stop) => { let s = initialState(gw, x, z, gw.groundHeight(x, z) + 1.6, yaw, 0); const n = Math.round(seconds / FIXED_DT); for (let i = 0; i < n; i++) { s = step(s, FWD, mid, gw, FIXED_DT); if (stop && stop(s)) break; } return s; };
      const dx = 8; // the wet zone is the dry zone shifted by 16 cells = 8 m
      const names = Object.keys(gr.cameras).filter((n) => n !== 'main');
      const bases = [...new Set(names.map((n) => n.replace(/-(dry|wet)$/, '')))];
      const paired = bases.every((b) => gr.cameras[`${b}-dry`] && gr.cameras[`${b}-wet`]) && names.every((n) => /-(dry|wet)$/.test(n));
      report('gallery', 'every component camera has a dry and a wet half (opening, ramp, doorway)', paired && ['opening', 'ramp', 'doorway'].every((b) => bases.includes(b)), `pairs: ${bases.join(', ')}`);

      const bad = Object.entries(gr.cameras).filter(([, c]) => {
        const [x, z] = [c.pos[0], c.pos[2]], g = gw.groundHeight(x, z);
        return !Number.isFinite(g) || !c.pos.every(Number.isFinite) || gw.blocked(x, z, g, mid.radius, mid.stepHeight, c.pos[1] - g) || c.pos[1] < g + 1.0 || c.pos[1] > gr.ceiling - 0.3;
      }).map(([n]) => n);
      report('gallery', 'every camera stands on floor, clear of walls, 1 m or more above the floor and below the ceiling', !bad.length, bad.join(', ') || `${Object.keys(gr.cameras).length} cameras`);

      const depthOf = (n) => gw.waterDepth(gr.cameras[n].pos[0], gr.cameras[n].pos[2]);
      const wrongDepth = bases.filter((b) => depthOf(`${b}-dry`) > 1e-4 || depthOf(`${b}-wet`) <= 1e-4);
      report('gallery', 'every dry camera cell has no water and every wet camera cell has water', !wrongDepth.length, wrongDepth.join(', ') || bases.map((b) => `${b} ${depthOf(`${b}-dry`).toFixed(2)}/${depthOf(`${b}-wet`).toFixed(2)}`).join(', '));

      // the components exist (a test that only checks where the walker ends would pass without them: the ramp is lower than stepHeight)
      const rampMid = [gw.groundHeight(4.0, 3.5), gw.groundHeight(4.0 + dx, 3.5)];
      report('gallery', 'ramp objects exist: height at the middle of each ramp is the average of its ends', near(rampMid[0], 0.75, 1e-4) && near(rampMid[1], 0.15, 1e-4), `dry ${rampMid[0].toFixed(3)} (0.75), wet ${rampMid[1].toFixed(3)} (0.15)`);
      report('gallery', 'opening objects exist: 8 "=" cells, all lit by an opening', gr.openings.size === 8 && gr.plan[0][4] === '=' && gr.plan[0][20] === '=', `${gr.openings.size} opening cells`);
      report('gallery', 'doorway objects exist: 12 flat cells of 2.5 m, plus 32 arch cells (four arches of 4 x 2 cells)', (() => { const flat = [...gr.doorHeights].filter(([k]) => !gr.archCells.has(k)); return flat.length === 12 && flat.every(([, h]) => h === 2.5); })() && gr.doorHeights.size === 12 + 32 && gr.plan[13][7] === '.' && gr.plan[13][23] === '.', `${gr.doorHeights.size} cells`);
      const tilt = bases.filter((b) => { const d = gr.cameras[`${b}-dry`], w = gr.cameras[`${b}-wet`]; return !near(d.look[1] - d.pos[1], w.look[1] - w.pos[1], 1e-6) || !near(w.pos[0] - d.pos[0], dx, 1e-6) || !near(w.look[0] - d.look[0], dx, 1e-6) || !near(w.pos[2], d.pos[2], 1e-6) || !near(w.look[2], d.look[2], 1e-6); });
      report('gallery', 'each wet camera sees the same view as its dry camera (shifted 8 m, same pitch)', !tilt.length, tilt.join(', ') || `${bases.length} pairs`);

      for (const [side, x0, top] of [['dry', 4.0, 0.9], ['wet', 4.0 + dx, 0.3]]) {
        const s = walk(x0, 1.2, SOUTH, 6, (t) => t.z >= 5.0);
        report('gallery', `ramp ${side}: walking south climbs the ramp to the ${top} m platform`, s.z >= 5.0 && near(s.y, top, 5e-3), `z ${s.z.toFixed(2)} y ${s.y.toFixed(3)}`);
      }
      for (const [side, x0] of [['dry', 4.25], ['wet', 4.25 + dx]]) {
        const through = walk(x0, 5.5, SOUTH, 3, (t) => t.z >= 8.2);
        report('gallery', `doorway ${side}: walking through the opening passes the 1 m thick wall`, through.z >= 8.2, `end z ${through.z.toFixed(2)} (wall z 6.5 to 7.5)`);
      }
      for (const [side, x0] of [['dry', 3.25], ['wet', 3.25 + dx]]) {
        const z0 = 5.5, jamb = walk(x0, z0, SOUTH, 4, null);
        report('gallery', `jamb ${side}: walking into the wall beside the doorway stops at the wall`, jamb.z - z0 > 0.5 && jamb.z <= 6.5 - mid.radius + 1e-3, `end z ${jamb.z.toFixed(2)} (wall starts at z 6.5)`);
      }
      for (const [side, x0] of [['dry', 3.0], ['wet', 3.0 + dx]]) {
        const z0 = 2.0, o = walk(x0, z0, NORTH, 4, null);
        report('gallery', `opening ${side}: the window wall cannot be walked through`, z0 - o.z > 0.5 && o.z >= 0.5 + mid.radius - 1e-3, `end z ${o.z.toFixed(2)} (wall to z 0.5)`);
      }
      const there = walk(6.0, 10.75, -Math.PI / 2, 6, (t) => t.x >= 10.0);
      const back = (() => { let s = initialState(gw, there.x, there.z, gw.groundHeight(there.x, there.z) + 1.6, Math.PI / 2, 0); for (let i = 0; i < 6 * 120; i++) { s = step(s, FWD, mid, gw, FIXED_DT); if (s.x <= 6.0) break; } return s; })();
      report('gallery', 'the stepped passage joins dry and wet zones in both directions', there.x >= 10.0 && near(there.y, 0.3, 5e-3) && back.x <= 6.0 && near(back.y, 0.9, 5e-3), `dry to wet: x ${there.x.toFixed(2)} y ${there.y.toFixed(2)}; back: x ${back.x.toFixed(2)} y ${back.y.toFixed(2)}`);
    }
  }],

  ['door-advice', (report) => {
    const feels = presets();
    // 16. doorway advisories (components-plan item 7): ceiling, ramp in a doorway, and a doorway top lower than the body.
    // Every fixture is an in-memory edit of a room file; nothing is written.
    {
      const read = (f) => JSON.parse(fs.readFileSync(path.join(here, 'rooms', f), 'utf8'));
      const mid = feels.find(([n]) => n === 'mid')[1];
      const load = (json) => { try { return { room: parseRoom(JSON.stringify(json)) }; } catch (e) { return { msg: e.message }; } };
      const rejects = (name, json, ...needles) => { const { msg } = load(json); report('door-adv', name, !!msg && needles.every((n) => msg.includes(n)), msg || 'no error'); };
      const loads = (name, json) => { const { room: rm, msg } = load(json); report('door-adv', name, !!rm, msg || 'loads'); };
      const edit = (f, fn) => { const j = read(f); fn(j); return j; };
      const doors = (j) => j.objects.map((o, i) => [o, i]).filter(([o]) => o.type === 'doorway');
      const RAMP = (x, z) => ({ type: 'ramp', x, z, dir: 'E', from: 0, to: 0.15 });

      // parser
      rejects('doorway above the ceiling is rejected (names room, object index, type and field)', edit('pool15-doorways.room.json', (j) => { doors(j)[0][0].height = 4.1; }), 'pool15-doorways', 'object 3', 'doorway', 'height', 'ceiling');
      rejects('doorway top is measured from the local floor (floor 0.9 m + 3.7 m > 4.5 m)', edit('component-gallery.room.json', (j) => { doors(j)[0][0].height = 3.7; }), 'component-gallery', 'object 5', 'height', 'ceiling');
      loads('doorway whose top is exactly the ceiling loads', edit('pool15-doorways.room.json', (j) => { doors(j)[0][0].height = 4.0; }));
      rejects('ramp over a doorway cell is rejected (names room, object index, type and fields)', edit('pool15-doorways.room.json', (j) => { j.objects.push(RAMP([14, 15], [7, 7])); }), 'pool15-doorways', 'object 11', 'ramp', '"x" and "z"', 'doorway');
      loads('ramp next to a doorway loads', edit('pool15-doorways.room.json', (j) => { j.objects.push(RAMP([12, 13], [7, 7])); }));
      rejects('the ramp rule does not depend on the order of objects (ramp listed before the doorways)', edit('pool15-doorways.room.json', (j) => { j.objects.unshift(RAMP([14, 15], [7, 7])); }), 'object 0', 'ramp', 'doorway');

      // walking: first doorway of pool15-doorways, wall x 7 to 8 m, opening z 3 to 5 m; start west of it, walk east
      const walkEast = (json, feel) => {
        const rm = parseRoom(JSON.stringify(json)), wd = createWorld(rm);
        let s = initialState(wd, 5.0, 4.0, wd.groundHeight(5.0, 4.0) + feel.eyeHeight, -Math.PI / 2, 0);
        for (let i = 0; i < 6 * 120; i++) s = step(s, FWD, feel, wd, FIXED_DT);
        return { s, wd };
      };
      const zeros = (j) => j.grids.plan.map((r) => '0'.repeat(r.length));
      const setDigit = (rows, x0, x1, z0, z1, d) => rows.map((r, z) => (z >= z0 && z <= z1 ? r.slice(0, x0) + String(d).repeat(x1 - x0 + 1) + r.slice(x1 + 1) : r));
      const passes = (name, json, feel) => { const { s } = walkEast(json, feel); report('door-adv', name, s.x > 8.0 + feel.radius, `end x ${s.x.toFixed(2)} (wall x 7 to 8)`); };
      const stops = (name, json, feel) => { const { s } = walkEast(json, feel); report('door-adv', name, s.x > 6.0 && s.x <= 7.0 - feel.radius + 1e-3, `end x ${s.x.toFixed(2)} (wall starts at x 7)`); };
      const low = (h, grid) => edit('pool15-doorways.room.json', (j) => { doors(j)[0][0].height = h; if (grid) j.grids.floor = grid(j); });

      passes('a 2.6 m doorway is passed by the mid body (eye height 1.6 m)', low(2.6), mid);
      stops('a 1.4 m doorway stops the mid body at the wall', low(1.4), mid);
      passes('the same 1.4 m doorway is passed by a body of 1.2 m', low(1.4), { ...mid, eyeHeight: 1.2 });
      stops('a doorway on a floor raised 0.3 m (top 1.7 m above 0) stops the body', low(1.4, (j) => setDigit(zeros(j), 14, 15, 6, 9, 2)), mid);
      stops('stepping up 0.3 m before a doorway with a 1.8 m top stops the body (feet 0.3 + 1.6 m > 1.8 m)', low(1.8, (j) => setDigit(zeros(j), 10, 13, 6, 9, 2)), mid);
      passes('a doorway exactly as high as the body is passed', low(1.6), mid);
      {
        // exit floor 0.3 m higher than the doorway floor, top 1.8 m: when the feet rise onto it the head (1.9 m) is above the top.
        // The body must never be left overlapping the doorway in that state, and it still gets out.
        const json = low(1.8, (j) => setDigit(zeros(j), 16, 19, 6, 9, 2));
        const rm = parseRoom(JSON.stringify(json)), wd = createWorld(rm);
        let s = initialState(wd, 5.0, 4.0, wd.groundHeight(5.0, 4.0) + mid.eyeHeight, -Math.PI / 2, 0), bad = null;
        for (let i = 0; i < 6 * 120; i++) {
          s = step(s, FWD, mid, wd, FIXED_DT);
          if (!bad && wd.blocked(s.x, s.z, s.y, mid.radius - 1e-4, mid.stepHeight, mid.eyeHeight)) bad = `step ${i}: x ${s.x.toFixed(3)} feet ${s.y.toFixed(3)}`;
        }
        report('door-adv', 'stepping onto a higher floor at the exit never leaves the body inside a doorway it does not fit under, and the body gets out', !bad && s.x > 8.0 + mid.radius, bad || `end x ${s.x.toFixed(2)}`);
      }
      {
        const lo = parseRoom(JSON.stringify(low(1.4))), hi = parseRoom(JSON.stringify(low(2.6)));
        const a = createWorld(lo).blocked(7.5, 4.0, 0, mid.radius, mid.stepHeight, mid.eyeHeight), b = createWorld(hi).blocked(7.5, 4.0, 0, mid.radius, mid.stepHeight, mid.eyeHeight);
        const c = createWorld(lo).blocked(7.5, 4.0, 0, mid.radius, mid.stepHeight);
        report('door-adv', 'world.blocked with a body height: low doorway true, normal doorway false; without a body height the doorway top is ignored', a === true && b === false && c === false, `low ${a}, normal ${b}, no height ${c}`);
      }
    }
  }],

  ['columns', (report) => {
    const feels = presets();
    // 17. columns (components-plan item 8): round, square and funnel. Parser, real walking, solid query, mesh. Fixtures are in-memory edits.
    const read = (f) => JSON.parse(fs.readFileSync(path.join(here, 'rooms', f), 'utf8'));
    const mid = feels.find(([n]) => n === 'mid')[1];
    const load = (json) => { try { return { room: parseRoom(JSON.stringify(json)) }; } catch (e) { return { msg: e.message }; } };
    const gal = () => read('component-gallery.room.json');
    const cols = (j) => j.objects.filter((o) => o.type === 'column');
    const R = mid.radius, CLIMB = mid.stepHeight, BODY = mid.eyeHeight;
    const gr = parseRoom(JSON.stringify(gal())), gw = createWorld(gr);
    const hit = (wd, x, z, feetY, body = BODY) => wd.blocked(x, z, feetY, R, CLIMB, body);

    report('column', 'the gallery holds six columns; the floor under each is its base', gr.columns.length === 6 && near(gr.columns[0].baseY, 0.9, 1e-6) && near(gr.columns[3].baseY, 0.3, 1e-6), gr.columns.map((c) => `${c.shape}@${c.baseY.toFixed(2)}`).join(' '));
    const broken = [];
    for (const f of fs.readdirSync(path.join(here, 'rooms')).filter((n) => n.endsWith('.room.json'))) { try { parseRoom(fs.readFileSync(path.join(here, 'rooms', f), 'utf8')); } catch (e) { broken.push(`${f}: ${e.message}`); } }
    report('column', 'every room file still loads', !broken.length, broken.join('; ') || 'all rooms load');

    // parser: the message names the room, the object's index in the file, the type and the field
    const bad = (name, n, edit, ...needles) => {
      const j = gal(), o = cols(j)[n];
      edit(o, j);
      const { msg } = load(j);
      report('column', name, !!msg && ['component-gallery', `object ${j.objects.indexOf(o)}`, '(column)', ...needles].every((x) => msg.includes(x)), msg || 'no error');
    };
    bad('unknown shape is rejected', 0, (o) => { o.shape = 'oval'; }, 'shape');
    bad('size 0 is rejected', 0, (o) => { o.baseSize = 0; }, 'baseSize');
    bad('round column with another top size is rejected', 0, (o) => { o.topSize = 1.2; }, 'topSize', 'equal');
    bad('funnel whose top is not larger than its base is rejected', 2, (o) => { o.topSize = 0.9; }, 'topSize', 'exceed');
    bad('centre that is not two numbers is rejected', 0, (o) => { o.center = [1.8, 'x']; }, 'center');
    bad('column reaching outside the plan is rejected', 0, (o) => { o.center = [0.2, 13.25]; }, 'outside');
    bad('column with a huge centre is rejected at once', 0, (o) => { o.center = [1e20, 13.25]; }, 'outside');
    bad('column with a huge size is rejected at once', 0, (o) => { o.baseSize = o.topSize = 1e20; }, 'outside');
    bad('column with a tiny size is rejected', 0, (o) => { o.baseSize = o.topSize = 1e-9; }, 'baseSize', '0.001');
    bad('column with a tiny height is rejected', 0, (o) => { o.height = 1e-9; }, 'height', '0.001');
    bad('column covering a wall is rejected', 0, (o) => { o.center = [8.0, 13.25]; }, 'not floor');
    bad('column in a doorway is rejected', 0, (o) => { o.center = [4.25, 7.0]; o.baseSize = o.topSize = 0.5; }, 'doorway');
    bad('column on a ramp is rejected', 0, (o) => { o.center = [3.0, 3.5]; o.baseSize = o.topSize = 0.5; }, 'ramp');
    bad('column over two floor heights is rejected', 0, (o) => { o.center = [7.5, 10.75]; o.baseSize = o.topSize = 1.0; }, 'two heights');
    bad('column above the ceiling is rejected (floor 0.9 + 3.7 > 4.5)', 0, (o) => { o.height = 3.7; }, 'height', 'ceiling');
    bad('column overlapping another column is rejected', 1, (o) => { o.center = [2.6, 13.25]; }, 'overlaps');
    { const j = gal(); cols(j)[0].height = 3.6; cols(j)[0].center = [1.8, 13.25]; const { msg } = load(j); report('column', 'a column whose top is exactly the ceiling loads', !msg, msg || 'loads'); }

    // real walking: from z 11.0 straight south into each column; the body stops at the section the body reaches
    const walk = (wd, x, intent, secs, z0 = 11.0, yaw = Math.PI) => { let s = initialState(wd, x, z0, wd.groundHeight(x, z0) + BODY, yaw, 0); for (let i = 0; i < Math.round(secs / FIXED_DT); i++) s = step(s, intent, mid, wd, FIXED_DT); return s; };
    gr.columns.forEach((c, k) => {
      const half = c.shape === 'funnel' ? 0.45 + (0.95 - 0.45) * (BODY / 3.6) : 0.55; // fixture constants, not the production helper
      const want = 13.25 - half - R, s = walk(gw, c.center[0], FWD, 5);
      report('column', `walking south into the ${k < 3 ? 'dry' : 'wet'} ${c.shape} column stops at its face`, Number.isFinite(s.z) && s.z > 12.0 && near(s.z, want, 1e-3), `end z ${s.z.toFixed(3)} (want ${want.toFixed(3)})`);
    });
    { // a flat face: the body slides along it when it also moves sideways
      let s = initialState(gw, 4.0, 12.3, gw.groundHeight(4.0, 12.3) + BODY, Math.PI, 0), deepest = 0, overlap = false; // 0.15 m from the face
      for (let i = 0; i < 2 * 120; i++) {
        s = step(s, { moveX: 1, moveZ: 1, lookDX: 0, lookDY: 0 }, mid, gw, FIXED_DT);
        if (Math.abs(s.x - 4.0) < 0.55) deepest = Math.max(deepest, s.z); // while beside the column's width
        if (gw.blocked(s.x, s.z, s.y, R - 1e-4, CLIMB, BODY)) overlap = true;
      }
      report('column', 'walking diagonally into the square column slides along its face: it moves sideways, never goes into it, never overlaps', Math.abs(s.x - 4.0) > 0.5 && deepest > 13.25 - 0.55 - R - 0.05 && deepest <= 13.25 - 0.55 - R + 1e-3 && !overlap, `x ${s.x.toFixed(2)} deepest z ${deepest.toFixed(3)} (face stop ${(13.25 - 0.55 - R).toFixed(3)})`);
      const t = walk(gw, 2.1, FWD, 6);
      report('column', 'walking south off-centre into the round column slides around it and passes', t.z > 14.0, `end z ${t.z.toFixed(2)} (column centre z 13.25)`);
    }

    // contact is exact: a circle against a circle, a circle against a square corner
    {
      const rc = gr.columns[0], reach = 0.55 + R, [cx, cz] = rc.center, f = rc.baseY, d = reach * 0.7071;
      report('column', 'round column: a point at 0.99 of the reach is blocked, at 1.06 (a bounding box would still block it) is free', hit(gw, cx + d * 0.99, cz + d * 0.99, f) && !hit(gw, cx + d * 1.06, cz + d * 1.06, f), '');
      const sc = gr.columns[1], [sx, sz] = sc.center;
      report('column', 'square column: the corner is round (0.15 past both edges blocked, 0.2 past free)', hit(gw, sx + 0.55 + 0.15, sz + 0.55 + 0.15, sc.baseY) && !hit(gw, sx + 0.55 + 0.2, sz + 0.55 + 0.2, sc.baseY), '');
      const fc = gr.columns[2], [fx, fz] = fc.center, fl = fc.baseY;
      report('column', 'funnel: the head section counts (0.75 m from the axis blocks a 1.6 m body, not a 0.3 m body)', hit(gw, fx + 0.75, fz, fl, BODY) && !hit(gw, fx + 0.75, fz, fl, 0.3), '');
      report('column', 'funnel: beyond the head section (1.1 m from the axis) a body is free although the top is wider', !hit(gw, fx + 1.1, fz, fl, BODY), '');
      report('column', 'a body above the column top is free, and a column is never stood on', !hit(gw, cx, cz, rc.baseY + rc.height + 0.01) && near(gw.groundHeight(cx, cz), rc.baseY, 1e-6), `ground ${gw.groundHeight(cx, cz).toFixed(2)}`);
    }
    { // resolve: from the axis, and from many points around a column that stands near a wall, the circle ends up free
      const stuck = [];
      for (const [c, x0, z0] of [[gr.columns[0], 1.8, 13.25], [gr.columns[1], 4.0, 13.25]]) {
        const r = gw.resolve(x0, z0, c.baseY, R, CLIMB, BODY);
        if (!Number.isFinite(r.x) || !Number.isFinite(r.z) || gw.blocked(r.x, r.z, c.baseY, R - 1e-4, CLIMB, BODY)) stuck.push(`${c.shape} centre`);
      }
      for (let x = 0.8; x <= 3.0; x += 0.1) for (let z = 12.4; z <= 14.2; z += 0.1) {
        const r = gw.resolve(x, z, 0.9, R, CLIMB, BODY);
        if (gw.blocked(r.x, r.z, 0.9, R - 1e-4, CLIMB, BODY)) stuck.push(`(${x.toFixed(1)},${z.toFixed(1)})`);
      }
      report('column', 'resolve pushes a circle out of a column from its axis and beside a wall, leaving no overlap', !stuck.length, stuck.slice(0, 4).join(' ') || 'clear');
    }

    // solid query (used by the indirect light)
    {
      const solid = makeSolid(gr), [, , fc, rw, , fw] = gr.columns;
      report('column', 'solid: inside each column at mid height, free outside it, and a square corner counts as inside', solid(1.8, 2.7, 13.25) && !solid(1.8 + 0.7, 2.7, 13.25) && solid(4.0 + 0.5, 2.7, 13.25 + 0.45) && solid(6.2, 2.7, 13.25) && solid(9.8, 1.5, 13.25), '');
      report('column', 'solid: the funnel is narrow low and wide high (0.7 m from the axis: free 0.1 m up, solid 3.2 m up)', !solid(6.2 + 0.7, fc.baseY + 0.1, 13.25) && solid(6.2 + 0.7, fc.baseY + 3.2, 13.25), '');
      report('column', 'solid: above the top of a wet column and below the ceiling is free', !solid(9.8, rw.baseY + rw.height + 0.1, 13.25) && !solid(14.2, fw.baseY + fw.height + 0.1, 13.25), `top ${(rw.baseY + rw.height).toFixed(2)}`);
    }

    // mesh: the columns add triangles after the grid's, and nothing else changes
    {
      const mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 };
      const j0 = gal(); j0.objects = j0.objects.filter((o) => o.type !== 'column' && o.type !== 'railing' && o.type !== 'ladder' && o.type !== 'spiralStair' && o.type !== 'prop'); // the railings are appended after the columns
      const a = buildSurfaces(parseRoom(JSON.stringify(j0)), mat), b = buildSurfaces(gr, mat);
      const nv = b.pos.length / 3, n0 = a.pos.length / 3;
      const same = a.pos.every((v, i) => v === b.pos[i]) && a.idx.every((v, i) => v === b.idx[i]);
      report('column', 'mesh: the grid part is unchanged and the columns add vertices and triangles', same && nv > n0 && b.idx.length > a.idx.length, `${n0} -> ${nv} vertices, ${a.idx.length / 3} -> ${b.idx.length / 3} triangles`);
      const okLen = b.pos.length === b.nor.length && b.pos.length === b.col.length && b.uv.length === (2 * b.pos.length) / 3 && b.idx.every((v) => v >= 0 && v < nv) && [b.pos, b.nor, b.uv, b.col].every((arr) => arr.every(Number.isFinite));
      report('column', 'mesh: attribute lengths agree, indices are valid, every number is finite', okLen, '');
      let flat = 0, inward = 0, badN = 0;
      for (let t = a.idx.length; t < b.idx.length; t += 3) {
        const [i, j, k] = [b.idx[t], b.idx[t + 1], b.idx[t + 2]], P = (q) => b.pos.slice(3 * q, 3 * q + 3);
        const [p, q, r] = [P(i), P(j), P(k)], e1 = q.map((v, m) => v - p[m]), e2 = r.map((v, m) => v - p[m]);
        const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        if (Math.hypot(...cr) < 1e-9) { flat++; continue; }
        const n = [0, 1, 2].map((m) => b.nor[3 * i + m] + b.nor[3 * j + m] + b.nor[3 * k + m]);
        if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] <= 0) inward++;
      }
      for (let v = n0; v < nv; v++) if (!near(Math.hypot(b.nor[3 * v], b.nor[3 * v + 1], b.nor[3 * v + 2]), 1, 1e-6)) badN++;
      report('column', 'mesh: no column triangle is flat or wound against its normal, every column normal has length 1', !flat && !inward && !badN, `flat ${flat} inward ${inward} bad normals ${badN}`);
      const wet = gr.columns[5], [wx, wz] = wet.center, ring = (y) => { const d = []; for (let v = n0; v < nv; v++) if (near(b.pos[3 * v + 1], y, 1e-6) && Math.hypot(b.pos[3 * v] - wx, b.pos[3 * v + 2] - wz) < 1.2) d.push(Math.hypot(b.pos[3 * v] - wx, b.pos[3 * v + 2] - wz)); return d; };
      const lo = ring(wet.baseY), hi = ring(wet.baseY + wet.height);
      report('column', 'mesh: the wet funnel is 0.45 m wide at the foot and 0.95 m at the top', lo.length && hi.length && near(Math.max(...lo), 0.45, 1e-6) && near(Math.max(...hi), 0.95, 1e-6), `foot ${Math.max(...lo).toFixed(3)} top ${Math.max(...hi).toFixed(3)}`);
      let capsWet = 0, capsDry = 0;
      for (let v = n0; v < nv; v++) if (b.nor[3 * v + 1] === 1) { if (near(b.pos[3 * v + 1], 3.9, 1e-6)) capsWet++; if (near(b.pos[3 * v + 1], 4.5, 1e-6)) capsDry++; }
      report('column', 'mesh: a wet column has an upward top at 3.9 m; a dry column that meets the ceiling has none', capsWet > 0 && capsDry === 0, `wet cap vertices ${capsWet}, dry ${capsDry}`);
    }
  }],

  ['walls', async (report) => {
    // item 16: wall paths (slanted, curved and ring walls, rounded wall ends)
    const { preparePath, pathContact, footprintContains, segmentArc } = await import('../js/wall-path.js');
    const N = 20, mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 0.5 };
    const mk = (objs, tweak) => {
      const plan = [], floor = [];
      for (let z = 0; z < N; z++) { plan.push(z === 0 || z === N - 1 ? '#'.repeat(N) : '#' + '.'.repeat(N - 2) + '#'); floor.push('0'.repeat(N)); }
      const j = { id: 'path-test', format: 2, unit: 0.5, ceiling: 4, waterLevel: 0, grids: { plan, floor }, objects: [{ type: 'sun', dir: [0.5, -1, 0.3] }, { type: 'camera', name: 'main', pos: [0.8, 1.6, 0.8], look: [5, 1.6, 5] }, ...objs] };
      if (tweak) tweak(j);
      return j;
    };
    const load = (objs, tweak) => { try { return { room: parseRoom(JSON.stringify(mk(objs, tweak))) }; } catch (e) { return { msg: e.message }; } };
    const SL = { type: 'wallPath', points: [[2, 2], [7, 6]], thickness: 0.3, height: 2.5 }; // slanted, flat ends
    const ARC = { type: 'wallPath', points: [[2, 8], [6, 8]], bulge: [Math.tan(Math.PI / 8)], thickness: 0.3, caps: 'round' }; // a quarter arc turning left, so it bulges toward +z
    const RING = { type: 'wallPath', points: [[4, 5], [6, 5], [4, 5]], bulge: [1, 1], thickness: 0.25 }; // a ring of radius 1 round (5, 5)
    const bad = (name, objs, needle, tweak) => { const { msg } = load(objs, tweak); report('wallPath', `${name} is rejected, naming ${needle}`, !!msg && msg.includes('room "path-test"') && msg.includes('(wallPath)') && msg.includes(needle), msg || 'LOADED'); };

    const a = segmentArc([0, 0], [2, 0], 1);
    report('wallPath', 'maths: bulge 1 from (0,0) to (2,0) is a half circle of radius 1 round (1,0) whose middle is at z +1 (a path turning left all along bulges to the right of its chord; left of +x is -z seen from above)', near(a.r, 1, 1e-12) && near(a.c[0], 1, 1e-12) && near(a.c[1], 0, 1e-12) && near(Math.abs(a.sweep), Math.PI, 1e-12) && near(1 + Math.cos(a.a0 + a.sweep / 2), 1, 1e-12) && near(Math.sin(a.a0 + a.sweep / 2), 1, 1e-12), JSON.stringify(a));
    const { room, msg } = load([SL, ARC]);
    report('wallPath', 'a room with a slanted wall and a round-ended arc loads; the slanted wall has flat caps, height 2.5 from floor 0, the arc reaches the ceiling', !!room && room.wallPaths.length === 2 && room.wallPaths[0].caps === 'flat' && room.wallPaths[0].topY === 2.5 && room.wallPaths[1].topY === 4 && !room.wallPaths[0].closed, msg || 'loads');
    const rr = load([RING]).room;
    report('wallPath', 'a path whose last point is its first is a closed ring', !!rr && rr.wallPaths[0].closed, rr ? '' : 'did not load');
    bad('a point outside the plan', [{ ...SL, points: [[2, 2], [12, 6]] }], 'outside the plan');
    bad('a wall that reaches past the plan edge', [{ ...SL, points: [[0.1, 2], [3, 2]], caps: 'round' }], 'reaches outside the plan');
    bad('a bulge list of the wrong length', [{ ...SL, bulge: [0, 0] }], 'one number per segment');
    bad('a bulge over 1', [{ ...SL, bulge: [1.5] }], 'from -1 to 1');
    bad('caps on a closed ring', [{ ...RING, caps: 'round' }], 'has no ends');
    bad('an arc tighter than half the thickness', [{ ...SL, points: [[3, 3], [3.2, 3]], bulge: [1], thickness: 0.3 }], 'too tight');
    bad('a joint turning by more than 150 degrees', [{ ...SL, points: [[2, 2], [6, 2], [2, 2.1]] }], 'turns by');
    bad('a wall on a plan wall cell', [{ ...SL, points: [[2, 2], [7, 6]] }], 'not floor', (j) => { j.grids.plan[4] = j.grids.plan[4].slice(0, 5) + '#' + j.grids.plan[4].slice(6); });
    bad('a wall on floor of two heights', [SL], 'two heights', (j) => { j.grids.floor = j.grids.floor.map((r, z) => (z < 8 ? '1'.repeat(N) : r)); });
    bad('a wall over a camera', [SL], 'camera "main" is inside the wall', (j) => { j.objects[1].pos = [4.5, 1.6, 4]; });
    bad('a top above the ceiling', [{ ...SL, height: 5 }], 'above the ceiling');

    // the solid and the body: the same footprint
    const solid = makeSolid(room), world = createWorld(room), P0 = room.wallPaths[0].prep, R0 = rr.wallPaths[0].prep;
    const across = (t, off) => { const d = [5 / Math.hypot(5, 4), 4 / Math.hypot(5, 4)], p = [2 + 5 * t, 2 + 4 * t]; return [p[0] + d[1] * off, p[1] - d[0] * off]; }; // a point off the slanted centre line (left = (dz, -dx))
    const s = (t, off, y) => { const [x, z] = across(t, off); return solid(x, y, z); };
    report('wallPath', 'solid: the slanted wall is solid at its centre line and 0.14 m to each side, free at 0.16 m, above its top (2.51) and past its flat end', s(0.5, 0, 1) && s(0.5, 0.14, 1) && s(0.5, -0.14, 1) && !s(0.5, 0.16, 1) && !s(0.5, -0.16, 1) && !s(0.5, 0, 2.51) && !s(1.02, 0, 1), 'probes');
    const rs = makeSolid(rr), ry = (x, z) => rs(x, 1, z);
    report('wallPath', 'solid: the ring is solid at radius 1 and 1 +- 0.1 all round (its faces are chords 0.25 m long: 0.008 m of sag), free in its middle and at radius 1.14 and 0.86', [0, 1, 2, 3, 4, 5].every((k) => { const t = (k * Math.PI) / 3 + 0.1, c = Math.cos(t), si = Math.sin(t); return ry(5 + c, 5 + si) && ry(5 + 1.1 * c, 5 + 1.1 * si) && ry(5 + 0.9 * c, 5 + 0.9 * si) && !ry(5 + 1.14 * c, 5 + 1.14 * si) && !ry(5 + 0.86 * c, 5 + 0.86 * si); }) && !ry(5, 5), 'probes');

    // walking: a body pushed toward a wall never crosses it, and slides along it
    const walk = (wd, from, dir, steps, stepLen = 0.08, r = 0.3) => { let [x, z] = from; for (let k = 0; k < steps; k++) { const q = wd.resolve(x + dir[0] * stepLen, z + dir[1] * stepLen, 0, r, 0.35, 1.6); x = q.x; z = q.z; } return [x, z]; };
    const side = (p) => { const d = [5, 4]; return Math.sign((p[0] - 2) * d[1] - (p[1] - 2) * d[0]); };
    const n = [4 / Math.hypot(5, 4), -5 / Math.hypot(5, 4)]; // left of the slanted wall; a body on its right side walks along n to reach it
    const startR = across(0.5, -1), endR = walk(world, startR, n, 60);
    report('wallPath', 'collision: walking straight at the slanted wall 60 steps of 0.08 m stops the body on its own side, about radius + 0.15 m from the centre line', side(endR) === side(startR) && near(Math.abs((endR[0] - 2) * n[0] + (endR[1] - 2) * n[1]), 0.45, 0.02), JSON.stringify(endR));
    const along = walk(world, across(0.3, -0.45), [5 / Math.hypot(5, 4) + n[0] * 0.5, 4 / Math.hypot(5, 4) + n[1] * 0.5], 20);
    report('wallPath', 'collision: pressing into the slanted wall while walking along it slides along it (moves over 0.8 m, stays on its side)', side(along) === side(startR) && Math.hypot(along[0] - across(0.3, -0.45)[0], along[1] - across(0.3, -0.45)[1]) > 0.8, JSON.stringify(along));
    const rw = createWorld(rr), inside = walk(rw, [5, 5], [1, 0.3], 80), outside = walk(rw, [8, 5.2], [-1, 0], 80);
    report('wallPath', 'collision: a body inside the ring stays inside (radius under 1 - 0.125 - 0.3), one outside stays outside', Math.hypot(inside[0] - 5, inside[1] - 5) <= 0.575 + 1e-6 && Math.hypot(outside[0] - 5, outside[1] - 5) >= 1.425 - 1e-6, JSON.stringify([inside, outside]));
    const ar = room.wallPaths[1], ac = segmentArc([2, 8], [6, 8], ar.bulge[0]), aMid = ac.a0 + ac.sweep / 2, inward = [ac.c[0] + (ac.r - 1) * Math.cos(aMid), ac.c[1] + (ac.r - 1) * Math.sin(aMid)];
    const toArc = walk(world, inward, [Math.cos(aMid), Math.sin(aMid)], 60);
    report('wallPath', 'collision: walking out from the arc centre stops at radius r - 0.15 - 0.3 (the inner face)', near(Math.hypot(toArc[0] - ac.c[0], toArc[1] - ac.c[1]), ac.r - 0.45, 0.02), `${Math.hypot(toArc[0] - ac.c[0], toArc[1] - ac.c[1])} vs ${ac.r - 0.45}`);
    const capC = [6, 8], pastCap = walk(world, [6.6, 7.0], [0, 1], 40);
    report('wallPath', 'collision: a body walking past the round end is pushed round it, never nearer than radius + 0.15 m to the end point', Math.hypot(pastCap[0] - capC[0], pastCap[1] - capC[1]) >= 0.45 - 0.01 && pastCap[1] > 8.5, JSON.stringify(pastCap));
    report('wallPath', 'collision: the top of a low wall: a body standing above it (feet 2.6) is not stopped; the free-standing query with a body height ignores it', world.blocked(across(0.5, 0)[0], across(0.5, 0)[1], 2.6, 0.3, 0.35, 1.6) === false && world.blocked(across(0.5, 0)[0], across(0.5, 0)[1], 0, 0.3, 0.35, 1.6) === true, 'probes');
    report('wallPath', 'pathContact: a circle exactly touching the footprint edge from outside is no contact', pathContact(P0, ...across(0.5, -0.45), 0.3) === null || pathContact(P0, ...across(0.5, -0.45), 0.3).push < 1e-9, 'probe');

    // the mesh
    const m = buildSurfaces(room, mat), mr = buildSurfaces(rr, mat), bad3 = (q) => q.pos.some((v) => !Number.isFinite(v)) || q.nor.some((v) => !Number.isFinite(v));
    report('wallPath', 'mesh: every vertex and normal is finite', !bad3(m) && !bad3(mr), 'mesh');
    const ringVerts = []; for (let k = 0; k < mr.pos.length / 3; k++) if (mr.cls[k] === FACE.wall && Math.hypot(mr.pos[3 * k] - 5, mr.pos[3 * k + 2] - 5) < 1.5) ringVerts.push(Math.hypot(mr.pos[3 * k] - 5, mr.pos[3 * k + 2] - 5));
    report('wallPath', 'mesh: the ring sides lie on radius 1 +- 0.125 (within 0.002 m: the mitre of 0.25 m samples) and both faces are there', ringVerts.length > 0 && ringVerts.every((r) => near(r, 1.125, 0.002) || near(r, 0.875, 0.002)) && ringVerts.some((r) => r > 1) && ringVerts.some((r) => r < 1), `${ringVerts.length} vertices, ${Math.min(...ringVerts)}..${Math.max(...ringVerts)}`);
    const tops = []; for (let k = 0; k < m.pos.length / 3; k++) if (near(m.pos[3 * k + 1], 2.5, 1e-9) && m.nor[3 * k + 1] > 0.99) tops.push(k);
    report('wallPath', 'mesh: the 2.5 m slanted wall has an up-facing top at 2.5; the arc that reaches the ceiling has none', tops.length > 0 && tops.every((k) => m.cls[k] === FACE.floor) && ![...Array(m.pos.length / 3).keys()].some((k) => m.nor[3 * k + 1] > 0.99 && m.pos[3 * k + 1] > 2.6), `${tops.length} top vertices`);
    let outward = true; for (let k = 0; k < mr.pos.length / 3; k++) { if (mr.cls[k] !== FACE.wall) continue; const x = mr.pos[3 * k] - 5, z = mr.pos[3 * k + 2] - 5, r = Math.hypot(x, z); if (r > 1.5) continue; const d = (x * mr.nor[3 * k] + z * mr.nor[3 * k + 2]) / r; if (r > 1 ? d < 0.95 : d > -0.95) outward = false; }
    report('wallPath', 'mesh: ring normals point away from the wall (outward on the outer face, inward on the inner face)', outward, 'normals');

    // review findings (ChatGPT c2c_i16): bad shapes are refused, odd numbers end quickly, a small ring has a real face, a centre on the edge collides
    bad('a path that crosses itself (two 135 degree turns)', [{ type: 'wallPath', points: [[2, 2], [6, 6], [2, 6], [6, 2]], thickness: 0.3, height: 2 }], 'crosses or touches itself');
    bad('a right angle too tight for a 1.5 m wall (the inner face folds back)', [{ type: 'wallPath', points: [[2, 2], [4, 2], [4, 4]], thickness: 1.5 }], 'folds back');
    { const t0 = Date.now(), r1 = load([{ type: 'wallPath', points: [[2, 2], [6, 2]], bulge: [1e-320], thickness: 0.3 }]), r2 = load([{ type: 'wallPath', points: [[2, 2], [6, 2]], thickness: 1e12, caps: 'round' }]), r3 = load([{ type: 'wallPath', points: [[2, 2], [6, 2]], bulge: [1e-9], thickness: 0.3 }]);
      report('wallPath', 'a bulge of 1e-320 or 1e-9 loads as a straight wall and a thickness of 1e12 m is refused, all within 2 s', !!r1.room && !r1.room.wallPaths[0].prep.o.line.some((q) => !Number.isFinite(q.p[0])) && r1.room.wallPaths[0].prep.o.line.length === 9 && !!r3.room && !!r2.msg && r2.msg.includes('does not fit in the plan') && Date.now() - t0 < 2000, `${Date.now() - t0} ms; ${r1.msg ?? ''} ${r2.msg ?? 'LOADED'}`); }
    bad('a path too long to sample', [{ type: 'wallPath', points: Array.from({ length: 200 }, (_, k) => [2 + (k % 2) * 5, 2 + k * 0.03]), bulge: Array(199).fill(1), thickness: 0.01 }], 'samples (at most 4096)');
    { const sr = load([{ type: 'wallPath', points: [[4, 5], [4.125, 5], [4, 5]], bulge: [1, 1], thickness: 0.025, height: 2 }]), sn = load([{ type: 'wallPath', points: [[4, 5], [4.125, 5], [4, 5]], bulge: [-1, -1], thickness: 0.025, height: 2 }]);
      const ok2 = (r, sgn) => { if (!r.room) return false; const pp = r.room.wallPaths[0].prep, sol = makeSolid(r.room), c = [4.0625, 5], mid = pp.o.line.length; const ms = buildSurfaces(r.room, mat); return mid >= 16 && pp.loops.every((l) => l.length >= 16) && sol(c[0], 1, c[1] + sgn * 0.0625) && !sol(c[0], 1, c[1]) && !ms.nor.some((v) => !Number.isFinite(v)); };
      report('wallPath', 'a ring of radius 0.0625 has 16 samples per face, is solid on its wall and free in its middle, the same turned the other way too', ok2(sr, 1) && ok2(sn, -1), `${sr.msg ?? ''} ${sn.msg ?? ''}`); }
    { const st = preparePath({ points: [[2, 2], [6, 2]], bulge: [0], thickness: 0.5, caps: 'flat', closed: false }), c = pathContact(st, 4, 1.75, 0.3), c2 = pathContact(st, 4, 2.25, 0.3), c3 = pathContact(R0, 5, 5 + 0.875, 0.3), c4 = pathContact(st, 2, 1.75, 0.3);
      report('wallPath', 'a centre exactly on a face is pushed out by the radius along that face normal: both sides of a straight wall, the inner face of a ring (toward its middle), a flat end corner', !!c && near(c.nz, -1, 1e-9) && near(c.push, 0.3, 1e-9) && !!c2 && near(c2.nz, 1, 1e-9) && !!c3 && c3.nz < -0.99 && !!c4 && c4.push === 0.3, JSON.stringify([c, c2, c3, c4]));
      const wsl = createWorld(load([{ type: 'wallPath', points: [[2, 2], [6, 2]], thickness: 0.5, height: 2 }]).room);
      const q = wsl.resolve(4, 1.75, 0, 0.3, 0.35, 1.6);
      report('wallPath', 'blocked and resolve agree for a centre on the face: blocked, and resolve moves it to 0.3 m off the face', wsl.blocked(4, 1.75, 0, 0.3, 0.35, 1.6) === true && near(q.z, 1.45, 1e-6) && wsl.blocked(q.x, q.z, 0, 0.3, 0.35, 1.6) === false, JSON.stringify(q)); }

    for (const pts of [[[2, 4], [4, 4], [4, 2]], [[4, 2], [4, 4], [2, 4]]]) { // review R4.1: a centre on an inner corner goes into the free corner, either walking order
      const wc = createWorld(load([{ type: 'wallPath', points: pts, thickness: 0.5, height: 2 }]).room), q = wc.resolve(3.75, 3.75, 0, 0.3, 0.35, 1.6);
      report('wallPath', `a centre on the inner corner of an L (points ${JSON.stringify(pts)}) ends in the free corner, 0.3 m from both faces, and is free there`, q.x <= 3.45 + 1e-6 && q.z <= 3.45 + 1e-6 && q.x > 3.3 && q.z > 3.3 && wc.blocked(q.x, q.z, 0, 0.3, 0.35, 1.6) === false, JSON.stringify(q));
    }

    // the evidence room and the join
    const demo = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'wall-paths.room.json'), 'utf8'));
    report('wallPath', 'the evidence room wall-paths loads with 8 wall paths, a dry and a wet copy of each (floor 0.6 and 0)', demo.wallPaths.length === 8 && demo.wallPaths.slice(0, 4).every((p) => p.baseY === 0.6) && demo.wallPaths.slice(4).every((p) => p.baseY === 0), 'room');
  }],

  ['hall', (report) => {
    const feels = presets();
    // walking in the joined demo's hall pool (0.6 m deep, a 0.3 m step along its west and east sides), and running
    const hall = createWorld(parseRoom(fs.readFileSync(path.join(here, 'rooms', 'join-hall.room.json'), 'utf8')));
    const go = (feel, x, z, yaw, secs, intent) => { let s = initialState(hall, x, z, hall.groundHeight(x, z) + 1.6, yaw, 0); for (let i = 0; i < Math.round(secs / FIXED_DT); i++) s = step(s, intent, feel, hall, FIXED_DT); return s; };
    for (const [name, feel] of feels) {
      if (feel.stepHeight >= 0.3) { // the steps rise 0.3 m, the same as the pool room's stairs; the heavy preset (0.25 m) climbs neither
        const out = [Math.PI / 2, -Math.PI / 2].map((yaw) => go(feel, 3.5, 5.5, yaw, 3, FWD).y);
        report(name, 'a body in the hall pool walks out over the west and the east step', out.every((y) => near(y, 0.6, 1e-6)), out.map((y) => y.toFixed(2)).join(' '));
      }
      const run = go(feel, 1.5, 1.5, -Math.PI / 2, 1, { ...FWD, run: true });
      report(name, 'Shift runs at 1.8 times the walk speed', near(Math.hypot(run.vx, run.vz), 1.8 * feel.walkSpeed, 1e-6), Math.hypot(run.vx, run.vz).toFixed(2));
    }
  }],

  ['blur', async (report) => {
    // a key held when the page loses focus is let go (its keyup goes elsewhere)
    const { createIntent } = await import('../js/move/intent.js');
    const bus = new EventTarget(), keep = [globalThis.addEventListener, globalThis.removeEventListener];
    globalThis.addEventListener = bus.addEventListener.bind(bus); globalThis.removeEventListener = bus.removeEventListener.bind(bus);
    const intent = createIntent({ addEventListener() {}, removeEventListener() {} });
    intent.enable();
    bus.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyW' }));
    const held = intent.read().moveZ;
    bus.dispatchEvent(new Event('blur'));
    report('walk', 'a held key is let go when the page loses focus', held === 1 && intent.read().moveZ === 0, `held ${held}`);
    intent.disable(); [globalThis.addEventListener, globalThis.removeEventListener] = keep;
  }],
];
