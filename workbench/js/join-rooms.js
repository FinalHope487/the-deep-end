// Item 35: join pre-made room files into one room at load (sheet key "assembly"). Pure: no DOM, no three.js.
// The room files are moved on the cell grid so that connected ports meet, each connection becomes one doorway through both outer walls,
// and the result goes through parseRoom again, so every derived fact is rebuilt. Rooms are not rotated and not moved in height.
import { parseRoom, portsMatch } from './room.js';

const SHARED = ['unit', 'ceiling', 'floorStep', 'fog'];
const shiftRange = (r, d) => [r[0] + d, r[1] + d];
const shiftCell = (c, o) => [c[0] + o[0], c[1] + o[1]];
const cells = (k, o) => ({ ...k, x: shiftRange(k.x, o[0]), z: shiftRange(k.z, o[1]) });

// how each object type moves by `o` cells (u metres to a cell). A type that is not here cannot be joined.
const MOVE = {
  ramp: (k, o) => cells(k, o), platform: (k, o) => cells(k, o), stairs: (k, o) => cells(k, o), surfaceOpening: (k, o) => cells(k, o), roundPlatform: (k, o) => cells(k, o), vault: (k, o) => cells(k, o), finish: (k, o) => cells(k, o),
  doorway: (k, o) => ({ ...k, cell: shiftCell(k.cell, o) }), windowRow: (k, o) => ({ ...k, cell: shiftCell(k.cell, o) }),
  column: (k, o, u) => ({ ...k, center: shiftCell(k.center, [o[0] * u, o[1] * u]) }),
  spiralStair: (k, o, u) => ({ ...k, center: shiftCell(k.center, [o[0] * u, o[1] * u]) }),
  prop: (k, o, u) => ({ ...k, center: shiftCell(k.center, [o[0] * u, o[1] * u]) }),
  roundProp: (k, o, u) => ({ ...k, center: shiftCell(k.center, [o[0] * u, o[1] * u]) }), wallPipe: (k, o) => ({ ...k, cell: shiftCell(k.cell, o) }),
  railing: (k, o, u) => ({ ...k, from: shiftCell(k.from, [o[0] * u, o[1] * u]), to: shiftCell(k.to, [o[0] * u, o[1] * u]) }),
  stairRailing: (k, o, u) => ({ ...k, from: shiftCell(k.from, [o[0] * u, o[1] * u]), to: shiftCell(k.to, [o[0] * u, o[1] * u]) }),
  ladder: (k, o, u) => ({ ...k, edge: shiftCell(k.edge, [o[0] * u, o[1] * u]) }),
  lamp: (k, o, u) => ({ ...k, pos: [k.pos[0] + o[0] * u, k.pos[1], k.pos[2] + o[1] * u] }),
  wallPath: (k, o, u) => ({ ...k, points: k.points.map((p) => [p[0] + o[0] * u, p[1] + o[1] * u]) }),
};
// handled by joinRooms itself
const OWN = ['camera', 'port', 'sun', 'opening', 'band', 'rim', 'water'];
export const JOINABLE = [...Object.keys(MOVE), ...OWN];

// is cell (x, z) of a room `parsed` one of the wall cells of `opening` o
const covers = (o, x, z, parsed) => {
  const along = o.wall === 'N' || o.wall === 'S' ? x : z, on = { N: z === 0, S: z === parsed.d - 1, W: x === 0, E: x === parsed.w - 1 }[o.wall];
  return on && along >= o.from && along < o.to;
};

