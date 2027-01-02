// STAGE 1, the terrain
// The main line through the finished world of js/field.js, over whatever floors there are: up the winding gallery of one
// landmark, across an upper land, down a long stair to the next. Every other place then knows how far off the line it is and
// which way leads back to it. Each leg keeps off the ground of those before it, as far as that is no great way round. leg, on a
// span of the line: which legs run over it, a bit for each landmark in the order of F.marks, the next for the way on to a gate, and
// then one for each room it goes by. Before it gets to the great hall of an area it goes round by some of its rooms (F.vias): the hall comes last, for after it nothing in
// the area is as large. Places with a name are not on it, but for the few that are dealt to it (js/field-deal.js): they are for those who leave it
import { SIZE, HALF } from './field-size.js';
import { markOf } from './field-areas.js';
import { dealtTo } from './field-deal.js';
import { LOOKS } from './field-looks.js';
import { network, cameBy, reached, trodden } from './field-ways.js';

const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]], UP = 0.451, DOWN = 0.701, HEAD = 1.9, FAR = 9999;   // FAR: no way to the line
const CLIMB = 90;   // so many metres more than past its foot the way over the top of a hall may be: up there one looks down into it, but not for a walk of its own
const SHUN = [12, 6, 3], ROUND = 1.25, SPARE = 24;  // what a step on such ground costs besides, tried in turn; how much longer than the short way a leg may be

const LONG = 680, MOST_LONG = 860, MOST = 4;   // metres of line an area wants, out of its gate and all; sights on it at most

