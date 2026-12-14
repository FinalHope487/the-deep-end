// The endless world in the viewer (?world=<seed>), rendered: walks the main line through window swaps with both light methods.
//   node workbench/world-check.mjs [--seed=1] [--reach=1] [--swaps=6] [--quality=full|low] [--shots] [--pingpong=20]
// Per swap: the body stays at the same world position, stands on floor, the built rooms are gen.window(current, reach), and the GPU
// memory stays flat. Also: switching the light method while a swap is pending; a swap whose build fails leaves the old window as it was;
// Progress lines start with '..'. Write the output to a file and read it during the run; do not pipe it through grep (that holds it back).
// --pingpong=N swaps N times between two rooms and checks the GPU memory does not grow. --shots writes workbench/out/world-m1.png and world-m2.png.
// Not part of feel-check: it needs a browser with a GPU or WebGL.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';

const { values: opt } = parseArgs({ options: { seed: { type: 'string', default: '1' }, reach: { type: 'string', default: '' }, swaps: { type: 'string', default: '6' }, quality: { type: 'string', default: '' }, shots: { type: 'boolean' }, pingpong: { type: 'string', default: '0' } } });
const here = path.dirname(fileURLToPath(import.meta.url));
const server = spawn(process.execPath, [path.join(here, 'shots.mjs'), 'world', '--serve']);
const base = await new Promise((ok, fail) => {
  const late = setTimeout(() => { server.kill(); fail(new Error('the server printed no address within 60 s')); }, 60000);
  server.stdout.on('data', (d) => { const m = String(d).match(/http:\/\/127\.0\.0\.1:\d+/); if (m) { clearTimeout(late); ok(m[0]); } });
  server.on('error', fail);
  server.on('exit', (code) => fail(new Error(`server exited with ${code}`)));
});

let fails = 0, total = 0;
// progress: one line per test and per swap, with the seconds since the start, so a long run can be followed in its log as it goes
const started = Date.now();
const progress = (msg) => console.log(`.. ${Math.round((Date.now() - started) / 1000)} s  ${msg}`);
const report = (name, ok, detail) => { total++; if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); };
const browser = await chromium.launch({ headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-webgl'] });

async function open(query) {
  const page = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if ((m.type() === 'error' && !t.includes('404')) || /WebGL|GL_INVALID|GL ERROR/i.test(t)) errors.push(t); });
  await page.goto(`${base}/index.html?${query}`);
  await page.waitForFunction(() => window.__wb && (window.__wb.ready || window.__wb.error), null, { timeout: 180000 });
  const err = await page.evaluate(() => window.__wb.error);
  if (err) throw new Error(`viewer error (${query}): ${err}`);
  return { page, errors };
}

// in the page: the next main room after the current one, and its main camera in the window (local metres)
const nextMain = () => {
  const w = window.__wb.world, g = w.gen, me = g.placed[w.current];
  const l = Object.values(me.links).find((x) => x && g.placed[x.to].main && g.placed[x.to].hop > me.hop);
  if (!l) return null;
  const cam = window.__wb.room.cameras[`n${l.to}-main`];
  return { to: l.to, pos: cam ? [cam.pos[0], cam.pos[2]] : null };
};
// in the page: a room of the window and its main camera (local metres)
const roomCam = (to) => { const cam = window.__wb.room.cameras[`n${to}-main`]; return { to, pos: cam ? [cam.pos[0], cam.pos[2]] : null }; };
// in the page: stand in room `to` (at its camera) and wait until the swap that follows is built
const swapInto = async ({ to, pos }) => {
  const wb = window.__wb, w = wb.world, s0 = w.swaps;
  wb.walker.place(pos[0], pos[1]);
  const at = () => [wb.walker.state.x + w.origin[0] * wb.room.unit, wb.walker.state.z + w.origin[1] * wb.room.unit];
  const before = at();
  w.tick();
  const t0 = performance.now();
  while (w.swaps === s0 || w.pending) { if (wb.error) throw new Error(wb.error); if (performance.now() - t0 > 120000) throw new Error('no swap within 120 s'); await new Promise((ok) => setTimeout(ok, 50)); }
  const after = at(), s = wb.walker.state;
  const want = w.gen.window(w.current, w.reach).members;
  return { to, current: w.current, before, after, ground: wb.walker.world.groundHeight(s.x, s.z), members: w.members, want, last: w.lastSwap, mem: wb.memory(), light: window.__lightStats ?? null };
};