// Attach runtime-only multi-layer deck boxes to a parsed room and build `room.deckCells`.
export function attachDecks(room, decks) {
  if (!Array.isArray(decks) || decks.length === 0) return room;
  const u = room.unit, W = room.w * u, D = room.d * u, H = room.ceiling;
  const eps = 1e-6;
  const deckCells = new Map();
  for (let i = 0; i < decks.length; i++) {
    const b = decks[i];
    if (!b || ![b.x0, b.z0, b.x1, b.z1, b.y0, b.y1].every(Number.isFinite)) {
      throw new Error(`room "${room.id}": deck ${i} has non-finite coordinates`);
    }
    if (!(b.x0 >= -eps && b.x0 < b.x1 && b.x1 <= W + eps && b.z0 >= -eps && b.z0 < b.z1 && b.z1 <= D + eps && b.y0 >= -eps && b.y0 < b.y1 && b.y1 <= H + eps)) {
      throw new Error(`room "${room.id}": deck ${i} (${b.x0}..${b.x1}, ${b.z0}..${b.z1}, ${b.y0}..${b.y1}) out of bounds (${W}x${D}x${H})`);
    }
    const z0 = Math.max(0, Math.floor(b.z0 / u)), z1 = Math.min(room.d - 1, Math.ceil(b.z1 / u) - 1);
    const x0 = Math.max(0, Math.floor(b.x0 / u)), x1 = Math.min(room.w - 1, Math.ceil(b.x1 / u) - 1);
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const k = z * room.w + x;
        let list = deckCells.get(k);
        if (!list) { list = []; deckCells.set(k, list); }
        list.push(b);
      }
    }
  }
  room.decks = decks;
  room.deckCells = deckCells;
  return room;
}

