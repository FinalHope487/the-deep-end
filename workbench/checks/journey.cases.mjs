import fs from 'node:fs';
import path from 'node:path';
import { here } from './fixtures.mjs';
import { createJourneyGen, parseJourneySeed, tryParseJourneySeed, parseJourneyReach, parseJourneyPace, parseJourneyRoomId, journeyBakeCacheKey, JOURNEY_ZONES, JOURNEY_ZONE_BUILDERS, JOURNEY_DEFAULT_REACH, JOURNEY_PACES } from '../js/journey-gen.js';
import { createJourneyState } from '../js/journey-state.js';
import { loadSheetRoom } from '../js/join-rooms.js';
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

    // Verify shared JOURNEY_ZONE_BUILDERS registry covers every procedural zone:role,
    // emits parseable zone-accurate Format 2 rooms, and matches actual generated room output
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
        const actualText = refGen.buildRoomText(node.i);
        const actual = parseRoom(actualText);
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
          const text = JOURNEY_ZONE_BUILDERS[key]({ ...baseSpec, rand: rng('journey-room', node.roomSeed) });
          const parsed = parseRoom(text);
          const portsSame = parsed.ports.length === actual.ports.length
            && parsed.ports.every((p, idx) => p.wall === actual.ports[idx].wall && p.from === actual.ports[idx].from && p.to === actual.ports[idx].to && p.floor === actual.ports[idx].floor);
          if (parsed.id !== node.file || parsed.format !== 2 || parsed.w !== actual.w || parsed.d !== actual.d || parsed.floorStep !== actual.floorStep || !portsSame || !zoneExpect[key](parsed)) {
            throw new Error(`${key}: parsed room contract mismatch`);
          }
          if (text !== actualText) throw new Error(`${key}: direct builder output does not match generated room text`);
        } catch (e) {
          registryOk = false;
          registryErr = e.message;
          break;
        }
      }
    }
    report('journey', 'shared JOURNEY_ZONE_BUILDERS builds parseable zone-accurate rooms matching generated output for every zone:role', registryOk, registryErr || `${registryKeys.length} zone:role builders`);

    // Verify ALL z1:hall lamps sit above open floor cells and show court-style geometry (round columns / round skylight / divider walls)
    let z1Checked = 0, z1LampOpen = true, z1CourtStyled = true, z1LampDetail = '';
    for (const g of gens) {
      for (const n of g.placed.filter((x) => x.zone === 'z1' && x.role === 'hall')) {
        z1Checked++;
        const pr = parseRoom(g.buildRoomText(n.i));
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
        if (!hasRoundCol || !hasSky) {
          z1CourtStyled = false;
          z1LampDetail = `seed ${g.seed} room ${n.i}: roundCol=${hasRoundCol} sky=${hasSky}`;
        }
      }
    }
    report('journey', 'z1:hall court-style rooms keep all lamps above open floor cells and feature both round columns and ceiling skylights', z1Checked > 0 && z1LampOpen && z1CourtStyled, z1LampDetail || `${z1Checked} rooms checked`);

    // Verify ALL z2:courtyard rooms show shore-style dual water (b/c), stairs, funnel column or round skylight, and open-cell lamps
    let z2Checked = 0, z2ShoreOk = true, z2Detail = '';
    for (const g of gens) {
      for (const n of g.placed.filter((x) => x.zone === 'z2' && x.role === 'courtyard')) {
        z2Checked++;
        const pr = parseRoom(g.buildRoomText(n.i));
        const wGrid = pr.waterGrid ? pr.waterGrid.join('') : '';
        const hasWater = wGrid.includes('b') && wGrid.includes('c');
        const hasStairs = pr.stairs.length >= 1;
        const hasShoreMark = pr.columns.some((c) => c.shape === 'funnel') || pr.surfaceOpenings.some((o) => o.surface === 'ceiling' && o.round);
        let lampsOk = true;
        for (const [li, l] of pr.lamps.entries()) {
          const cx = Math.floor(l.pos[0] / pr.unit), cz = Math.floor(l.pos[2] / pr.unit);
          if (pr.plan[cz]?.[cx] !== '.' || l.pos[1] >= pr.ceiling) {
            lampsOk = false;
            z2Detail = `seed ${g.seed} room ${n.i} lamp ${li} buried`;
          }
        }
        if (!hasWater || !hasStairs || !hasShoreMark || !lampsOk) {
          z2ShoreOk = false;
          if (!z2Detail) z2Detail = `seed ${g.seed} room ${n.i}: water=${hasWater} stairs=${hasStairs} shoreMark=${hasShoreMark}`;
          break;
        }
      }
    }
    report('journey', 'z2:courtyard shore-style rooms have dual water, stairs, funnel/round skylight, and open lamps', z2Checked > 0 && z2ShoreOk, z2Detail || `${z2Checked} rooms checked`);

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
