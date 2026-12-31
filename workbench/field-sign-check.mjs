// The signs of js/field-signs.js seen from outside: walking to and fro heaps none up, a post stands only where nothing else
// would do, and they lead to all four landmarks. node workbench/field-sign-check.mjs [seed]; PASS / FAIL lines, exit 1 on a FAIL
import { Field } from '../js/field.js';
import { SIZE, HALF } from '../js/field-size.js';
import { layProps, roomsOf } from '../js/field-props.js';
import { network } from '../js/field-ways.js';
import { Signs, readsSign } from '../js/field-signs.js';
import { wayTo, reached, spanId } from '../js/field-ways.js';
import { clear } from '../js/field-sight.js';

const seed = Number(process.argv[2] ?? 28), D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const APART = 6, STOREY = 1.5, NEAR = 4, TRIPS = 10;
let failed = 0;
const say = (ok, what, note) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} [${seed}] ${what}: ${note}`); };
const info = (note) => console.log(`INFO [${seed}] ${note}`);
const began = performance.now(), F = new Field(seed), net = network(F);
F.props = roomsOf(layProps(F));   // (as in the game: signs keep clear of what stands about)
const ways = F.marks.map((_, g) => wayTo(F, net, g));
info(`made in ${((performance.now() - began) / 1000).toFixed(1)} s; main line ${F.line.length} m, ${F.marks.length} landmarks`);

const where = (s) => `(${s.x.toFixed(1)}, ${s.y.toFixed(1)}, ${s.z.toFixed(1)}) goal ${s.goal}`;
const made = new Map();   // every sign that came into being in any test: -> the sign and where one stood then
const stand = (p) => ({ x: p.x + 0.5, z: p.z + 0.5, y: p.y });
// one step of the walker: the signs are told where it is; what comes out is noted
function step(signs, p, goal, close) {
  const at = stand(p), id = F.marks[goal].n, { made: s } = signs.update(at, id, ways[goal]);
  if (!s) return;
  const key = `${s.x},${s.y},${s.z},${s.nx},${s.nz},${s.goal}`;
  if (!made.has(key)) made.set(key, { s, at });
  for (const q of signs.all) {
    // (two on either side of a wall are as far apart as the way round it: docs/field-world.md)
    const d = Math.hypot(q.x - s.x, q.z - s.z), near = () => clear(F, q.x + q.nx * 0.3, q.y, q.z + q.nz * 0.3, s.x + s.nx * 0.3, s.y, s.z + s.nz * 0.3) || (signs.round(q).get(s.id) ?? 99) < 26;
    if (q !== s && q.goal === s.goal && d < APART && Math.abs(q.floor - s.floor) < STOREY && near()) close.set(`${where(q)} / ${where(s)}`, d);
  }
}
let thick = 0;   // the most signs of one goal within 20 m of the walker, on his storey
// walks path TRIPS times over; path ends where it began. -> the most signs there at once, trip by trip
function repeat(path, goal, close) {
  const signs = new Signs(F, net), peaks = [];
  for (let n = 0; n < TRIPS; n++) {
    let peak = 0;
    for (const p of path) {
      step(signs, p, goal, close); peak = Math.max(peak, signs.all.length);
      thick = Math.max(thick, signs.all.filter((q) => q.goal === F.marks[goal].n && Math.hypot(q.x - p.x, q.z - p.z) < 20 && Math.abs(q.floor - p.y) < STOREY).length);
    }
    peaks.push(peak);
  }
  return peaks;
}
function judge(name, list) {
  const close = new Map(), grown = [];
  for (const { label, path, goal } of list) {
    const peaks = repeat(path, goal, close);
    info(`${name} ${label}: most signs at once, trip by trip ${peaks.join(' ')}`);
    // the way back shows corners that the way there did not, and the next sign of each stands ready further on; from the fifth
    // trip on nothing is new
    if (Math.max(...peaks.slice(4)) > peaks[4] || peaks[4] > peaks[0] + 4) grown.push(`${label} ${peaks.join(' ')}`);
  }
  say(list.length > 0 && !grown.length, `${name}, no more signs from the fifth trip on`, list.length ? `${grown.length} of ${list.length} grew ${JSON.stringify(grown)}` : 'nothing to walk');
  say(!close.size, `${name}, none of one goal within ${APART} m`, `${close.size} pairs ${[...close].slice(0, 3).map(([k, d]) => `[${d.toFixed(1)} m: ${k}]`).join(' ')}`);
}
const toAndFro = (part) => [...part, ...part.slice(0, -1).reverse()];
const goalAt = (k) => { const g = F.marks.findIndex((m) => m.step >= k); return g < 0 ? F.marks.length - 1 : g; };
const piece = (from, length) => ({ label: `line ${from}+${length}`, path: toAndFro(F.line.slice(from, from + length + 1)), goal: goalAt(from + length) });

// ---- to and fro over long pieces of the main line, over short ones, and round in circles
const L = F.line.length, spread = (n, length) => Array.from({ length: n }, (_, k) => Math.floor((Math.max(0, L - 1 - length) * k) / Math.max(1, n - 1)));
judge('long pieces', [60, 90, 120].flatMap((length) => spread(3, length).map((from) => piece(from, length))));
judge('15 m pieces', spread(8, 15).map((from) => piece(from, 15)));
// a square walk of side n from the place a, back to it; null where it cannot be walked
function square(a, d, turn, n) {
  const out = [a];
  for (let side = 0; side < 4; side++) for (let k = 0; k < n; k++) { a = net.next[a * 4 + ((d + side * turn) % 4)]; if (a < 0) return null; out.push(a); }
  return a === out[0] ? out : null;
}
const spot = (a) => ({ x: (net.tile[a] % SIZE) - HALF, z: Math.floor(net.tile[a] / SIZE) - HALF, y: net.spans[a].lo });
const rounds = [];
for (const from of spread(12, 0)) {
  if (rounds.length >= 6) break;
  const p = F.line[from], a = spanId(F, net, p.x, p.z, p.y);
  search: for (const n of [12, 8, 5]) for (let d = 0; d < 4; d++) for (const turn of [1, 3]) {
    const ids = a >= 0 && square(a, d, turn, n);
    if (ids) { rounds.push({ label: `square of ${n} m at line ${from}`, path: ids.map(spot), goal: goalAt(from) }); break search; }
  }
}
judge('circles', rounds);

say(thick <= 5, 'to and fro, signs of one goal within 20 m', `at most ${thick} (<=5)`);   // (js/field-signs.js near(): three within 20 m of any one)

// ---- from the start, going to the signs one can read, to each landmark in turn
// the shortest walk from place a to place b, round what stands in the way (a slide, a post): wayTo() has no way from there
function route(a, b, left) {
  const back = new Map([[a, -1]]), q = [a];
  for (let k = 0; k < q.length && !back.has(b); k++) for (let d = 0; d < 4; d++) { const c = net.next[q[k] * 4 + d]; if (c >= 0 && left[c] < 65535 && !back.has(c)) { back.set(c, q[k]); q.push(c); } }
  if (!back.has(b)) return [];
  const out = [];
  for (let c = b; c !== a; c = back.get(c)) out.push(c);
  return out.reverse();
}
{
  const signs = new Signs(F, net), close = new Map(), visited = new Set(), at = [];
  let p = F.line[0], goal = 0, steps = 0, guided = 0, dark = 0, worst = 0, home = false, path = [], target = null;
  for (; steps < 20000 && !home; steps++) {
    while (goal < F.marks.length - 1 && reached(F.marks[goal], p.x, p.z)) { at.push(`landmark ${goal} after ${steps} steps`); goal++; path = []; }
    step(signs, p, goal, close);
    const here = spanId(F, net, p.x, p.z, p.y), way = ways[goal], eye = stand(p);
    if (here < 0) break;
    const seen = signs.all.filter((s) => s.goal === F.marks[goal].n && readsSign(F, eye.x, eye.z, eye.y, s));
    dark = seen.length ? 0 : dark + 1; worst = Math.max(worst, dark);
    if (goal === F.marks.length - 1 && way.left[here] === 0) { at.push(`way out after ${steps} steps`); home = true; break; }
    if (!path.length) {
      if (target) visited.add(target);
      // the sign in view that stands furthest on
      target = seen.filter((s) => !visited.has(s) && way.left[s.id] < way.left[here]).sort((a, b) => way.left[a.id] - way.left[b.id])[0] ?? null;
      if (target) path = route(here, target.id, way.left);
    }
    let to = path.shift();
    if (to === undefined) { if (way.to[here] < 0) break; to = net.next[here * 4 + way.to[here]]; } else guided++;
    p = spot(to);
  }
  say(home, 'the signs lead to all landmarks', `${at.join(', ') || 'none reached'}${home ? '' : `; stopped at ${JSON.stringify(p)} with goal ${goal}`}`);
  info(`of ${steps} steps ${guided} went to a sign in view, ${steps - guided} by the way of wayTo for want of one; at most ${worst} steps in a row without a sign in view`);
  say(!close.size, `the walk there, none of one goal within ${APART} m`, `${close.size} pairs ${[...close].slice(0, 3).map(([k, d]) => `[${d.toFixed(1)} m: ${k}]`).join(' ')}`);
}

// ---- how thick they are for one who walks the main line, and every 150 m a stretch of 50 m back and on again. In view: no wall between
{
  const L = F.line, path = [], signs = new Signs(F, net), met = new Map(), los = (e, s) => Math.hypot(s.x - e.x, s.z - e.z) < 72 && clear(F, e.x, e.y + 1.6, e.z, s.x + s.nx * 0.12, s.y, s.z + s.nz * 0.12);
  L.forEach((p, k) => { path.push(p); if (k % 150 === 149) { for (let b = 1; b <= 50; b++) path.push(L[k - b]); for (let b = 49; b >= 1; b--) path.push(L[k - b]); } });
  let goal = 0, came = 0, went = 0, most = 0, thickest = 0, many = 0, n = 0;
  path.forEach((p, k) => {
    const q = path[k - 1] ?? p, hx = p.x - q.x, hz = p.z - q.z, e = { x: p.x + 0.5, y: p.y, z: p.z + 0.5 };
    while (goal < F.marks.length - 1 && reached(F.marks[goal], p.x, p.z)) goal++;
    const seen = (s) => { const dx = s.x - e.x, dz = s.z - e.z, d = Math.hypot(dx, dz) || 1; return los(e, s) && (dx * hx + dz * hz) / d > 0.45; };
    signs.pace = k ? 2 : Infinity;
    for (let f = 0; f < (k ? 18 : 1); f++) {   // (as many frames to a metre)
      const u = signs.update({ x: q.x + 0.5 + (hx * f) / 18, y: p.y, z: q.z + 0.5 + (hz * f) / 18 }, F.marks[goal].n, ways[goal], k ? seen : undefined);
      if (k && u.made && seen(u.made)) came++;
      went += u.gone.filter(seen).length;
    }
    if (k % 2) return;
    const now = signs.all.filter((s) => Math.hypot(s.x - e.x, s.z - e.z) < 45 && los(e, s));
    for (const s of now) if ((e.x - s.x) * s.nx + (e.z - s.z) * s.nz > 0) met.set(s, k);
    const c = [...met.values()].filter((at) => k - at < 30).length;
    n++; most = Math.max(most, now.length); thickest = Math.max(thickest, c); if (c >= 4) many++;
  });
  say(most <= 5, 'on the main line, signs in view at once', `at most ${most} (<=5)`);   // (user 2026-12-28: signs nearer to one another)
  say(thickest <= 6 && many / n <= 0.15, 'on the main line, signs met within 30 m', `at most ${thickest} (<=6), four or more on ${((many / n) * 100).toFixed(1)}% of it (<=15%)`);
  say(came <= 3 && !went, 'signs that come or go before one\'s eyes', `${came} came (<=3), ${went} went (0)`);
}

// ---- one who strays: 40 m away from the line, wherever chance takes him, and what he meets there
{
  let r = seed * 7 + 1, strays = 0, met = 0, far = 0;
  const chance = () => (r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let n = 0; n < 4000 && strays < 60; n++) {
    const g = Math.floor(chance() * F.marks.length), from = g ? F.marks[g - 1].step : 0, p = F.line[from + Math.floor(chance() * (F.marks[g].step - from))], ids = [spanId(F, net, p.x, p.z, p.y)], on = (a) => net.spans[a].leg & (1 << g);
    let d = Math.floor(chance() * 4);
    while (ids[0] >= 0 && ids.length < 40) { let b = net.next[ids.at(-1) * 4 + d]; if (b < 0) { d = (d + (chance() < 0.5 ? 1 : 3)) % 4; b = net.next[ids.at(-1) * 4 + d]; if (b < 0) break; } ids.push(b); }
    if (ids.length < 30 || ids.slice(8).some(on) || ways[g].left[ids.at(-1)] === 65535) continue;
    strays++;
    const signs = new Signs(F, net), close = new Map();
    let saw = false;
    ids.forEach((a, k) => { const q = spot(a), e = stand(q); step(signs, q, g, close); if (k > 8 && signs.all.some((s) => readsSign(F, e.x, e.z, e.y, s))) saw = true; });
    if (saw) met++;
    // the way back to the line, against the shortest there is
    let a = ids.at(-1), walked = 0;
    const dist = new Map([[a, 0]]), q = [a];
    let least = 0;
    for (const b of q) { if (on(b)) { least = dist.get(b); break; } for (let e = 0; e < 4; e++) { const c = net.next[b * 4 + e]; if (c >= 0 && !dist.has(c) && ways[g].left[c] < 65535) { dist.set(c, dist.get(b) + 1); q.push(c); } } }
    while (!on(a) && ways[g].to[a] >= 0) { a = net.next[a * 4 + ways[g].to[a]]; walked++; }
    if (least) far = Math.max(far, walked - Math.max(least * 1.5, least + 6));
  }
  say(strays >= 30 && met / strays >= 0.8, 'who strays 40 m meets a sign', `${met} of ${strays} (>=80%)`);
  say(far <= 0, 'and is sent back to the line the short way', far <= 0 ? 'never more than half as far again' : `${far.toFixed(0)} m more than that`);
}

// ---- arrows are true for one who stands before the sign and does as it says (user 2026-12-28: none points into a wall)
{
  const wrong = [];
  for (const { s } of made.values()) {
    const { left } = ways[F.marks.findIndex((m) => m.n === s.goal)], a = spanId(F, net, Math.floor(s.x + s.nx * 0.5), Math.floor(s.z + s.nz * 0.5), s.floor), on = D4.findIndex(([x, z]) => x === -s.nx && z === -s.nz), d = (on + s.turn / 2) % 4;
    const walk = (b, e, n) => { const out = []; while (out.length < n && net.next[b * 4 + e] >= 0) out.push(b = net.next[b * 4 + e]); return out; };
    const path = a < 0 ? [] : walk(a, d, 5), gain = path.length >= 3 && left[a] - left[path.at(-1)] >= path.length - 1;
    // or it hangs right beside the opening it shows
    const beside = s.how === 'wall' && path.slice(0, 2).some((b) => { const thro = walk(b, on, 3); return thro.length === 3 && left[thro[2]] < left[b]; });
    if ((s.how === 'wall' && !s.turn) || !(gain || beside)) wrong.push(`${s.how} ${s.turn} ${where(s)}`);
  }
  say(!wrong.length, 'who does as the arrow says can walk there and gets nearer', `${wrong.length} of ${made.size} do not ${wrong.slice(0, 3).join(' ')}`);
}

// ---- what they are fixed to
const kinds = { wall: 0, flag: 0, hung: 0, post: 0 };
for (const { s } of made.values()) kinds[s.how]++;
say((kinds.wall + kinds.flag) / Math.max(1, made.size) >= 0.75, 'nearly all are on walls or stand out from one', `${kinds.wall} + ${kinds.flag} of ${made.size} (>=75%)`);   // (the nearer they stand, the more of them hang from a ceiling)
// (user 2026-12-27: straight on, left or right, straight on wherever it can be; beside the way)
const arrows = [0, 0, 0, 0, 0, 0, 0, 0];
for (const { s } of made.values()) arrows[s.turn]++;
say(arrows[0] + arrows[2] + arrows[6] === made.size, 'arrows go straight on, left or right', `${arrows[0]} on, ${arrows[6]} left, ${arrows[2]} right, ${made.size - arrows[0] - arrows[2] - arrows[6]} others`);
say(arrows[0] / Math.max(1, made.size) >= 0.4, 'most go straight on', `${((arrows[0] / Math.max(1, made.size)) * 100).toFixed(0)}% (>=40%)`);
info(`${made.size} different signs in all: ${Object.entries(kinds).map(([k, n]) => `${k} ${n} (${((n / Math.max(1, made.size)) * 100).toFixed(0)} %)`).join(', ')}`);

const spanAt = (x, z, y) => F.column(x, z).find((s) => s.lo < y && s.hi > y);
// is there a flat piece of wall for a sign at height y in the air tile (x, z), looking along (nx, nz)? (as wallFor does it)
function wallAt(x, z, y, nx, nz) {
  const X = x + 0.5 - nx * 0.42, Z = z + 0.5 - nz * 0.42;
  if (F.lamps.some((l) => l.kind === 'wall' && l.nx === nx && l.nz === nz && Math.hypot(l.x - X, l.z - Z) < 1.6 && Math.abs(l.y - y) < 0.7)) return false;
  return [-1, 0, 1].every((k) => {
    const a = x + (nz ? k : 0), c = z + (nx ? k : 0);
    return spanAt(a, c, y - 0.3) && spanAt(a, c, y + 0.35) && !F.blockedBy(a + 0.5, c + 0.5, y - 1.2, 0)
      && !F.column(a - nx, c - nz).some((s) => s.lo < y + 0.35 && s.hi > y - 0.35)
      && !F.windows.some((w) => w.dx === nx && w.dz === nz && w.x === a && w.z === c && w.y0 < y + 0.6 && w.y1 > y - 0.6);
  });
}
// a place within NEAR m of post s where a wall or hung sign could be read by one who stands at v
function better(s, v) {
  const out = {};
  for (let z = Math.floor(s.z - NEAR); z <= s.z + NEAR; z++) for (let x = Math.floor(s.x - NEAR); x <= s.x + NEAR; x++) {
    if (Math.hypot(x + 0.5 - s.x, z + 0.5 - s.z) > NEAR) continue;
    const floor = F.column(x, z).find((q) => Math.abs(q.lo - s.floor) < 0.75);
    if (!floor) continue;
    for (const [nx, nz] of D4) {
      if (nx * s.nx + nz * s.nz < 0) continue;   // not turned away from the way the post faces
      const wall = { nx, nz, y: s.floor + 1.95, x: nx ? x + (nx > 0 ? 0 : 1) : x + 0.5, z: nz ? z + (nz > 0 ? 0 : 1) : z + 0.5 };
      if (!out.wall && wallAt(x, z, wall.y, nx, nz) && readsSign(F, v.x, v.z, v.y, wall)) out.wall = wall;
      const room = floor.hi - floor.lo, hung = { nx, nz, y: s.floor + 2.62, x: x + 0.5, z: z + 0.5 };
      if (!out.hung && room >= 3 && room <= 6.4 && [-1, 0, 1].every((k) => spanAt(x + (nz ? k : 0), z + (nx ? k : 0), s.floor + 2.6)) && readsSign(F, v.x, v.z, v.y, hung)) out.hung = hung;
    }
  }
  return out;
}
const needless = { wall: 0, hung: 0, either: 0 }, onLine = [];
for (const { s, at } of made.values()) {
  if (s.how !== 'post') continue;
  // read from where one stood when it came, if one could; else from 6 m before its face
  const v = readsSign(F, at.x, at.z, at.y, s) ? at : { x: s.x + s.nx * 6, z: s.z + s.nz * 6, y: s.floor }, b = better(s, v);
  if (b.wall) needless.wall++;
  if (b.hung) needless.hung++;
  if (b.wall || b.hung) needless.either++;
  const x = Math.floor(s.x), z = Math.floor(s.z);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (F.column(x + dx, z + dz).some((q) => q.line && Math.abs(q.lo - s.floor) < 0.05) && !onLine.includes(where(s))) onLine.push(where(s));
  const whereOn = (q) => `(${q.x.toFixed(1)}, ${q.z.toFixed(1)}) facing ${q.nx},${q.nz}`;
  info(`post ${where(s)}${b.wall ? `; wall free at ${whereOn(b.wall)}` : ''}${b.hung ? `; could hang at ${whereOn(b.hung)}` : ''}`);
}
say(needless.either <= 1, `no post with a wall or a hanging place within ${NEAR} m (but for one at most)`, `${needless.either} of ${kinds.post} posts had one (wall ${needless.wall}, hung ${needless.hung})`);
say(!onLine.length, 'no post on the main line or beside it', `${onLine.length} ${onLine.slice(0, 3).join(' ')}`);

console.log(`${failed ? 'FAIL' : 'OK'} [${seed}]: ${failed} failed, ${((performance.now() - began) / 1000).toFixed(0)} s`);
process.exitCode = failed ? 1 : 0;