// which of the sights of an area the line goes by, in what order: the sum of the way nearest to LONG, the best of them first
function sightsOf(F, net, got, start, hall, stop, led) {
  const { spans, tile, first, next } = net, M = spans.length, X = (a) => (tile[a] % SIZE) - HALF, Z = (a) => Math.floor(tile[a] / SIZE) - HALF;
  // where one stands to see it: a dry floor one gets to, on its level, about as far off as it wants to be seen from
  const stand = (x, z, y, off, eye) => {
    let best = -1, by = Infinity;
    for (let c = Math.floor(z) - off - 5; c <= z + off + 5; c++) for (let b = Math.floor(x) - off - 5; b <= x + off + 5; b++) {
      if (!F.inside(b, c) || F.foreign[F.at(b, c)]) continue;
      const i = F.at(b, c), d = eye ? Math.hypot(b + 0.5 - eye[0], c + 0.5 - eye[1]) : Math.abs(Math.hypot(b + 0.5 - x, c + 0.5 - z) - off);
      if (d < by) for (let a = first[i]; a < first[i + 1]; a++) if (got[a] && Math.abs(spans[a].lo - y) < 0.5 && !(spans[a].wl - spans[a].lo > 0.6) && !F.blockedBy(b + 0.5, c + 0.5, spans[a].lo) && [0, 1, 2, 3].every((d4) => next[a * 4 + d4] >= 0)) { best = a; by = d; }
    }
    return by < 7 ? best : -1;
  };
  const all = [];
  for (const f of F.forms ?? []) { const named = f.form.includes('-'); if (named && !led.named) continue; const at = f.see ?? [f.x, f.z]; let a = stand(...at, f.y, named ? f.off ?? 9 : 6, f.eye); if (named && a < 0) a = stand(...at, f.y, 14); if (a >= 0) all.push({ a, id: f.form, worth: named ? 22 : 1, kind: named ? 'named' : 'form', x: at[0], z: at[1], y: f.y }); }
  F.reaches.forEach((R, k) => { const rare = LOOKS[R.look]?.rare; if ((rare && !led.rare) || R.form || (!rare && R.up) || F.vast?.of.includes(k)) return; const i = F.inside(Math.floor(R.x), Math.floor(R.z)) ? F.at(Math.floor(R.x), Math.floor(R.z)) : -1, s = i >= 0 && F.own[i] === k ? F.h[i] : NaN, a = s !== s ? -1 : [2, 7, 12].reduce((b, off) => (b >= 0 ? b : stand(R.x, R.z, s, off)), -1); if (a >= 0) all.push({ a, id: rare ? LOOKS[R.look].id : 'room', worth: rare ? 22 : 0.5, kind: rare ? 'rare' : 'room', x: R.x, z: R.z, y: s }); });
  const few = all.sort((p, q) => q.worth - p.worth).filter((p) => !reached(F.marks[0], X(p.a), Z(p.a), 17) && !(F.area?.begins && Math.hypot(X(p.a) - F.start[0], Z(p.a) - F.start[1]) < 40)).slice(0, 10);
  if (!few.length) return [];
  // steps from each of them to everywhere, but not through the great hall: who has been in it is led on, and what was still to come is left out
  const m = F.marks[0], shut = new Uint8Array(M); for (let a = 0; a < M; a++) if (reached(m, X(a), Z(a), 15)) shut[a] = 1;
  const walk = (from) => { const free = shut[from]; const d = new Int32Array(M).fill(1 << 28), up = new Int32Array(M).fill(-1), q = [from]; d[from] = 0; for (const a of q) for (let e = 0; e < 4; e++) { const b = next[a * 4 + e]; if (b >= 0 && (free || !shut[a] || shut[b]) && d[b] === 1 << 28) { d[b] = d[a] + 1; up[b] = a; q.push(b); } } return { d, up }; };
  // the ground a way runs over, in squares of four metres: what two of them share one walks twice
  const over = ({ d, up }, to) => { const s = new Set(); if (d[to] < 1 << 28) for (let a = to; a >= 0; a = up[a]) s.add((X(a) >> 2) * 4096 + (Z(a) >> 2) + Math.round(spans[a].lo / 2.4) * 1e7); return s; };
  const twice = (was, leg) => { let n = 0; for (const c of leg) if (was.has(c)) n += 4; return n; };
  const from = few.map((p) => walk(p.a)), out = walk(start), home = walk(hall), on = stop < 0 ? 0 : home.d[stop], off = stop < 0 ? new Set() : over(home, stop);
  const legs = [...from, out].map((w) => [...few.map((p) => over(w, p.a)), over(w, hall)]), H = few.length, WALKED = 45, PAST = 34, SHORT = 110;
  const fits = (sum) => (sum > LONG ? (sum - LONG) / PAST + Math.max(0, sum - MOST_LONG) / 8 : (LONG - sum) / SHORT);
  let best = { worth: -fits(out.d[hall] + on), list: [] };
  const go = (list, at, long, worth, was) => {
    const last = legs[at < 0 ? H : at][H], sum = long + (at < 0 ? out : from[at]).d[hall] + on, now = worth - fits(sum) - (twice(was, last) + twice(new Set([...was, ...last]), off)) / WALKED;
    if (list.length && sum < 1 << 27 && now > best.worth) best = { worth: now, list };
    if (list.length === MOST) return;
    few.forEach((p, k) => {
      if (list.includes(k) || list.some((q) => Math.hypot(few[q].x - p.x, few[q].z - p.z) < 24)) return;
      const step = (at < 0 ? out : from[at]).d[p.a], leg = legs[at < 0 ? H : at][k]; if (step > (p.worth > 1 ? 700 : 420)) return;
      // (better not two rooms of one kind one after the other)
      go([...list, k], k, long + step, worth + p.worth - (at >= 0 && few[at].id === p.id ? 1 : 0) - twice(was, leg) / WALKED, new Set([...was, ...leg]));
    });
  };
  go([], -1, 0, 0, new Set());
  return best.list.map((k) => few[k]);
}

