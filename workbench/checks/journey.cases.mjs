import fs from 'node:fs';
import path from 'node:path';
import { here } from './fixtures.mjs';
import { createJourneyGen, parseJourneySeed, tryParseJourneySeed, parseJourneyReach, parseJourneyPace, parseJourneyRoomId, journeyBakeCacheKey, JOURNEY_ZONES, JOURNEY_ZONE_BUILDERS, JOURNEY_DEFAULT_REACH, JOURNEY_PACES } from '../js/journey-gen.js';
import { createJourneyState } from '../js/journey-state.js';
import { loadSheetRoom, joinRoomsCore, attachDecks } from '../js/join-rooms.js';
import { parseRoom } from '../js/room.js';
import { windowSheet } from '../js/world-stream.js';
import { mergeLamps } from '../js/kit/lamp-math.js';
import { createWorld } from '../js/move/world.js';
import { rng } from '../js/rng.js';

const readRoom = async (id) => fs.readFileSync(path.join(here, 'rooms', `${id}.room.json`), 'utf8');

export default [
  ['journey-seeds', async (report) => {
    const seeds = [1, 2, 34, 72, 28, 29, 48];
    const gens = seeds.map((s) => createJourneyGen(s, { fresh: true }));
    const again = seeds.map((s) => createJourneyGen(s, { fresh: true }));
    report('journey', 'fresh uncached calls reproduce identical layout and room texts without returning same object', gens.every((g, i) => g !== again[i] && g.layoutSignature === again[i].layoutSignature && g.placed.every((n) => (n.role === 'start' || n.role === 'exit' ? true : g.buildRoomText(n.i) === again[i].buildRoomText(n.i)))));
    report('journey', 'regression seeds 1, 2, 34, 72 and 28, 29, 48 all produce distinct layouts', new Set(gens.map((g) => g.layoutSignature)).size === seeds.length);
    report('journey', 'fallback seeds 1, 2, 34, 72 use deterministic east-fallback while 28, 29, 48 stay normal', gens.slice(0, 4).every((g) => g.layoutMode === 'east-fallback') && gens.slice(4).every((g) => g.layoutMode === 'normal'));
    report('journey', 'zone names do not duplicate their floorLabel prefix', JOURNEY_ZONES.every((z) => !z.name.startsWith(z.floorLabel)));

    let badRejected = true;
    for (const bad of ['', '0', '-5', 'abc', '28.5', '028', '2147483648']) {
      let threw = false;
      try { parseJourneySeed(bad); } catch { threw = true; }
      if (!threw || tryParseJourneySeed(bad).ok) badRejected = false;
    }
    report('journey', 'invalid journey seeds throw explicit errors and fail shared validator', badRejected);

    let reachGuardOk = parseJourneyReach(null) === 2
      && parseJourneyReach(undefined, 2) === 2
      && parseJourneyReach(undefined, 1) === 1
      && parseJourneyReach(1) === 1
      && parseJourneyReach(2) === 2
      && parseJourneyReach('1') === 1
      && parseJourneyReach('2') === 2;
    for (const bad of [0, -1, 3, 4, '', ' ', '0', '3', '1.5', '01', 'abc']) {
      let threw = false;
      try { parseJourneyReach(bad); } catch { threw = true; }
      if (!threw) reachGuardOk = false;
    }
    let badFallbackThrew = false;
    try { parseJourneyReach(null, 3); } catch { badFallbackThrew = true; }
    let windowBadReachThrew = true;
    for (const [g, idx, badReach] of [[gens[0], 12, 3], [gens[4], 12, 0]]) {
      let threw = false;
      try { g.window(idx, badReach); } catch { threw = true; }
      if (!threw) windowBadReachThrew = false;
    }
    report('journey', 'parseJourneyReach and gen.window enforce reach 1..2 (default 2) and reject invalid values explicitly', reachGuardOk && badFallbackThrew && windowBadReachThrew);

    const kA = journeyBakeCacheKey([0, 1, 2, 15], 'swap-k', 'normal');
    const kB = journeyBakeCacheKey([15, 1, 0, 2], 'swap-k', 'normal');
    const kA2 = journeyBakeCacheKey([0, 1, 2, 15], 'swap-k', 'normal');
    const kDiff = journeyBakeCacheKey([0, 1, 2, 15], 'swap-k2', 'normal');
    const kLong = journeyBakeCacheKey([0, 1, 2, 15], 'swap-k', 'long');
    let emptyKeyThrew = false;
    try { journeyBakeCacheKey([], 'swap-k'); } catch { emptyKeyThrew = true; }
    let badPaceKeyThrew = false;
    try { journeyBakeCacheKey([0, 1], 'swap-k', 'huge'); } catch { badPaceKeyThrew = true; }
    report('journey', 'journeyBakeCacheKey preserves BFS member order and distinguishes swap keys and pace', kA !== kB && kA === kA2 && kA !== kDiff && kA !== kLong && emptyKeyThrew && badPaceKeyThrew, `${kA} vs ${kB} vs ${kLong}`);

    let paceGuardOk = parseJourneyPace(null) === 'normal'
      && parseJourneyPace(undefined, 'long') === 'long'
      && JOURNEY_PACES.every((p) => parseJourneyPace(p) === p && parseJourneyPace(` ${p} `) === p);
    for (const bad of ['', ' ', 'huge', 'medium', 1, 'NORMAL']) {
      let threw = false;
      try { parseJourneyPace(bad); } catch { threw = true; }
      if (!threw) paceGuardOk = false;
    }
    let badPaceFallbackThrew = false;
    try { parseJourneyPace(null, 'huge'); } catch { badPaceFallbackThrew = true; }
    const ridNew = parseJourneyRoomId('journey-s28-plong-r12');
    const ridOld = parseJourneyRoomId('journey-s28-r12');
    const ridBad = parseJourneyRoomId('journey-s28-phuge-r12');
    report(
      'journey',
      'parseJourneyPace and parseJourneyRoomId validate pace and preserve legacy ID compatibility',
      paceGuardOk && badPaceFallbackThrew && ridNew?.seed === 28 && ridNew?.pace === 'long' && ridNew?.index === 12 && ridOld?.seed === 28 && ridOld?.pace === 'normal' && ridOld?.index === 12 && ridBad === null,
    );

    let paceScaleOk = true, paceScaleErr = '';
    const paceGens = {};
    let paceMaxLamps = 0;
    try {
      for (const p of JOURNEY_PACES) {
        const pg = createJourneyGen(28, { pace: p, fresh: true });
        paceGens[p] = pg;
        await pg.validateAll(readRoom, { checkDoorways: true });
        const bz = new Set(pg.branchNodes.map((b) => b.zone));
        if (!['z1', 'z2', 'z3', 'z4'].every((z) => bz.has(z))) throw new Error(`pace ${p}: missing branch zone`);
        for (const n of pg.placed) {
          const wObj = pg.window(n.i, JOURNEY_DEFAULT_REACH);
          const rm = await loadSheetRoom(windowSheet(wObj, pg.sun), readRoom);
          paceMaxLamps = Math.max(paceMaxLamps, mergeLamps(undefined, rm.lamps).length);
        }
      }
      if (!(paceGens.short.mainlineNodes.length < paceGens.normal.mainlineNodes.length && paceGens.normal.mainlineNodes.length < paceGens.long.mainlineNodes.length)) {
        paceScaleOk = false;
        paceScaleErr = `counts: ${paceGens.short.mainlineNodes.length}/${paceGens.normal.mainlineNodes.length}/${paceGens.long.mainlineNodes.length}`;
      }
      if (paceMaxLamps > 16) {
        paceScaleOk = false;
        paceScaleErr = `max lamps ${paceMaxLamps} > 16`;
      }
    } catch (e) { paceScaleOk = false; paceScaleErr = e.message; }
    report(
      'journey',
      'pace short/normal/long scale mainline rooms, load via loadSheetRoom, and stay within 16 lamps',
      paceScaleOk,
      paceScaleErr || `${paceGens.short?.mainlineNodes.length}/${paceGens.normal?.mainlineNodes.length}/${paceGens.long?.mainlineNodes.length} rooms, max lamps ${paceMaxLamps}/16`,
    );

    let allJoin = true, maxLamps = 0, err = '';
    for (const g of gens) {
      try {
        await g.validateAll(readRoom, { checkDoorways: true });
        const bz = new Set(g.branchNodes.map((b) => b.zone));
        if (!['z1', 'z2', 'z3', 'z4'].every((z) => bz.has(z))) throw new Error(`seed ${g.seed}: missing branch zones`);
        for (const idx of [g.startIndex, g.exitIndex, g.mainlineNodes[Math.floor(g.mainlineNodes.length / 2)].i, g.mainlineNodes.find((n) => n.zone === 'z4').i]) {
          const w = g.window(idx, JOURNEY_DEFAULT_REACH);
          const r = await loadSheetRoom(windowSheet(w, g.sun), readRoom);
          maxLamps = Math.max(maxLamps, mergeLamps(undefined, r.lamps).length);
        }
      } catch (e) { allJoin = false; err = e.message; break; }
    }
    report('journey', 'regression & reference seeds parse, validate doorways, have 4-zone branches, and stay within 16 lamps', allJoin && maxLamps <= 16, err || `max lamps ${maxLamps}/16`);

    // Verify joinRoomsCore + attachDecks translate decks by room offset x unit and expose walkable groundHeight
    {
      const mkSimple = (id, portWall, portName) => JSON.stringify({
        id, format: 2, unit: 1, ceiling: 6, waterLevel: 0.2, floorStep: 0.5,
        grids: {
          plan: ['########', '#......#', '#......#', '#......#', '#......#', '#......#', '#......#', '########'],
          floor: Array(8).fill('22222222'),
        },
        objects: [
          { type: 'sun', dir: [0.3, -1, 0.2] },
          { type: 'port', name: portName, wall: portWall, from: 2, to: 5, height: 2.5 },
          { type: 'camera', name: 'main', pos: [3.5, 2.6, 3.5], look: [4.5, 2.5, 3.5] },
        ],
      });
      const deckB = [{ x0: 2, z0: 2, x1: 4, z1: 4, y0: 2.5, y1: 3.0, walk: true }];
      const { text: jt, decks: jd } = joinRoomsCore(
        'deck-merge-test',
        [{ id: 'a', text: mkSimple('a', 'E', 'east') }, { id: 'b', text: mkSimple('b', 'W', 'west'), decks: deckB }],
        [['a.east', 'b.west']],
      );
      const jr = attachDecks(parseRoom(jt), jd);
      const wld = createWorld(jr);
      const shiftedOk = jd.length === 1 && jd[0].x0 === 10 && jd[0].x1 === 12 && jd[0].z0 === 2 && jd[0].z1 === 4;
      const walkOk = wld.groundHeight(11, 3, 3.2) === 3.0 && wld.groundHeight(11, 3, 1.5) === 1.0;
      report('journey', 'joinRoomsCore + attachDecks translate decks by room offset and expose walkable upper floor', shiftedOk && walkOk, `deck=[${jd[0]?.x0}..${jd[0]?.x1},${jd[0]?.z0}..${jd[0]?.z1}]`);
    }

    // Verify shared JOURNEY_ZONE_BUILDERS registry covers every procedural zone:role,
    // emits parseable zone-accurate Format 2 rooms (with decks), and matches actual generated room output
    const refGen = createJourneyGen(28, { fresh: true });
    const procNodes = refGen.placed.filter((n) => n.role !== 'start' && n.role !== 'exit');
    const registryKeys = Object.keys(JOURNEY_ZONE_BUILDERS).sort();
    const generatedKeys = [...new Set(procNodes.map((n) => `${n.zone}:${n.role}`))].sort();
    const zoneExpect = {
      'z1:hall': (r) => r.ports.every((p) => p.floor === 3.75) && r.surfaceOpenings.some((o) => o.surface === 'ceiling'),
      'z1:branch': (r) => r.ports.every((p) => p.floor === 3.75) && r.surfaceOpenings.some((o) => o.surface === 'ceiling'),
      'z2:courtyard': (r) => r.ports.every((p) => p.floor === 3.75) && r.surfaceOpenings.some((o) => o.surface === 'ceiling') && Boolean(r.waterGrid) && r.waterGrid.join('').includes('b') && r.waterGrid.join('').includes('c'),
      'z2:branch': (r) => r.ports.every((p) => p.floor === 3.75) && r.surfaceOpenings.some((o) => o.surface === 'ceiling') && r.waterBodies.has('c'),
      'z2:ascent': (r) => r.ports.some((p) => p.floor === 3.75) && r.ports.some((p) => p.floor === 6.75) && r.stairs.length >= 2,
      'z3:pipe': (r) => r.ports.every((p) => p.floor === 6.75) && !r.surfaceOpenings.some((o) => o.surface === 'ceiling') && r.pipes.length > 0,
      'z3:branch': (r) => r.ports.every((p) => p.floor === 6.75) && !r.surfaceOpenings.some((o) => o.surface === 'ceiling') && r.pipes.length > 0,
      'z3:descent': (r) => r.ports.some((p) => p.floor === 6.75) && r.ports.some((p) => p.floor === 1.5) && r.stairs.length >= 3,
      'z4:cistern': (r) => r.ports.every((p) => p.floor === 1.5) && !r.surfaceOpenings.some((o) => o.surface === 'ceiling') && r.waterBodies.has('d'),
      'z4:branch': (r) => r.ports.every((p) => p.floor === 1.5) && !r.surfaceOpenings.some((o) => o.surface === 'ceiling') && r.waterBodies.has('d'),
    };
    let registryOk = registryKeys.length === Object.keys(zoneExpect).length
      && registryKeys.every((k, i) => k === generatedKeys[i] && typeof JOURNEY_ZONE_BUILDERS[k] === 'function');
    let registryErr = registryOk ? '' : `key mismatch: [${registryKeys.join(',')}] vs [${generatedKeys.join(',')}]`;
    if (registryOk) {
      for (const key of registryKeys) {
        const node = procNodes.find((n) => `${n.zone}:${n.role}` === key);
        const actualData = refGen.buildRoomData(node.i);
        const actual = attachDecks(parseRoom(actualData.text), actualData.decks);
        const ports = actual.ports.map((p) => ({ wall: p.wall, from: p.from }));
        const baseSpec = {
          id: node.file,
          zone: node.zone,
          role: node.role,
          w: actual.w,
          d: actual.d,
          ports,
          archetype: node.archetype,
          inWall: ports[0]?.wall,
          outWall: ports[1]?.wall,
          inFrom: ports[0]?.from,
          outFrom: ports[1]?.from,
        };
        try {
          const out = JOURNEY_ZONE_BUILDERS[key]({ ...baseSpec, rand: rng('journey-room', node.roomSeed) });
          const data = typeof out === 'string' ? { text: out, decks: [] } : { text: out.text, decks: out.decks ?? [] };
          const parsed = attachDecks(parseRoom(data.text), data.decks);
          const portsSame = parsed.ports.length === actual.ports.length
            && parsed.ports.every((p, idx) => p.wall === actual.ports[idx].wall && p.from === actual.ports[idx].from && p.to === actual.ports[idx].to && p.floor === actual.ports[idx].floor);
          if (parsed.id !== node.file || parsed.format !== 2 || parsed.w !== actual.w || parsed.d !== actual.d || parsed.floorStep !== actual.floorStep || !portsSame || !zoneExpect[key](parsed)) {
            throw new Error(`${key}: parsed room contract mismatch`);
          }
          if (data.text !== actualData.text || JSON.stringify(data.decks) !== JSON.stringify(actualData.decks)) {
            throw new Error(`${key}: direct builder output does not match generated room data`);
          }
        } catch (e) {
          registryOk = false;
          registryErr = e.message;
          break;
        }
      }
    }
    report('journey', 'shared JOURNEY_ZONE_BUILDERS builds parseable zone-accurate rooms matching generated output for every zone:role', registryOk, registryErr || `${registryKeys.length} zone:role builders`);

    // Verify ALL z1:hall lamps sit above open floor cells and show v1 court landmarks (round columns, skylight, entry threshold deck, roundProp/windowRow)
    let z1Checked = 0, z1LampOpen = true, z1CourtStyled = true, z1LampDetail = '';
    for (const g of gens) {
      for (const n of g.placed.filter((x) => x.zone === 'z1' && x.role === 'hall')) {
        z1Checked++;
        const d = g.buildRoomData(n.i);
        const pr = attachDecks(parseRoom(d.text), d.decks);
        for (const [li, l] of pr.lamps.entries()) {
          const cx = Math.floor(l.pos[0] / pr.unit), cz = Math.floor(l.pos[2] / pr.unit);
          const cell = pr.plan[cz]?.[cx];
          if (cell !== '.' || l.pos[1] >= pr.ceiling) {
            z1LampOpen = false;
            z1LampDetail = `seed ${g.seed} room ${n.i} lamp ${li} at [${l.pos.join(',')}] cell=${cell}`;
            break;
          }
        }
        const hasRoundCol = pr.columns.some((c) => c.shape === 'round');
        const hasSky = pr.surfaceOpenings.some((o) => o.surface === 'ceiling');
        const hasThreshold = (pr.decks ?? []).some((dk) => dk.walk === false && dk.y1 === pr.ceiling && dk.y0 < pr.ceiling - 1.5);
        const hasDetail = pr.roundProps.length > 0 || pr.windowRows.length > 0;
        if (!hasRoundCol || !hasSky || !hasThreshold || !hasDetail) {
          z1CourtStyled = false;
          z1LampDetail = `seed ${g.seed} room ${n.i}: roundCol=${hasRoundCol} sky=${hasSky} thr=${hasThreshold} detail=${hasDetail}`;
        }
      }
    }
    report('journey', 'z1:hall rooms keep open lamps and feature round columns, skylights, entry threshold, and roundProp/windowRow', z1Checked > 0 && z1LampOpen && z1CourtStyled, z1LampDetail || `${z1Checked} rooms checked`);

    // Verify ALL z2:courtyard rooms show v1 shore + 2F deck gallery (walkable via BFS to y >= 6.5!), spiralStair, windowRow, ladder, funnel/round skylight
    let z2Checked = 0, z2ShoreOk = true, z2Detail = '';
    for (const g of gens) {
      for (const n of g.placed.filter((x) => x.zone === 'z2' && x.role === 'courtyard')) {
        z2Checked++;
        const d = g.buildRoomData(n.i);
        const pr = attachDecks(parseRoom(d.text), d.decks);
        const wGrid = pr.waterGrid ? pr.waterGrid.join('') : '';
        const hasWater = wGrid.includes('b') && wGrid.includes('c');
        const hasDeck2F = (pr.decks ?? []).some((dk) => dk.walk && dk.y1 >= 6.5);
        const hasSpiral = pr.spiralStairs.length >= 1;
        const hasWin = pr.windowRows.length >= 1;
        const hasLadder = pr.ladders.length >= 1;
        const hasShoreMark = pr.columns.some((c) => c.shape === 'funnel') || pr.surfaceOpenings.some((o) => o.surface === 'ceiling' && o.round);
        let reached2F = false;
        if (hasDeck2F) {
          const wld = createWorld(pr);
          const p0 = pr.ports[0];
          const mid = (p0.from + p0.to) / 2;
          const start = p0.wall === 'W' ? [2.5, mid] : p0.wall === 'E' ? [pr.w - 2.5, mid] : p0.wall === 'N' ? [mid, 2.5] : [mid, pr.d - 2.5];
          const cols = Math.ceil(pr.w / 0.5), rows = Math.ceil(pr.d / 0.5);
          const keyOf = (ix, iz) => iz * cols + ix;
          const sx = Math.floor(start[0] / 0.5), sz = Math.floor(start[1] / 0.5);
          const sy = wld.groundHeight(start[0], start[1], p0.floor + 0.35);
          const seen = new Set([keyOf(sx, sz) + ':' + Math.round(sy * 4)]);
          const q = [[sx, sz, sy]];
          for (let i = 0; i < q.length; i++) {
            const [ix, iz, cy] = q[i];
            if (cy >= 6.5) { reached2F = true; break; }
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const nx = ix + dx, nz = iz + dz;
              if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
              const wx = (nx + 0.5) * 0.5, wz = (nz + 0.5) * 0.5;
              const ny = wld.groundHeight(wx, wz, cy + 0.35);
              if (!Number.isFinite(ny) || Math.abs(ny - cy) > 0.35 + 1e-6) continue;
              if (wld.blocked(wx, wz, cy, 0.25, 0.35, 1.6) || wld.blocked(wx, wz, ny, 0.25, 0.35, 1.6)) continue;
              const nk = keyOf(nx, nz) + ':' + Math.round(ny * 4);
              if (seen.has(nk)) continue;
              seen.add(nk);
              q.push([nx, nz, ny]);
            }
          }
        }
        let lampsOk = true;
        for (const [li, l] of pr.lamps.entries()) {
          const cx = Math.floor(l.pos[0] / pr.unit), cz = Math.floor(l.pos[2] / pr.unit);
          if (pr.plan[cz]?.[cx] !== '.' || l.pos[1] >= pr.ceiling) {
            lampsOk = false;
            z2Detail = `seed ${g.seed} room ${n.i} lamp ${li} buried`;
          }
        }
        if (!hasWater || !hasDeck2F || !reached2F || !hasSpiral || !hasWin || !hasLadder || !hasShoreMark || !lampsOk) {
          z2ShoreOk = false;
          if (!z2Detail) z2Detail = `seed ${g.seed} room ${n.i}: water=${hasWater} deck2F=${hasDeck2F} reach2F=${reached2F} spiral=${hasSpiral} win=${hasWin} ladder=${hasLadder} shore=${hasShoreMark}`;
          break;
        }
      }
    }
    report('journey', 'z2:courtyard rooms have dual water, walkable 2F deck (BFS>=6.5m), spiralStair, windowRow, ladder, and funnel/round sky', z2Checked > 0 && z2ShoreOk, z2Detail || `${z2Checked} rooms checked`);

    // Verify Z3 pipe rooms: drop ceiling decks, windowRow, wallPipe, grille, zero skylights, lamps below drop ceiling
    let z3Checked = 0, z3Ok = true, z3Detail = '';
    for (const g of gens) {
      for (const n of g.placed.filter((x) => x.zone === 'z3' && x.role === 'pipe')) {
        z3Checked++;
        const d = g.buildRoomData(n.i);
        const pr = attachDecks(parseRoom(d.text), d.decks);
        const hasDrop = (pr.decks ?? []).some((dk) => dk.walk === false && dk.y0 <= 9.5);
        const hasWin = pr.windowRows.length >= 1;
        const hasPipe = pr.pipes.length >= 1;
        const hasGrille = pr.props.some((p) => p.kind === 'grille');
        const noSky = !pr.surfaceOpenings.some((o) => o.surface === 'ceiling');
        let lampsOk = true;
        for (const l of pr.lamps) {
          for (const dk of pr.decks ?? []) {
            if (l.pos[0] >= dk.x0 && l.pos[0] <= dk.x1 && l.pos[2] >= dk.z0 && l.pos[2] <= dk.z1 && l.pos[1] >= dk.y0) {
              lampsOk = false;
              z3Detail = `seed ${g.seed} room ${n.i}: lamp y=${l.pos[1]} inside drop ceiling y0=${dk.y0}`;
            }
          }
        }
        if (!hasDrop || !hasWin || !hasPipe || !hasGrille || !noSky || !lampsOk) {
          z3Ok = false;
          if (!z3Detail) z3Detail = `seed ${g.seed} room ${n.i}: drop=${hasDrop} win=${hasWin} pipe=${hasPipe} grille=${hasGrille} noSky=${noSky} lamps=${lampsOk}`;
          break;
        }
      }
    }
    report('journey', 'z3:pipe rooms have drop ceilings, windowRow, wallPipe, grille, zero skylights, and lamps below ceilings', z3Checked > 0 && z3Ok, z3Detail || `${z3Checked} rooms checked`);

    // Verify Z4 cisterns: entry threshold deck, floating roundProp ring, ladder, zero skylights, lamps clear of decks
    let z4Checked = 0, z4Ok = true, z4Detail = '';
    for (const g of gens) {
      for (const n of g.placed.filter((x) => x.zone === 'z4' && x.role === 'cistern')) {
        z4Checked++;
        const d = g.buildRoomData(n.i);
        const pr = attachDecks(parseRoom(d.text), d.decks);
        const hasThr = (pr.decks ?? []).some((dk) => dk.walk === false && dk.y1 === pr.ceiling && dk.y0 <= 4.5);
        const hasRing = pr.roundProps.some((rp) => rp.kind === 'ring' && rp.lift >= 1.0);
        const hasLadder = pr.ladders.length >= 1;
        const noSky = !pr.surfaceOpenings.some((o) => o.surface === 'ceiling');
        let lampsOk = true;
        for (const l of pr.lamps) {
          for (const dk of pr.decks ?? []) {
            if (l.pos[0] >= dk.x0 && l.pos[0] <= dk.x1 && l.pos[2] >= dk.z0 && l.pos[2] <= dk.z1 && l.pos[1] >= dk.y0) {
              lampsOk = false;
              z4Detail = `seed ${g.seed} room ${n.i}: lamp y=${l.pos[1]} inside threshold y0=${dk.y0}`;
            }
          }
        }
        if (!hasThr || !hasRing || !hasLadder || !noSky || !lampsOk) {
          z4Ok = false;
          if (!z4Detail) z4Detail = `seed ${g.seed} room ${n.i}: thr=${hasThr} ring=${hasRing} ladder=${hasLadder} noSky=${noSky} lamps=${lampsOk}`;
          break;
        }
      }
    }
    report('journey', 'z4:cistern rooms have entry threshold, floating ring, ladder, zero skylights, and lamps clear of decks', z4Checked > 0 && z4Ok, z4Detail || `${z4Checked} rooms checked`);

    // Verify z2:branch terrace-to-pool drop stays <= 0.35 m (0.30 m) so disabling ledgeStop cannot trap the player
    let z2BranchChecked = 0, z2PoolSafe = true, z2PoolDetail = '';
    for (const g of gens) {
      for (const n of g.placed.filter((x) => x.zone === 'z2' && x.role === 'branch')) {
        const pr = parseRoom(g.buildRoomText(n.i));
        if (pr.w < 13 || pr.d < 13) continue;
        z2BranchChecked++;
        const wld = createWorld(pr);
        const terraceY = wld.groundHeight(6.5, 4.5);
        const poolY = wld.groundHeight(7.5, 5.5);
        const drop = Number((terraceY - poolY).toFixed(3));
        if (!(drop > 0 && drop <= 0.35)) {
          z2PoolSafe = false;
          z2PoolDetail = `seed ${g.seed} room ${n.i}: drop ${drop}m (terrace=${terraceY}, pool=${poolY})`;
          break;
        }
      }
    }
    report('journey', 'z2:branch terrace pool drop is step-out safe (<= 0.35 m)', z2BranchChecked > 0 && z2PoolSafe, z2PoolDetail || `${z2BranchChecked} branches checked`);
  }],

  ['journey-progression', async (report) => {
    const g = createJourneyGen(28);
    const st = createJourneyState(g);
    const et = g.exitTrigger;
    const ex = (et.x0 + et.x1) / 2, ez = (et.z0 + et.z1) / 2;

    const evEarly = st.update(ex, 2.25, ez, g.exitIndex);
    report('journey', 'entering exit before visiting all 4 zones does not complete', !st.completed && evEarly.some((e) => e.type === 'exit-locked' && e.missing.length === 4));

    // Elevation check: visiting a Z3 room at wrong elevation (1F) must NOT credit Z3!
    const z3Node = g.mainlineNodes.find((n) => n.zone === 'z3' && n.role === 'pipe');
    st.update(z3Node.off[0] + 3, 3.75, z3Node.off[1] + 3, z3Node.i);
    report('journey', 'Z3 is not credited without true 2F elevation', !st.visited.has('z3'));

    // Visit all 4 zones at genuine elevations, then enter exit
    const z1Node = g.mainlineNodes.find((n) => n.zone === 'z1' && n.main);
    const z2Node = g.mainlineNodes.find((n) => n.zone === 'z2' && n.role === 'courtyard');
    const z4Node = g.mainlineNodes.find((n) => n.zone === 'z4' && n.role === 'cistern');
    st.update(z1Node.off[0] + 3, 3.75, z1Node.off[1] + 3, z1Node.i);
    st.update(z2Node.off[0] + 3, 4.5, z2Node.off[1] + 3, z2Node.i);
    st.update(z3Node.off[0] + 3, 6.75, z3Node.off[1] + 3, z3Node.i);
    st.update(z4Node.off[0] + 2, 1.5, z4Node.off[1] + 2, z4Node.i);
    // Step out of exit box first, then back in
    st.update(z4Node.off[0] + 3, 1.5, z4Node.off[1] + 2, z4Node.i);
    const evDone = st.update(ex, 2.25, ez, g.exitIndex);
    report('journey', 'entering exit after all 4 genuine zone arrivals completes and stays completed on backtrack', st.completed && evDone.some((e) => e.type === 'completed'));

    st.update(z4Node.off[0] + 2, 1.5, z4Node.off[1] + 2, z4Node.i);
    report('journey', 'backtracking after completion preserves completed state', st.completed && st.currentZone === 'z4');
  }],
];
