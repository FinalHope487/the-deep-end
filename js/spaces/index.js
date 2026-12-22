// The spaces there are, by name. Each module: make(vary, rng) -> patch, and dress(put, args, KIND) if tiles do not say it all
// (js/field-patch.js). To see one: /field.html?space=<name>&vary=<number>
import { mulberry32, hash2 } from '../rng.js';
import * as example from './example.js';

export const SPACES = { example };
export const makeSpace = (name, vary = 0) => SPACES[name].make(vary, mulberry32(hash2(vary >>> 0, name.length, name.charCodeAt(0), 9600)));
