import fs from 'node:fs';
import path from 'node:path';
import { parseRoom } from '../js/room.js';
import { createWorld } from '../js/move/world.js';
import { buildSurfaces, FACE } from '../js/geometry.js';
import { here, near } from './fixtures.mjs';

export default [
  ['finishes', (report) => {
    // item 37: component finishes
    { const base = JSON.parse(fs.readFileSync(path.join(here, 'rooms', 'component-gallery.room.json'), 'utf8')), mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 0.25 };
      const load = (f) => { const j = JSON.parse(JSON.stringify(base)); f?.(j); try { return { room: parseRoom(JSON.stringify(j)), msg: '' }; } catch (e) { return { room: null, msg: e.message }; } };
      const per = (s, cls) => [...new Set(s.cls.flatMap((c, i) => (c === cls ? [s.finish ? s.finish[i] : s.rough[i]] : [])))].sort().join();
      const one = buildSurfaces(load().room, mat);
      report('component', 'format 1: columns keep the wall tile, spiral stairs are plain (0.8), railings and ladders metal (0.4), props both (block tile, grille metal)', per(one, FACE.column) === '-1' && per(one, FACE.spiralStair) === '0.8' && per(one, FACE.railing) === '0.4' && per(one, FACE.ladder) === '0.4' && per(one, FACE.prop) === '-1,0.4', [8, 9, 10, 11, 12].map((c) => per(one, c)).join(' | '));
      report('component', 'a metal face has the middle-of-a-tile UV (no grout) and the metal colour', one.cls.every((c, i) => c !== FACE.ladder || (one.uv[2 * i] === 0.5 && one.uv[2 * i + 1] === 0.5 && one.col[3 * i] === 0.55)), '');
      const old = buildSurfaces(load().room, { ...mat, componentFinish: { spiralStair: 'wall', railing: 'wall', ladder: 'wall' } });
      report('component', 'a block keeps its floor-coloured top (a wall-tile component is left exactly as it was)', one.cls.some((c, i) => c === FACE.prop && one.rough[i] === -1 && one.nor[3 * i + 1] > 0.9 && one.col[3 * i] === 1) && old.cls.length === one.cls.length, '');
      const asWall = buildSurfaces(load().room, { ...mat, componentFinish: { railing: 'wall', ladder: 'wall' } });
      report('component', 'a preset that names `wall` is applied: every face of that component takes the wall colour, tops too', asWall.cls.every((c, i) => (c !== FACE.railing && c !== FACE.ladder) || (asWall.col[3 * i] === 0 && asWall.col[3 * i + 1] === 1)), '');
      const tiled = buildSurfaces(load().room, { ...mat, componentFinish: { ladder: 'big' }, finishes: { big: { colour: [0.8, 0.8, 0.8], tileSize: 0.5, groutWidth: 0.05, groutColour: [0, 0, 0] } } });
      report('component', 'format 1 with an own tile on a component: per-face grout with that width, and the room faces keep their colours (no pool finish)', !!tiled.grout && tiled.cls.some((c, i) => c === FACE.ladder && tiled.grout[i] === 0.1 && tiled.groutCol[3 * i] === 0) && tiled.finish.every((n) => n !== 'pool'), '');
      report('component', 'a redefined `wall` finish named on a component takes the per-face grout path too', !!buildSurfaces(load().room, { ...mat, componentFinish: { ladder: 'wall' }, finishes: { wall: { colour: [0, 1, 0], tileSize: 0.25, groutWidth: 0.05, groutColour: [0, 0, 0] } } }).grout, '');
      const odd = (() => { try { return buildSurfaces(load().room, { ...mat, componentFinish: { ladder: 'constructor' } }).cls.length > 0; } catch (e) { return e.message; } })();
      report('component', 'a finish called like an object property is unknown, not a crash', odd === true, String(odd));
      report('component', 'component finishes change colour and UV only: positions, normals and indices are the same', ['pos', 'nor', 'idx'].every((k) => JSON.stringify(one[k]) === JSON.stringify(asWall[k])), '');
      const two = load((j) => { j.format = 2; j.waterLevel = 0.3; j.objects.find((o) => o.type === 'column').finish = 'plain'; j.objects.find((o) => o.type === 'ladder').finish = 'wall'; });
      const sf = two.room && buildSurfaces(two.room, mat);
      report('component', 'format 2: an object with `finish` takes it (one column plain, the others wall; one ladder wall, the other metal)', !!sf && ['plain', 'wall'].every((n) => per(sf, FACE.column).split(',').includes(n)) && ['metal', 'wall'].every((n) => per(sf, FACE.ladder).split(',').includes(n)) && per(sf, FACE.spiralStair) === 'plain', two.msg || `${per(sf, FACE.column)} | ${per(sf, FACE.ladder)}`);
      const bad = load((j) => { j.objects.find((o) => o.type === 'column').finish = 'plain'; }).msg;
      report('component', '`finish` in a format 1 room is an error that names the key', /field "finish" needs format 2/.test(bad), bad);
      const preset = buildSurfaces(load().room, { ...mat, componentFinish: { ladder: 'rock' }, finishes: { rock: { kind: 'stone', colour: [0.5, 0.5, 0.5], roughness: 0.9, mottle: 0.3, mottleSize: 0.2 } } });
      report('component', 'the preset overrides the default: stone ladders carry roughness and mottle', preset.cls.every((c, i) => c !== FACE.ladder || (preset.rough[i] === 0.9 && preset.mottle[i] === 0.3 && preset.mottleSize[i] === 0.2)), '');
    }
  }],

  ['faces', (report) => {
    // item 5: face class tag on every vertex. Faces are picked by position and normal, never by their class, so a wrong class cannot hide itself.
    const MAT = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 };
    const WANT = { floor: 0, ramp: 1, wall: 2, ceiling: 3, riser: 4, soffit: 5, lintel: 6, reveal: 7, column: 8, railing: 9, ladder: 10, spiralStair: 11, prop: 12 };
    report('face', 'the FACE table keeps its 13 names and ids', JSON.stringify(FACE) === JSON.stringify(WANT) && Object.isFrozen(FACE), JSON.stringify(FACE));
    const text = (n) => fs.readFileSync(path.join(here, 'rooms', n), 'utf8');
    const rooms = fs.readdirSync(path.join(here, 'rooms')).filter((n) => n.endsWith('.room.json')).sort();
    const seen = new Set(), badAttr = [], badNormal = [], badRamp = [];
    for (const name of rooms) {
      const room = parseRoom(text(name)), m = buildSurfaces(room, MAT), n = m.pos.length / 3, world = createWorld(room);
      if (!(Array.isArray(m.cls) && m.cls.length === n && Array.from(m.cls).every((c) => Number.isInteger(c) && c >= 0 && c <= 12))) { badAttr.push(`${name}: length or id`); continue; }
      if (m.idx.length % 3 || !Array.from(m.idx).every((i) => Number.isInteger(i) && i >= 0 && i < n)) { badAttr.push(`${name}: triangle index`); continue; }
      for (let t = 0; t < m.idx.length; t += 3) if (m.cls[m.idx[t]] !== m.cls[m.idx[t + 1]] || m.cls[m.idx[t]] !== m.cls[m.idx[t + 2]]) { badAttr.push(`${name}: mixed triangle`); break; }
      m.cls.forEach((c, i) => { seen.add(c); const ny = m.nor[3 * i + 1]; if (((c === 0) && !(ny > 0.5)) || ((c === 3) && !(ny < -0.5))) badNormal.push(`${name}#${i}`); });
      let ramps = false;
      for (let z = 0; z < room.d; z++) for (let x = 0; x < room.w; x++) if (room.plan[z][x] === '.' && world.isRamp(x, z)) ramps = true;
      if (ramps !== m.cls.includes(1)) badRamp.push(name);
    }
    report('face', 'every room: one known class per vertex and one class per triangle', badAttr.length === 0, badAttr.join('; ') || `${rooms.length} rooms`);
    report('face', 'every room: floor faces point up, ceiling faces point down, class ramp exists exactly in rooms with ramp cells', badNormal.length === 0 && badRamp.length === 0, `${badNormal.slice(0, 3).join(' ')} ${badRamp.join(' ')}`);
    report('face', 'the rooms together use all 13 classes', seen.size === 13, [...seen].sort((a, b) => a - b).join(','));

    const triangles = (m) => { const out = []; for (let t = 0; t < m.idx.length; t += 3) { const k = [m.idx[t], m.idx[t + 1], m.idx[t + 2]]; out.push({ p: k.map((i) => m.pos.slice(3 * i, 3 * i + 3)), n: m.nor.slice(3 * k[0], 3 * k[0] + 3), c: m.cls[k[0]] }); } return out; };
    const eq = (a, b) => Math.abs(a - b) < 1e-6, within = (v, lo, hi) => v > lo - 1e-6 && v < hi + 1e-6;
    const allAre = (list, c) => list.length > 0 && list.every((t) => t.c === c);
    const tally = (list) => `${list.length} tris, classes ${[...new Set(list.map((t) => t.c))].join('/')}`;
    {
      const room = parseRoom(text('pool15-doorways.room.json')), m = buildSurfaces(room, MAT);
      const down = [5, 3].map((c) => m.cls.map((v, i) => [v, m.nor[3 * i + 1]]).filter(([v]) => v === c));
      report('face', 'pool15-doorways has soffit and lintel faces; its soffits point down', down[0].length > 0 && down[0].every(([, ny]) => ny < -0.5) && m.cls.includes(6), `${down[0].length} soffit vertices`);
    }
    const room = parseRoom(text('component-gallery.room.json')), u = room.unit, tris = triangles(buildSurfaces(room, MAT));
    {
      const hole = [];
      for (const k of room.floorOpeningCells.keys()) {
        const cx = k % room.w, cz = Math.floor(k / room.w);
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (room.floorOpeningCells.has((cz + dz) * room.w + cx + dx)) continue;
          const ax = dx !== 0 ? 0 : 2, at = dx !== 0 ? (cx + (dx === 1 ? 1 : 0)) * u : (cz + (dz === 1 ? 1 : 0)) * u, o = dx !== 0 ? 2 : 0, lo = (dx !== 0 ? cz : cx) * u;
          hole.push(...tris.filter((t) => eq(t.n[ax], -(dx !== 0 ? dx : dz)) && t.p.every((p) => eq(p[ax], at) && within(p[o], lo, lo + u) && p[1] < 1.2)));
        }
      }
      report('face', 'floor hole: the walls that look into the hole are reveal', allAre(hole, 7), tally(hole));
    }
    {
      const head = [], mouth = [], side = [];
      for (const a of room.arches) {
        const al = a.axis === 'x' ? 0 : 2, dp = a.axis === 'x' ? 2 : 0, A = a.axis === 'x' ? [a.x0, a.x1] : [a.z0, a.z1], D = a.axis === 'x' ? [a.z0, a.z1] : [a.x0, a.x1];
        const inside = (t) => t.p.every((p) => within(p[al], A[0], A[1]) && within(p[dp], D[0], D[1]) && p[1] > a.baseY - 1e-6);
        head.push(...tris.filter((t) => t.n[1] < -1e-6 && inside(t)));
        mouth.push(...tris.filter((t) => eq(Math.abs(t.n[dp]), 1) && inside(t) && D.some((d) => t.p.every((p) => eq(p[dp], d)))));
        side.push(...tris.filter((t) => eq(Math.abs(t.n[al]), 1) && inside(t) && A.some((s) => t.p.every((p) => eq(p[al], s)))));
      }
      report('face', 'arch: curved head soffit, the wall above a mouth lintel, the side walls of the passage reveal', allAre(head, 5) && allAre(mouth, 6) && allAre(side, 7), `head ${tally(head)}; mouth ${tally(mouth)}; side ${tally(side)}`);
    }
    {
      const sill = [], top = [], jamb = [], back = [];
      for (const a of room.windowApertures) {
        const inBox = (t) => t.p.every((p) => within(p[0], a.x0, a.x1) && within(p[1], a.sill, a.head) && within(p[2], a.z0, a.z1));
        const box = tris.filter(inBox), x = a.across[0] === 1;
        sill.push(...box.filter((t) => eq(t.n[1], 1) && t.p.every((p) => eq(p[1], a.sill))));
        top.push(...box.filter((t) => eq(t.n[1], -1) && t.p.every((p) => eq(p[1], a.head))));
        jamb.push(...box.filter((t) => eq(Math.abs(t.n[x ? 0 : 2]), 1) && (x ? [a.x0, a.x1] : [a.z0, a.z1]).some((s) => t.p.every((p) => eq(p[x ? 0 : 2], s)))));
        if (a.mode === 'niche') { const ax = a.inward[0] !== 0 ? 0 : 2, s = a.inward[ax === 0 ? 0 : 1], at = ax === 0 ? (s === 1 ? a.x1 : a.x0) : (s === 1 ? a.z1 : a.z0); back.push(...box.filter((t) => eq(t.n[ax], -s) && t.p.every((p) => eq(p[ax], at)))); }
      }
      report('face', 'windows and niches: sill and jambs reveal, cavity top soffit, niche back wall', allAre(sill, 7) && allAre(jamb, 7) && allAre(top, 5) && allAre(back, 2), `sill ${tally(sill)}; jamb ${tally(jamb)}; top ${tally(top)}; back ${tally(back)}`);
    }
    {
      const floor = [], top = [], side = [];
      for (const name of rooms) {
        const r = parseRoom(text(name)), all = triangles(buildSurfaces(r, MAT));
        for (const [k, op] of r.openings ?? []) {
          const x = (k % r.w) * r.unit, z = Math.floor(k / r.w) * r.unit;
          const own = all.filter((t) => t.p.every((p) => within(p[0], x, x + r.unit) && within(p[2], z, z + r.unit) && within(p[1], op.sill, op.head)));
          floor.push(...own.filter((t) => eq(t.n[1], 1) && t.p.every((p) => eq(p[1], op.sill))));
          top.push(...own.filter((t) => eq(t.n[1], -1) && t.p.every((p) => eq(p[1], op.head))));
          side.push(...own.filter((t) => (eq(Math.abs(t.n[0]), 1) && [x, x + r.unit].some((v) => t.p.every((p) => eq(p[0], v)))) || (eq(Math.abs(t.n[2]), 1) && [z, z + r.unit].some((v) => t.p.every((p) => eq(p[2], v))))));
        }
      }
      report('face', 'wall openings (=): floor and side faces reveal, ceiling soffit', allAre(floor, 7) && allAre(side, 7) && allAre(top, 5), `floor ${tally(floor)}; side ${tally(side)}; top ${tally(top)}`);
    }
    {
      // classes 8-12: add one component type at a time; the vertices it adds are exactly the vertices of its class, and the earlier mesh stays a prefix
      const TYPES = ['column', 'railing', 'ladder', 'spiralStair', 'prop'];
      const build = (n) => { const j = JSON.parse(text('component-gallery.room.json')); j.objects = j.objects.filter((o) => !TYPES.slice(n).includes(o.type)); return buildSurfaces(parseRoom(JSON.stringify(j)), MAT); };
      const M = [0, 1, 2, 3, 4, 5].map(build), out = [];
      let ok = M[0].cls.every((c) => c < 8);
      TYPES.forEach((type, i) => {
        const a = M[i], b = M[i + 1], from = a.pos.length / 3, added = b.cls.slice(from);
        const prefix = ['pos', 'nor', 'uv', 'col', 'idx', 'cls'].every((k) => a[k].every((v, q) => v === b[k][q]));
        const good = prefix && added.length > 0 && added.every((c) => c === 8 + i) && M[5].cls.filter((c) => c === 8 + i).length === added.length;
        ok = ok && good; out.push(`${type} ${added.length}${good ? '' : ' WRONG'}`);
      });
      report('face', 'classes 8 to 12: each equals the vertices its component adds to the gallery, and nothing else', ok, out.join(', '));
    }
  }],

  ['face-edges', (report) => {
    // item 5: dedicated checks for the faces that ramps, window mouths and floor openings add
    { const mat = { floor: [0.5, 0.5, 0.5], wall: [0.5, 0.5, 0.5], ceiling: [0.5, 0.5, 0.5], tileSize: 0.25 };
      const tris = (r) => { const s = buildSurfaces(r, mat), v = (i) => [s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2]];
        return Array.from({ length: s.idx.length / 3 }, (_, t) => { const i = [s.idx[t * 3], s.idx[t * 3 + 1], s.idx[t * 3 + 2]], p = i.map(v); return { p, c: [0, 1, 2].map((k) => (p[0][k] + p[1][k] + p[2][k]) / 3), n: [s.nor[i[0] * 3], s.nor[i[0] * 3 + 1], s.nor[i[0] * 3 + 2]], cls: s.cls[i[0]] }; }); };
      const rooms = fs.readdirSync(path.join(here, 'rooms')).filter((f) => f.endsWith('.json')).map((f) => parseRoom(fs.readFileSync(path.join(here, 'rooms', f), 'utf8')));
      const sloped = [], flat = [], mouths = [], holes = [], shafts = [];
      for (const r of rooms) {
        const u = r.unit, all = tris(r), cell = (c) => [Math.floor(c[0] / u), Math.floor(c[2] / u)];
        const onRamp = (c) => { const [x, z] = cell(c); return r.ramps.some((m) => x >= m.x0 && x <= m.x1 && z >= m.z0 && z <= m.z1); };
        for (const t of all) if (t.cls === 1) (onRamp(t.c) && t.n[1] > 0.5 ? sloped : flat).push(t);
        for (const a of r.windowApertures) {
          for (const t of all) if (t.p.every((p) => p[0] >= a.x0 - 1e-6 && p[0] <= a.x1 + 1e-6 && p[2] >= a.z0 - 1e-6 && p[2] <= a.z1 + 1e-6 && p[1] >= a.sill - 1e-6 && p[1] <= a.head + 1e-6)) {
            if (Math.abs(t.n[1]) > 0.9 && t.p.every((p) => Math.abs(p[1] - (t.n[1] > 0 ? a.sill : a.head)) < 1e-6)) mouths.push(t.cls === (t.n[1] > 0 ? 7 : 5));
          }
        }
        for (const [k, o] of r.floorOpeningCells) {
          const x = (k % r.w) * u, z = Math.floor(k / r.w) * u, bottom = o.bottomY ?? 0;
          const own = all.filter((t) => t.p.every((p) => p[0] >= x - 1e-6 && p[0] <= x + u + 1e-6 && p[2] >= z - 1e-6 && p[2] <= z + u + 1e-6 && p[1] <= o.floorY + 1e-6 && p[1] >= bottom - 1e-6));
          // vertical faces on the edge of the cell that look into it (the faces of the neighbouring cells' floor lie outside the heights)
          const sides = own.filter((t) => Math.abs(t.n[1]) < 0.1 && t.n[0] * (x + u / 2 - t.c[0]) + t.n[2] * (z + u / 2 - t.c[2]) > 0 && t.c[1] < o.floorY - 1e-6);
          if (o.bottomY === undefined) holes.push(...sides.map((t) => t.cls === 7));
          else shafts.push(...sides.map((t) => t.cls === 2), ...own.filter((t) => t.n[1] > 0.9 && Math.abs(t.c[1] - bottom) < 1e-6).map((t) => t.cls === 0));
        }
      }
      report('face', 'ramp floors are class ramp, and nothing else is', sloped.length > 0 && flat.length === 0, `${sloped.length} ramp, ${flat.length} elsewhere`);
      report('face', 'window openings: the sill is reveal, the head soffit', mouths.length > 0 && mouths.every(Boolean), `${mouths.filter(Boolean).length}/${mouths.length}`);
      report('face', 'floor openings: a bottomless hole has reveal walls; a shaft has wall sides and a floor bottom', holes.length > 0 && holes.every(Boolean) && shafts.length > 0 && shafts.every(Boolean), `hole ${holes.filter(Boolean).length}/${holes.length}; shaft ${shafts.filter(Boolean).length}/${shafts.length}`);
    }
  }],

  ['tiles', async (report) => {
    // item 40: colour variation per tile
    const { checkPreset } = await import('../js/params.js');
    const src = JSON.parse(fs.readFileSync(path.join(here, 'rooms', 'finish-demo.room.json'), 'utf8'));
    const mat = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'material', 'finish-demo.json'), 'utf8'));
    const tileF = { colour: [0.5, 0.5, 0.5], tileSize: 0.2, groutWidth: 0.01, groutColour: [1, 1, 1] };
    const ok = (f) => checkPreset('material', { finishes: { a: f } }).length === 0;
    report('tile', 'tileVariation is 0..1 on a tile finish only', ok({ ...tileF, tileVariation: 0.4 }) && ok({ ...tileF, kind: 'tile', tileVariation: 1 }) && !ok({ ...tileF, tileVariation: 1.01 }) && !ok({ ...tileF, tileVariation: -0.01 }) && !ok({ ...tileF, tileVariation: '0.4' }) && !ok({ kind: 'metal', colour: [1, 1, 1], roughness: 0.4, tileVariation: 0.4 }), '');
    const withPool = (v) => ({ ...mat, finishes: { ...mat.finishes, pool: { ...mat.finishes.pool, ...(v === undefined ? null : { tileVariation: v }) } } });
    const room = () => { const r = JSON.parse(JSON.stringify(src)); r.objects.push({ type: 'column', shape: 'round', center: [2, 6], height: 2, baseSize: 0.7, topSize: 0.7 }, { type: 'finish', x: [1, 2], z: [5, 6], classes: ['column'], name: 'pool' }); return parseRoom(JSON.stringify(r)); };
    const absent = buildSurfaces(room(), withPool()), zero = buildSurfaces(room(), withPool(0)), on = buildSurfaces(room(), withPool(0.4));
    report('tile', 'absent or 0: no variation arrays and the same mesh', !absent.tileVar && !zero.tileVar && ['pos', 'uv', 'col', 'idx'].every((k) => JSON.stringify(absent[k]) === JSON.stringify(zero[k])), '');
    const n = on.pos.length / 3;
    report('tile', 'on: one variation and one seed per vertex, only the varied finish has a value', on.tileVar?.length === n && on.tileSeed?.length === n && on.idx.length === absent.idx.length && on.finish.every((f, i) => on.tileVar[i] === (f === 'pool' ? 0.4 : 0)) && on.tileSeed.every((s) => Number.isInteger(s) && s >= 0 && s <= 0xffffff), `${n} vertices`);
    const planes = new Map();
    let column = 0, columnSeeded = 0;
    for (let t = 0; t < on.idx.length; t += 3) {
      const v = [on.idx[t], on.idx[t + 1], on.idx[t + 2]];
      if (on.finish[v[0]] !== 'pool') continue;
      if (on.cls[v[0]] === FACE.column) { column++; if (v.some((i) => on.tileSeed[i] !== 0 && Math.abs(on.nor[3 * i + 1]) < 0.5)) columnSeeded++; continue; }
      for (let a = 0; a < 3; a++) {
        if (Math.abs(on.nor[3 * v[0] + a]) < 0.999) continue;
        const key = `${a}:${on.pos[3 * v[0] + a].toFixed(4)}`;
        if (!planes.has(key)) planes.set(key, new Set());
        v.forEach((i) => planes.get(key).add(on.tileSeed[i]));
      }
    }
    const seeds = [...planes.values()];
    report('tile', 'one seed per plane, and different planes of the pool get different seeds', seeds.length >= 5 && seeds.every((s) => s.size === 1) && new Set(seeds.map((s) => [...s][0])).size === seeds.length, `${seeds.length} planes`);
    report('tile', 'a round column keeps seed 0', column > 0 && columnSeeded === 0, `${column} triangles`);
    const plain = JSON.parse(JSON.stringify(src)); delete plain.format; plain.objects = plain.objects.filter((o) => !['finish', 'band', 'rim'].includes(o.type));
    plain.objects.push({ type: 'column', shape: 'square', center: [2, 6], height: 2, baseSize: 0.7, topSize: 0.7 });
    const s1 = buildSurfaces(parseRoom(JSON.stringify(plain)), { ...mat, componentFinish: { column: 'big' }, finishes: { big: { ...tileF, tileVariation: 0.5 } } });
    report('tile', 'a format 1 room with a component tile finish gets no variation', !!s1.grout && s1.finish.includes('big') && !s1.tileVar, '');
  }],

  ['surfaces', async (report) => {
    // item 3 (room format 2): material per surface
    const { FACE_NAMES } = await import('../js/room.js');
    const { resolveFinishes } = await import('../js/finishes.js');
    const { checkPreset } = await import('../js/params.js');
    report('surface', 'room.js lists the face class names in the order of FACE', JSON.stringify(FACE_NAMES) === JSON.stringify(Object.keys(FACE)), '');
    const src = JSON.parse(fs.readFileSync(path.join(here, 'rooms', 'finish-demo.room.json'), 'utf8'));
    const mat = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'material', 'finish-demo.json'), 'utf8'));
    const msg = (edit) => { const r = JSON.parse(JSON.stringify(src)); edit(r); try { parseRoom(JSON.stringify(r)); return ''; } catch (e) { return e.message; } };
    const cases = [['needs format 2', (r) => { delete r.format; }], ['a non-empty list of face classes', (r) => { r.objects[2].classes = ['walls']; }], ['outside the plan', (r) => { r.objects[2].x = [1, 12]; }], ['"from" < "to"', (r) => { r.objects[3].to = 0; }], ['a number above 0', (r) => { r.objects[4].width = 0; }]];
    const bad = cases.filter(([needle, edit]) => !msg(edit).includes(needle));
    report('surface', 'finish, band and rim need format 2; a bad class, range, band or width is an error', bad.length === 0, bad.map(([n]) => n).join(', '));
    report('surface', 'the material preset: finishes are optional and a half-filled one is an error', checkPreset('material', mat).length === 0 && checkPreset('material', { finishes: { base: { colour: [1, 1, 1] } } }).length === 1, checkPreset('material', mat).join('; '));
    const f = resolveFinishes({ tileSize: 0.3, wall: [1, 0, 0], ceiling: [0, 1, 0], floor: [0, 0, 1] });
    report('surface', 'without finishes the old keys fill wall, floor and ceiling, and pool is the floor', f.wall.colour[0] === 1 && f.ceiling.colour[1] === 1 && f.floor.colour[2] === 1 && f.pool === f.floor, '');
    const room3 = parseRoom(JSON.stringify(src));
    const s3 = buildSurfaces(room3, { ...mat, finishes: mat.finishes });
    const tris = [];
    for (let t = 0; t < s3.idx.length; t += 3) {
      const v = [s3.idx[t], s3.idx[t + 1], s3.idx[t + 2]];
      const P = (k) => [0, 1, 2].map((j) => s3.pos[3 * k + j]);
      tris.push({ v, p: v.map(P), c: [0, 1, 2].map((j) => v.reduce((a, k) => a + s3.pos[3 * k + j], 0) / 3), n: [0, 1, 2].map((j) => s3.nor[3 * v[0] + j]), name: s3.finish[v[0]], cls: s3.cls[v[0]] });
    }
    const n = s3.pos.length / 3;
    report('surface', 'every vertex has a finish, grout width and colour; each triangle has one finish and one class; all values finite', s3.finish.length === n && s3.grout.length === n && s3.groutCol.length === 3 * n && s3.uv.length === 2 * n && [s3.pos, s3.uv, s3.col].every((a) => a.every(Number.isFinite)) && tris.every((t) => t.v.every((k) => s3.finish[k] === t.name && s3.cls[k] === t.cls)), `${n} vertices, ${tris.length} triangles`);
    const names = new Set(tris.map((t) => t.name));
    report('surface', 'the demo room shows base, border, accent, pool and the three class finishes', ['base', 'border', 'accent', 'pool', 'wall', 'floor', 'ceiling'].every((x) => names.has(x)), [...names].join(' '));
    const crosses = (t, axis, at) => t.p.some((p) => p[axis] < at - 1e-4) && t.p.some((p) => p[axis] > at + 1e-4);
    const wall = tris.filter((t) => t.cls === FACE.wall || t.cls === FACE.riser);
    report('surface', 'band and water heights cut the triangles: none crosses 1.1 m (band top on the deck) or the water level', !wall.some((t) => crosses(t, 1, 1.1) || crosses(t, 1, 0.45)), '');
    report('surface', 'pool is exactly what lies under the water: no pool triangle above 0.45 m, nothing else below it (band and rim apart)', tris.every((t) => (t.name === 'pool' ? t.c[1] < 0.45 : t.name === 'base' || t.name === 'border' || t.c[1] > 0.45 - 1e-6)), '');
    const rim = tris.filter((t) => t.name === 'border');
    const distPool = (x, z) => Math.hypot(Math.max(3 - x, 0, x - 9), Math.max(3 - z, 0, z - 7));
    report('surface', 'the rim is deck floor within 0.3 m of the pool (corners included), 0.6 m high', rim.length > 0 && rim.every((t) => t.cls === FACE.floor && Math.abs(t.c[1] - 0.6) < 1e-6 && Math.max(Math.max(3 - t.c[0], 0, t.c[0] - 9), Math.max(3 - t.c[2], 0, t.c[2] - 7)) <= 0.3) && rim.some((t) => t.c[0] < 3 && t.c[2] < 3 && distPool(t.c[0], t.c[2]) > 0), `${rim.length} triangles`);
    const area = (t) => { const [a, b, c] = t.p, e = [0, 1, 2].map((j) => b[j] - a[j]), g = [0, 1, 2].map((j) => c[j] - a[j]); return Math.hypot(e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]) / 2; };
    const plain = JSON.parse(JSON.stringify(src)); delete plain.format; plain.objects = plain.objects.filter((o) => !['finish', 'band', 'rim'].includes(o.type));
    const s1 = buildSurfaces(parseRoom(JSON.stringify(plain)), mat);
    let a1 = 0; for (let t = 0; t < s1.idx.length; t += 3) a1 += area({ p: [0, 1, 2].map((i) => [0, 1, 2].map((j) => s1.pos[3 * s1.idx[t + i] + j])) });
    const a2 = tris.reduce((a, t) => a + area(t), 0);
    report('surface', 'cutting keeps the surface area: nothing lost, nothing doubled', Math.abs(a1 - a2) < 1e-3, `${a1.toFixed(3)} ${a2.toFixed(3)}`);
    const build = (edit, m = mat) => { const r = JSON.parse(JSON.stringify(src)); edit(r); return buildSurfaces(parseRoom(JSON.stringify(r)), m); };
    const each = (s, f) => { for (let t = 0; t < s.idx.length; t += 3) { const v = [s.idx[t], s.idx[t + 1], s.idx[t + 2]]; f([0, 1, 2].map((j) => v.reduce((a, k) => a + s.pos[3 * k + j], 0) / 3), s.finish[v[0]], s.cls[v[0]], v); } };
    let far = 0;
    each(build((r) => { r.objects[4].width = 1.5; }), (c, name, cls) => { if (cls === FACE.floor && name === 'border' && c[0] < 3 - 1.2) far++; });
    report('surface', 'a rim wider than one cell reaches the second row of the deck', far > 0, `${far} triangles`);
    const ramp = build((r) => { r.waterLevel = 0; r.objects = r.objects.filter((o) => o.type !== 'rim'); r.grids.floor = r.grids.floor.map((x) => x.replace(/4/g, '0')); r.objects.push({ type: 'ramp', x: [1, 4], z: [1, 2], dir: 'E', from: 0, to: 1.2 }); });
    const wrong = []; let sloped = 0;
    each(ramp, (c, name, cls) => { if (cls !== FACE.wall || c[0] < 1 || c[0] > 5 || Math.abs(c[2] - 1) > 1e-6) return; const h = c[1] - 1.2 * (c[0] - 1) / 4; sloped++; if ((h > 1e-4 && h < 0.5 - 1e-4) !== (name === 'base')) wrong.push(+h.toFixed(3)); });
    report('surface', 'a band follows the ramp: base exactly within 0.5 m above the sloped floor', sloped > 0 && wrong.length === 0, `${sloped} triangles, ${wrong.length} wrong`);
    const col = build((r) => { r.objects.push({ type: 'column', shape: 'round', center: [2, 6], height: 2, baseSize: 0.7, topSize: 0.7 }); r.objects.push({ type: 'finish', x: [1, 2], z: [5, 6], classes: ['column'], name: 'pool' }); });
    let maxU = 0; for (let i = 0; i < col.cls.length; i++) if (col.cls[i] === FACE.column && col.finish[i] === 'pool' && Math.abs(col.nor[3 * i + 1]) < 0.5) maxU = Math.max(maxU, col.uv[2 * i]);
    report('surface', 'a column with another tile size keeps a whole number of tiles around its seam', maxU > 1 && Math.abs(maxU - Math.round(maxU)) < 1e-6, `${maxU}`);
    const walled = build((r) => { r.objects[4].width = 3; r.grids.plan[7] = '##########.#'; r.grids.plan[8] = r.grids.plan[8]; });
    let beyond = 0, near = 0;
    each(walled, (c, name, cls) => { if (cls !== FACE.floor || name !== 'border') return; if (c[2] > 8) beyond++; else near++; });
    report('surface', 'a wide rim does not pass through a wall to the deck behind it', beyond === 0 && near > 0, `${beyond} beyond, ${near} on the pool side`);
    const flat = build((r) => { r.waterLevel = 0; r.grids.floor = r.grids.floor.map((x) => x.replace(/4/g, '0')); r.objects.push({ type: 'ramp', x: [1, 4], z: [1, 2], dir: 'E', from: 0, to: 1.2 }); });
    let onFlat = 0;
    each(flat, (c, name, cls) => { if (cls === FACE.floor && name === 'border' && c[2] > 3.4) onFlat++; });
    report('surface', 'a ramp that rises from the floor makes no rim on the flat floor beside it', onFlat === 0, `${onFlat}`);
    // deck 0.6 m, beside it a ramp rising 0 to 1.2 m along the shared edge: a rim only where the ramp is still lower (x < 3)
    const part = build((r) => { r.waterLevel = 0.45; r.grids.floor = r.grids.floor.map((x) => x.replace(/./g, '4')); r.objects.push({ type: 'ramp', x: [1, 4], z: [1, 2], dir: 'E', from: 0, to: 1.2 }); });
    const xs = []; each(part, (c, name, cls) => { if (cls === FACE.floor && name === 'border' && c[2] > 2.99 && c[2] < 3.31) xs.push(c[0]); });
    report('surface', 'beside a ramp the rim runs only along the part of the edge where the ramp is lower', xs.some((v) => v < 2.9) && xs.every((v) => v < 3.31), `${xs.length} triangles, max x ${Math.max(...xs).toFixed(2)}`);
    const seenWarn = [], keep = console.warn; console.warn = (m) => seenWarn.push(m);
    const unknown = build((r) => { r.objects[3].name = 'no-such-finish'; });
    build((r) => { r.objects[3].name = 'no-such-finish'; });
    console.warn = keep;
    report('surface', 'an unknown finish name falls back to wall, with one warning', !unknown.finish.includes('no-such-finish') && seenWarn.length === 1 && seenWarn[0].includes('no-such-finish'), `${seenWarn.length} warnings`);
    const base = tris.find((t) => t.name === 'accent' && Math.abs(t.n[2]) > 0.5);
    const du = base && (s3.uv[2 * base.v[0]] - base.p[0][0] / 0.6);
    report('surface', 'uv counts tiles of the triangle\'s own finish', !!base && Math.abs(du) < 1e-4 && Math.abs(s3.grout[base.v[0]] - 0.02 / 0.6) < 1e-6, `${du}`);
  }],
];
