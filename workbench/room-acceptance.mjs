// Acceptance run for plan=1. Needs `node workbench/serve.mjs` for the pictures.
//   node workbench/room-acceptance.mjs            walk checks and water statistics (no browser)
//   node workbench/room-acceptance.mjs --shots    also four pictures per room into workbench/out/shots/
// Writes workbench/out/room-acceptance.json; exits non-zero on any failure.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { World } from '../js/world.js';
import { Player } from '../js/player.js';
import { COMPOSITIONS } from '../js/pool-plan.js';
import { prepareRoom, createRoomPack, MAIN_ROOMS } from './js/v1-room-adapter.js';

const SEEDS = [28, 42, 71, 101, 202];
const BASE = { cleanTerrain: true, noScatterPillars: true, noShortWalls: true, noWallStubs: true, poolFreq: 0.6, poolShare: 0.65 };
const DIR = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] };
const failures = [];
const fail = (what) => { failures.push(what); console.log('FAIL', what); };

export function loadPack() {
  const pack = createRoomPack();
  for (const k of MAIN_ROOMS) pack.add(k, prepareRoom(readFileSync(new URL(`rooms/${k}.room.json`, import.meta.url), 'utf8')));
  return pack;
}

export function planWorld(pack, seed, { room = null, share, freq } = {}) {
  const size = (k) => ({ id: k, w: pack.rooms.get(k).w, d: pack.rooms.get(k).d });
  const w = new World(seed, {
    ...BASE, ...(share === undefined ? null : { poolShare: share }), ...(freq === undefined ? null : { poolFreq: freq }),
    plan: { rooms: MAIN_ROOMS.map(size), door: (h) => pack.rooms.get(h.id).door, room: room ? size(room) : null },
  });
  w.roomPack = pack;
  return w;
}

// walk from outside the entrance into the room and back out again with the real body
export function walkRoom(pack, seed, key) {
  const P = pack.rooms.get(key), w = planWorld(pack, seed, { room: key }), f = w.plan.forced;
  if (!f) return { error: 'no site' };
  const h = w.hallCell(f.i, f.j), [du, dv] = [...P.door][0].split(',').map(Number), mid = (P.door.size - 1) / 2, [nx, nz] = DIR[P.side];
  const x = h.ix + (P.side === 'N' || P.side === 'S' ? du + mid + 0.5 : P.side === 'W' ? -0.5 : Math.ceil(P.w) + 0.5);
  const z = h.iz + (P.side === 'W' || P.side === 'E' ? dv + mid + 0.5 : P.side === 'N' ? -0.5 : Math.ceil(P.d) + 0.5);
  const p = new Player();
  p.reset(x + nx * 1.5, z + nz * 1.5);
  p.floorH = 0;
  p.settle(w, 0);
  p.yaw = Math.atan2(nx, nz);
  const go = (s) => { for (let i = 0; i < s * 60; i++) p.update(w, 1 / 60, { x: 0, z: 1, run: false }); };
  go(3);
  const inside = -((p.x - x) * nx + (p.z - z) * nz);
  p.yaw += Math.PI;
  go(6);
  const outside = (p.x - x) * nx + (p.z - z) * nz;
  return { site: [h.x, h.z], side: P.side, floorOffset: -P.T, inside: +inside.toFixed(1), outside: +outside.toFixed(1), ok: inside > 0.8 && outside > 0.8 };
}