// entries: [{ id, text, decks? }] (text: a room file). connections: [["a.port", "b.port"], ...]. Returns { text, decks }.
// loose (the endless world's window of rooms): a port left out of `connections` is dropped (its cells stay wall), and one room is enough.
//   An outer-wall opening or windowRow that another room of the window would face is dropped too (its "=" cells become wall): there the
//   wall looks into the world, not outside.
// sun: a sun direction for the joined room even when none of its rooms has one (the endless world's sun does not depend on the window).
export function joinRoomsCore(id, entries, connections, { loose = false, sun = null } = {}) {
  const fail = (msg) => { throw new Error(`assembly "${id}": ${msg}`); };
  if (!Array.isArray(entries) || entries.length < (loose ? 1 : 2)) fail(`"rooms" must list at least ${loose ? 1 : 2} room${loose ? '' : 's'}`);
  const rooms = new Map();
  for (const e of entries) {
    if (typeof e.id !== 'string' || !e.id || e.id.includes('.') || rooms.has(e.id)) fail(`room id "${e.id}" must be a unique non-empty string without "."`);
    rooms.set(e.id, { id: e.id, src: JSON.parse(e.text), parsed: parseRoom(e.text), decks: Array.isArray(e.decks) ? e.decks : [], off: null });
  }
  const list = [...rooms.values()], first = list[0].parsed, u = first.unit;
  for (const r of list) for (const k of SHARED) if (JSON.stringify(r.parsed[k]) !== JSON.stringify(first[k])) fail(`rooms "${list[0].id}" and "${r.id}" differ in "${k}"`);

  // ports: every one connected once, every pair matching
  const used = new Set();
  const port = (ref) => {
    const [rid, name] = String(ref).split('.'), room = rooms.get(rid), p = room?.parsed.ports.find((q) => q.name === name);
    if (!p) fail(`unknown port "${ref}"`);
    if (used.has(ref)) fail(`port "${ref}" is connected twice`);
    used.add(ref);
    return { room, p };
  };
  if (!Array.isArray(connections) || connections.some((c) => !Array.isArray(c) || c.length !== 2)) fail('"connections" must be a list of port pairs');
  const links = connections.map(([a, b]) => {
    const A = port(a), B = port(b);
    if (A.room === B.room) fail(`"${a}" and "${b}" belong to one room`);
    const { ok, reasons } = portsMatch(A.p, B.p);
    if (!ok) fail(`ports "${a}" and "${b}" do not match: ${reasons.join('; ')}`);
    if (A.p.to - A.p.from !== B.p.to - B.p.from || A.p.height !== B.p.height) fail(`ports "${a}" and "${b}" must span the same number of cells at one height`);
    return { A, B };
  });
  if (!loose) for (const r of list) for (const p of r.parsed.ports) if (!used.has(`${r.id}.${p.name}`)) fail(`port "${r.id}.${p.name}" is not connected`);

  // placement: the first room at the origin, the others so that their ports meet
  list[0].off = [0, 0];
  for (let moved = true; moved;) {
    moved = false;
    for (const { A, B } of links) {
      for (const [from, to] of [[A, B], [B, A]]) {
        if (!from.room.off) continue;
        const off = [0, 1].map((i) => from.room.off[i] + (from.p.centre[i] - to.p.centre[i]) / u);
        if (!off.every((v) => Math.abs(v - Math.round(v)) < 1e-6)) fail(`rooms "${from.room.id}" and "${to.room.id}" cannot meet on the cell grid`);
        const at = off.map(Math.round);
        if (!to.room.off) { to.room.off = at; moved = true; }
        else if (at[0] !== to.room.off[0] || at[1] !== to.room.off[1]) fail(`the connections place room "${to.room.id}" in two different places`);
      }
    }
  }
  const lost = list.filter((r) => !r.off);
  if (lost.length) fail(`no connection leads to room "${lost[0].id}"`);
  const min = [0, 1].map((i) => Math.min(...list.map((r) => r.off[i])));
  for (const r of list) r.off = [r.off[0] - min[0], r.off[1] - min[1]];
  const W = Math.max(...list.map((r) => r.off[0] + r.parsed.w)), D = Math.max(...list.map((r) => r.off[1] + r.parsed.d));
  for (let i = 0; i < list.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = list[i], b = list[j];
      if (a.off[0] < b.off[0] + b.parsed.w && b.off[0] < a.off[0] + a.parsed.w && a.off[1] < b.off[1] + b.parsed.d && b.off[1] < a.off[1] + a.parsed.d) fail(`rooms "${a.id}" and "${b.id}" overlap`);
    }
  }

  // loose: the openings and window rows no longer on an outer wall of the joined room
  const edge = (r, wall) => ({ N: r.off[1] === 0, S: r.off[1] + r.parsed.d === D, W: r.off[0] === 0, E: r.off[0] + r.parsed.w === W })[wall];
  const innerRow = (r, o) => { const [x, z] = o.cell, { w, d } = r.parsed; return { N: z === d - 1 && r.off[1] + d !== D, S: z === 0 && r.off[1] !== 0, W: x === w - 1 && r.off[0] + w !== W, E: x === 0 && r.off[0] !== 0 }[o.side]; };
  const dropped = new Set(); // objects of the room files left out
  if (loose) for (const r of list) for (const o of r.src.objects || []) if ((o.type === 'opening' && !edge(r, o.wall)) || (o.type === 'windowRow' && innerRow(r, o))) dropped.add(o);

  // grids. Cells that no room covers are solid wall. Water bodies are told apart by their level only: one level, one letter.
  const plan = Array.from({ length: D }, () => Array(W).fill('#')), floor = Array.from({ length: D }, () => Array(W).fill('0')), water = Array.from({ length: D }, () => Array(W).fill('.'));
  const levels = [first.waterLevel];
  const letter = (level) => { let i = levels.indexOf(level); if (i < 0) i = levels.push(level) - 1; if (i >= 26) fail('more than 26 water levels'); return 'abcdefghijklmnopqrstuvwxyz'[i]; };
  for (const r of list) {
    const { src, parsed, off: [ox, oz] } = r;
    for (let z = 0; z < parsed.d; z++) {
      for (let x = 0; x < parsed.w; x++) {
        plan[oz + z][ox + x] = src.grids.plan[z][x];
        if (plan[oz + z][ox + x] === '=' && [...dropped].some((o) => o.type === 'opening' && covers(o, x, z, parsed))) plan[oz + z][ox + x] = '#';
        if (src.grids.floor) floor[oz + z][ox + x] = src.grids.floor[z][x];
        const c = src.grids.water ? src.grids.water[z][x] : 'a';
        if (c !== '.') water[oz + z][ox + x] = letter(c === 'a' ? parsed.waterLevel : parsed.waterBodies.get(c));
      }
    }
  }

  // objects
  const objects = [], suns = new Set(sun ? [JSON.stringify(sun)] : []), rules = new Set();
  let ruleList = null;
  for (const r of list) {
    const { src, parsed, off } = r, [ox, oz] = off, own = [];
    for (const o of src.objects || []) {
      if (!JOINABLE.includes(o.type)) fail(`room "${r.id}": object type "${o.type}" cannot be joined`);
      if (dropped.has(o)) continue;
      if (o.type === 'sun') suns.add(JSON.stringify(o.dir));
      else if (o.type === 'band' || o.type === 'rim') own.push(JSON.stringify(o));
      else if (o.type === 'camera') {
        const move = (p) => [p[0] + ox * u, p[1], p[2] + oz * u];
        const cam = { ...o, name: `${r.id}-${o.name}`, pos: move(o.pos), look: move(o.look) };
        objects.push(cam);
        if (r === list[0] && o.name === 'main') objects.push({ ...cam, name: 'main' });
      } else if (o.type === 'opening') {
        const onEdge = { N: oz === 0, S: oz + parsed.d === D, W: ox === 0, E: ox + parsed.w === W }[o.wall];
        if (!onEdge) fail(`room "${r.id}": the opening in wall ${o.wall} would no longer be on an outer wall`);
        const along = o.wall === 'N' || o.wall === 'S' ? ox : oz;
        objects.push({ ...o, from: o.from + along, to: o.to + along });
      } else if (o.type !== 'port' && o.type !== 'water') {
        if (o.type === 'windowRow') {
          const [x, z] = o.cell, outer = { N: z === parsed.d - 1 && oz + parsed.d !== D, S: z === 0 && oz !== 0, W: x === parsed.w - 1 && ox + parsed.w !== W, E: x === 0 && ox !== 0 }[o.side];
          if (outer) fail(`room "${r.id}": a windowRow in an outer wall would end against another room`);
        }
        objects.push(MOVE[o.type](o, off, u));
      }
    }
    const set = own.join('|');
    ruleList ??= own;
    rules.add(set);
  }
  if (rules.size > 1) fail('"band" and "rim" cover a whole room: every room must have the same ones');
  objects.push(...ruleList.map((s) => JSON.parse(s)));
  if (suns.size > 1) fail('the rooms have different suns');
  for (const dir of suns) objects.push({ type: 'sun', dir: JSON.parse(dir) });
  levels.slice(1).forEach((level, i) => objects.push({ type: 'water', id: 'bcdefghijklmnopqrstuvwxyz'[i], level }));

  // connections: one doorway from the first port's wall through both walls
  for (const { A } of links) {
    const { room: { parsed, off: [ox, oz] }, p } = A;
    const cell = { E: [parsed.w - 1, p.from], W: [0, p.from], S: [p.from, parsed.d - 1], N: [p.from, 0] }[p.wall];
    objects.push({ type: 'doorway', cell: shiftCell(cell, [ox, oz]), side: { E: 'W', W: 'E', S: 'N', N: 'S' }[p.wall], width: p.width, height: p.height });
  }
  // the water of a port cell is the water of the cell inside it
  for (const { A, B } of links) {
    for (const { room: { parsed, off: [ox, oz] }, p } of [A, B]) {
      for (let c = p.from; c < p.to; c++) {
        const alongX = p.wall === 'N' || p.wall === 'S';
        const x = alongX ? c : p.wall === 'W' ? 0 : parsed.w - 1, z = alongX ? (p.wall === 'N' ? 0 : parsed.d - 1) : c;
        water[oz + z][ox + x] = water[oz + z - p.dir[1]][ox + x - p.dir[0]];
      }
    }
  }

  // translate and validate runtime decks
  const mergedDecks = [];
  const eps = 1e-6;
  for (const r of list) {
    if (!r.decks.length) continue;
    const dx = r.off[0] * u, dz = r.off[1] * u;
    for (let i = 0; i < r.decks.length; i++) {
      const b = r.decks[i];
      if (!b || ![b.x0, b.z0, b.x1, b.z1, b.y0, b.y1].every(Number.isFinite)) fail(`room "${r.id}": deck ${i} has non-finite coordinates`);
      const moved = { ...b, x0: b.x0 + dx, z0: b.z0 + dz, x1: b.x1 + dx, z1: b.z1 + dz };
      if (!(moved.x0 >= -eps && moved.x0 < moved.x1 && moved.x1 <= W * u + eps && moved.z0 >= -eps && moved.z0 < moved.z1 && moved.z1 <= D * u + eps && moved.y0 >= -eps && moved.y0 < moved.y1 && moved.y1 <= first.ceiling + eps)) {
        fail(`room "${r.id}": deck ${i} out of joined bounds (${W * u}x${D * u}x${first.ceiling})`);
      }
      mergedDecks.push(moved);
    }
  }

  // the water grid is always written: a wall cell of the plan may be dry floor once its doorway is carved
  const grids = { plan: plan.map((row) => row.join('')), floor: floor.map((row) => row.join('')), water: water.map((row) => row.join('')) };
  const out = { id, format: 2, unit: u, ceiling: first.ceiling, floorStep: first.floorStep, waterLevel: first.waterLevel, grids, objects };
  if (list[0].src.fog) out.fog = list[0].src.fog;
  return { text: JSON.stringify(out), decks: mergedDecks };
}

