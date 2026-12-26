// Does one walk along what one sees? Slanting walls and pool edges are drawn as one line, and the body has to keep to it
// (workbench/js/field-walk.js). node workbench/field-walk-check.mjs [seed,i,j ...]; add --squares to see what it was on the bare tiles
//   along   pushed against a slanting wall one goes on along it: how far one wavers from the line (m), and how fast one gets on
//   rim     the edge of a pool where one can wade in: the feet go down where it is drawn
//   saves   who saved where the square tiles had a floor (an older version) stands on that floor again, and not down in the pool beside it
//   ways    places the body could get to from the start on the square tiles and cannot now
import { readFileSync } from 'node:fs';
import { Field } from '../js/field.js';
import { areaPlan } from '../js/field-areas.js';
import { Player } from '../js/player.js';

const js = new URL('./js/', import.meta.url), v1 = new URL('../js/', import.meta.url), load = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const read = (name, mesh) => readFileSync(new URL(name, js), 'utf8').replaceAll("'/v1js/", `'${v1}`).replaceAll("'./field-mesh.js'", `'${mesh}'`).replaceAll("from './", `from '${js}`);
const mesh = load(read('field-mesh.js')), { outlines } = await import(mesh), { groundOf } = await import(load(read('field-walk.js', mesh)));
const args = process.argv.slice(2), jobs = args.filter((a) => a[0] !== '-'), DT = 1 / 60;
let fails = 0;
const tell = (ok, text) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', text); };
for (const job of jobs.length ? jobs : ['28,0,0', '1,0,0', '7,1,0']) {
  const [seed, i = 0, j = 0] = job.split(',').map(Number), F = Field.from(new Field(seed, areaPlan(i, j)).pack()), O = outlines(F, F.windows);
  const G = args.includes('--squares') ? F : groundOf(F), size = 192, began = performance.now();
  const reached = (s) => s.far < 9999 && s.hi - s.lo >= 1.9 && !(s.wl - s.lo > 1.4);
  const deep = [], slow = [], rim = [], stuck = [];
  let walls = 0, rims = 0;
  for (let z = -size + 3; z < size - 3; z++) for (let x = -size + 3; x < size - 3; x++) for (const s of F.column(x, z)) {
    if (!reached(s) || s.k === 3) continue;
    // a wall, or the edge of a pool too deep to step into: some points on in a line on the slant
    for (const y of [s.lo + 1, s.lo - 0.8]) {
    const v = O.shift(x, z, y), sx = Math.sign(v.x), sz = Math.sign(v.z);
    if (Math.abs(v.x) === 0.25 && Math.abs(v.z) === 0.25 && (x + z) % 2 === 0) {
      const off = sx * (x + v.x) + sz * (z + v.z), on = (n) => { const q = O.shift(x + n * sx, z - n * sz, y); return Math.abs(sx * (x + n * sx + q.x) + sz * (z - n * sz + q.z) - off) < 0.01 && q.moved; };
      const air = (e) => F.column(Math.floor(x + v.x + sx * e), Math.floor(z + v.z + sz * e)).find((t) => Math.abs(t.lo - s.lo) < 0.01), way = air(0.8) && !air(-0.8) ? 1 : air(-0.8) && !air(0.8) ? -1 : 0;
      if (way && [1, 2].every(on)) {
        const p = new Player(), a = [way * sx * Math.SQRT1_2, way * sz * Math.SQRT1_2], t = [sx * Math.SQRT1_2, -sz * Math.SQRT1_2];
        const X = x + v.x + a[0] * 0.7 + t[0] * 0.4, Z = z + v.z + a[1] * 0.7 + t[1] * 0.4;
        p.reset(X, Z, Math.atan2(-(t[0] - a[0] * 0.6), -(t[1] - a[1] * 0.6)), s.lo);
        if (!p.canStand(G, X, Z, s.lo)) continue;
        const far = () => ((p.x - x - v.x) * a[0] + (p.z - z - v.z) * a[1]);
        for (let k = 0; k < 12; k++) p.update(G, DT, { x: 0, z: 1 });
        const from = [p.x, p.z]; let lo = 9, hi = -9;
        for (let k = 0; k < 20; k++) { p.update(G, DT, { x: 0, z: 1 }); lo = Math.min(lo, far()); hi = Math.max(hi, far()); }
        if (Math.abs(p.floorH - s.lo) > 0.01) continue;
        const pace = ((p.x - from[0]) * t[0] + (p.z - from[1]) * t[1]) / (20 * DT) / p.speed;   // (one is slower in water)
        walls++; deep.push(hi - lo); slow.push(pace); if (pace < 0.6 || hi - lo > 0.12) stuck.push([x, z, s.lo.toFixed(1), y > s.lo ? 'wall' : 'pool'].join());
      }
    }
    }
    // the rim of a pool one can wade into: looked for on the line at every tenth of a metre
    const w = O.shift(x, z, s.lo);
    if (s.wl > s.lo + 0.02 && Math.abs(w.x) === 0.25 && Math.abs(w.z) === 0.25) {
      const e = Math.sign(w.x), f = Math.sign(w.z), [n, o] = [[x + 1 * e, z - 1 * f], [x, z]].map(([a, c]) => { const q = O.shift(a, c, s.lo); return [a + q.x, c + q.z, q.moved]; });
      const at = (px, pz) => G.surfaceNear(px, pz, s.lo)?.h, hi = at(o[0] + e * 0.05, o[1] + f * 0.05), lo = at(o[0] - e * 0.05, o[1] - f * 0.05);
      if (n[2] && hi !== undefined && lo !== undefined && Math.abs(Math.abs(e * (n[0] - o[0]) + f * (n[1] - o[1]))) < 0.01) {
        const same = (u, q) => { for (let k = 1; k < 10; k++) { const X = o[0] + (n[0] - o[0]) * (k / 10) + u * e * 0.05, Z = o[1] + (n[1] - o[1]) * (k / 10) + u * f * 0.05; if (at(X, Z) !== q) return false; } return true; };
        rims++; if (hi === lo || !same(1, hi) || !same(-1, lo)) rim.push([x, z, s.lo].join());
      }
    }
  }
  // lost: from the middle of a tile to that of the next, wherever the squares let one go; near a slant it is really walked
  const id = new Map(), up = [], was = [], find = (a, l = up) => { while (l[a] !== a) a = l[a] = l[l[a]]; return a; };
  const node = (x, z, s) => { const k = `${x},${z},${s.lo.toFixed(2)}`; let n = id.get(k); if (n === undefined) { id.set(k, n = up.length); up.push(n); was.push(n); } return n; };
  const bent = (x, z, y) => [0, 1].some((a) => [0, 1].some((c) => O.shift(x + a, z + c, y).moved || O.shift(x + a, z + c, y + 1).moved));
  let tried = 0; const cut = [];
  const open = (x, z, s) => reached(s) && Math.abs(x) < size - 2 && Math.abs(z) < size - 2 && new Player().canStand(F, x + 0.5, z + 0.5, s.lo);
  for (let z = -size + 3; z < size - 3; z++) for (let x = -size + 3; x < size - 3; x++) for (const s of F.column(x, z)) {
    if (!open(x, z, s)) continue;
    node(x, z, s);
    for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) for (const t of F.column(x + dx, z + dz)) {
      if (!open(x + dx, z + dz, t) || Math.abs(t.lo - s.lo) > 0.45) continue;
      if (bent(x, z, s.lo) || bent(x + dx, z + dz, t.lo)) {
        const walk = (W) => { const p = new Player(); p.reset(x + 0.5, z + 0.5, Math.atan2(-dx, -dz), s.lo); for (let k = 0; k < 40; k++) { p.update(W, DT, { x: 0, z: 1 }); if ((p.x - x - 0.5) * dx + (p.z - z - 0.5) * dz > 0.95) return Math.abs(p.floorH - t.lo) < 0.05 || Math.hypot(p.x - x - 0.5 - dx, p.z - z - 0.5 - dz) > 0.3; } return false; };
        tried++;
        const now = walk(G), before = walk(F);
        if (before) { was[find(node(x, z, s), was)] = find(node(x + dx, z + dz, t), was); if (!now) cut.push([x, z, s.lo.toFixed(1), dx, dz].join()); }
        if (!now) continue;
      }
      up[find(node(x, z, s))] = find(node(x + dx, z + dz, t));
      if (!(bent(x, z, s.lo) || bent(x + dx, z + dz, t.lo))) was[find(node(x, z, s), was)] = find(node(x + dx, z + dz, t), was);
    }
  }
  let saves = 0, far = 0; const fell = [];
  for (let z = -size + 3; z < size - 3; z++) for (let x = -size + 3; x < size - 3; x++) for (const s of F.column(x, z)) {
    if (!reached(s) || !bent(x, z, s.lo)) continue;
    for (const u of [0.05, 0.35, 0.65, 0.95]) for (const v of [0.05, 0.35, 0.65, 0.95]) {
      if (!new Player().canStand(F, x + u, z + v, s.lo)) continue;
      const [X, Z] = G.setDown?.(x + u, z + v, s.lo) ?? [x + u, z + v], got = G.surfaceNear(X, Z, s.lo)?.h ?? NaN;
      saves++; far = Math.max(far, Math.hypot(X - x - u, Z - z - v));
      if (!(Math.abs(got - s.lo) < 0.05)) fell.push([x + u, z + v, s.lo.toFixed(1)].join());
    }
  }
  const [a, c] = F.start, home = F.column(Math.floor(a), Math.floor(c)).find((q) => id.has(`${Math.floor(a)},${Math.floor(c)},${q.lo.toFixed(2)}`)), first = node(Math.floor(a), Math.floor(c), home), lost = [...id].filter(([, n]) => find(n) !== find(first) && find(n, was) === find(first, was)).map(([k]) => k);
  const sort = (l) => l.sort((a, b) => a - b), at = (l, q) => l[Math.floor((l.length - 1) * q)] ?? 0;
  sort(deep); sort(slow);
  tell(walls > 20 && at(deep, 0.9) < 0.12, `[${job}] along: ${walls} walls, off the line by ${at(deep, 0.5).toFixed(3)} m, nine of ten under ${at(deep, 0.9).toFixed(3)}, most ${at(deep, 1).toFixed(3)}`);
  tell(at(slow, 0.1) > 0.6, `[${job}] pace along them: ${at(slow, 0.5).toFixed(2)} of the full one, nine of ten over ${at(slow, 0.1).toFixed(2)}, least ${at(slow, 0).toFixed(2)}`);
  tell(rim.length <= rims * 0.05, `[${job}] rim: ${rim.length} of ${rims} go down elsewhere than drawn ${rim.slice(0, 4).join(' ')}`);
  tell(cut.length <= tried * 0.002 && !lost.length, `[${job}] ways: ${tried} walked near slants, ${cut.length} no more straight on ${cut.slice(0, 5).join(' ')}; ${lost.length} of ${id.size} places cut off from the start ${lost.slice(0, 5).join(' ')}`);
  tell(!fell.length && far < 0.7, `[${job}] saves: ${fell.length} of ${saves} stand on another floor ${fell.slice(0, 4).join(' ')}; set down up to ${far.toFixed(2)} m off`);
  if (args.includes('-v')) console.log('     bad', stuck.slice(0, 20).join(' '));
  console.log(`     ${((performance.now() - began) / 1000).toFixed(1)} s`);
}
console.log('FAILS', fails); process.exitCode = fails ? 1 : 0;
