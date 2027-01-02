// Five-hall + exit main-line check across areas (0,0)..(4,0). Pure Node, no browser.
// Usage: node workbench/field-marks-check.mjs [seed ...]   default 28 42 7 (plus seed 28 with inverted in slot 2); max 2 children
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Field } from '../js/field.js';
import { World } from '../js/field-world.js';
import { areaPlan, ROUTE, MARK_COUNT, HALL_COUNT, EXIT_MARK, DEFAULT_HALLS, hallKind, parseHalls, isDefaultHalls, sideTo } from '../js/field-areas.js';
import { areaKey } from './js/field-kept.js';

const SEEDS = [28, 42, 7], PARALLEL = 2;
const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const UP = 0.451, DOWN = 0.701, HEAD = 1.9 - 1e-4, MIN_DIST = 120;
const AREAS = [...new Set(ROUTE.map((r) => r.area.join()))].map((s) => s.split(',').map(Number));

// BFS walkability check inside a small box around (cx, cz) on world W
function walkReach(W, startX, startZ, startY, cx, cz, half) {
  const key = (x, z, y) => `${x},${z},${Math.round(y * 10)}`;
  const startSpan = W.column(startX, startZ).find((s) => Math.abs(s.lo - startY) < 0.05);
  if (!startSpan || W.blockedBy(startX + 0.5, startZ + 0.5, startSpan.lo)) return new Map();
  const seen = new Map([[key(startX, startZ, startSpan.lo), [startX, startZ, startSpan]]]);
  const q = [[startX, startZ, startSpan]];
  for (const [x, z, s] of q) {
    for (const [dx, dz] of D4) {
      const X = x + dx, Z = z + dz;
      if (Math.abs(X - cx) > half || Math.abs(Z - cz) > half) continue;
      for (const t of W.column(X, Z)) {
        const dy = t.lo - s.lo;
        if (dy > UP || -dy > DOWN || Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) < HEAD) continue;
        if (W.blockedBy(X + 0.5, Z + 0.5, t.lo)) continue;
        const k = key(X, Z, t.lo);
        if (!seen.has(k)) { seen.set(k, [X, Z, t]); q.push([X, Z, t]); }
      }
    }
  }
  return seen;
}

