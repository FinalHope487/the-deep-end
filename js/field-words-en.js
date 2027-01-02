// STAGE 0, pure reckoning
// The English of what js/field-words.js has on the walls: the same signs by the same names, so a world is the same world in either language and
// only who draws them asks for these. Short lines, all capitals, metres and the day of twenty-four hours: an office speaks that is not at home in English.
//   SIGNS[id] = { lines, then? }  as the lines of WORDS;  SETS_EN[zone], NOTICE_EN, SIDES_EN[id], BANS_EN[id], LETTERS_EN: as their namesakes there
// (after any change of a text: node workbench/field-type.mjs)
import { BANS, RULER, SIDES } from './field-words.js';

// a line that only names a number or a mark is the larger for being short
const size = (t, all) => t === '∞' ? 2 : (/[0-9∞]/.test(t) && t.length < 9 ? Math.min(1.7, Math.max(1, (0.8 * Math.max(...all.map((q) => q.length))) / t.length)) : 1);
const sign = (lines, then) => { const set = (all) => all.map((t) => [t, size(t, all)]); return { lines: set(lines), ...(then ? { then: set(then) } : {}) }; };
export const SIGNS = {
  'closing-1': sign(['OPEN UNTIL', '16:50']),
  'closing-2': sign(['LEAVE POOL', 'BEFORE BELL']),
  'closing-3': sign(['TIME NOW', '16:50']),
  'closing-4': sign(['CLOSED', '30 MIN AGO']),
  'closing-5': sign(['CLOSED SINCE', '1987/08/14']),
  'closing-6': sign(['NO PUBLIC', 'ENTRY TODAY']),
  'closing-7': sign(['LAST SWIMMER', 'HAS NOT LEFT']),
  'closing-8': sign(['THE CLOCK IS', 'NOT BROKEN']),
  'extra-1': sign(['DO NOT SWIM', 'ALONE']),
  'extra-2': sign(['COUNT YOUR', 'PARTY OFTEN']),
  'extra-3': sign(['ON PREMISES:', '1 GUEST'], ['ON PREMISES:', '2 GUESTS']),
  'extra-4': sign(['IN POOL NOW:', '2 GUESTS'], ['IN POOL NOW:', '3 GUESTS']),
  'extra-5': sign(['IGNORE', 'VOICES IN', 'THE WATER']),
  'extra-6': sign(['NOT LIABLE', 'FOR EXTRA', 'GUESTS']),
  'extra-7': sign(['THE ONE', 'BEHIND YOU', 'HAS NO PASS']),
  'extra-8': sign(['DO NOT LOOK', 'AT YOUR', 'REFLECTION']),
  'guard-1': sign(['LIFEGUARD', 'STEPPED OUT']),
  'guard-2': sign(['NO LIFEGUARD', 'ON DUTY']),
  'guard-3': sign(['STAFF ON', 'DUTY: REPORT', 'LOCATION']),
  'guard-4': sign(['INSPECTOR 03', 'OVERDUE']),
  'guard-5': sign(['DO NOT BLOW', 'THE WHISTLE']),
  'guard-6': sign(['DO NOT WAVE', 'AT THE CHAIR'], ['DO NOT WAVE', 'IT SAW YOU']),
  'guard-7': sign(['THAT IS NOT', 'POOL STAFF']),
  'guard-8': sign(['LIFEGUARD IS', 'IN THE POOL']),
  'deeper-1': sign(['POOL DEPTH', '1.2 METERS']),
  'deeper-2': sign(['THIS POOL', 'HAS NO B2']),
  'deeper-3': sign(['DO NOT COUNT', 'THE STEPS']),
  'deeper-4': sign(['SECTOR AHEAD', 'UNFINISHED']),
  'deeper-5': sign(['FLOOR LEVEL', 'B7'], ['FLOOR LEVEL', 'B8']),
  'deeper-6': sign(['DEPTH GAUGE', 'OFFLINE']),
  'deeper-7': sign(['POOL DEPTH', '32.0 METERS'], ['POOL DEPTH', '47.0 METERS']),
  'deeper-8': sign(['NO FLOOR', 'BELOW']),
  'water-1': sign(['WATER TEMP', '28.5°C']),
  'water-2': sign(['MAIN DRAIN', 'HIGH SUCTION']),
  'water-3': sign(['WATER TEMP', '36.5°C'], ['WATER TEMP', '37.2°C']),
  'water-4': sign(['SUMP PUMP', 'FAULT ACTIVE']),
  'water-5': sign(['DO NOT KNOCK', 'BACK ON', 'THE PIPES']),
  'water-6': sign(['LEAVE ITEMS', 'IN THE WELL']),
  'water-7': sign(['FILTERS OFF', 'FOR 7 DAYS']),
  'water-8': sign(['DO NOT', 'SWALLOW', 'POOL WATER']),
  'knows-1': sign(['24 HR CCTV', 'IN OPERATION']),
  'knows-2': sign(['MAINTAIN', 'WALKING PACE']),
  'knows-3': sign(['DO NOT', 'LOOK BACK'], ['YOU JUST', 'LOOKED BACK']),
  'knows-4': sign(['PASSED HERE', '3 TIMES'], ['PASSED HERE', '4 TIMES']),
  'knows-5': sign(['STOP LOOKING', 'UP FOR EXIT']),
  'knows-6': sign(['LOCKER 04', 'OPEN FOR YOU']),
  'knows-7': sign(['IT MATCHES', 'YOUR PACE']),
  'knows-8': sign(['ENTRY LOCKED', 'FROM OUTSIDE']),
  feet: sign(['RINSE FEET', 'BEFORE ENTRY']),
  rules: sign(['NO DIVING', 'NO RUNNING', 'NO PUSHING']),
  hours: sign(['06:00—22:00', '1 GUEST LEFT']),
  caps: sign(['SWIM CAPS', 'REQUIRED']),
  glass: sign(['NO GLASS', 'ALLOWED']),
  shoes: sign(['PLACE SHOES', 'FACING WALL']),
  unwell: sign(['DO NOT SWIM', 'IF UNWELL']),
  slide: sign(['SLIDE CLOSED', 'LAST USE:', '1987/08/14']),
  locker: sign(['LOCKER 04:', 'IF OPEN, DO', 'NOT CLOSE'], ['LOCKER 04:', 'OCCUPIED']),
  lost: sign(['LOST ITEM:', 'KIDS GOGGLES', 'UNCLAIMED']),
  wait: sign(['DO NOT WAIT', 'IN THE POOL']),
  nowhere: sign(['STAIRS LEAD', 'TO NO FLOOR']),
  columns: sign(['KEEP CLOSE', 'TO RIGHT', 'PILLARS'], ['DO NOT LOOK', 'AT RIGHT', 'PILLARS']),
  floor: sign(['FLOOR', '∞']),
  parking: sign(['PARKING B3', 'EXIT REMOVED']),
  plant: sign(['PLANT ROOM', 'STAFF ONLY']),
  minus: sign(['DEPTH', '-14.8 METERS']),
  dark: sign(['CIRCUIT 03', 'OUT: DO NOT', 'STAY IN DARK']),
  bottomless: sign(['DEPTH', 'UNMEASURABLE']),
  behind: sign(['BEHIND YOU', 'KEEP WALKING']),
  below: sign(['EXIT BELOW', 'BREATHE DEEP']),
};
export const NOTICE_EN = 'POOL DEPT. NO. 014';
export const SIDES_EN = Object.fromEntries(Object.entries({
  'black-pool': 'BLACK DEEP POOL', 'white-arches': 'WHITE ARCH CANAL', 'sky-stair': 'SPIRAL WELL', 'hung-pool': 'INVERTED POOL', 'great-pipe': 'OVERFLOW PUMP',
  'shower-woods': 'MIST SHOWER HALL', 'eight-mouths': 'EIGHT-MOUTH HALL', 'slow-orbit': 'ORBIT ROTUNDA', 'locker-hall': 'OLD LOCKER HALL', 'guard-tower': 'LIFEGUARD TOWER',
  'red-steam': 'RED STEAM ROOM', 'rose-hall': 'ROSE MARBLE POOL', 'lead-doors': 'NESTED DOORWAYS', 'ten-windows': 'TEN-WINDOW HALL', sunset: 'SUNSET SHALLOWS',
  'chess-well': 'CHECKERED WELL', 'rust-tank': 'RUST CISTERN', 'pearl-vault': 'PEARL VAULT', 'sick-green': 'GREEN LOCKERS', 'black-gold': 'GILDED SHRINE',
}).map(([id, name]) => [id, [SIDES[id][0], name]]));
export const BANS_EN = { 'black-pool': ['OLD BASIN 04', 'CLOSED SINCE 1987', 'STAFF ONLY'], 'locker-hall': ['ABNORMAL WATER DEPTH', 'NO EXIT THIS WAY'], 'red-steam': ['LIGHTING CIRCUIT FAULT', 'DO NOT PROCEED ALONE'], 'lead-doors': ['LIGHTING CIRCUIT FAULT', 'DO NOT PROCEED ALONE'], 'rust-tank': ['ABNORMAL WATER DEPTH', 'NO EXIT THIS WAY'] };