async function walk(method, reach, swaps, { shot } = {}) {
  const q = `world=${opt.seed}&method=${method}${reach !== null ? `&reach=${reach}` : ''}${opt.quality ? `&quality=${opt.quality}` : ''}`;
  const { page, errors } = await open(q);
  const r0 = await page.evaluate(() => ({ reach: window.__wb.world.reach, members: window.__wb.world.members, mem: window.__wb.memory(), light: window.__lightStats ?? null }));
  console.log(`-- ${q}: start window ${r0.members.join(',')}${r0.light ? `, light texture ${r0.light.width ?? ''}x${r0.light.height ?? ''}` : ''}`);
  const rows = [], mems = [];
  for (let k = 0; k < swaps; k++) {
    const nx = await page.evaluate(nextMain);
    if (!nx?.pos) { report(`${method} reach ${r0.reach}: swap ${k + 1}: the next main room is in the window`, false, JSON.stringify(nx)); break; }
    const r = await page.evaluate(swapInto, nx);
    progress(`${method} walk: swap ${k + 1}/${swaps} done`);
    const moved = Math.hypot(r.after[0] - r.before[0], r.after[1] - r.before[1]);
    const frame = await page.evaluate(() => window.__wb.measure(60, 10));
    rows.push({ k: k + 1, room: r.current, n: r.members.length, prep: r.last.prepMs, bake: r.last.bakeMs, swap: r.last.swapMs, frame: frame.mean, p99: frame.p99, light: r.light });
    mems.push(r.mem);
    report(`${method} reach ${r0.reach}: swap ${k + 1} into room ${r.to}: same world position, on floor, members = gen.window`,
      r.current === r.to && moved < 0.01 && Number.isFinite(r.ground) && JSON.stringify(r.members) === JSON.stringify(r.want),
      `moved ${(moved * 100).toFixed(2)} cm, ground ${r.ground}, members ${r.members.join(',')}`);
  }
  if (mems.length >= 2) {
    const a = mems[0], b = mems[mems.length - 1];
    report(`${method} reach ${r0.reach}: GPU memory after ${mems.length} swaps stays near the count after 1`, b.geometries <= a.geometries + 10 && b.textures <= a.textures + 4, `after 1: ${a.geometries} geometries, ${a.textures} textures, ${a.programs} programs; after ${mems.length}: ${b.geometries}, ${b.textures}, ${b.programs}`);
  }
  if (shot) {
    const url = await page.evaluate(() => { // the view of the current room's own camera
      const wb = window.__wb, cam = wb.room.cameras[`n${wb.world.current}-main`];
      if (cam) wb.walker.lookFrom(cam.pos, cam.look);
      return wb.still(4.0);
    });
    const file = path.join(here, 'out', `world-${method}.png`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
    console.log(`wrote ${file}`);
  }
  report(`${method} reach ${r0.reach}: no console or WebGL errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  for (const r of rows) console.log(`   swap ${r.k}: room ${r.room}, ${r.n} rooms, prep ${r.prep.toFixed(0)} ms, worker ${JSON.stringify(r.bake)}, swap ${r.swap.toFixed(0)} ms, frame ${r.frame.toFixed(2)} / p99 ${r.p99.toFixed(2)} ms${r.light ? `, light texture ${JSON.stringify(r.light).slice(0, 80)}` : ''}`);
  await page.close();
  return rows;
}

// the light method switched m1 -> m2 -> m1 (and m2 -> m1) while a swap is pending: the swap bakes again for the method of the moment
async function switchWhilePending(reach) {
  const { page, errors } = await open(`world=${opt.seed}&method=m1${reach !== null ? `&reach=${reach}` : ''}`);
  const out = [];
  for (const seq of [['m2', 'm1'], ['m2']]) {
    const nx = await page.evaluate(nextMain);
    const r = await page.evaluate(async ({ nx, seq }) => {
      const wb = window.__wb, w = wb.world, s0 = w.swaps;
      wb.walker.place(nx.pos[0], nx.pos[1]); w.tick();
      const pendingAtSwitch = w.pending;
      for (const m of seq) wb.setMethod(m);
      const t0 = performance.now();
      while (w.swaps === s0 || w.pending) { if (wb.error) throw new Error(wb.error); if (performance.now() - t0 > 180000) throw new Error('no swap within 180 s'); await new Promise((ok) => setTimeout(ok, 50)); }
      return { pendingAtSwitch, method: wb.method, lightmap: !!window.__lightStats, lampStats: !!wb.lampStats, current: w.current, to: nx.to };
    }, { nx, seq });
    out.push(r);
    const m = seq[seq.length - 1];
    report(`switch ${['m1', ...seq].join(' -> ')} while a swap is pending: the new window is built with ${m} only`, r.pendingAtSwitch && r.method === m && r.lightmap === (m === 'm2') && r.lampStats === (m === 'm1') && r.current === r.to, JSON.stringify(r));
  }
  report('switch while pending: no console or WebGL errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await page.close();
}

// in the page: wait until cond() holds, or throw after `s` seconds (a broken swap must end the check, not hang it)
const until = async (cond, s, what) => { const t0 = performance.now(); while (!cond()) { if (window.__wb.error) throw new Error(window.__wb.error); if (performance.now() - t0 > s * 1000) throw new Error(`${what}: not within ${s} s`); await new Promise((ok) => setTimeout(ok, 50)); } };

// a swap whose build fails (before it starts, or halfway, once the new mesh and textures exist): the old window, the body and the picture
// stay as they were, the GPU memory goes back to its count, and the page tries again by itself with the body standing still
async function failedSwap(reach, mode, times) {
  const { page, errors } = await open(`world=${opt.seed}&method=m1${reach !== null ? `&reach=${reach}` : ''}`);
  const nx = await page.evaluate(nextMain);
  const r = await page.evaluate(async ({ nx, mode, times, until }) => {
    until = eval(until);
    const wb = window.__wb, w = wb.world, at = () => [wb.walker.state.x + w.origin[0] * wb.room.unit, wb.walker.state.z + w.origin[1] * wb.room.unit];
    const before = { members: w.members, origin: w.origin, swaps: w.swaps, room: wb.room, mem: wb.memory() };
    wb.walker.place(nx.pos[0], nx.pos[1]);
    const pos = at(), afters = [];
    for (let k = 0; k < times; k++) {
      w.failNextBuild = mode;
      if (k === 0) w.tick(); // later tries come from the page's own tick, after its wait
      await until(() => w.failures === k + 1 && !w.pending, 120, `failure ${k + 1}`);
      afters.push({ members: w.members, origin: w.origin, swaps: w.swaps, room: wb.room, pos: at(), ground: wb.walker.world.groundHeight(wb.walker.state.x, wb.walker.state.z), mem: wb.memory() });
    }
    wb.still(4.0);
    await until(() => w.swaps === before.swaps + 1 && !w.pending, 120, 'the try after the failures');
    const same = (a) => JSON.stringify([before.members, before.origin, before.swaps]) === JSON.stringify([a.members, a.origin, a.swaps]) && before.room === a.room;
    const memSame = (a) => a.mem.geometries === before.mem.geometries && a.mem.textures === before.mem.textures;
    return { kept: afters.every(same), memKept: afters.every(memSame), mem: [before.mem, ...afters.map((a) => a.mem)].map((m) => `${m.geometries}g/${m.textures}t`).join(' '),
      moved: Math.max(...afters.map((a) => Math.hypot(a.pos[0] - pos[0], a.pos[1] - pos[1]))), ground: afters.every((a) => Number.isFinite(a.ground)), error: w.lastError, retried: w.current === nx.to && w.swaps === before.swaps + 1 };
  }, { nx, mode, times, until: until.toString() });
  report(`a swap whose ${{ mid: 'build fails halfway', bake: 'bake fails', before: 'build fails before it starts' }[mode]} (${times}x): the old window, the body where it was and on floor, GPU memory as before; the page swaps by itself after`,
    r.kept && r.memKept && r.moved < 0.01 && r.ground && r.retried, JSON.stringify(r));
  const bad = errors.filter((e) => !/swap failed, the old rooms (are back|stay)/.test(e));
  report(`failed swap (${mode}): no other console or WebGL errors`, bad.length === 0, bad.slice(0, 3).join(' | '));
  await page.close();
}

// a body whose centre stands in a room of the new window but whose body overlaps a wall: the baked swap waits (the new walls would shove
// the body); once the body stands clear, it goes ahead
async function bodyInWall(reach) {
  const { page, errors } = await open(`world=${opt.seed}&method=m1${reach !== null ? `&reach=${reach}` : ''}`);
  const nx = await page.evaluate(nextMain);
  const r = await page.evaluate(async ({ nx, until }) => {
    until = eval(until);
    const wb = window.__wb, w = wb.world, made = wb.walker.world, f = wb.look.feel, s0 = w.swaps, u = wb.room.unit;
    const inTo = (x, z) => w.gen.roomAt(x + w.origin[0] * u, z + w.origin[1] * u) === nx.to;
    wb.walker.disable(); // the body stays where it is put: no step pushes it out of the wall
    // from the room's camera towards each side until the body (not the centre) touches a wall
    let spot = null;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (let t = 0; t < 40 && !spot; t += 0.02) {
        const x = nx.pos[0] + dx * t, z = nx.pos[1] + dz * t;
        if (!inTo(x, z) || !Number.isFinite(made.groundHeight(x, z))) break;
        const y = made.groundHeight(x, z), q = made.resolve(x, z, y, f.radius, f.stepHeight, f.eyeHeight);
        if (Math.hypot(q.x - x, q.z - z) > 0.01) spot = [x, z];
      }
      if (spot) break;
    }
    if (!spot) return { spot: null };
    wb.walker.place(spot[0], spot[1]);
    w.tick();
    await until(() => w.blocked, 120, 'the swap waiting for the body');
    await new Promise((ok) => setTimeout(ok, 1000));
    const held = w.swaps === s0 && w.pending;
    wb.walker.place(nx.pos[0], nx.pos[1]);
    await until(() => w.swaps === s0 + 1 && !w.pending, 30, 'the swap once the body stands clear');
    return { spot, held, swapped: w.current === nx.to };
  }, { nx, until: until.toString() });
  report('a body overlapping a wall holds the swap; standing clear lets it go ahead', !!r.spot && r.held && r.swapped, JSON.stringify(r));
  report('body in wall: no console or WebGL errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await page.close();
}

// back and forth between two rooms: after the first round the GPU memory and the shader programs stop growing
async function pingpong(method, reach, n) {
  const { page, errors } = await open(`world=${opt.seed}&method=${method}${reach !== null ? `&reach=${reach}` : ''}`);
  const a = await page.evaluate(() => window.__wb.world.current), b = (await page.evaluate(nextMain)).to, mems = [];
  for (let k = 0; k < n; k++) {
    const cam = await page.evaluate(roomCam, k % 2 ? a : b);
    mems.push((await page.evaluate(swapInto, cam)).mem);
    progress(`${method} ping-pong: swap ${k + 1}/${n} done`);
  }
  // the two rooms' windows differ, so each is compared with itself (every other swap). A count taken before a pass first draws can come out
  // low; a leak only grows: the highest count of the last swaps into a window must not pass the highest of its first swaps.
  const key = (m) => `${m.geometries}g/${m.textures}t/${m.programs}p`, top = (ms) => ['geometries', 'textures', 'programs'].map((k) => Math.max(...ms.map((m) => m[k])));
  const grows = [0, 1].some((p) => { const own = mems.filter((_, k) => k % 2 === p), q = Math.max(2, Math.floor(own.length / 3)), [a0, b0] = [top(own.slice(0, q)), top(own.slice(-q))]; return b0.some((v, k) => v > a0[k]); });
  report(`${method} ping-pong ${n} swaps between rooms ${a} and ${b}: each window's geometries, textures and programs do not grow`, !grows, mems.map(key).join(' '));
  report(`${method} ping-pong: no console or WebGL errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  await page.close();
}

try {
  const reach = opt.reach === '' ? null : Number(opt.reach), swaps = Number(opt.swaps);
  const pp = Number(opt.pingpong);
  // bakes of about 13-25 s each on the PC: failed swaps 2 + 4 + 1, body 1, ping-pong 2 x pp, walks 2 x swaps, method switches about 5
  const bakes = 13 + 2 * pp + 2 * swaps;
  progress(`start: about ${bakes} bakes, expect ${Math.round(bakes * 13 / 60)}-${Math.round(bakes * 25 / 60)} min`);
  const steps = [['failed swap (before)', () => failedSwap(reach, 'before', 1)], ['failed swap (mid) x3', () => failedSwap(reach, 'mid', 3)], ['failed swap (bake) x2', () => failedSwap(reach, 'bake', 2)], ['body in wall', () => bodyInWall(reach)],
    ...(pp > 0 ? ['m1', 'm2'].map((m) => [`${m} ping-pong x${pp}`, () => pingpong(m, reach, pp)]) : []),
    ...['m1', 'm2'].map((m) => [`${m} walk x${swaps}`, () => walk(m, reach, swaps, { shot: opt.shots })]), ['method switch while pending', () => switchWhilePending(reach)]];
  for (const [i, [name, run]] of steps.entries()) { progress(`step ${i + 1}/${steps.length}: ${name}`); await run(); }
  progress('done');
} catch (e) {
  report('the check ran to the end', false, e.message);
} finally {
  await browser.close();
  server.kill();
}
console.log(`\n${total - fails}/${total} PASS`);
process.exit(fails ? 1 : 0);
