// World generator: an endless world of pre-made rooms that join port to port. Pure: no DOM, no three.js.
// The world is a function of the seed alone. Rooms are only moved on the cell grid, never rotated or mirrored.
// Rooms are expanded in one fixed global order (hop from the start, then creation order), so what a call returns never depends on
// which calls came before. A room's ports are all decided when it is expanded: linked to a room placed there, or closed (null, stays wall).
// Nothing placed is ever changed again: the world expanded further only adds rooms, so a window once returned stays as it was.
// The main line runs east and cannot be blocked: the last main room leaves through its east wall and nothing reaches east of it.
import { parseRoom, portsMatch } from './room.js';

const SHARED = ['unit', 'ceiling', 'floorStep', 'fog'];
const LOOK = 4; // the longest stretch of the main line between two main rooms that leave through their east wall
const TRIES = 6; // candidates tried for each room inside such a stretch (bounds the search)
const P_BRANCH = [0.8, 0.55]; // chance that a side port of a room 0 / 1 steps off the main line leads to a room
const DEAD_END_WEIGHT = 3;
const BUCKET = 16; // cells

// ---- catalogue ----
// sheet.world = { start, rooms: [{ room, deadEnd? }] }. readRoom(id) -> Promise<string>.
export async function loadWorldCatalogue(sheet, readRoom) {
  const w = sheet?.world, fail = (msg) => { throw new Error(`world: ${msg}`); };
  if (!w || typeof w.start !== 'string' || !Array.isArray(w.rooms) || w.rooms.length < 2) fail('"world" needs "start" and a list "rooms" of at least 2 rooms');
  const rooms = [];
  for (const e of w.rooms) {
    if (typeof e?.room !== 'string' || !e.room) fail('every entry of "rooms" needs a "room" file id');
    if (rooms.some((r) => r.file === e.room)) fail(`room "${e.room}" is listed twice`);
    rooms.push({ file: e.room, room: parseRoom(await readRoom(e.room)), deadEnd: e.deadEnd === true });
  }
  const start = rooms.findIndex((r) => r.file === w.start);
  if (start < 0) fail(`start "${w.start}" is not in "rooms"`);
  const first = rooms[0].room;
  for (const r of rooms) for (const k of SHARED) if (JSON.stringify(r.room[k]) !== JSON.stringify(first[k])) fail(`rooms "${rooms[0].file}" and "${r.file}" differ in "${k}"`);
  // the main line leaves every main room east, so every east port of the start and of a main room needs a main room that enters from the
  // west and leaves east again: then the line can always go on
  const mainable = (i) => i !== start && !rooms[i].deadEnd && rooms[i].room.ports.length >= 2;
  const east = (r) => r.room.ports.filter((p) => p.wall === 'E');
  if (!east(rooms[start]).length) fail(`start room "${w.start}" has no port in its east wall`);
  for (const [i, r] of rooms.entries()) {
    if (i !== start && !mainable(i)) continue;
    for (const p of east(r)) {
      const on = rooms.some((t, j) => mainable(j) && east(t).length && t.room.ports.some((q) => q.wall === 'W' && portsMatch(p, q).ok && q.to - q.from === p.to - p.from && q.height === p.height));
      if (!on) fail(`no main room enters from the west and leaves east after port "${p.name}" of room "${r.file}": the main line could end`);
    }
  }
  return { start, rooms };
}

// ---- seeded random numbers ----
function hash(...parts) {
  let h = 2166136261;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    h = Math.imul(h ^ 0x2c, 16777619);
  }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