// The same five hands with other letters: an office's serif, one pressed together, one cut for a stencil, one on iron, a thin one that glows.
// high, lead, edge: how high a capital is, from row to row, and round all of it, in the size of the type (ours fill it, theirs take seven tenths)
const set = (font, gap) => ({ font, wide: 1, gap, high: 0.72, lead: 1.02, edge: 0.7 });
export const TALLEST = 1.35;   // they are drawn out as high as the plate lets them, as painted signs are, but no more than this
export const SETS_EN = [set('serif', 0.14), set('narrow', 0.08), set('stencil', 0.24), set('plain', 0.06), set('thin', 0.18)];
const ids = Object.keys(SIGNS), said = (q) => [...q.lines, ...(q.then ?? [])].map(([t]) => t).join('');
// every letter for each of the ways to write. zoneOf: id of a sign -> its world
export const lettersOf = (zoneOf) => Object.fromEntries(SETS_EN.map(({ font }, zone) => [font, [...new Set(ids.filter((id) => zoneOf(id) === zone).map((id) => said(SIGNS[id])).join('') + (zone ? '' : NOTICE_EN) + (font === 'plain' ? [...RULER, ...Object.values(SIDES_EN).flat(), ...Object.values(BANS_EN).flat(), '0123456789M'].join('') : ''))].filter((c) => c !== ' ').sort()]));
export const MISSING = [...Object.keys(SIDES).filter((id) => !SIDES_EN[id]), ...Object.keys(BANS).filter((id) => BANS_EN[id]?.length !== BANS[id].length)];
