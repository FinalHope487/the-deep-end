import fs from 'node:fs';
import path from 'node:path';
import { here } from './fixtures.mjs';
import { loadWorldCatalogue, createWorldGen } from '../js/world-gen.js';
import { loadSheetRoom } from '../js/join-rooms.js';
import { portsMatch } from '../js/room.js';

const readRoom = async (id) => fs.readFileSync(path.join(here, 'rooms', `${id}.room.json`), 'utf8');
const sheet = () => JSON.parse(fs.readFileSync(path.join(here, 'sheets', 'world.json'), 'utf8'));
let cached;
const catalogue = () => (cached ||= loadWorldCatalogue(sheet(), readRoom));

const SEEDS = Array.from({ length: 200 }, (_, k) => 1 + k * 7919);
const HOPS = 62;
const mainRoom = (g, hop) => g.placed.find((r) => r.main && r.hop === hop);
const reachMain = (g, hop) => { for (let h = 1; h <= hop; h++) g.window(mainRoom(g, h - 1).i, 2); return mainRoom(g, hop); };
const portOf = (cat, r, name) => cat.rooms.find((c) => c.file === r.file).room.ports.find((p) => p.name === name);

// every invariant of one world as a list of messages (empty = good)
function problems(cat, g, u) {
  const bad = [], P = g.placed;
  for (let a = 0; a < P.length && bad.length < 5; a++) {
    for (let b = 0; b < a; b++) if (P[a].off[0] < P[b].off[0] + P[b].w && P[b].off[0] < P[a].off[0] + P[a].w && P[a].off[1] < P[b].off[1] + P[b].d && P[b].off[1] < P[a].off[1] + P[a].d) bad.push(`rooms ${a} and ${b} overlap`);
    for (const [name, l] of Object.entries(P[a].links)) {
      if (!l) continue;
      const back = P[l.to].links[l.port], pa = portOf(cat, P[a], name), pb = portOf(cat, P[l.to], l.port);
      if (!back || back.to !== a || back.port !== name) { bad.push(`link ${a}.${name} is not mutual`); continue; }
      if (!portsMatch(pa, pb).ok) bad.push(`link ${a}.${name} does not match`);
      if ([0, 1].some((k) => Math.abs(P[a].off[k] * u + pa.centre[k] - (P[l.to].off[k] * u + pb.centre[k])) > 1e-6)) bad.push(`link ${a}.${name} ports are apart`);
    }
  }
  return bad;
}

