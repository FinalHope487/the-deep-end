// Screen the population at 1 m resolution. route-check remains the movement
// authority for selected sheets, especially at drops and column edges.
import assert from 'node:assert/strict';
import { court } from './js/trials/court.js';
import { parseRoom } from './js/room.js';
import { createWorld } from './js/move/world.js';

function measure(seed) {
  const raw = court(seed);
  assert.deepEqual(raw, court(seed));
  const room = parseRoom(JSON.stringify(raw)), world = createWorld(room);
  const { w, d, cameras } = room, area = w * d;
  const steps = [-1, 1, -w, w];
  const cell = ([x,, z]) => Math.floor(z) * w + Math.floor(x);
  const start = cell(cameras.main.pos), end = cell(cameras.deep.pos);
  const heights = new Float32Array(area).fill(-1);
  const wet = new Set();
  let bank = 0, open = 0, visible = 0;
  const [ex, eye, ez] = cameras.main.pos;
  for (const { pos: [x, y, z] } of Object.values(cameras)) {
    const h = world.groundHeight(x, z);
    assert(Math.abs(h + 1.6 - y) < 0.01 && !world.blocked(x, z, h, 0.25, 0.35, 1.6), 'bad camera ' + seed);
  }
  for (let i = 0; i < area; i++) {
    const x = i % w + 0.5, z = Math.floor(i / w) + 0.5;
    if (!world.isFloor(Math.floor(x), Math.floor(z))) continue;
    const h = world.groundHeight(x, z);
    if (world.blocked(x, z, h, 0.25, 0.35, 1.6)) continue;
    open++;
    heights[i] = h;
    if (h < room.waterLevel) wet.add(i);
    // Panoramic line of sight to standing eye height, sampled at half metres.
    const n = Math.ceil(2 * Math.hypot(x - ex, z - ez));
    let clear = true;
    for (let k = 1; k < n; k++) {
      const t = k / n, ax = ex + (x - ex) * t, az = ez + (z - ez) * t;
      if (!world.isFloor(Math.floor(ax), Math.floor(az)) || world.groundHeight(ax, az) > eye + (h + 1.6 - eye) * t) {
        clear = false;
        break;
      }
    }
    if (clear) visible++;
  }
  for (const i of wet) for (const s of steps) if (!wet.has(i + s)) bank++;
  const water = wet.size;
  let pools = 0;
  while (wet.size) {
    pools++;
    const q = [wet.values().next().value];
    wet.delete(q[0]);
    for (const i of q) for (const s of steps) if (wet.delete(i + s)) q.push(i + s);
  }
  function distance(dry) {
    const dist = new Int32Array(area).fill(-1), q = [start];
    dist[start] = 0;
    for (const i of q) {
      if (i === end) return dist[i];
      for (const s of steps) {
        const j = i + s;
        if (dist[j] !== -1 || heights[j] < (dry ? room.waterLevel : 0) ||
            Math.abs(heights[i] - heights[j]) > 0.35) continue;
        dist[j] = dist[i] + 1;
        q.push(j);
      }
    }
    return null;
  }
  const walk = distance(false), dry = distance(true);
  assert(walk !== null, 'unreachable deep view ' + seed);
  const ratio = Math.max(w, d) / Math.min(w, d);
  return { seed, w, d, height: room.ceiling, open, water, pools, walk, dry,
    sight: Math.round(100 * visible / open), stairs: room.stairs.length,
    aspect: +ratio.toFixed(2), compactness: +(4 * Math.PI * water / (bank * bank)).toFixed(3) };
}

const samples = Array.from({ length: 256 }, (_, i) => measure(i + 1));
// Invariant to turns and reflections. Scale alone cannot distinguish two
// layouts. Compare the circulation, water and enclosed space together.
const features = samples.map(r => [r.aspect, r.height, r.open / (r.w * r.d), r.water / r.open,
  r.pools, r.compactness, r.sight, r.walk / Math.sqrt(r.open), r.dry === null ? 1 : 1 - r.walk / Math.max(1, r.dry), r.stairs]);
const ranges = features[0].map((_, j) => {
  const values = features.map(row => row[j]);
  return Math.max(...values) - Math.min(...values) || 1;
});
const selected = samples.slice(0, 8);
const distance = (a, b) => features[a.seed - 1].reduce((sum, v, j) =>
  sum + ((v - features[b.seed - 1][j]) / ranges[j]) ** 2, 0);
while (selected.length < 12) {
  const scores = samples.map(a => Math.min(...selected.map(b => distance(a, b))));
  const score = Math.max(...scores);
  assert(score > 0);
  selected.push(samples[scores.indexOf(score)]);
}
if (process.argv.includes('--json')) console.log(JSON.stringify({ selected: selected.map(r => r.seed), samples }));
else {
  console.table(selected);
  console.log('256 seeds. Dry detours:', samples.filter(r => r.dry > r.walk).length,
    'no dry path:', samples.filter(r => r.dry === null).length);
}
