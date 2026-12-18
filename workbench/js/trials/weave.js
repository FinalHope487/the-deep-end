import { recipe, grid } from './grid.js';
import { parseRoom } from '../room.js';
import { weaveV2 } from './weave-v2.js';

// A pair of inhabited banks, linked across a void. Extend the circuit
// horizontally or fold the second crossing above the first.
// Seeds 1-12 stay unchanged; seeds 13+ separate openness and vertical levels.
export function weave(seed) {
  if (seed >= 13) return weaveV2(seed);
  const { pick } = recipe('weave', seed);
  const tier = seed <= 3 ? seed - 1 : pick(0, 2);
  const bend = pick(0, 1), twin = tier === 2 && pick(0, 1);
  const steps = pick(6, 9), high = steps / 2 + 0.25, upper = high + 3;
  const left = pick(6, 8), right = left + pick(8, 19), end = right + pick(4, 7);
  const front = steps + 4, width = pick(2, 5), start = front + width;
  const rear = start + pick(tier === 2 ? 8 : 5, 14), far = rear + pick(3, 5);
  const south = far + steps + 3;
  const ceiling = (tier === 2 ? upper : high) + pick(4, 8);
  const g = grid(end + 1, south + 1), decks = [];
  const objects = [{ type: 'sun', dir: [0.36, -1, 0.24] }];
  const box = (x0, z0, x1, z1, y0, y1, walk = false) => {
    if (!(x0 >= 1 && x0 < x1 && x1 <= end && z0 >= 1 && z0 < z1 && z1 <= south &&
        y0 >= 0 && y0 < y1 && y1 <= ceiling)) throw new Error('Invalid volume for seed ' + seed);
    decks.push({ x0, z0, x1, z1, y0, y1, walk });
  };
  const span = (x, z, x1, z1, y) => box(x, z, x1, z1, y - 0.5, y, true);
  function flight(x, z, dir, y, run) {
    for (let i = 0; i < run * 2; i++) {
      const a = z + dir * i / 2, b = a + dir / 2;
      box(x, Math.min(a, b), x + 3, Math.max(a, b), y, y + (i + 1) / 4, true);
      decks.at(-1).riseDir = dir;
    }
    decks.at(-1).lastTread = true;
  }
  const mid = Math.floor((left + right) / 2);
  // A bent crossing wraps an open light well, leaving water visible
  // from the inside corner. Both ends still land on the same banks.
  if (bend) {
    span(1, front, left, start, high);
    span(right, front, end, start, high);
    span(left - 2, front - 4, left, front, high);
    span(right, front - 4, right + 2, front, high);
    span(left - 2, front - 4 - width, right + 2, front - 4, high);
  } else span(1, front, end, start, high);
  span(right, start, end, far, high);
  flight(1, front - steps, 1, 0.25, steps);
  flight(end - 3, far + steps, -1, 0.25, steps);
  if (tier) {
    span(1, start, left, rear, high);
    span(1, rear, right, far, high);
  }
  if (tier === 2) {
    flight(1, start, 1, high, 6);
    span(1, start + 6, left, rear, upper);
    span(1, rear, end, far, upper);
    if (twin) {
      flight(end - 3, start, 1, high, 6);
      span(end - 3, start + 6, end, rear, upper);
    }
    // A third route crosses perpendicular to the first and projects past it.
    span(mid - 1, front - (bend ? 4 + width : pick(2, 5)), mid + 2, rear, upper);
    box(left - 1, start, left, rear, high, upper - 0.5);
    box(right, rear, right + 1, far - 1, high, upper - 0.5);
  }
  // Carve out a second, low room behind one bank and a slot looking
  // through its facade. Its roof continues the walk along the void.
  const wing = pick(2, right - mid);
  if (!tier) span(right - wing, start, right, far, high);
  const edge = tier ? right : right - wing;
  box(edge, start, edge + 1, rear - 2, 0, high - 0.5);
  box(edge, rear, edge + 1, far, 0, high - 0.5);
  box(left - 1, front, left, start, 0, high - 0.5);
  box(right, front, right + 1, start, 0, high - 0.5);
  if (tier) box(left - 1, rear, left, far, 0, high - 0.5);
  const screen = pick(2, Math.max(2, right - left - 4));
  if (bend) {
    box(left, front - 4 - width, left + screen, front - 3.5 - width, high, tier === 2 ? upper - 0.5 : ceiling);
  } else {
    box(4, front, left + screen, front + 0.5, high, tier === 2 ? upper - 0.5 : ceiling);
  }
  if (!twin) box(right + 1, start + 1, right + 1.5, rear - 2, high, tier === 2 ? upper : ceiling);
  // Recess the outer shell around the entrance and the return pool.
  if (!bend) g.rect(left, 1, pick(1, mid - left), pick(2, front - 3), '#');
  g.rect(1, far, pick(3, left), south - far, '#');
  if (!bend) g.rect(right, 1, end - right, pick(2, front - 3), '#');
  g.rect(1, 1, end - 1, south - 1, '1', g.floor);
  const pool = (x, z, w, d) => g.rect(x, z, w, d, '0', g.floor);
  pool(mid, 4, pick(2, right - mid), far + 1 - 4);
  if (bend) pool(left, 2, mid - left, front - 2);
  pool(left, start, right - left, rear - start);
  pool(left + 1, far, right - left - 1, pick(3, steps + 1));
  if (pick(0, 1)) pool(right, start + 1, end - right - 1, rear - start);
  if (tier === 1) g.rect(mid, start + 1, 1, rear - start - 2, '1', g.floor);
  const sky = (x, z, w, d) => objects.push({ type: 'surfaceOpening', surface: 'ceiling',
    x: [x, x + w - 1], z: [z, z + d - 1] });
  sky(left, start, pick(mid - left, right - left), rear - start);
  sky(left + 1, far + 1, right - left - 1, pick(2, steps));
  sky(mid, 3, right - mid, front - 4);
  const view = (name, x, y, z, look) => objects.push({ type: 'camera', name, pos: [x, y + 1.6, z], look });
  if (tier === 2) view('main', left - 2, 0.25, rear - 1, [mid, high + 0.3, start]);
  else if (tier === 1) view('main', right + 0.5, 0.25, far + 2, [mid, high, start]);
  else view('main', mid + 0.5, 0.25, 2.5, [mid, high * 0.75, start + 2]);
  view('deep', bend ? left - 1 : left + 1, high, bend ? front - 4.8 : start - 0.8, [right, 1.5, rear]);
  if (tier === 2) view('back', mid - 0.5, upper, start + 1, [left - 1, high - 1, rear]);
  else view('back', tier ? right - 1 : edge + 0.5, high, rear + 0.6, [left, 1, start - 1]);
  return { decks, tier, high, upper, front, mid, source: { id: 'trial-weave-' + seed, format: 2,
    unit: 1, ceiling, waterLevel: 0.2, floorStep: 0.25,
    grids: { plan: g.rows(), floor: g.rows(g.floor) }, objects } };
}

// Runtime geometry only. The saved room format stays unchanged.
export function buildWeave(seed) {
  const plan = weave(seed);
  const { source, decks } = plan;
  const room = parseRoom(JSON.stringify(source));
  room.decks = decks;
  room.expectedFloors = plan.floors ?? (plan.tier === 2 ? 3 : 2);
  room.openness = plan.openness ?? null;
  room.deckCells = new Map();
  for (const b of decks) for (let z = Math.floor(b.z0); z < b.z1; z++) {
    for (let x = Math.floor(b.x0); x < b.x1; x++) {
      const k = z * room.w + x;
      if (!room.deckCells.has(k)) room.deckCells.set(k, []);
      room.deckCells.get(k).push(b);
    }
  }
  return room;
}