function runJob(seed, hallsArg = null) {
  const halls = hallsArg ? parseHalls(hallsArg) : DEFAULT_HALLS;
  const tag = isDefaultHalls(halls) ? `${seed}` : `${seed}:${halls.join(',')}`;
  const lines = [], say = (ok, name, text) => lines.push(`${ok === null ? 'INFO' : ok ? 'PASS' : 'FAIL'} [${tag}] ${name}: ${text}`);
  const t0 = Date.now();
  const areas = AREAS.map(([i, j]) => Field.from(structuredClone(new Field(seed, areaPlan(i, j, halls)).pack())));

  // 1. Each area loaded alone: own marks found by n (not by array index)
  const soloBad = [];
  for (const A of areas) {
    const W1 = new World();
    W1.add(A);
    const want = ROUTE.filter((r) => r.area[0] === A.area.i && r.area[1] === A.area.j).map((r) => r.n);
    const got = W1.marks.map((m) => m.n);
    if (String(got) !== String(want)) soloBad.push(`(${A.area.i},${A.area.j}) got [${got}] want [${want}]`);
    for (const n of want) {
      const m = W1.marks.find((q) => q.n === n);
      if (!m || !Number.isFinite(m.x) || !Number.isFinite(m.z) || !Number.isFinite(m.y) || !m.at) soloBad.push(`(${A.area.i},${A.area.j}) missing mark ${n}`);
      else if (W1.areaAt(m.x, m.z) !== A) soloBad.push(`(${A.area.i},${A.area.j}) mark ${n} at (${m.x},${m.z}) outside own area`);
      for (const r of ROUTE) {
        const s = sideTo(A.area.i, A.area.j, r.n);
        const expect = r.area[0] === A.area.i && r.area[1] === A.area.j ? null : [Math.sign(r.area[0] - A.area.i), Math.sign(r.area[1] - A.area.j)];
        if (String(s) !== String(expect)) soloBad.push(`sideTo(${A.area.i},${A.area.j},${r.n})=${JSON.stringify(s)} want ${JSON.stringify(expect)}`);
      }
    }
  }
  say(!soloBad.length, 'solo load by n', soloBad.length ? soloBad.slice(0, 4).join(' / ') : `all ${areas.length} areas resolve their own marks by n`);

  // 2. Full 5-area world: all 6 marks in their expected areas and kinds
  const W = new World();
  for (const A of areas) W.add(A);
  const placeBad = [];
  if (W.marks.length !== MARK_COUNT) placeBad.push(`count ${W.marks.length} !== ${MARK_COUNT}`);
  for (const r of ROUTE) {
    const m = W.marks.find((q) => q.n === r.n), expect = W.get(...r.area), kind = hallKind(r.n, halls);
    if (!m) { placeBad.push(`missing n=${r.n}`); continue; }
    if (m.of !== expect || W.areaAt(m.x, m.z) !== expect) placeBad.push(`n=${r.n} in (${m.of?.area.i},${m.of?.area.j}) want (${r.area})`);
    if (m.kind !== kind) placeBad.push(`n=${r.n} kind=${m.kind} want ${kind}`);
    const cols = W.columns.filter((c) => c.of === expect && Math.hypot(c.x - m.x, c.z - m.z) < 6 && ['core', 'hung', 'mark'].includes(c.kind));
    if (kind === 'core') {
      if (!cols.some((c) => c.kind === 'core')) placeBad.push(`n=${r.n} missing core`);
      if (!m.hall || m.hall.rIn * 2 < 3) placeBad.push(`n=${r.n} core inner diameter ${(m.hall?.rIn ?? 0) * 2} < 3 m`);
    }
    if (kind === 'skylight') {
      if (cols.some((c) => c.kind === 'hung')) placeBad.push(`n=${r.n} skylight still has old funnel`);
      if (!m.hall || m.hall.skyR < 5) placeBad.push(`n=${r.n} skylight skyR ${m.hall?.skyR} < 5 m`);
      const center = W.column(m.x, m.z)[0];
      if (!center || !(center.wl > center.lo + 0.05)) placeBad.push(`n=${r.n} skylight missing central water pool`);
    }
    if (kind === 'inverted') {
      if (cols.length) placeBad.push(`n=${r.n} inverted has ${cols.length} mark columns`);
      if (!m.hall || m.hall.poolHx < 4 || m.hall.poolHz < 4 || !(m.hall.waterY > m.hall.deckY) || !(m.hall.bedY > m.hall.waterY)) placeBad.push(`n=${r.n} inverted invalid pool dimensions`);
      if (W.lamps.some((l) => l.of === expect && l.kind === 'sky' && Math.hypot(l.x - m.x, l.z - m.z) < 8)) placeBad.push(`n=${r.n} inverted should not have central skylight`);
      let wetGround = 0;
      for (let dz = -10; dz <= 10; dz++) for (let dx = -10; dx <= 10; dx++) {
        const g = W.column(m.x + dx, m.z + dz)[0];
        if (g && g.wl > g.lo + 0.02) wetGround++;
      }
      if (wetGround) placeBad.push(`n=${r.n} inverted ground has ${wetGround} wet tiles`);
    }
    if (kind === 'broken') {
      if (cols.length) placeBad.push(`n=${r.n} broken has ${cols.length} mark columns`);
      if (W.lamps.some((l) => l.of === expect && l.kind === 'sky' && Math.hypot(l.x - m.x, l.z - m.z) < 10)) placeBad.push(`n=${r.n} broken should not have central skylight`);
      if (!m.hall || (m.hall.stairs?.length ?? 0) < 3 || (m.hall.balconies?.length ?? 0) < 2 || (m.hall.voids?.length ?? 0) < 3) {
        placeBad.push(`n=${r.n} broken missing features (stairs=${m.hall?.stairs?.length ?? 0}, balc=${m.hall?.balconies?.length ?? 0}, voids=${m.hall?.voids?.length ?? 0})`);
      }
    }
    if (kind === 'abyss') {
      if (cols.length) placeBad.push(`n=${r.n} abyss has ${cols.length} mark columns`);
      if (W.lamps.some((l) => l.of === expect && l.kind === 'sky' && Math.hypot(l.x - m.x, l.z - m.z) < 10)) placeBad.push(`n=${r.n} abyss should not have central skylight`);
      if (!m.hall?.board || !(m.hall.arches?.length >= 2)) placeBad.push(`n=${r.n} abyss missing diving board or sunken arches`);
      let deepCount = 0;
      for (let dz = -8; dz < 8; dz++) for (let dx = -8; dx < 8; dx++) {
        const g = W.column(m.x + dx, m.z + dz)[0];
        if (g && g.wl > g.lo + 3.0) deepCount++;
      }
      if (deepCount < 120) placeBad.push(`n=${r.n} abyss deep pool too small (${deepCount} tiles)`);
    }
    if (kind === 'ring') {
      if (!m.ring?.length || !cols.some((c) => c.kind === 'mark')) placeBad.push(`n=${r.n} missing ring`);
      const pit = W.columns.find((c) => c.of === expect && c.kind === 'pit' && Math.hypot(c.x - m.x, c.z - m.z) < 1);
      if (!pit || !m.hall || !(m.hall.poolR >= 2.0) || !(pit.top - pit.y0 >= 6.0)) placeBad.push(`n=${r.n} ring missing deep central black pool`);
    }
    if (kind === 'exit' && !m.out && !cols.some((c) => c.gate)) placeBad.push(`n=${r.n} missing exit`);
  }
  say(!placeBad.length, 'marks placement', placeBad.length ? placeBad.slice(0, 4).join(' / ') : `${W.marks.length} marks (${halls.join(',')}) in expected areas`);

  // 2b. Hall traversal checks: core walk-in & walk-out, and winding gallery reachability
  const hallBad = [];
  for (const r of ROUTE) {
    if (r.exit) continue;
    const m = W.marks.find((q) => q.n === r.n), kind = hallKind(r.n, halls);
    if (!m) continue;
    const foot = W.column(m.x, m.z)[0];
    if (!foot) { hallBad.push(`n=${r.n} no ground span`); continue; }
    if (kind === 'core' && m.hall) {
      // Find a ground tile outside the core (distance 4..8 m), walk into core interior, then walk back out
      let outTile = null;
      for (let rad = 5; rad <= 8 && !outTile; rad++) for (const [dx, dz] of D4) {
        const X = m.x + dx * rad, Z = m.z + dz * rad;
        const s = W.column(X, Z).find((q) => Math.abs(q.lo - foot.lo) < 0.45 && q.hi - q.lo >= HEAD);
        if (s && !W.blockedBy(X + 0.5, Z + 0.5, s.lo)) { outTile = [X, Z, s.lo]; break; }
      }
      if (!outTile) hallBad.push(`core n=${r.n} no ground tile outside`);
      else {
        const fromOut = walkReach(W, outTile[0], outTile[1], outTile[2], m.x, m.z, 13);
        const inside = [...fromOut.values()].find(([x, z, s]) => Math.abs(s.lo - foot.lo) < 0.45 && Math.hypot(x + 0.5 - m.x, z + 0.5 - m.z) < m.hall.rIn - 0.3);
        if (!inside) hallBad.push(`core n=${r.n} cannot walk into hollow center`);
        else {
          const fromIn = walkReach(W, inside[0], inside[1], inside[2].lo, m.x, m.z, 13);
          const backOut = [...fromIn.values()].some(([x, z]) => x === outTile[0] && z === outTile[1]);
          if (!backOut) hallBad.push(`core n=${r.n} trapped inside hollow center`);
        }
        // Solid wall opposite the doorway must block
        const opp = m.hall.doorAngle + Math.PI, rMid = (m.hall.rIn + m.hall.rOut) / 2;
        if (!W.blockedBy(m.x + Math.cos(opp) * rMid, m.z + Math.sin(opp) * rMid, foot.lo)) hallBad.push(`core n=${r.n} solid wall opposite door not blocking`);
      }
    }
    // Winding gallery continuity: verify shaft stairs (k===3) are reachable from the area start and climb smoothly
    const A = m.of, got = A.reach(true), lx = m.x - A.ox, lz = m.z - A.oz;
    let totalK3 = 0, reachK3 = 0, topStair = -Infinity;
    for (let dz = -13; dz <= 13; dz++) for (let dx = -13; dx <= 13; dx++) {
      const X = lx + dx, Z = lz + dz;
      if (!A.inside(X, Z)) continue;
      const i = A.at(X, Z), col = A.column(X, Z);
      col.forEach((s, n) => {
        if (s.k !== 3) return;
        totalK3++;
        if (got[i] >>> n & 1) { reachK3++; topStair = Math.max(topStair, s.lo); }
      });
    }
    if (totalK3 > 0 && (!reachK3 || topStair < foot.lo + 4)) {
      hallBad.push(`n=${r.n} (${kind}) winding gallery unreachable (${reachK3}/${totalK3} tiles, top ${topStair})`);
    }
    if (kind === 'broken' && m.hall) {
      const toLocal = (d, wallOff, u, inn) => {
        const [dx, dz] = D4[d], ux = -dz, uz = dx;
        return [lx + (dx ? wallOff - dx * inn : ux * u), lz + (dz ? wallOff - dz * inn : uz * u)];
      };
      const checkUnreachable = (label, d, wallOff, u0, u1, proj, ya, yb) => {
        if (ya < foot.lo + 2.8) { hallBad.push(`broken n=${r.n} ${label} starts too low (${ya.toFixed(1)} vs foot ${foot.lo.toFixed(1)})`); return; }
        const pts = [toLocal(d, wallOff, u0, 0), toLocal(d, wallOff, u1, 0), toLocal(d, wallOff, u0, proj), toLocal(d, wallOff, u1, proj)];
        const x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0]));
        const z0 = Math.min(...pts.map((p) => p[1])), z1 = Math.max(...pts.map((p) => p[1]));
        for (let Z = Math.floor(z0 - 1.4); Z <= Math.floor(z1 + 1.4); Z++) {
          for (let X = Math.floor(x0 - 1.4); X <= Math.floor(x1 + 1.4); X++) {
            if (!A.inside(X, Z)) continue;
            const i = A.at(X, Z), col = A.column(X, Z);
            col.forEach((s, idx) => {
              if ((got[i] >>> idx & 1) && s.lo >= ya - 1.8 && s.lo <= yb + 1.8) {
                hallBad.push(`broken n=${r.n} ${label} reachable near (${X},${s.lo.toFixed(1)},${Z})`);
              }
            });
          }
        }
      };
      (m.hall.stairs ?? []).forEach((st, idx) => checkUnreachable(`stair#${idx}`, st.d, st.wallOff, st.u0, st.u1, st.proj, st.y0, st.y1));
      (m.hall.balconies ?? []).forEach((b, idx) => checkUnreachable(`balcony#${idx}`, b.d, b.wallOff, b.u0, b.u1, b.proj, b.y - 0.36, b.y));
      // Every dark upper void must sit against solid rock (impossible to walk into)
      for (const [idx, v] of (m.hall.voids ?? []).entries()) {
        const [bx, bz] = toLocal(v.d, v.wallOff, (v.u0 + v.u1) / 2, -0.5);
        const X = Math.floor(bx), Z = Math.floor(bz);
        if (A.inside(X, Z) && A.column(X, Z).some((s) => s.lo < v.y1 - 0.2 && s.hi > v.y0 + 0.2)) {
          hallBad.push(`broken n=${r.n} void#${idx} not backed by solid wall`);
        }
      }
    }
    if (kind === 'ring' && m.hall) {
      // Black central pool must block entry and never trap the player; main line must route around it
      const rPool = m.hall.poolR ?? 2.8;
      if (!W.blockedBy(m.x, m.z, foot.lo)) hallBad.push(`ring n=${r.n} black pool center not blocked`);
      let outTile = null;
      for (let rad = 6; rad <= 10 && !outTile; rad++) for (const [dx, dz] of D4) {
        const X = m.x + dx * rad, Z = m.z + dz * rad;
        const s = W.column(X, Z).find((q) => Math.abs(q.lo - foot.lo) < 0.45 && q.hi - q.lo >= HEAD);
        if (s && !W.blockedBy(X + 0.5, Z + 0.5, s.lo)) { outTile = [X, Z, s.lo]; break; }
      }
      if (!outTile) hallBad.push(`ring n=${r.n} no ground tile outside ring`);
      else {
        const fromOut = walkReach(W, outTile[0], outTile[1], outTile[2], m.x, m.z, 13);
        const inPool = [...fromOut.values()].find(([x, z, s]) => Math.abs(s.lo - foot.lo) < 0.6 && Math.hypot(x + 0.5 - m.x, z + 0.5 - m.z) < rPool - 0.35);
        if (inPool) hallBad.push(`ring n=${r.n} player can walk into black pool at (${inPool[0]},${inPool[1]})`);
      }
      const lineInPool = W.line.find((p) => Math.abs(p.y - foot.lo) < 1.2 && Math.hypot(p.x + 0.5 - m.x, p.z + 0.5 - m.z) < rPool - 0.1);
      if (lineInPool) hallBad.push(`ring n=${r.n} main line crosses black pool at (${lineInPool.x},${lineInPool.z})`);
    }
    if (kind === 'abyss' && m.hall?.board) {
      // Deep pool must be unenterable (no trap), while the white diving board is walkable up to its railed tip and back down
      const H = m.hall, b = H.board, ex = b.entryX + A.ox, ez = b.entryZ + A.oz, tx = b.tipX + A.ox, tz = b.tipZ + A.oz;
      const fromEntry = walkReach(W, ex, ez, H.y0, m.x, m.z, 13);
      const inDeep = [...fromEntry.values()].find(([, , s]) => s.lo <= H.bed + 0.5);
      if (inDeep) hallBad.push(`abyss n=${r.n} player can walk into deep pool at (${inDeep[0]},${inDeep[1]})`);
      const onTip = [...fromEntry.values()].find(([x, z, s]) => x === tx && z === tz && Math.abs(s.lo - b.deckY) < 0.1);
      if (!onTip) hallBad.push(`abyss n=${r.n} cannot walk up diving board to tip (${tx},${b.deckY},${tz})`);
      else {
        const backDown = walkReach(W, tx, tz, onTip[2].lo, m.x, m.z, 13);
        const backEntry = [...backDown.values()].some(([x, z, s]) => x === ex && z === ez && Math.abs(s.lo - H.y0) < 0.1);
        if (!backEntry) hallBad.push(`abyss n=${r.n} trapped on diving board tip`);
      }
    }
  }
  say(!hallBad.length, 'hall interiors & galleries', hallBad.length ? hallBad.slice(0, 4).join(' / ') : 'core walk-in/out ok, ring black pool & abyss deep pool unenterable, abyss board walkable, broken ledges/voids unreachable, all winding galleries navigable');

  // 3. Adjacent hall straight-line distances >= 120 m (too near and one sees the next from the last; the ways are kept short on purpose), z-staggering, and the way out in the last hall: one leaps off its board
  const distBad = [], dists = [];
  for (let n = 0; n + 1 < HALL_COUNT; n++) {
    const a = W.marks.find((q) => q.n === n), b = W.marks.find((q) => q.n === n + 1);
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    dists.push(`${n}->${n + 1}: ${d.toFixed(1)}m (z ${a.z}/${b.z})`);
    if (d < MIN_DIST) distBad.push(`${n}->${n + 1} is ${d.toFixed(1)} m (<${MIN_DIST})`);
    if (Math.sign(a.z) === 0 || Math.sign(b.z) === 0 || Math.sign(a.z) !== -Math.sign(b.z)) distBad.push(`${n}->${n + 1} z not staggered (${a.z}, ${b.z})`);
  }
  {
    const a = W.marks.find((q) => q.n === HALL_COUNT - 1), b = W.marks.find((q) => q.n === EXIT_MARK);
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    dists.push(`${HALL_COUNT - 1}->${EXIT_MARK}: ${d.toFixed(1)}m`);
    if (!b.leap || d > 20) distBad.push(`${EXIT_MARK} is no leap off the board of ${HALL_COUNT - 1}`);
  }
  say(null, 'distances', dists.join(' | '));
  say(!distBad.length, `hall distances >= ${MIN_DIST} m`, distBad.length ? distBad.join(' / ') : `all adjacent halls >= ${MIN_DIST} m and z-staggered`);

  // 4. Main line continuity from start to exit across all 4 area seams
  const lineBad = [], L = W.line, seams = new Set();
  const exit = W.marks.find((q) => q.n === EXIT_MARK);
  if (!L.length) lineBad.push('empty line');
  else {
    if (L[0].x !== W.start[0] || L[0].z !== W.start[1]) lineBad.push(`start mismatch (${L[0].x},${L[0].z}) vs (${W.start})`);
    if (L.at(-1).x !== exit.at[0] || L.at(-1).z !== exit.at[2] || Math.abs(L.at(-1).y - exit.at[1]) > 0.05) lineBad.push(`end mismatch (${L.at(-1).x},${L.at(-1).y},${L.at(-1).z}) vs (${exit.at})`);
    let prevStep = -1;
    for (const r of ROUTE) {
      const m = W.marks.find((q) => q.n === r.n);
      if (m.step <= prevStep || m.step >= L.length) lineBad.push(`mark ${r.n} step ${m.step} out of order (prev ${prevStep})`);
      prevStep = m.step;
    }
    const spanOf = (p) => W.column(p.x, p.z).find((s) => Math.abs(s.lo - p.y) < 0.05);
    for (let k = 0; k < L.length; k++) {
      const p = L[k], sp = spanOf(p);
      if (!sp) { lineBad.push(`step ${k} (${p.x},${p.y},${p.z}) no span`); break; }
      if (W.blockedBy(p.x + 0.5, p.z + 0.5, p.y)) { lineBad.push(`step ${k} (${p.x},${p.y},${p.z}) blocked`); break; }
      if (k > 0) {
        const q = L[k - 1], sq = spanOf(q), md = Math.abs(p.x - q.x) + Math.abs(p.z - q.z), dy = p.y - q.y;
        const aq = W.areaAt(q.x, q.z), ap = W.areaAt(p.x, p.z);
        if (aq && ap && aq !== ap) seams.add(`${aq.area.i}->${ap.area.i}`);
        if (md !== 1) { lineBad.push(`step ${k} gap ${md} from (${q.x},${q.z}) to (${p.x},${p.z})`); break; }
        if (dy > UP || (-dy > DOWN && !(exit.leap && q.x === exit.leap.x && q.z === exit.leap.z))) { lineBad.push(`step ${k} drop ${dy.toFixed(2)} m at (${p.x},${p.z})`); break; }
        if (sq && Math.min(sp.hi, sq.hi) - Math.max(sp.lo, sq.lo) < HEAD) { lineBad.push(`step ${k} low headroom at (${p.x},${p.z})`); break; }
      }
    }
    for (let i = 0; i < areas.length - 1; i++) if (!seams.has(`${i}->${i + 1}`)) lineBad.push(`missing seam ${i}->${i + 1}`);
  }
  say(!lineBad.length, 'line continuity', lineBad.length ? lineBad.slice(0, 4).join(' / ') : `${L.length} m contiguous across seams [${[...seams].join(', ')}]`);

  // 5. Drop and reload earlier areas: marks stay keyed by n with no duplicates or loss
  const dropBad = [], origLen = W.line.length;
  for (const A of areas.slice(0, 3)) W.drop(A);
  if (String(W.marks.map((m) => m.n)) !== '3,4,5') dropBad.push(`after drop got [${W.marks.map((m) => m.n)}]`);
  if (!W.marks.find((m) => m.n === EXIT_MARK)) dropBad.push('exit not found after drop');
  for (const A of [areas[2], areas[0], areas[1]]) W.add(A);
  if (String(W.marks.map((m) => m.n)) !== '0,1,2,3,4,5' || W.line.length !== origLen) dropBad.push(`after reload got [${W.marks.map((m) => m.n)}] len ${W.line.length} vs ${origLen}`);
  say(!dropBad.length, 'drop and reload', dropBad.length ? dropBad.join(' / ') : 'marks and line restored identically');

  // 6. Cache key isolation for ?halls=
  if (!isDefaultHalls(halls)) {
    const kDef = areaKey('v1', seed, 1, 0, ['arcade']), kAlt = areaKey('v1', seed, 1, 0, ['arcade'], halls);
    say(kDef !== kAlt && kAlt.endsWith(halls.join()), 'cache key isolation', `${kDef} !== ${kAlt}`);
  }

  lines.push(`INFO [${tag}] time: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return { lines };
}

const argv = process.argv.slice(2);
if (argv[0] === '--child') {
  const out = runJob(Number(argv[1]), argv[2] || null);
  process.send(out, () => process.disconnect());
} else {
  const t0 = Date.now(), given = argv.filter((a) => /^\d+$/.test(a)).map(Number), seeds = given.length ? given : SEEDS;
  const jobs = seeds.map((s) => [s, null]);
  if (!given.length) jobs.push([28, 'core,inverted,broken,ring,abyss']);
  const self = fileURLToPath(import.meta.url), results = [];
  const run = ([seed, halls]) => new Promise((done) => {
    const child = fork(self, ['--child', String(seed), ...(halls ? [halls] : [])], { execArgv: ['--max-old-space-size=4096'] });
    let got = null;
    child.on('message', (m) => { got = m; });
    child.on('exit', (code) => done(got ?? { lines: [`FAIL [${seed}] child exited ${code}`] }));
  });
  let next = 0, shown = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const n = next++;
      results[n] = await run(jobs[n]);
      for (; results[shown]; shown++) console.log(results[shown].lines.join('\n'));
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, jobs.length) }, worker));
  const failed = results.flatMap((r) => r.lines).filter((l) => l.startsWith('FAIL')).length;
  console.log(`${failed ? 'FAIL' : 'PASS'}: ${failed} failed lines, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  process.exitCode = failed ? 1 : 0;
}
