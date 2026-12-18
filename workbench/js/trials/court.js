import { rng } from '../rng.js';
import { grid } from './grid.js';

// Grow a connected set of spaces. A contact can stay blind, carry a dry
// crossing or share water. Dimensions are assigned only after the graph.
function grow(int) {
  const nodes = [{ x: 0, z: 0 }], edges = [];
  const count = int(2, 6);
  const at = (x, z) => nodes.find(n => n.x === x && n.z === z);
  while (nodes.length < count) {
    const frontier = [];
    for (const a of nodes) {
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = a.x + dx, z = a.z + dz;
        if (!at(x, z) && nodes.every(n => Math.abs(n.x - x) < 3 && Math.abs(n.z - z) < 3))
          frontier.push({ a, b: { x, z } });
      }
    }
    const { a, b } = frontier[int(0, frontier.length - 1)];
    nodes.push(b);
    edges.push({ a, b, wet: nodes.length === 2 || int(0, 3) !== 0 });
  }
  for (const a of nodes) for (const b of nodes) {
    if (b.x - a.x + b.z - a.z !== 1 || (a.x !== b.x && a.z !== b.z)) continue;
    if (!edges.some(e => (e.a === a && e.b === b) || (e.a === b && e.b === a)) && int(0, 1))
      edges.push({ a, b, wet: Boolean(int(0, 1)) });
  }
  return { nodes, edges };
}