export function layLine(F) {
  const net = network(F), { spans, tile, first, next } = net, M = spans.length;
  const idAt = (x, z, pick) => { const i = F.at(x, z); let b = -1; for (let a = first[i]; a < first[i + 1]; a++) if (b < 0 || pick(spans[a], spans[b])) b = a; return b; };
  const start = idAt(...F.start, (a, b) => a.lo < b.lo), got = new Uint8Array(M), q = [start];
  got[start] = 1;
  for (const a of q) for (let d = 0; d < 4; d++) { const b = next[a * 4 + d]; if (b >= 0 && !got[b]) { got[b] = 1; q.push(b); } }
  // what a step costs: the middle of broad dry ground is the way to go
  const cost = new Uint8Array(M), cores = F.marks.filter((m) => (m.kind ?? markOf(m.n, F.halls)?.kind) === 'core'), rings = F.marks.filter((m) => (m.kind ?? markOf(m.n, F.halls)?.kind) === 'ring');
  for (let a = 0; a < M; a++) {
    let c = 2;
    for (let d = 0; d < 4; d++) if (next[a * 4 + d] < 0) c += 3;
    const s = spans[a], px = (tile[a] % SIZE) - HALF + 0.5, pz = Math.floor(tile[a] / SIZE) - HALF + 0.5;
    if (s.wl === s.wl) c += s.wl - s.lo > 0.5 ? 3 : 1;
    if (F.mass[tile[a]] !== 1 && s.k === 2) c += 9;
    if (cores.some((core) => Math.hypot(px - core.x, pz - core.z) < 4.5)) c += 200;
    if (rings.some((ring) => Math.hypot(px - ring.x, pz - ring.z) < 5.6)) c += 200;
    cost[a] = c;
  }
  const route = (from, to, old = null, shun = 0) => {
    const best = new Int32Array(M * 4).fill(0x7fffffff), back = new Int32Array(M * 4).fill(-1), buckets = [];
    const put = (k, c) => { (buckets[c] ??= []).push(k); };
    for (let d = 0; d < 4; d++) { best[from * 4 + d] = 0; put(from * 4 + d, 0); }
    for (let c = 0; c < buckets.length; c++) for (const k of buckets[c] ?? []) {
      if (best[k] !== c) continue;
      const a = k >> 2, d = k & 3;
      if (a === to) { const out = []; for (let p = k; p >= 0; p = back[p]) if (out.at(-1) !== p >> 2) out.push(p >> 2); return out.reverse(); }
      for (let e = 0; e < 4; e++) { const b = next[a * 4 + e]; if (b < 0) continue; const w = c + cost[b] + (e === d ? 0 : 14) + (old?.[b] ? shun : 0), t = b * 4 + e; if (w < best[t]) { best[t] = w; back[t] = k; put(t, w); } }
      if (c > 60000) break;
    }
    return [];
  };
  // the places the line leaves aside: it does not run through them either
  const led = F.area ? dealtTo(F.base, F.area.i, F.area.j).led : { named: true, rare: true }, aside = new Set([...(led.named ? [] : (F.forms ?? []).filter((f) => f.form.includes('-')).map((f) => f.k)), ...(led.rare ? [] : F.reaches.flatMap((R, k) => (LOOKS[R.look]?.rare ? [k] : [])))]);
  if (aside.size) for (let a = 0; a < M; a++) if (aside.has(F.own[tile[a]])) cost[a] = Math.min(200, cost[a] + 20);
  F.line = [];
  const track = new Set(), place = (a) => ({ x: (tile[a] % SIZE) - HALF, z: Math.floor(tile[a] / SIZE) - HALF, y: spans[a].lo });
  const came = [];   // where one has been who follows it
  let at = start;
  // the way on that goes least over old ground, of those that are not too long
  const onward = (from, to) => {
    const short = route(from, to);
    if (!came.length || !short.length) return short;
    const old = trodden(net, came, place(from)), again = (leg) => leg.reduce((n, a) => n + old[a], 0), most = Math.max(short.length * ROUND, short.length + SPARE);
    let best = short, n = again(short);
    for (const shun of n > short.length * 0.1 ? SHUN : []) { const leg = route(from, to, old, shun), k = again(leg); if (leg.length <= most && k < n) { best = leg; n = k; } }
    return best;
  };
  const walked = (n, leg) => { for (const a of leg) { cost[a] = 1; if (F.marks.length) spans[a].leg = (spans[a].leg ?? 0) | (1 << n); } };
  const stopAt = F.marks.length === 1 && F.stops?.length ? idAt(F.stops[0].x, F.stops[0].z, (a, b) => a.lo < b.lo) : -1;
  F.vias = [];
  F.marks.forEach((m, n) => {
    // some landmarks are reached at the top of their gallery, the others at the foot (js/field-areas.js ROUTE / HALLS)
    let to = -1;
    const S = F.shafts[n], info = markOf(m.n, F.halls), kind = m.kind ?? info?.kind;
    if (info?.top) for (let z = S.z; z < S.z + S.w; z++) for (let x = S.x; x < S.x + S.w; x++) { const i = F.at(x, z); for (let a = first[i]; a < first[i + 1]; a++) if (got[a] && spans[a].k === 3 && next[a * 4] >= 0 && next[a * 4 + 1] >= 0 && next[a * 4 + 2] >= 0 && next[a * 4 + 3] >= 0 && (to < 0 || spans[a].lo > spans[to].lo)) to = a; }
    const top = to; to = -1;
    // (where no gallery has come about, or it is a long way round: at the foot, and beside the thick core/ring or at the abyss diving-board entry)
    if (kind === 'abyss' && m.hall?.board) {
      const b = m.hall.board;
      const id = idAt(b.entryX, b.entryZ, (p, q) => Math.abs(p.lo - m.hall.y0) < Math.abs(q.lo - m.hall.y0));
      if (id >= 0 && got[id]) to = id;
    }
    if (to < 0) for (const [a, c] of kind === 'core' || kind === 'ring' ? [[6, 0], [-6, 0], [0, 6], [0, -6], [5, 5], [-5, 5], [5, -5], [-5, -5]] : kind === 'abyss' ? [[10, 0], [-10, 0], [0, 10], [0, -10], [9, 9], [-9, 9], [9, -9], [-9, -9]] : []) { const id = idAt(m.x + a, m.z + c, (p, q) => p.lo < q.lo); if (id >= 0 && got[id]) { to = id; break; } }
    if (to < 0) to = idAt(m.x, m.z, (a, b) => a.lo < b.lo);
    if (top >= 0) {
      const on = stopAt, by = (a) => { const r = route(at, a).length, s = on < 0 ? 1 : route(a, on).length; return r && s ? r + s : Infinity; };
      if (by(top) <= by(to) + CLIMB) to = top;
    }
    const plain = !n && F.area ? cost.slice() : null;
    if (plain) for (let a = 0; a < M; a++) { const { x, z } = place(a); if (reached(m, x, z, 15)) cost[a] = 200; }
    if (!n && F.area) for (const p of sightsOf(F, net, got, at, to, stopAt, led)) {
      const leg = onward(at, p.a);
      if (!leg.length) continue;
      walked(F.marks.length + 1 + F.vias.length, leg); came.push(...leg.map(place)); F.line.push(...(F.line.length ? leg.slice(1) : leg)); at = p.a;
      F.vias.push({ id: p.id, kind: p.kind, ...place(p.a), see: [p.x, p.z], step: F.line.length - 1 });
    }
    if (plain) for (let a = 0; a < M; a++) { const { x, z } = place(a); if (reached(m, x, z, 15) && cost[a] === 200) cost[a] = plain[a]; }
    const leg = onward(at, to);
    // where it comes back it runs in its own track, not beside it
    for (const a of leg) for (let d = 0; d < 4; d++) { const b = next[a * 4 + d]; if (b >= 0) for (const c of [b, next[b * 4 + ((d + 1) % 4)], next[b * 4 + d]]) if (c >= 0 && !track.has(c)) { track.add(c); cost[c] = Math.min(200, cost[c] + 12); } }
    walked(n, leg); came.push(...cameBy(m, leg.map(place)));
    // (the signs lead over the border by the nearest gate, the line by one: to the first landmark one may have come from any of them)
    if (!n && F.from) {
      F.byways = F.gates.filter((g) => g !== F.from && String(g.dir) === String(F.from.dir)).flatMap((g) => { const id = idAt(g.x, g.z, (a, b) => a.lo < b.lo); return got[id] ? cameBy(m, route(id, to).map(place)) : []; });
      came.push(...F.byways);
    }
    if (leg.length) { F.line.push(...(F.line.length ? leg.slice(1) : leg)); at = to; }
    m.step = F.line.length - 1; m.at = [(tile[to] % SIZE) - HALF, spans[to].lo, Math.floor(tile[to] / SIZE) - HALF];
  });
  for (const g of F.stops ?? []) { const to = idAt(g.x, g.z, (a, b) => a.lo < b.lo), leg = F.marks.length ? onward(at, to) : route(at, to); walked(F.marks.length, leg); if (leg.length) { F.line.push(...(F.line.length ? leg.slice(1) : leg)); at = to; } }
  // how far everything is from the line, and the direction home
  const ring = [...new Set(F.line)];
  for (const s of spans) { s.far = FAR; s.home = -1; s.line = false; }
  for (const a of ring) { spans[a].far = 0; spans[a].line = true; }
  for (const a of ring) for (let d = 0; d < 4; d++) { const b = next[a * 4 + d]; if (b >= 0 && spans[b].far === FAR && next[b * 4 + ((d + 2) % 4)] === a) { spans[b].far = spans[a].far + 1; spans[b].home = (d + 2) % 4; ring.push(b); } }
  F.line = F.line.map(place);
}
