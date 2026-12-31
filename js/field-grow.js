// STAGE 1, the order of it: how an area comes to be. First the lie of the land (js/field-plan.js), then it is mended
// (js/field-trim.js, js/field-lids.js) and what stands and hangs in it is put up. One step may undo what an earlier one looked at, so
// some come round again. No step keeps what was there before it, and none asks which other made a thing: it goes by the shape alone.
import { restart } from './field-ground.js';
import { layMarks, layMass, layLane, comb, settle, cutChambers, sinkPools, join, pourWater, raiseCeiling } from './field-plan.js';
import { prune, evenTops, levelCeilings, fillSlits, fillStumps, evenWalls } from './field-trim.js';
import { SIZE, BLOCK } from './field-size.js';
import { raiseLands, evenCrossings } from './field-layers.js';
import { evenFlights, flushBits } from './field-flush.js';
import { tuckCeilings } from './field-lids.js';
import { hollowFlights, thickenLandings } from './field-under.js';
import { growForms, standForms } from './field-forms.js';
import { layLine } from './field-line.js';
import { standColumns } from './field-columns.js';
import { laySlides } from './field-slides.js';
import { cutWindows } from './field-windows.js';
import { digExit } from './field-exit.js';
import { sinkHallPools, prepareHalls, finishHalls } from './field-halls.js';

// How far on it is, for one who waits: the share of the whole time that is gone when each of some steps begins (measured; the same to
// a few hundredths from seed to seed). The rest, from DRESSED on, is spent on the ways and on what an area is dressed with
const GONE = { land: 0, pools: 0.045, lands: 0.085, prune: 0.28, ceilings: 0.3, slits: 0.35, jogs: 0.4, blocks: 0.48, last: 0.62, columns: 0.86, windows: 0.91 }, ORDER = Object.keys(GONE);
export const DRESSED = 0.94;
let told = null;
export const onSteps = (say) => { told = say; };   // say(from, to, name, F): the step that begins runs from this share to that one
const begins = (F, name) => told?.(GONE[name], GONE[ORDER[ORDER.indexOf(name) + 1]] ?? DRESSED, name, F);

// hall: which of the places for a great hall to take, null for none. -> false: the hall it got cuts the area apart
export function grow(F, hall) {
  if (!plan(F, hall)) return false;
  mend(F);
  growForms(F); prepareHalls(F); layLine(F); begins(F, 'columns'); standColumns(F); standForms(F); laySlides(F); finishHalls(F); begins(F, 'windows'); cutWindows(F); digExit(F); thickenLandings(F);
  return true;   // the ground is finished: from here on nobody changes it
}

function plan(F, hall) {
  begins(F, 'land'); layMarks(F); layMass(F, hall); layLane(F); comb(F); settle(F); begins(F, 'pools'); cutChambers(F); sinkPools(F); sinkHallPools(F);
  const open = F.vast ? F.mass.reduce((n, m, i) => n + (m || F.vista[i] ? 0 : 1), 0) : 0;
  join(F);
  if (F.vast) { const got = F.flood(); if (got.reduce((n, v) => n + v, 0) < open * 0.6 || F.gates.some((g) => !got[F.at(g.x, g.z)])) return false; }
  begins(F, 'lands'); pourWater(F); raiseCeiling(F);
  restart(F);   // (from here on there are columns of air)
  raiseLands(F);
  return true;
}

function mend(F) {
  // what is filled may leave another slit beside it
  const slits = (near) => { near = fillSlits(F, near); for (let n = 0; near.size && n < 5; n++) near = fillSlits(F, near); };
  begins(F, 'prune'); prune(F); evenTops(F); begins(F, 'ceilings'); levelCeilings(F); begins(F, 'slits'); fillSlits(F); levelCeilings(F);   // (again: each moves what the other looks at)
  slits();
  fillStumps(F);
  // jogs first, then whole blocks; then, only about the places that moved, the slits those have left; then the jogs of it all
  const about = (list) => { const out = new Set(); for (const i of list) for (let c = -2; c <= 2; c++) for (let a = -2; a <= 2; a++) out.add(i + a + c * SIZE); return out; };
  begins(F, 'jogs'); evenWalls(F);
  begins(F, 'blocks'); slits(about(evenWalls(F, BLOCK)));
  begins(F, 'last'); evenWalls(F, 3, true); evenFlights(F); flushBits(F);
  tuckCeilings(F); evenCrossings(F); hollowFlights(F);
}