export function court(seed) {
  if (!Number.isSafeInteger(seed) || seed < 1) throw new RangeError('Invalid court seed');
  const random = rng('court', seed);
  const int = (lo, hi) => lo + Math.floor(random() * (hi - lo + 1));
  const { nodes, edges } = grow(int);
  const raised = Boolean(int(0, 1));
  const ceiling = int(raised ? 6 : 4, 9);
  const rim = raised ? int(4, 7) : 0;
  const objects = [{ type: 'sun', dir: [0.36, -1, 0.24] }];
  function size(axis, offset) {
    const values = [...new Set(nodes.map(n => n[axis]))].sort((a, b) => a - b);
    let start = 1 + offset;
    for (const v of values) {
      const length = int(values.length === 1 ? 16 : 10, Math.floor(40 / values.length));
      const pad = int(2, Math.min(5, Math.floor((length - 5) / 2)));
      for (const n of nodes.filter(n => n[axis] === v)) {
        n[axis + 'Span'] = { start, length, pad };
      }
      start += length;
    }
    return start + 1;
  }
  const w = size('x', 0), d = size('z', rim), g = grid(w, d);
  const carve = (x, z, width, depth, digit) => {
    g.rect(x, z, width, depth, '.');
    g.rect(x, z, width, depth, digit, g.floor);
  };
  g.rect(0, 0, w, d, '#');
  // Outer edges can recede. Two adjoining spaces keep a solid seam
  // until an edge opens it. Pool margins leave a walkable bank.
  for (const n of nodes) {
    const { xSpan: x, zSpan: z } = n;
    const inset = (axis, delta, span) => nodes.some(m =>
      m.x === n.x + (axis === 'x' ? delta : 0) && m.z === n.z + (axis === 'z' ? delta : 0))
      ? 1 : int(0, span.pad - 1);
    const left = inset('x', -1, x), top = inset('z', -1, z);
    const right = inset('x', 1, x), bottom = inset('z', 1, z);
    carve(x.start + left, z.start + top, x.length - left - right, z.length - top - bottom, '1');
    const px = x.start + x.pad, pz = z.start + z.pad;
    const pw = x.length - 2 * x.pad, pd = z.length - 2 * z.pad;
    carve(px, pz, pw, pd, '0');
    n.center = [px + pw / 2, pz + pd / 2];
    n.bank = [px - 0.5, pz - 0.5];
    const round = int(0, 1) && Math.min(pw, pd) >= 5;
    const sx = round ? Math.min(pw, pd, 9) : int(2, pw);
    const sz = round ? sx : int(2, pd);
    const ox = px + int(0, pw - sx), oz = pz + int(0, pd - sz);
    const island = pw >= 10 && pd >= 10 && int(0, 1);
    if (island) {
      const iw = int(3, pw - 6), id = int(3, pd - 6);
      g.rect(px + 3, pz + pd - id - 3, iw, id, '#');
      objects.push({ type: 'surfaceOpening', surface: 'ceiling',
        x: [px, px + pw - 1], z: [pz, pz + 1] });
      n.center = [px + pw / 2, pz + 1.5];
    } else if (n === nodes[0] || int(0, 3)) objects.push({ type: 'surfaceOpening', surface: 'ceiling',
      x: [ox, ox + sx - 1], z: [oz, oz + sz - 1], round: Boolean(round) });
    // Colonnades occupy one continuous stretch of the outer promenade.
    if (x.pad - right >= 3 && pd >= 8 && !nodes.some(m => m.x === n.x + 1 && m.z === n.z)) {
      for (let j = 2; j <= pd - 1; j += 5) objects.push({ type: 'column', shape: 'round',
        center: [px + pw + 1.5, pz + j], baseSize: 1.2, topSize: 1.2, height: ceiling - 0.3 });
    }
  }
  for (const { a, b, wet } of edges) {
    const alongX = a.x !== b.x;
    const cross = alongX ? a.zSpan : a.xSpan;
    const [lo, hi] = (alongX ? [a.xSpan, b.xSpan] : [a.zSpan, b.zSpan]).sort((p, q) => p.start - q.start);
    const span = cross.length - 2 * cross.pad;
    const width = int(3, span);
    const offset = cross.start + cross.pad + int(0, span - width);
    const join = (from, breadth, digit) => {
      const begin = hi.start - lo.pad, length = lo.pad + hi.pad;
      if (alongX) carve(begin, from, length, breadth, digit);
      else carve(from, begin, breadth, length, digit);
    };
    const margin = int(1, cross.pad - 1);
    join(offset - margin, width + margin * 2, '1');
    if (wet) join(offset, width, '0');
    if (a === nodes[0] && !a.entry) {
      const across = offset + width / 2;
      const axis = alongX ? a.xSpan : a.zSpan;
      const from = axis === lo ? lo.start + lo.pad - 0.5 : hi.start + hi.length - hi.pad + 0.5;
      a.entry = alongX ? [from, across] : [across, from];
      a.target = alongX ? [hi.start, across] : [across, hi.start];
    }
  }

  const view = (name, pos, target, y = 1.9) => objects.push({ type: 'camera', name,
    pos: [pos[0], y, pos[1]], look: [target[0], 1.2, target[1]] });
  const first = nodes[0], last = nodes.at(-1);
  const [ex, ez] = first.entry;
  const entry = g.floor[Math.floor(ez)][Math.floor(ex)] === '1' ? first.entry : first.bank;
  view('main', entry, sightline(g, entry, first.target));
  view('deep', last.bank, last.center);
  if (raised) {
    const north = nodes.filter(n => n.zSpan.start === 1 + rim);
    const anchor = north[int(0, north.length - 1)];
    const x = anchor.xSpan.start, length = anchor.xSpan.length;
    const steps = 8, side = int(0, 1);
    const z = 1 + rim;
    // Extend the northern bank into a high overlook with a dry return.
    carve(x, 1, length, rim, '9');
    carve(x + 1, z, length - 2, anchor.zSpan.pad, '1');
    const sx = side ? x + length - steps - 1 : x + 1;
    carve(sx, z - 3, steps, 3, '1');
    objects.push({ type: 'stairs', x: [sx, sx + steps - 1], z: [z - 3, z - 1],
      dir: side ? 'W' : 'E', from: 0.3, to: 2.7, steps });
    carve(side ? sx + steps : x, z - 3, 1, 4, '1');
    view('back', [side ? x + 0.5 : x + length - 0.5, z - 1.5], anchor.center, 4.3);
  } else {
    const n = nodes[1];
    view('back', [n.xSpan.start + n.xSpan.length - n.xSpan.pad + 0.5,
      n.zSpan.start + n.zSpan.length - n.zSpan.pad + 0.5], first.target);
  }
  return { id: `trial-court-${seed}`, format: 2, unit: 1, ceiling, waterLevel: 0.25, floorStep: 0.3,
    grids: { plan: g.rows(), floor: g.rows(g.floor) }, objects };
}

// An island can hide a planned connection. Keep its edge in frame while
// looking down the longest visible stretch of water on either side.
function sightline(g, [x, z], target) {
  const dx = target[0] - x, dz = target[1] - z;
  const heading = Math.atan2(dz, dx);
  let best = 0, look = target;
  for (const turn of [0, -20, 20, -40, 40, -60, 60, -80, 80]) {
    const angle = heading + turn * Math.PI / 180;
    let water = 0;
    for (let r = 0.25; ; r += 0.25) {
      const a = x + r * Math.cos(angle), b = z + r * Math.sin(angle);
      const i = Math.floor(a), j = Math.floor(b);
      if (g.plan[j][i] === '#') break;
      if (!turn && r >= Math.hypot(dx, dz)) return target;
      if (g.floor[j][i] === '0') water += 0.25;
      const score = water + r / 4;
      if (score > best) {
        best = score;
        look = [a, b];
      }
    }
  }
  return look;
}