function rng(...parts) { // mulberry32, seeded by the parts
  let a = hash(...parts);
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const overlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;
const span = (p) => p.to - p.from;

export function createWorldGen(seed, catalogue) {
  const cat = catalogue.rooms, u = cat[0].room.unit, startIdx = catalogue.start;
  const placed = [], priv = []; // priv[i]: { c: catalogue index, rect, depth, mainOut: port name | null, mainIdx }
  const buckets = new Map();
  const hopBuckets = [[]]; // hopBuckets[h]: indices of the rooms of hop h, in creation order = expansion order
  let curHop = 0, curPos = 0;
  const stats = { backtracks: 0, detours: 0 };
  const spine = []; // main rooms: { c, inPort, outPort, off }; [0 .. mainPlaced-1] are placed, the rest reserved
  let mainPlaced = 0;

  const rectOf = (c, off) => ({ x0: off[0], z0: off[1], x1: off[0] + cat[c].room.w, z1: off[1] + cat[c].room.d });
  const bucketKeys = (r) => { const ks = []; for (let bx = Math.floor(r.x0 / BUCKET); bx <= Math.floor((r.x1 - 1) / BUCKET); bx++) for (let bz = Math.floor(r.z0 / BUCKET); bz <= Math.floor((r.z1 - 1) / BUCKET); bz++) ks.push(bx + ',' + bz); return ks; };
  const nearby = (r) => { const s = new Set(); for (const k of bucketKeys(r)) for (const i of buckets.get(k) || []) s.add(i); return [...s].sort((a, b) => a - b); };
  const reservedRects = () => spine.slice(mainPlaced).map((s) => rectOf(s.c, s.off));
  const frontier = () => { const s = spine[spine.length - 1]; return rectOf(s.c, s.off).x1; }; // no room reaches east of this
  const portOf = (c, name) => cat[c].room.ports.find((p) => p.name === name);
  const fits = (rect, extra) => !nearby(rect).some((i) => overlap(rect, priv[i].rect)) && !extra.some((e) => overlap(rect, e));

  // the offset (cells) of a room whose port `q` meets port `p` of a room at `fromOff`; null when it would be off the cell grid
  const meet = (fromOff, p, q) => {
    const off = [0, 1].map((k) => fromOff[k] + (p.centre[k] - q.centre[k]) / u);
    return off.every((v) => Math.abs(v - Math.round(v)) < 1e-6) ? off.map(Math.round) : null;
  };
  const compatible = (p, q) => portsMatch(p, q).ok && span(p) === span(q) && p.height === q.height;

  function place(c, off, entry, { main, hop, depth, mainOut, mainIdx }) {
    const i = placed.length, room = cat[c].room, rect = rectOf(c, off), links = {};
    for (const p of room.ports) links[p.name] = undefined;
    placed.push({ i, file: cat[c].file, off, w: room.w, d: room.d, main, hop, links });
    priv.push({ c, rect, depth, mainOut, mainIdx });
    for (const k of bucketKeys(rect)) { if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(i); }
    (hopBuckets[hop] ||= []).push(i);
    if (entry) link(i, entry.port, entry.to, entry.toPort);
    // loops: a free port that meets a free port of a placed room exactly
    const grown = { x0: rect.x0 - 1, z0: rect.z0 - 1, x1: rect.x1 + 1, z1: rect.z1 + 1 };
    for (const q of room.ports) {
      if (placed[i].links[q.name] !== undefined || q.name === mainOut) continue;
      for (const j of nearby(grown)) {
        if (j === i) continue;
        const P = cat[priv[j].c].room;
        const p = P.ports.find((x) => placed[j].links[x.name] === undefined && x.name !== priv[j].mainOut && compatible(q, x) && meet(placed[j].off, x, q)?.every((v, k) => v === off[k]));
        if (p) { link(i, q.name, j, p.name); break; }
      }
    }
    return i;
  }
  function link(a, pa, b, pb) { placed[a].links[pa] = { to: b, port: pb }; placed[b].links[pb] = { to: a, port: pa }; }

  // ---- the main line ----
  // Invariant: the last room of `spine` leaves through its east wall and no placed or reserved room reaches east of it (side rooms are kept
  // west of frontier()). So a main room entered from the west always fits next: the line never ends and nothing is ever rebuilt.
  const mainable = (c) => c !== startIdx && !cat[c].deadEnd && cat[c].room.ports.length >= 2;
  function candidates(from, k, taken) { // the main rooms that can follow `from`, in seeded order
    const out = [], r = rng(seed, 'main', k, from.c, from.outPort, from.off[0], from.off[1]), p = portOf(from.c, from.outPort);
    cat.forEach((cr, c) => {
      if (!mainable(c)) return;
      for (const q of cr.room.ports) {
        if (!compatible(p, q)) continue;
        const off = meet(from.off, p, q);
        if (!off || !fits(rectOf(c, off), taken)) continue;
        for (const o of cr.room.ports) if (o !== q) out.push({ c, inPort: q.name, outPort: o.name, off, score: r() });
      }
    });
    return out.sort((a, b) => b.score - a.score);
  }
  // `left` more main rooms after the chain; the last leaves east and reaches at least as far east as everything (`east`)
  function search(chain, left, taken, east) {
    const from = chain.length ? chain[chain.length - 1] : spine[spine.length - 1];
    const all = candidates(from, spine.length + chain.length, taken);
    for (const cand of left === 1 ? all : all.slice(0, TRIES)) {
      const rect = rectOf(cand.c, cand.off);
      if (left === 1) {
        if (portOf(cand.c, cand.outPort).wall !== 'E' || rect.x1 < east) continue;
        chain.push(cand);
        return true;
      }
      chain.push(cand);
      if (search(chain, left - 1, [...taken, rect], Math.max(east, rect.x1))) return true;
      chain.pop();
      stats.backtracks++;
    }
    return false;
  }
  // reserve the next stretch of the main line: 1 to LOOK rooms, the length chosen by the seed. One room from the west always fits.
  function extendSpine() {
    const r = rng(seed, 'stretch', spine.length), taken = reservedRects(), east = frontier();
    const lengths = Array.from({ length: LOOK }, (_, n) => [r(), n + 1]).sort((a, b) => a[0] - b[0]).map(([, n]) => n);
    for (const n of lengths) {
      const chain = [];
      if (search(chain, n, taken, east)) { spine.push(...chain); if (n > 1) stats.detours++; return; }
    }
    throw new Error(`world: no main room continues the line east after main room ${spine.length - 1} (seed ${seed})`);
  }

  // ---- start ----
  const startEast = cat[startIdx].room.ports.filter((p) => p.wall === 'E');
  const startOut = startEast[Math.floor(rng(seed, 'start')() * startEast.length)].name;
  spine.push({ c: startIdx, inPort: null, outPort: startOut, off: [0, 0] });
  mainPlaced = 1;
  place(startIdx, [0, 0], null, { main: true, hop: 0, depth: 0, mainOut: startOut, mainIdx: 0 });
  extendSpine();

  // ---- expansion ----
  function expand(i) {
    const pr = priv[i], room = cat[pr.c].room, here = placed[i];
    if (here.main) {
      const next = spine[pr.mainIdx + 1];
      place(next.c, next.off, { port: next.inPort, to: i, toPort: pr.mainOut }, { main: true, hop: here.hop + 1, depth: 0, mainOut: next.outPort, mainIdx: pr.mainIdx + 1 });
      mainPlaced++;
      if (spine.length <= mainPlaced) extendSpine(); // the next main room is always reserved, so side rooms keep off it
    }
    for (const p of room.ports) {
      if (here.links[p.name] !== undefined) continue;
      const r = rng(seed, 'side', i, p.name);
      if (pr.depth >= 2 || r() >= P_BRANCH[pr.depth]) { here.links[p.name] = null; continue; }
      const cands = [], extra = reservedRects(), east = frontier();
      cat.forEach((cr, c) => {
        if (c === startIdx) return;
        for (const q of cr.room.ports) {
          if (!compatible(p, q)) continue;
          const off = meet(here.off, p, q);
          if (off && rectOf(c, off).x1 <= east && fits(rectOf(c, off), extra)) cands.push({ c, q, off, weight: cr.deadEnd ? DEAD_END_WEIGHT : 1 });
        }
      });
      if (!cands.length) { here.links[p.name] = null; continue; }
      let t = r() * cands.reduce((s, x) => s + x.weight, 0), pick = cands[cands.length - 1];
      for (const x of cands) { t -= x.weight; if (t < 0) { pick = x; break; } }
      place(pick.c, pick.off, { port: pick.q.name, to: i, toPort: p.name }, { main: false, hop: here.hop + 1, depth: pr.depth + 1, mainOut: null, mainIdx: -1 });
    }
  }
  function step() {
    const list = hopBuckets[curHop];
    if (curPos < list.length) expand(list[curPos++]);
    else if (hopBuckets[curHop + 1]) { curHop++; curPos = 0; } else throw new Error('world: nothing left to expand');
  }
  // every room of hop <= `hop` is expanded
  function expandThrough(hop) { while (curHop <= hop) step(); }

  function window(i, reach) {
    if (!placed[i]) throw new Error(`world: no room ${i}`);
    const cut = placed[i].hop + reach;
    expandThrough(cut - 1); // every room up to hop `cut` is placed and every link of the rooms before it is decided
    const members = [i], dist = new Map([[i, 0]]);
    for (let n = 0; n < members.length; n++) {
      const a = members[n];
      if (dist.get(a) >= reach) continue;
      for (const l of Object.values(placed[a].links)) {
        if (!l || dist.has(l.to) || placed[l.to].hop > cut) continue;
        dist.set(l.to, dist.get(a) + 1);
        members.push(l.to);
      }
    }
    const inside = new Set(members), connections = [];
    for (const a of members) for (const [pa, l] of Object.entries(placed[a].links)) if (l && inside.has(l.to) && a < l.to) connections.push([`n${a}.${pa}`, `n${l.to}.${l.port}`]);
    const origin = [Math.min(...members.map((m) => placed[m].off[0])), Math.min(...members.map((m) => placed[m].off[1]))];
    return { members, assembly: { id: 'world', rooms: members.map((m) => ({ id: `n${m}`, room: placed[m].file })), connections, loose: true }, origin };
  }

  function roomAt(x, z) {
    const cx = Math.floor(x / u), cz = Math.floor(z / u);
    for (const i of buckets.get(Math.floor(cx / BUCKET) + ',' + Math.floor(cz / BUCKET)) || []) {
      const r = priv[i].rect;
      if (cx >= r.x0 && cx < r.x1 && cz >= r.z0 && cz < r.z1) return i;
    }
    return -1;
  }

  return { placed, window, roomAt, expandThrough, stats, seed };
}
