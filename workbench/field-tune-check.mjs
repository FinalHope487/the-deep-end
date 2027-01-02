// Do the strengths of the filters (js/field-tune.js) leave everything as it is at 1, and hold back or let through as set?   node workbench/field-tune-check.mjs   (a second)
import { Tune, KNOBS, SETS, clean, fileText } from './js/field-tune.js';
import { Dread } from '../js/field-dread.js';

let bad = 0;
const ok = (what, is, more = '') => { if (!is) bad++; console.log(`${is ? 'PASS' : 'FAIL'} ${what}${is ? '' : ` ${more}`}`); };
const seen = (values, D, zone = 0) => { const view = { bend: 0.1, soft: 0.6, fringe: 0.5, bloom: 1.5, night: 0.4 }, d = new Dread(28, { D }), t = new Tune(values); d.update(0.1); d.apply(view); t.zone = zone; t.snap(); t.apply(view, 'dread'); t.apply(view, 'lens'); return view; };
const plain = (D) => { const view = { bend: 0.1, soft: 0.6, fringe: 0.5, bloom: 1.5, night: 0.4 }, d = new Dread(28, { D }); d.update(0.1); d.apply(view); return view; };
const none = { all: {}, zones: [] };
ok('at 1 the picture is as the game makes it', [0, 0.3, 0.5, 0.7, 1].every((D) => JSON.stringify(seen(none, D)) === JSON.stringify(plain(D))));
const late = plain(1), off = seen(SETS.none, 1), half = seen({ all: { drain: 0.5, haze: 0.5 }, zones: [] }, 1), twice = seen({ all: Object.fromEntries(KNOBS.map((k) => [k.id, k.max])), zones: [] }, 1);
ok('at 0 none of it is left', ['drain', 'cold', 'dim', 'vignette', 'grain', 'blur', 'double', 'warp', 'sway', 'crawl', 'bend', 'soft', 'fringe', 'bloom', 'night'].every((k) => off[k] === 0) && off.far === 1 && off.near === 1 && off.flicker === 1, JSON.stringify(off));
ok('at a half there is half of it', Math.abs(half.drain - late.drain / 2) < 1e-9 && Math.abs(1 - half.far - (1 - late.far) / 2) < 1e-9);
ok('at the most one still sees something', twice.far >= 0.4 && twice.near >= 0.3 && twice.dim <= 0.5 && twice.vignette <= 0.7 && twice.drain <= 1 && twice.flicker >= 0.2, JSON.stringify(twice));
ok('one world alone can be set', seen({ all: {}, zones: [{}, { drain: 0 }] }, 1, 1).drain === 0 && seen({ all: {}, zones: [{}, { drain: 0 }] }, 1, 0).drain === late.drain);
ok('what makes no sense is left out', JSON.stringify(clean({ all: { drain: 'x', gel: 99, what: 1, blur: 1 }, zones: 3 })) === JSON.stringify({ all: { gel: 2 }, zones: [{}, {}, {}, {}, {}] }));
ok('what is written can be read', (await import(`data:text/javascript,${encodeURIComponent(fileText({ all: { gel: 0.4 } }))}`)).TUNED.all.gel === 0.4);
process.exitCode = bad ? 1 : 0;