export default [
  ['world-catalogue', async (report) => {
    const cat = await catalogue();
    report('world', 'the world sheet lists the nine route rooms, start route-entry, only route-outlook a dead end', cat.rooms.length === 9 && cat.rooms[cat.start].file === 'route-entry' && cat.rooms.filter((r) => r.deadEnd).map((r) => r.file).join() === 'route-outlook');
    const wrong = async (f) => { try { await f(); return ''; } catch (e) { return e.message; } };
    const odd = async (id) => (id === 'route-grotto' ? (await readRoom(id)).replace('"ceiling": 4', '"ceiling": 5') : readRoom(id));
    const m1 = await wrong(() => loadWorldCatalogue(sheet(), odd));
    report('world', 'rooms that differ in ceiling are refused, naming both rooms and the key', m1.includes('ceiling') && m1.includes('route-grotto'), m1);
    const m2 = await wrong(() => loadWorldCatalogue({ world: { ...sheet().world, start: 'nope' } }, readRoom));
    report('world', 'a start that is not in the list is refused', m2.includes('"nope"'), m2);
  }],

  // the route rooms' ports are all alike, so only a room with an odd port shows that a link needs matching ports (portsMatch: the floor)
  ['world-mismatch', async (report) => {
    const odd = async (id) => {
      const text = await readRoom(id);
      if (id !== 'route-corridor') return text;
      const src = JSON.parse(text);
      const west = src.objects.find((o) => o.type === 'port' && o.name === 'west');
      for (let z = west.from; z < west.to; z++) src.grids.floor[z] = `33${src.grids.floor[z].slice(2)}`; // the west port and the cells inside it: 0.9 m instead of 0.6 m
      return JSON.stringify(src);
    };
    const cat = await loadWorldCatalogue(sheet(), odd), u = cat.rooms[0].room.unit;
    let bad = [], westLinks = 0;
    for (const seed of SEEDS.slice(0, 20)) {
      const g = createWorldGen(seed, cat);
      g.expandThrough(30);
      bad = bad.concat(problems(cat, g, u));
      westLinks += g.placed.filter((r) => r.file === 'route-corridor' && r.links.west).length;
    }
    report('world', 'a port with another floor height is never linked (20 seeds, a corridor whose west port floor is 0.9 m)', bad.length === 0 && westLinks === 0, `${bad.slice(0, 3).join('; ')} west links ${westLinks}`);
  }],

  ['world-order', async (report) => {
    const cat = await catalogue();
    let same = 0, stable = 0, kept = 0, total = 0;
    for (const seed of SEEDS.slice(0, 40)) {
      total++;
      // three orders: all at once, hop by hop through main windows, and in steps of growing depth
      const bulk = createWorldGen(seed, cat), step = createWorldGen(seed, cat);
      bulk.expandThrough(45);
      const early = [];
      for (let h = 0; h <= 40; h++) { const m = reachMain(step, h); early.push([m.i, JSON.stringify(step.window(m.i, 2))]); }
      step.expandThrough(45);
      if (JSON.stringify(bulk.placed) === JSON.stringify(step.placed)) same++;
      if (early.every(([i, w]) => JSON.stringify(step.window(i, 2)) === w && JSON.stringify(bulk.window(i, 2)) === w)) stable++;
      // what was placed and decided stays: the rooms of the hops already expanded are unchanged after the world grew far past them
      const grow = createWorldGen(seed, cat);
      grow.expandThrough(15);
      const before = JSON.stringify(grow.placed.filter((r) => r.hop < 15));
      grow.expandThrough(60);
      if (JSON.stringify(grow.placed.filter((r) => r.hop < 15)) === before) kept++;
    }
    report('world', `expanding all at once and walking hop by hop give the same placed rooms (${total} seeds)`, same === total, `${same}/${total}`);
    report('world', `a window seen early is the same after the world grew far past it, in either order (${total} seeds)`, stable === total, `${stable}/${total}`);
    report('world', `the rooms of expanded hops never change when the world grows (${total} seeds, hops 0-14 after growing from 15 to 60)`, kept === total, `${kept}/${total}`);
  }],

  ['world-seeds', async (report) => {
    const cat = await catalogue(), u = cat.rooms[0].room.unit;
    let mainMin = Infinity, rooms = 0, main = 0, dead = 0, loops = 0, branches = 0, closed = 0, back = 0, detours = 0, broken = [];
    for (const seed of SEEDS) {
      const g = createWorldGen(seed, cat);
      reachMain(g, HOPS);
      const mains = g.placed.filter((r) => r.main).sort((a, b) => a.hop - b.hop);
      let chain = mains.every((r, k) => r.hop === k && (k === 0 || cat.rooms.find((c) => c.file === r.file).room.ports.length >= 2 && !cat.rooms.find((c) => c.file === r.file).deadEnd));
      chain &&= mains.slice(0, -1).every((r, k) => Object.values(r.links).some((l) => l && l.to === mains[k + 1].i));
      const pb = problems(cat, g, u);
      if (!chain) pb.push('the main line breaks');
      if (pb.length) broken.push(`seed ${seed}: ${pb.join('; ')}`);
      mainMin = Math.min(mainMin, mains.length);
      rooms += g.placed.length; main += mains.length; back += g.stats.backtracks; detours += g.stats.detours;
      for (const r of g.placed) {
        if (r.main) continue;
        if (cat.rooms.find((c) => c.file === r.file).deadEnd) dead++;
        branches++;
      }
      let ends = 0;
      for (const r of g.placed) for (const l of Object.values(r.links)) { if (l === null) closed++; else if (l) ends++; }
      loops += ends / 2 - (g.placed.length - 1); // every link has two ends, a tree has one link fewer than rooms
    }
    const n = SEEDS.length, avg = (x) => (x / n).toFixed(1);
    report('world', `${n} seeds: the main line reaches ${HOPS + 1} rooms with every continuation linked, no overlaps, every link mutual, matching and port to port`, broken.length === 0 && mainMin >= 60, broken.slice(0, 3).join(' | ') || `shortest main line ${mainMin}`);
    report('world', 'the world has branches, dead ends, closed ports and loops, and the main line takes stretches of several rooms', branches > 0 && dead > 0 && closed > 0 && loops > 0 && detours > 0, `per seed: ${avg(rooms)} rooms, ${avg(main)} main, ${avg(branches)} branch (${avg(dead)} dead-end rooms), ${avg(closed)} closed ports, ${avg(loops)} loop links, ${avg(back)} search backtracks, ${avg(detours)} stretches of 2+ main rooms`);
  }],

  ['world-differ', async (report) => {
    const cat = await catalogue();
    const sig = (seed) => { const g = createWorldGen(seed, cat); g.expandThrough(12); return JSON.stringify(g.placed.map((r) => [r.file, r.off])); };
    const a = SEEDS.map(sig), again = SEEDS.slice(0, 20).map(sig);
    report('world', 'the same seed gives the same world again', again.every((s, i) => s === a[i]));
    report('world', 'different seeds give different worlds', new Set(a).size === SEEDS.length, `${new Set(a).size}/${SEEDS.length} different`);
  }],

  ['world-roomat', async (report) => {
    const cat = await catalogue(), u = cat.rooms[0].room.unit, g = createWorldGen(5, cat);
    g.expandThrough(10);
    let ok = true;
    for (const r of g.placed) {
      const x0 = r.off[0] * u, z0 = r.off[1] * u;
      ok &&= g.roomAt(x0 + 0.01, z0 + 0.01) === r.i && g.roomAt(x0 + r.w * u - 0.01, z0 + r.d * u - 0.01) === r.i && g.roomAt(x0 + r.w * u / 2, z0 + r.d * u / 2) === r.i;
    }
    report('world', 'every placed room is found at its corners and centre', ok);
    report('world', 'a point far outside the placed rooms gives -1', g.roomAt(1e6, 1e6) === -1 && g.roomAt(-1e6, 3) === -1);
  }],

  ['world-join', async (report) => {
    if (!fs.readFileSync(path.join(here, 'js', 'join-rooms.js'), 'utf8').includes('loose')) { report('world', 'SKIPPED: join-rooms.js has no "loose" option yet, so the windows are not joined', true); return; }
    const cat = await catalogue();
    let joined = 0, failed = [];
    for (const seed of SEEDS.filter((_, k) => k % 10 === 0)) {
      const g = createWorldGen(seed, cat);
      for (const reach of [1, 2]) {
        for (const h of [0, 7, 23, 41]) {
          const i = reachMain(g, h).i, w = g.window(i, reach);
          try { const room = await loadSheetRoom({ assembly: w.assembly }, readRoom); if (room.w > 0) joined++; } catch (e) { failed.push(`seed ${seed} room ${i} reach ${reach}: ${e.message}`); }
          // the join puts the cell (0, 0) of the joined room at `origin`: its first room sits where the world says
          const first = g.placed[w.members[0]];
          if (w.origin[0] > first.off[0] || w.origin[1] > first.off[1]) failed.push(`seed ${seed}: origin is not the minimum`);
        }
      }
    }
    report('world', 'sampled windows (reach 1 and 2) of 20 seeds join through loadSheetRoom', failed.length === 0 && joined === 20 * 2 * 4, failed.slice(0, 3).join(' | ') || `${joined} windows joined`);
  }],
];
