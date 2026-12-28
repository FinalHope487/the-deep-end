// STAGE 1, the terrain
// The spaces there are, by name. Each module: make(vary, rng) -> patch, and dress(put, args, KIND) if tiles do not say it all
// (js/field-patch.js). To see one: /field.html?space=<name>&vary=<number>
import { mulberry32, hash2 } from '../rng.js';
import * as example from './example.js';
import * as stairwell from './stairwell.js';
import * as tunnel from './tunnel.js';
import * as holes from './holes.js';
import * as baths from './baths.js';
import * as slides3 from './slides3.js';
import * as pipes from './pipes.js';
import * as spiral from './spiral.js';
import * as pool4 from './pool4.js';
import * as pool9 from './pool9.js';
import * as pool10 from './pool10.js';
import * as pool11 from './pool11.js';
import * as pool12 from './pool12.js';
import * as pool13 from './pool13.js';
import * as pool15 from './pool15.js';
import * as pool18 from './pool18.js';
import * as pool21 from './pool21.js';

export const SPACES = { example, stairwell, tunnel, holes, baths, slides3, pipes, spiral, pool4, pool9, pool10, pool11, pool12, pool13, pool15, pool18, pool21 };
export const makeSpace = (name, vary = 0) => SPACES[name].make(vary, mulberry32(hash2(vary >>> 0, name.length, name.charCodeAt(0), 9600)));