export function joinRooms(id, entries, connections, opts) {
  return joinRoomsCore(id, entries, connections, opts).text;
}

// the room of a sheet: sheet.room (one file), or sheet.assembly (several joined). readRoom(id) gives the text of a room file.
export async function loadSheetRoom(sheet, readRoom) {
  const a = sheet.assembly;
  if ((sheet.room === undefined) === (a === undefined)) throw new Error('sheet: give exactly one of "room" and "assembly"');
  if (a === undefined) {
    // The viewer and bake worker must resolve a trial to exactly the same geometry.
    const trial = /^trial-(hall|flow|levels)-([1-4])$/.exec(sheet.room)
      ?? /^trial-(shore|court|weave)-([1-9]\d*)$/.exec(sheet.room);
    if (!trial) return parseRoom(await readRoom(sheet.room));
    const [, theme, seed] = trial;
    const builders = await import(`./trials/${theme}.js`);
    if (theme === 'weave') return builders.buildWeave(Number(seed));
    return parseRoom(JSON.stringify(builders[theme](Number(seed))));
  }
  if (typeof a?.id !== 'string' || !a.id || !Array.isArray(a.rooms)) throw new Error('sheet: "assembly" needs "id" and a list "rooms"');
  const entries = [];
  let journeyMod = null;
  for (const r of a.rooms) {
    if (/^journey-s\d/.test(String(r.room))) {
      journeyMod ??= await import('./journey-gen.js');
      const parsed = journeyMod.parseJourneyRoomId(r.room);
      if (!parsed) throw new Error(`assembly "${a.id}": invalid journey room id "${r.room}"`);
      const gen = journeyMod.createJourneyGen(parsed.seed, { pace: parsed.pace });
      const data = gen.buildRoomData(parsed.index);
      entries.push({ id: r.id, text: data.text, decks: data.decks });
    } else {
      entries.push({ id: r.id, text: await readRoom(r.room) });
    }
  }
  const { text, decks } = joinRoomsCore(a.id, entries, a.connections, { loose: a.loose === true, sun: a.sun ?? null });
  return attachDecks(parseRoom(text), decks);
}