// every water body inside ordinary ground of the square |x|,|z| < R: how many, how big, how many are not one rectangle
export function waterStats(w, R = 80) {
  const wet = (x, z) => Number.isFinite(w.waterAt(x, z));
  const seen = new Set(), bodies = [];
  let tiles = 0;
  for (let z = -R; z < R; z++) for (let x = -R; x < R; x++) {
    if (!wet(x, z) || seen.has(`${x},${z}`) || !w.isRegion(Math.floor(x / 16), Math.floor(z / 16))) continue;
    const q = [[x, z]];
    seen.add(`${x},${z}`);
    let [x0, z0, x1, z1] = [x, z, x, z];
    for (let k = 0; k < q.length; k++) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = q[k][0] + dx, b = q[k][1] + dz;
      if (seen.has(`${a},${b}`) || Math.abs(a) >= R + 24 || Math.abs(b) >= R + 24 || !wet(a, b)) continue;
      seen.add(`${a},${b}`);
      q.push([a, b]);
      [x0, z0, x1, z1] = [Math.min(x0, a), Math.min(z0, b), Math.max(x1, a), Math.max(z1, b)];
    }
    const sealed = !!w.regions.region(w.regions.tileId(x, z)).sealed, hall = !!w.plan && !!w.hallAt(x, z);
    tiles += q.length;
    bodies.push({ at: [x0, z0], n: q.length, w: x1 - x0 + 1, d: z1 - z0 + 1, sealed, hall, crossChunk: Math.floor(x0 / 16) !== Math.floor(x1 / 16) || Math.floor(z0 / 16) !== Math.floor(z1 / 16) });
  }
  // ordinary pools only; a pool may lose up to 4 tiles of its rectangle to the entry steps
  const ordinary = bodies.filter((b) => !b.sealed && !b.hall);
  return {
    bodies: ordinary.length, tiles: ordinary.reduce((n, b) => n + b.n, 0), allWater: tiles, biggest: Math.max(0, ...ordinary.map((b) => b.n)),
    bad: ordinary.filter((b) => b.n < 44 || Math.min(b.w, b.d) < 6 || b.n < b.w * b.d - 4),
    crossChunk: ordinary.filter((b) => b.crossChunk && b.n >= 48).length,
  };
}

// the same ground must come out the same whichever chunk is asked for first
function signature(w, x0, z0, size) {
  let s = '';
  for (let z = z0; z < z0 + size; z++) for (let x = x0; x < x0 + size; x++) s += `${w.typeAt(x, z)}${Number.isFinite(w.waterAt(x, z)) ? 'w' : ''},`;
  return s;
}

