// STAGE 1, the terrain
// The styles an open space may take, taken from pictures/. This list is all the generator (js/field-forms.js) knows of them: each
// is a file of its own, and any of them may be left out (a set of ids given to Field; the player's choice is in the settings).
// One that is left out keeps its places plain and moves none of the others. pictures/pool12 is left out on purpose (user 2026-12-24)
//   id: { name, from, about,               shown in the settings
//     make(F, P, u) -> false | { ... }     changes the place P and tells what stands in it (js/field-forms.js growForms, standForms)
//                                          see, off, tilt or along: where to look from, for viewOf; eye: just there, towards `see`
//     level?                               it leaves every floor as it is
//     zones?                               only in these of the five worlds (js/field-looks.js)
//     dress?(put, { draw, slabs }, KIND) } draws what square tiles do not say, in the area's own metres (workbench/js/field-mesh.js)
import * as arcade from './arcade.js';
import * as screens from './screens.js';
import * as wells from './wells.js';
import * as terrace from './terrace.js';
import * as coffers from './coffers.js';
import * as panes from './panes.js';
import * as stilts from './stilts.js';
import * as lean from './lean.js';
import * as cascade from './cascade.js';
import * as nave from './nave.js';
import * as axis from './axis.js';
import * as cove from './cove.js';
import * as spout from './spout.js';
import * as blackPool from './black-pool.js';
import * as whiteArches from './white-arches.js';
import * as skyStair from './sky-stair.js';
import * as hungPool from './hung-pool.js';
import * as greatPipe from './great-pipe.js';
import * as guardTower from './guard-tower.js';
import * as showerWoods from './shower-woods.js';
import * as eightMouths from './eight-mouths.js';
import * as slowOrbit from './slow-orbit.js';
import * as lockerHall from './locker-hall.js';

// The places with a name (js/field-looks.js MARKED): zones: in which of the five worlds they are. A few to an area, rather beside the main line than on it
export const NAMED = ['black-pool', 'white-arches', 'sky-stair', 'hung-pool', 'great-pipe', 'guard-tower', 'shower-woods', 'eight-mouths', 'slow-orbit', 'locker-hall'];
// dealt out in rounds: the later ones only take what those before have left
export const ROUNDS = [NAMED, ['arcade', 'screens', 'wells', 'terrace', 'coffers'], ['panes', 'stilts', 'lean', 'cascade', 'nave', 'axis', 'cove', 'spout']];
export const STYLES = { arcade, screens, wells, terrace, coffers, panes, stilts, lean, cascade, nave, axis, cove, spout, 'black-pool': blackPool, 'white-arches': whiteArches, 'sky-stair': skyStair, 'hung-pool': hungPool, 'great-pipe': greatPipe, 'guard-tower': guardTower, 'shower-woods': showerWoods, 'eight-mouths': eightMouths, 'slow-orbit': slowOrbit, 'locker-hall': lockerHall };
export const ALL = Object.keys(STYLES);
