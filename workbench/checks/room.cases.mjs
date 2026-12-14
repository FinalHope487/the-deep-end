import fs from 'node:fs';
import path from 'node:path';
import { parseRoom } from '../js/room.js';
import { createWorld } from '../js/move/world.js';
import { buildSurfaces, makeSolid } from '../js/geometry.js';
import { step, initialState, FIXED_DT } from '../js/move/mover.js';
import { here, FWD } from './fixtures.mjs';

export default [
  ['parser', (report) => {
    // 11. room file parser: a good file loads; broken files fail with an error that names the room, the object and the field
    const good = () => JSON.parse(fs.readFileSync(path.join(here, 'rooms', 'pool15.room.json'), 'utf8'));
    const tries = (name, edit, ...needles) => {
      const r = good(); edit(r);
      let msg = null;
      try { parseRoom(JSON.stringify(r)); } catch (e) { msg = e.message; }
      report('parser', name, !!msg && needles.every((n) => msg.includes(n)), msg || 'no error');
    };
    let ok = true, detail = '';
    try { const r = parseRoom(JSON.stringify(good())); ok = r.id === 'pool15' && r.w === 32 && r.d === 16 && r.cameras.main.pos.length === 3 && r.sources.length === 2 && r.openings.size === 6; detail = `${r.w}x${r.d}, ${r.sources.length} sources, ${r.openings.size} opening cells`; } catch (e) { ok = false; detail = e.message; }
    report('parser', 'a good room file loads with the expected shape', ok, detail);
    tries('unknown object type fails and names room and object index', (r) => r.objects.push({ type: 'door' }), 'pool15', 'object 3', 'door');
    tries('missing necessary field fails and names the field', (r) => delete r.objects[1].sill, 'pool15', 'object 1', 'sill');
    tries('wrong kind of field fails and names the field', (r) => { r.objects[0].dir = [1, 2]; }, 'object 0', 'dir');
    tries('unknown field in an object fails', (r) => { r.objects[0].colour = 'red'; }, 'object 0', 'colour');
    tries('unknown top-level key fails', (r) => { r.bright = 2; }, 'pool15', 'bright');
    tries('plan rows of unequal length fail', (r) => { r.grids.plan[3] = r.grids.plan[3].slice(1); }, 'plan', 'row 3');
    tries('floor grid of another size fails', (r) => { r.grids.floor = r.grids.plan.map((x) => x.slice(1).replace(/./g, '0')); }, 'floor');
    tries('"=" cell outside every opening object fails', (r) => { r.objects[1].to = 6; }, '"="', 'opening');
    tries('no light source fails', (r) => { r.objects = r.objects.filter((o) => o.type === 'camera'); }, 'light source');
    tries('no main camera fails', (r) => { r.objects = r.objects.filter((o) => o.type !== 'camera'); }, 'main');
  }],

  ['defaults', async (report) => {
    // 13. js/params.js: every table entry is complete; every preset file in looks/ has only keys of its table, with valid values
    const { PARAMS, DIAGNOSTICS, checkValue, fillDefaults } = await import('../js/params.js');
    const entries = [...Object.entries(PARAMS).flatMap(([k, t]) => t.map((e) => [k, e])), ...DIAGNOSTICS.map((e) => ['diagnostics', e])];
    const badEntry = entries.filter(([, e]) => !e.key || !e.label || !e.group || !['range', 'colour', 'select', 'toggle', 'finishes', 'componentFinish'].includes(e.kind) || !['common', 'advanced'].includes(e.level) ||
      e.default === undefined || checkValue(e, e.default).length || (e.kind === 'range' && !(e.min < e.max && e.step > 0)) || (e.kind === 'select' && !e.options?.length));
    report('params', 'every table entry has key, label, group, kind, level and a valid default', !badEntry.length, badEntry.map(([k, e]) => `${k}.${e.key}`).join(', ') || `${entries.length} entries`);
    const dup = entries.map(([k, e]) => `${k}.${e.key}`).filter((v, i, a) => a.indexOf(v) !== i);
    report('params', 'no key appears twice in one table', !dup.length, dup.join(', '));
    for (const [kind, table] of Object.entries(PARAMS)) {
      const dir = path.join(here, 'looks', kind), keys = new Set(table.map((e) => e.key));
      const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
      const problems = [];
      for (const f of files) {
        const p = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        for (const k of Object.keys(p)) if (!keys.has(k)) problems.push(`${f}: key "${k}" is not in the table`);
        for (const e of table) if (p[e.key] !== undefined) for (const m of checkValue(e, p[e.key])) problems.push(`${f}: ${m}`);
        if (kind === 'feel') {
          for (const e of table) if (p[e.key] === undefined) problems.push(`${f}: missing key "${e.key}"`);
        } else {
          const filled = fillDefaults(kind, p);
          for (const k of Object.keys(filled)) if (!keys.has(k)) problems.push(`${f}: filled key "${k}"`);
          for (const e of table) if (filled[e.key] === undefined) problems.push(`${f}: unfilled key "${e.key}"`);
        }
      }
      report('params', `looks/${kind}: ${files.length} files use only table keys with valid values`, !problems.length, problems.slice(0, 4).join('; ') || 'ok');
    }
  }],

  ['preset', async (report) => {
    // 14. checkPreset (the panel validates a preset before it replaces the live one)
    const { checkPreset, PARAMS } = await import('../js/params.js');
    const read = (kind, id) => JSON.parse(fs.readFileSync(path.join(here, 'looks', kind, `${id}.json`), 'utf8'));
    const ok = typeof checkPreset === 'function';
    const feel = ok ? read('feel', 'mid') : null, light = ok ? read('light', 'e5-aqua-glass') : null;
    report('params', 'checkPreset accepts a valid feel preset and a valid light preset', ok && !checkPreset('feel', feel).length && !checkPreset('light', light).length, ok ? '' : 'checkPreset is missing');
    const noKey = ok ? checkPreset('feel', Object.fromEntries(Object.entries(feel).filter(([k]) => k !== 'walkSpeed'))) : [];
    report('params', 'checkPreset names a missing key of a feel preset', noKey.some((m) => m.includes('walkSpeed')), noKey.join('; '));
    const range = ok ? checkPreset('light', { ...light, sunStrength: 99 }) : [];
    report('params', 'checkPreset names a value outside its range', range.some((m) => m.includes('sunStrength')), range.join('; '));
    const part = ok ? checkPreset('water', { rippleAmp: 0.1 }) : ['x'];
    report('params', 'checkPreset accepts a water preset that leaves keys out (defaults fill them)', !part.length, part.join('; '));
    const typo = ok ? checkPreset('water', { rippleAmp: 0.1, rippleAmpp: 0.2 }) : [];
    report('params', 'checkPreset names a key that is not in the table (same rule as the preset-file check)', typo.some((m) => m.includes('rippleAmpp')), typo.join('; '));
    const styles = ['noise', 'waves', 'mixed', 'warped', 'warped-low'];
    const bad = ok ? styles.filter((s) => checkPreset('water', { rippleStyle: s }).length) : styles;
    report('params', 'checkPreset accepts every ripple style, old and new', !bad.length, bad.join(', '));
    const badStyle = ok ? checkPreset('water', { rippleStyle: 'wavy' }) : [];
    report('params', 'checkPreset names an unknown ripple style', badStyle.some((m) => m.includes('rippleStyle')), badStyle.join('; '));
    const { fillDefaults } = await import('../js/params.js');
    const filled = fillDefaults('water', {}).rippleStyle;
    report('params', 'a water preset without rippleStyle defaults to noise', filled === 'noise', `got ${filled}`);
  }],

  ['join', async (report) => {
    // item 35: pre-made rooms joined through their ports
    { const { loadSheetRoom, JOINABLE } = await import('../js/join-rooms.js');
      const { waterBodyAtCell } = await import('../js/room.js');
      const { OBJECTS } = await import('../js/room.js');
      report('join', 'every object type of the room file can be moved or is handled', Object.keys(OBJECTS).every((k) => JOINABLE.includes(k)), Object.keys(OBJECTS).filter((k) => !JOINABLE.includes(k)).join());
      const sheet = JSON.parse(fs.readFileSync(path.join(here, 'sheets', 'joined-demo.json'), 'utf8')), read = async (id) => fs.readFileSync(path.join(here, 'rooms', `${id}.room.json`), 'utf8');
      const room = await loadSheetRoom(sheet, read);
      report('join', 'the three demo rooms make one room of 35 x 16 cells with no port left and one sun', room.w === 35 && room.d === 16 && room.ports.length === 0 && room.sources.filter((s) => s.type === 'sun').length === 1 && room.sources.filter((s) => s.type === 'opening').length === 3, `${room.w} x ${room.d}`);
      const solid = makeSolid(room);
      report('join', 'a doorway is open through both walls and the wall beside it stays solid', [8, 9, 22, 23].every((x, i) => room.plan[i < 2 ? 3 : 9][x] === '.') && room.plan[6][8] === '#' && !solid(9.0, 1.5, 3.5) && solid(9.0, 1.5, 6.5));
      const wd = createWorld(room), feel = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'feel', 'mid.json'), 'utf8'));
      const walk = (points) => { let s = initialState(wd, points[0][0], points[0][1], wd.groundHeight(...points[0]) + feel.eyeHeight, 0, 0), reached = 1;
        for (const [x, z] of points.slice(1)) {
          for (let i = 0; i < 20 * 120 && Math.hypot(x - s.x, z - s.z) > 0.25; i++) s = step({ ...s, yaw: Math.atan2(s.x - x, s.z - z) }, FWD, feel, wd, FIXED_DT);
          if (Math.hypot(x - s.x, z - s.z) <= 0.25) reached++; else break;
        }
        return { reached, s }; };
      const route = [[2, 1.8], [7, 3.5], [11, 3.5], [16, 3.5], [18, 8], [21, 9.5], [26, 9.5], [29, 10]];
      for (const [name, points] of [['from the hall to the gallery', route], ['back from the gallery to the hall', [...route].reverse()]]) {
        const r = walk(points);
        report('join', `a body walks ${name} through both doorways`, r.reached === points.length, `${r.reached}/${points.length} at ${r.s.x.toFixed(2)}, ${r.s.z.toFixed(2)}`);
      }
      const bad = async (change) => { const a = JSON.parse(JSON.stringify(sheet.assembly)); change(a); try { await loadSheetRoom({ assembly: a }, read); return ''; } catch (e) { return e.message; } };
      const errors = [await bad((a) => a.connections.pop()), await bad((a) => { a.connections[1][0] = 'pool.west'; }), await bad((a) => { a.connections[0] = ['hall.east', 'gallery.west']; }), await bad((a) => { a.rooms[1].id = 'hall'; })];
      report('join', 'refused: a port left open, a port used twice, ports that do not match, two rooms with one id', /not connected/.test(errors[0]) && /twice/.test(errors[1]) && /do not match/.test(errors[2]) && /unique/.test(errors[3]), errors.join(' | ').slice(0, 200));
      // a room's own doorway cell that is dry in its water grid stays dry
      const hall = JSON.parse(await read('join-hall'));
      hall.grids.plan = hall.grids.plan.map((r, z) => (z === 0 ? r : r.slice(0, 5) + '#' + r.slice(6)));
      hall.objects = [...hall.objects.filter((o) => o.type === 'port' || o.type === 'camera' || o.type === 'surfaceOpening'), { type: 'doorway', cell: [5, 3], side: 'W', width: 1, height: 2.4 }];
      hall.grids.water = hall.grids.plan.map((r, z) => [...r].map((_, x) => (x === 5 && z === 3 ? '.' : 'a')).join(''));
      const dryRoom = await loadSheetRoom(sheet, async (id) => (id === 'join-hall' ? JSON.stringify(hall) : read(id)));
      report('join', 'a doorway cell that is dry in a room file stays dry when joined', waterBodyAtCell(dryRoom, 5, 3) === null && waterBodyAtCell(dryRoom, 4, 3) === 'a', `${waterBodyAtCell(dryRoom, 5, 3)} ${waterBodyAtCell(dryRoom, 4, 3)}`);
      let both = ''; try { await loadSheetRoom({ ...sheet, room: 'join-hall' }, read); } catch (e) { both = e.message; }
      report('join', 'refused: a sheet with both "room" and "assembly"', /exactly one/.test(both), both);
      const turned = await loadSheetRoom({ assembly: { ...sheet.assembly, rooms: [...sheet.assembly.rooms].reverse() } }, read);
      report('join', 'the order of the rooms does not change the joined plan (rooms placed at negative offsets move to 0 and up)', turned.plan.join() === room.plan.join() && turned.cameras['hall-main'].pos.join() === room.cameras['hall-main'].pos.join(), '');
      // the endless world's window (assembly.loose): ports left out stay wall, and one room is a window too
      const two = { id: 'w', rooms: sheet.assembly.rooms.slice(0, 2), connections: [['hall.east', 'pool.west']] };
      const pair = await loadSheetRoom({ assembly: { ...two, loose: true } }, read);
      report('join', 'loose: a port left out of the connections stays wall; the connected one is a doorway', pair.w === 23 && pair.ports.length === 0 && [8, 9, 10].every((z) => pair.plan[z][22] === '#') && pair.plan[3][8] === '.' && pair.plan[3][9] === '.', `${pair.w} x ${pair.d}`);
      const one = await loadSheetRoom({ assembly: { id: 'w', rooms: [sheet.assembly.rooms[0]], connections: [], loose: true } }, read), alone = parseRoom(await read('join-hall'));
      report('join', 'loose: a window of one room is that room with its port walled up', one.w === alone.w && one.d === alone.d && one.ports.length === 0 && [2, 3, 4].every((z) => one.plan[z][8] === '#' && alone.plan[z][8] === '.') && !!one.cameras['hall-main'] && !!one.cameras.main, '');
      const strict = ['', ''];
      try { await loadSheetRoom({ assembly: two }, read); } catch (e) { strict[0] = e.message; }
      try { await loadSheetRoom({ assembly: { id: 'w', rooms: [sheet.assembly.rooms[0]], connections: [] } }, read); } catch (e) { strict[1] = e.message; }
      const lit = await loadSheetRoom({ assembly: { id: 'w', rooms: [{ id: 'e', room: 'route-entry' }], connections: [], loose: true, sun: [0.3, -0.8, 0.2] } }, read);
      let clash = ''; try { await loadSheetRoom({ assembly: { ...sheet.assembly, loose: true, sun: [0.3, -0.8, 0.2] } }, read); } catch (e) { clash = e.message; }
      const own = room.sources.find((s) => s.type === 'sun').dir, same = await loadSheetRoom({ assembly: { ...sheet.assembly, loose: true, sun: own } }, read);
      report('join', 'assembly "sun": a window without a sun of its own gets it; the same sun joins, a different one is refused', JSON.stringify(lit.sources.filter((s) => s.type === 'sun').map((s) => s.dir)) === '[[0.3,-0.8,0.2]]' && same.sources.filter((s) => s.type === 'sun').length === 1 && /different suns/.test(clash), clash);
      report('join', 'without loose: a port left out and a single room are still refused', /not connected/.test(strict[0]) && /at least 2/.test(strict[1]), strict.join(' | '));
    }
  }],

  ['pool1', (report) => {
    const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(here, rel), 'utf8'));
    { const room = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'pool1.room.json'), 'utf8')), a = readJson('sheets/pool1.json'), b = readJson('sheets/pool1-caustics.json');
      report('pool1', 'item 30: room pool1 (ref pictures/pool1.jpg) is made only of built components: 2 round columns, 1 ladder, 1 through window row, 1 platform deck, a sun', room.ref === 'pictures/pool1.jpg' && room.columns.length === 2 && room.columns.every((c) => c.shape === 'round') && room.ladders.length === 1 && room.windowRows.length === 1 && room.windowRows[0].mode === 'through' && room.platforms.length === 1 && room.sources.some((s) => s.type === 'sun'));
      report('pool1', 'sheet pool1-caustics differs from sheet pool1 only by water: caustics-demo', b.water === 'caustics-demo' && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => k === 'water' || a[k] === b[k])); }
  }],

  ['ports', async (report) => {
    // item 33 (room format 2): ports and footprint
    const { portsMatch, waterLevelAt } = await import('../js/room.js');
    const make = (edit) => {
      const r = { id: 'ports', format: 2, ceiling: 3, waterLevel: 0.3, floorStep: 0.15,
        grids: { plan: ['########', '#......#', '#......#', '#......#', '########'], floor: ['00000000', '00000000', '00000333', '00000333', '00000000'] },
        objects: [{ type: 'camera', name: 'main', pos: [2, 1.6, 2], look: [4, 1.6, 2] }, { type: 'sun', dir: [0.4, -0.8, 0.3] },
          { type: 'port', name: 'west', wall: 'W', from: 1, to: 3, height: 2.2 }, { type: 'port', name: 'south', wall: 'S', from: 2, to: 4, height: 2.2 }, { type: 'port', name: 'east', wall: 'E', from: 2, to: 4, height: 2.2 }] };
      if (edit) edit(r);
      return JSON.stringify(r);
    };
    const msg = (edit) => { try { parseRoom(make(edit)); return ''; } catch (e) { return e.message; } };
    let r = null, err = '';
    try { r = parseRoom(make()); } catch (e) { err = e.message; }
    const [wp, sp, ep] = r ? r.ports : [{}, {}, {}];
    report('port', 'a port carves its cells with its height, and gives centre, width, outward direction, floor and water level', !!r && r.plan[1][0] === '.' && r.plan[2][0] === '.' && r.plan[3][0] === '#' && r.doorHeights.get(8) === 2.2 && JSON.stringify([wp.centre, wp.width, wp.dir, wp.floor, wp.water]) === '[[0,2],2,[-1,0],0,0.3]' && JSON.stringify([sp.centre, sp.dir, sp.floor, sp.water]) === '[[3,5],[0,1],0,0.3]' && JSON.stringify([ep.centre, ep.dir, ep.water]) === '[[8,3],[1,0],null]' && Math.abs(ep.floor - 0.45) < 1e-9, err);
    report('port', 'footprint: the outer rectangle in metres and every outer wall cell of the file, ports included', !!r && r.footprint.x1 === 8 && r.footprint.z1 === 5 && r.footprint.walls.length === 22 && r.footprint.walls.includes(8), r ? `${r.footprint.walls.length} cells` : '');
    report('port', 'water level at a point: dry above the water, none in a wall or outside', !!r && waterLevelAt(r, 1.5, 1.5) === 0.3 && waterLevelAt(r, 5.5, 2.5) === -Infinity && waterLevelAt(r, 3.5, 0.5) === -Infinity && waterLevelAt(r, -1, 1) === -Infinity, '');
    const port = (i, k, v) => (x) => { x.objects[2 + i][k] = v; };
    const cases = [['needs format 2', (x) => { delete x.format; }], ['format 1 stated', (x) => { x.format = 1; }, 'needs format 2'], ['format 3', (x) => { x.format = 3; }, '1 or 2'],
      ['corner', port(0, 'from', 0), 'between the corners'], ['past the wall', port(0, 'to', 5), 'between the corners'], ['empty', port(0, 'to', 1), 'between the corners'],
      ['not wall inside', (x) => { x.grids.plan[2] = '##.....#'; }, 'not plain flat floor'], ['uneven floor', (x) => { x.grids.floor[2] = '03000333'; }, 'one floor height'], ['twice the name', port(1, 'name', 'west'), 'used twice'],
      ['above the ceiling', port(0, 'height', 3.1)], ['ramp inside', (x) => { x.objects.push({ type: 'ramp', x: [1, 2], z: [1, 2], dir: 'E', from: 0, to: 0.15 }); }, 'not plain flat floor'], ['two ports, one cell', (x) => { x.objects.push({ type: 'port', name: 'again', wall: 'W', from: 1, to: 2, height: 2 }); }, 'not outer wall']];
    const bad = cases.filter(([n, edit, needle = n]) => !msg(edit).includes(needle));
    report('port', 'format 2 is required, and a port outside the corners, over a bad inside cell, an uneven floor, a used name or a used cell is an error', bad.length === 0, bad.map(([n]) => n).join(', '));
    const a = { width: 2, height: 2.2, floor: 0, dir: [-1, 0], wall: 'W', water: 0.3 }, b = { ...a, dir: [1, 0], wall: 'E' };
    const miss = [['width', { width: 2.02 }], ['height', { height: 2.5 }], ['floor', { floor: 0.15 }], ['face each other', { dir: [0, 1] }], ['water', { water: null }], ['water', { water: 1.1 }]].filter(([needle, d]) => { const m = portsMatch(a, { ...b, ...d }); return m.ok || m.reasons.length !== 1 || !m.reasons[0].includes(needle); });
    report('port', 'portsMatch: a facing pair joins (1 cm tolerance, or both dry); each mismatch gives its own reason', portsMatch(a, b).ok && portsMatch(a, { ...b, width: 2.01 }).ok && portsMatch({ ...a, water: null }, { ...b, water: null }).ok && miss.length === 0, miss.map(([n]) => n).join(', '));
    const world = (await import('../js/move/world.js')).createWorld(r);
    const mesh = buildSurfaces(r, { tileSize: 0.25, wall: [1, 1, 1], ceiling: [1, 1, 1], floor: [1, 1, 1] });
    const slope = (dir, from, to) => { const s = parseRoom(make((x) => { x.waterLevel = 0.5; x.objects = x.objects.filter((o) => o.type !== 'port'); x.objects.push({ type: 'ramp', x: [2, 3], z: [1, 2], dir, from, to }); })); return [2, 3].map((cx) => waterLevelAt(s, cx + 0.5, 1.5) === 0.5); };
    report('port', 'a ramp cell is wet only when its own lower edge is under the water (both slope directions)', JSON.stringify([slope('E', 0, 2), slope('E', 2, 0), slope('W', 0, 2)]) === '[[true,false],[false,true],[false,true]]', '');
    const over = parseRoom(make((x) => { x.waterLevel = 0.5; x.objects = x.objects.filter((o) => o.type !== 'port'); x.objects.push({ type: 'ramp', x: [2, 3], z: [1, 2], dir: 'E', from: 1, to: 2 }, { type: 'ramp', x: [2, 3], z: [1, 2], dir: 'E', from: 0, to: 0.4 }); }));
    report('port', 'where ramps overlap the water level follows the later one, as the floor does', waterLevelAt(over, 2.5, 1.5) === 0.5, '');
    report('port', 'portsMatch: water levels 9 mm apart do not join', !portsMatch(a, { ...b, water: 0.309 }).ok, '');
    report('port', 'a port room builds finite surfaces and the world answers at the mouth', mesh.pos.every(Number.isFinite) && Number.isFinite(world.groundHeight(0.1, 1.5)), `${mesh.pos.length / 3} vertices`);
  }],
];