async function shots(pack) {
  const { chromium } = await import('playwright');
  const dir = new URL('out/shots/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const targets = [...Object.keys(COMPOSITIONS).map((id) => ['hall', id]), ...MAIN_ROOMS.map((id) => ['room', id])];
  for (const [kind, id] of targets) {
    errors.length = 0;
    await page.goto(`http://127.0.0.1:8080/?v1render=28&plan=1&${kind}=${id}&shot=1`);
    await page.waitForFunction(() => window.__v1render, null, { timeout: 60000 });
    await page.waitForTimeout(2500);
    const at = await page.evaluate(() => {
      const v = window.__v1render, f = v.world.plan.forced, h = v.world.hallCell(f.i, f.j);
      return { x: v.player.x, z: v.player.z, yaw: v.player.yaw, h };
    });
    const nx = Math.sin(at.yaw), nz = Math.cos(at.yaw);   // outward
    const poses = {
      door: [at.x, at.z, at.yaw, 0],
      inside: [at.x - nx * 4, at.z - nz * 4, at.yaw, 0],
      back: [at.x - nx * 6, at.z - nz * 6, at.yaw + Math.PI, 0],
    };
    for (const [name, pose] of Object.entries(poses)) {
      await page.evaluate(([x, z, yaw, h]) => { const v = window.__v1render; v.teleport(x, z, yaw, h); v.stepMove({ x: 0, z: 0 }, 0.2); }, pose);
      await page.waitForTimeout(700);
      await page.screenshot({ path: new URL(`${id}-${name}.png`, dir).pathname.replace(/^\/([A-Z]:)/, '$1') });
    }
    if (errors.length) fail(`${id}: page errors: ${errors.slice(0, 2).join(' | ').slice(0, 300)}`);
    console.log('shot', id);
  }
  await browser.close();
}

async function main() {
  const pack = loadPack(), out = { rooms: {}, seeds: {} };
  for (const key of MAIN_ROOMS) {
    const r = walkRoom(pack, 28, key);
    out.rooms[key] = r;
    if (!r.ok) fail(`${key}: ${r.error ?? `walked in ${r.inside} m, out ${r.outside} m`}`);
  }
  console.log(`rooms: ${Object.values(out.rooms).filter((r) => r.ok).length}/${MAIN_ROOMS.length} walked in and out`);
  const seenComps = new Set(), seenRooms = new Set();
  let cross = 0;
  for (const seed of SEEDS) {
    const stats = waterStats(planWorld(pack, seed));
    const original = waterStats(new World(seed, BASE)), reuse = waterStats(new World(seed, { ...BASE, reuseWallSpace: true }));
    const none = waterStats(planWorld(pack, seed, { share: 0 })), full = waterStats(planWorld(pack, seed, { share: 1, freq: 1 }));
    const halls = planWorld(pack, seed).hallsIn(-432, -432, 432, 432);
    for (const h of halls) (h.kind === 'comp' ? seenComps : seenRooms).add(h.id);
    cross += stats.crossChunk;
    out.seeds[seed] = { plan: stats, original: { bodies: original.bodies, tiles: original.tiles, bad: original.bad.length }, reuse: { bodies: reuse.bodies, tiles: reuse.tiles, bad: reuse.bad.length }, share0: none.bodies, full: { bodies: full.bodies, tiles: full.tiles, bad: full.bad.length } };
    console.log(seed, `plan ${stats.bodies} pools ${stats.tiles} tiles (with halls ${stats.allWater}) bad ${stats.bad.length} | original ${original.bodies}/${original.tiles}/${original.bad.length} | reuse ${reuse.bodies}/${reuse.tiles}/${reuse.bad.length} | 0% ${none.bodies} | 100% ${full.bodies}/${full.bad.length}`);
    if (stats.bad.length) fail(`seed ${seed}: pools that are small, narrow or not a rectangle at ${stats.bad.map((b) => `${b.at}:${b.w}x${b.d}=${b.n}`).join(' ')}`);
    if (!stats.bodies) fail(`seed ${seed}: no pool`);
    if (none.bodies) fail(`seed ${seed}: share 0 still has ${none.bodies} ordinary pools`);
    if (full.bad.length) fail(`seed ${seed}: at 100% ${full.bad.length} irregular pools`);
    const a = planWorld(pack, seed), b = planWorld(pack, seed);
    signature(b, 32, 32, 48);
    if (signature(a, -48, -48, 64) !== signature(b, -48, -48, 64)) fail(`seed ${seed}: ground differs with build order`);
  }
  out.natural = { compositions: [...seenComps], rooms: MAIN_ROOMS.filter((k) => seenRooms.has(k)), crossChunkPools: cross };
  console.log('natural (no room=):', out.natural.compositions.join(), '| rooms', out.natural.rooms.length, '| cross-chunk pools', cross);
  if (seenComps.size < 4) fail('not all four compositions turn up');
  if (out.natural.rooms.length < MAIN_ROOMS.length) fail(`rooms never met naturally: ${MAIN_ROOMS.filter((k) => !seenRooms.has(k)).join()}`);
  if (!cross) fail('no pool crosses a chunk edge');
  if (process.argv.includes('--shots')) await shots(pack);
  out.failures = failures;
  mkdirSync(new URL('out/', import.meta.url), { recursive: true });
  writeFileSync(new URL('out/room-acceptance.json', import.meta.url), JSON.stringify(out, null, 1));
  console.log(failures.length ? `${failures.length} failure(s)` : 'all checks passed');
  process.exit(failures.length ? 1 : 0);
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('workbench/room-acceptance.mjs')) await main();
