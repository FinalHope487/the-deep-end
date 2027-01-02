// STAGE 0, pure reckoning
// What the places of the world are made of. The main line runs through five worlds of their own (ZONES, one to each area along it): each
// has its tiles, stone, metal, water and lamps, and a few kin of them. Now and then comes a place that has nothing to do with what
// lies about it (RARE), and some are known by name (js/styles/, `landmark`). One open space has one look, and looks change only in
// the necks between spaces, so that no wall is of two kinds in its middle.
//   lookOf(seed, x, z)  -> the number of a look for the open space whose site lies at (x, z) of the world: the same from both sides of a border
//   LOOKS[n]            -> { id, zone, wall, upper, split, floor, column, ceiling, band, water, lamp, pane, room, step, rare? }
//   sheetOf()           -> all of it as numbers, a row for a look, for who draws it (workbench/js/field-scene.js)
//   lit                 how many lamps its places have, by share (js/field-lamps.js)
//   air                 the light there is in it where no lamp shines (js/field-light.js), least: what its floor is never darker than near the feet
//   room                what a place of that look is like besides (js/field-plan.js character); put: what stands in it (js/field-props.js)
// Colours are as one sees them (0..1 from the hex). Sizes in metres.
import { hash2 } from './rng.js';
import { PITCH, PER } from './field-areas.js';

const rgb = (h) => [(h >> 16) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
// how the surface is laid. grid: tiles in rows; bond: each row moved on by half; bone: herringbone; stone: slabs with chips in them;
// vein: marble; cast: concrete with the marks of its boards; slat: strips of wood; rust: ribbed sheet; plain: plaster; check: two
// colours in turn; coffer: a deep grid in a ceiling; damp: plaster that has been wet
export const LAY = { grid: 0, bond: 1, bone: 2, stone: 3, vein: 4, cast: 5, slat: 6, rust: 7, plain: 8, check: 9, coffer: 10, damp: 11 };
// lay, width and height of a piece, its colour, a second one, how much of that (0..1), the joint's colour, its width (share of a piece), gloss 0..1
const s = (lay, w, h, a, b, vary, joint, wide, gloss) => ({ lay: LAY[lay], w, h, a: rgb(a), b: rgb(b), vary, joint: rgb(joint), wide, gloss });
const water = (near, deep, murk, shine, net = 1) => ({ near: rgb(near), deep: rgb(deep), murk, shine, net });
// colour and strength of the lamps, and how many there are of them
const lamp = (c, k, many = 1) => ({ c: rgb(c), k, many });

const COBALT = 0x2c6e91;
// ---------- the five worlds ----------
const Z1 = {
  wall: s('bond', 0.3, 0.15, 0xf2f4f0, 0xe4eae6, 0.5, 0xb8c5c2, 0.03, 0.78), floor: s('stone', 0.4, 0.4, 0xdddad0, 0x9ba8a5, 0.5, 0x9e8b66, 0.012, 0.38),
  column: s('grid', 0.05, 0.05, 0x6fa8bd, 0x4e8aa3, 0.55, 0xd7e7ec, 0.09, 0.7), ceiling: s('slat', 0.16, 2.4, 0xc7b293, 0xa68e6c, 0.6, 0x3a352e, 0.25, 0.18),
  band: { at: 1, high: 0.2, c: rgb(COBALT) }, water: water(0x4dc4c6, 0x135d6b, 0.12, 0.65, 1.3), lamp: lamp(0xfff6e6, 1.1), pane: rgb(0xfffdf7), step: 'tile', lit: [['all', 0.75], ['one', 0.25]], air: 90, least: 0.46,
};
const Z2 = {
  wall: s('grid', 0.1, 0.1, 0xe6d5b3, 0xcfaf7c, 0.5, 0x7e735e, 0.055, 0.62), floor: s('bone', 0.4, 0.2, 0xc4a882, 0x9e825e, 0.6, 0x5a4c3c, 0.035, 0.25),
  column: s('grid', 0.05, 0.05, 0x2e7d6e, 0x1d594e, 0.6, 0x8fb5a9, 0.08, 0.72), ceiling: s('damp', 3, 3, 0xb8aa92, 0x8f8470, 0.6, 0x665e50, 0.006, 0.12),
  foot: { high: 0.6, c: rgb(0x3b594b) }, water: water(0x39a890, 0x0f4039, 0.24, 0.72, 1), lamp: lamp(0xffe2a8, 0.84), pane: rgb(0xffeed0), step: 'tile', lit: [['all', 0.62], ['one', 0.38]], air: 50, least: 0.38,
};
const Z3 = {
  wall: s('vein', 0.6, 1.2, 0xcfd5da, 0x8995a0, 0.7, 0x58626b, 0.005, 0.55), upper: s('cast', 1.2, 2.4, 0x8b9196, 0x767c82, 0.5, 0x4d5358, 0.006, 0.14), split: 5,
  floor: s('bond', 0.5, 0.5, 0x525b63, 0x3e464d, 0.6, 0x262c31, 0.016, 0.3), column: s('vein', 4, 4, 0xaeb6bc, 0x8d979f, 0.5, 0xaeb6bc, 0.001, 0.6),
  ceiling: s('coffer', 1.5, 1.5, 0x6e757c, 0x2c3238, 0.9, 0x42494f, 0.17, 0.08), water: water(0x4a6b78, 0x0b1a24, 0.08, 0.84, 0.7), lamp: lamp(0xcfe4f5, 0.72), pane: rgb(0xe6f4ff), step: 'stone', lit: [['all', 0.45], ['one', 0.5], ['none', 0.05]], air: 26, least: 0.3, room: { lampKind: 'long' },
};
const Z4 = {
  wall: s('grid', 0.05, 0.05, 0x1d4b47, 0x2e6e66, 0.8, 0x0a1a1a, 0.09, 0.85), upper: s('cast', 1.2, 1.2, 0x2a3030, 0x1e2424, 0.7, 0x141818, 0.008, 0.2), split: 2.6,
  floor: s('grid', 0.15, 0.15, 0x3a4345, 0x2b3233, 0.6, 0x151a1b, 0.04, 0.5), column: s('grid', 0.05, 0.05, 0x227c8f, 0x155363, 0.6, 0x0c2e36, 0.09, 0.8),
  ceiling: s('cast', 2.4, 1.2, 0x22292a, 0x191f20, 0.7, 0x0d1112, 0.008, 0.1), water: { ...water(0x1c8478, 0x0a2c2c, 0.3, 0.7, 0.9), glow: 0.72 }, lamp: lamp(0x9fe4d8, 0.98, 0.9), pane: rgb(0x8ce8e0), step: 'rough', lit: [['all', 0.4], ['one', 0.56], ['none', 0.04]], air: 22, least: 0.32, room: { lampKind: 'round', sun: null },
};
const Z5 = {
  wall: s('bond', 0.6, 0.3, 0x3a454e, 0x29323a, 0.7, 0x566a78, 0.012, 0.5), floor: s('grid', 0.4, 0.4, 0x2b343b, 0x38434c, 0.5, 0x13181c, 0.01, 0.78),
  column: s('vein', 5, 5, 0x27323b, 0x465864, 0.4, 0x27323b, 0.001, 0.6), ceiling: s('plain', 1, 1, 0x171c20, 0x101418, 0.3, 0x101418, 0, 0.3),
  band: { at: 0.3, high: 0.05, c: rgb(0x4da8bf), column: true }, water: water(0x0b1d26, 0x020508, 0.14, 0.94, 0.25), lamp: lamp(0xe2eef8, 0.85, 0.6), pane: rgb(0xf8fbff), step: 'stone', lit: [['all', 0.26], ['one', 0.66], ['none', 0.08]], air: 14, least: 0.28, room: { lampKind: 'long' },
};
// names: of the area on the main line, and of those to either side of it that are of the same make
export const ZONES = [
  { name: '白瓷中庭館', about: '剛打烊的溫水池', put: [['guard', 0.45], ['benches', 0.4], ['plant', 0.5], ['loungers', 0.3], ['clock', 0.3]], kin: [[0.45, {}],
    [0.25, { id: 'lanes', wall: s('bond', 0.3, 0.15, 0xf2f4f0, 0xe4eae6, 0.5, 0xb8c5c2, 0.03, 0.78), band: null, foot: { high: 1.1, c: rgb(0x1f5e85), cut: true }, column: s('grid', 0.05, 0.05, 0x1f5e85, 0x164463, 0.6, 0x9fb9c6, 0.08, 0.75), water: water(0x2f9fc0, 0x0f3f66, 0.1, 0.7, 1.4) }],
    [0.18, { id: 'sauna', upper: s('slat', 0.14, 2.4, 0xb89b76, 0x997d5a, 0.7, 0x4a3826, 0.07, 0.15), split: 1.2, band: null, lamp: lamp(0xffebd0, 0.9), water: water(0x43b8a8, 0x125a55, 0.14, 0.6, 1.1), step: 'tile' }],
    [0.12, { id: 'rinse', wall: s('grid', 0.1, 0.1, 0xedf2f2, 0xdde6e7, 0.5, 0x8ea3a8, 0.05, 0.8), floor: s('grid', 0.1, 0.1, 0xe2e9e9, 0xd0dadb, 0.5, 0x8ea3a8, 0.05, 0.6), ceiling: s('grid', 0.6, 0.6, 0xe9eef0, 0xdfe6e8, 0.4, 0x9fb0b5, 0.02, 0.2), band: null, lamp: lamp(0xe3f5ff, 1.15), room: { tall: 3, water: 'wade' } }]], base: Z1 },
  { name: '午後黃釉浴廊', about: '永遠停在下午四點五十分', put: [['clock', 0.7], ['benches', 0.5], ['loungers', 0.45], ['lockers', 0.25], ['plants', 0.25]], kin: [[0.45, {}],
    [0.25, { id: 'jade', wall: s('grid', 0.05, 0.05, 0x286e60, 0x1a4f45, 0.7, 0x7fa79a, 0.08, 0.75), foot: null, column: s('grid', 0.1, 0.1, 0xe6d5b3, 0xcfaf7c, 0.5, 0x7e735e, 0.05, 0.6) }],
    [0.18, { id: 'dusk', wall: s('grid', 0.45, 0.15, 0xebcbb5, 0xdfb49a, 0.5, 0x9a7a68, 0.02, 0.6), foot: null, lamp: lamp(0xffc899, 0.95), water: water(0x8f7d86, 0x3b2f45, 0.2, 0.8, 1), pane: rgb(0xffd3a8), room: { sun: 'sash' } }],
    [0.12, { id: 'stained', upper: s('damp', 3, 3, 0xa69b84, 0x7f745f, 0.8, 0x5d5444, 0.005, 0.1), split: 1.5, foot: null, column: s('damp', 3, 3, 0xa69b84, 0x7f745f, 0.8, 0x5d5444, 0.005, 0.1), lamp: lamp(0xffe2a8, 0.6, 0.7) }]], base: Z2 },
  { name: '無盡石殿', about: '樓梯不通往任何地方', put: [['benches', 0.25], ['chair', 0.3], ['blocks', 0.3]], kin: [[0.44, {}],
    [0.26, { id: 'board', wall: s('cast', 1.2, 2.4, 0x828990, 0x6d747b, 0.6, 0x474d53, 0.006, 0.12), upper: null, column: s('cast', 1.2, 1.2, 0x7b8289, 0x6d747b, 0.6, 0x474d53, 0.006, 0.12), floor: s('grid', 1, 1, 0x343b42, 0x23282e, 0.6, 0x15191d, 0.006, 0.7), room: { tall: 9.2 } }],
    [0.16, { id: 'rose', wall: s('vein', 0.8, 1.2, 0xddd6dc, 0xa89fa8, 0.7, 0x7d747d, 0.005, 0.62), upper: null, column: s('vein', 4, 4, 0xddd6dc, 0xb3a8b3, 0.6, 0xddd6dc, 0.001, 0.65), water: water(0x2f5f90, 0x12294a, 0.08, 0.84, 0.8), lamp: lamp(0xeae6f5, 0.85) }],
    [0.14, { id: 'chess', wall: s('vein', 1, 1, 0xc5ccd1, 0xaab3ba, 0.4, 0x8b949b, 0.004, 0.5), upper: null, floor: s('check', 0.85, 0.85, 0x9aa3ab, 0x242b32, 1, 0x1c2025, 0.003, 0.24), lamp: lamp(0xdcebf7, 0.85) }]], base: Z3 },
  { name: '深井泵機暗窟', about: '水底下的燈還亮著', put: [['lockers', 0.35], ['stacks', 0.25], ['showers', 0.2]], kin: [[0.44, {}],
    [0.24, { id: 'hold', wall: s('grid', 0.05, 0.05, 0x14304a, 0x224a6e, 0.7, 0x07131f, 0.09, 0.85), lamp: lamp(0x8fdcf5, 1, 0.9), water: { ...water(0x1a6a9c, 0x0a2440, 0.24, 0.7, 1), glow: 0.72 } }],
    [0.2, { id: 'rusty', wall: s('rust', 0.24, 2.4, 0x5a3526, 0x2e1a14, 0.9, 0x1b100c, 0.05, 0.22), upper: s('cast', 1.2, 1.2, 0x262b2c, 0x1b2021, 0.7, 0x111515, 0.008, 0.15), column: s('rust', 0.16, 2.4, 0x5e3828, 0x3a2018, 0.9, 0x1b100c, 0.05, 0.25), lamp: lamp(0xe89b48, 0.95, 0.9), water: water(0x3b3a28, 0x0d0d08, 0.42, 0.7, 0.4) }],
    [0.12, { id: 'alarm', wall: s('cast', 1.2, 1.2, 0x2b3133, 0x1e2324, 0.7, 0x121617, 0.008, 0.18), upper: null, lamp: lamp(0xd8382e, 0.5, 0.45), water: water(0x1c1512, 0x060303, 0.3, 0.85, 0.3) }]], base: Z4 },
  { name: '黑曜深海', about: '量不到底', put: [['balls', 0.35], ['chair', 0.2]], kin: [[0.46, { room: { sun: 'row', motif: 'bare' } }],
    [0.24, { id: 'lit-deep', wall: s('grid', 1.2, 0.6, 0x27323a, 0x1b2329, 0.5, 0x43545f, 0.004, 0.25), water: { ...water(0x1b7f92, 0x2cb8cc, 0.1, 0.55, 1.4), glow: 0.75 }, lamp: lamp(0xa9e6ef, 0.6, 0.35), room: { sun: null, water: 'sheet', deep: 2.8 } }],
    [0.18, { id: 'steles', wall: s('vein', 2, 3, 0x313b44, 0x5b6a76, 0.5, 0x1b2126, 0.004, 0.55), lamp: lamp(0xedf7ff, 0.9, 0.5), room: { motif: 'square', thick: 1, gap: 8, sun: 'slit' } }],
    [0.12, { id: 'white-out', wall: s('vein', 1.2, 1.2, 0xbfcad1, 0x9fabb4, 0.5, 0x8b979f, 0.004, 0.5), floor: s('grid', 0.4, 0.4, 0xaab5bd, 0x98a4ad, 0.5, 0x7b878f, 0.008, 0.5), ceiling: s('grid', 1.2, 1.2, 0xf5faff, 0xe7eef4, 0.3, 0xc4ced6, 0.012, 0.1), column: s('vein', 4, 4, 0xbfcad1, 0x9fabb4, 0.5, 0xbfcad1, 0.001, 0.5), band: null, water: water(0x0a141a, 0x020406, 0.1, 0.95, 0.1), lamp: lamp(0xf5faff, 1.5, 1), room: { tall: 3.4 } }]], base: Z5 },
];

// ---------- places unlike all about them ----------
export const RARE = [
  { id: 'red-steam', name: '朱紅蒸氣室', wall: s('grid', 0.05, 0.05, 0x8c1d1d, 0x5e1010, 0.7, 0x2b0808, 0.09, 0.7), ceiling: s('damp', 3, 3, 0x2a1715, 0x1c1010, 0.6, 0x120a0a, 0.004, 0.1), water: water(0x3a100e, 0x140506, 0.1, 0.9, 0.3), lamp: lamp(0xffe6d5, 0.85, 0.5), mist: 1, step: 'tile', room: { water: 'wade', tall: 4.4, motif: 'bare', lamps: 'one', sun: null }, put: [['showers', 1]] },
  { id: 'rose-hall', name: '粉紋靜水廳', wall: s('vein', 0.8, 1.2, 0xead5da, 0xbf9ea9, 0.7, 0x9d7f8a, 0.004, 0.62), floor: s('vein', 0.8, 0.8, 0x2d3b4d, 0x44566d, 0.4, 0x1b2532, 0.005, 0.7), ceiling: s('plain', 1, 1, 0xefe6e9, 0xe2d6da, 0.3, 0xe2d6da, 0, 0.1), water: water(0x3b6f9f, 0x1b436e, 0.05, 0.9, 0.8), lamp: lamp(0xf3ecff, 1.05), step: 'stone', room: { water: 'sheet', tall: 6.8, motif: 'bare', lamps: 'all', sun: null }, put: [['balls', 1]] },
  { id: 'lead-doors', name: '千門暗廊', wall: s('grid', 0.2, 0.2, 0x6e777e, 0x5c656c, 0.5, 0x3a4147, 0.025, 0.18), ceiling: s('plain', 1, 1, 0x4d555b, 0x434a50, 0.3, 0x434a50, 0, 0.08), water: water(0x21424d, 0x0c1c22, 0.1, 0.88, 0.3), lamp: lamp(0xffffff, 0.75, 0.35), step: 'stone', room: { water: 'wade', tall: 5.2, motif: 'bare', sun: null } },
  { id: 'ten-windows', name: '黑鏡十窗堂', wall: s('grid', 0.3, 0.3, 0x14191d, 0x0b0e11, 0.6, 0x26313b, 0.014, 0.85), ceiling: s('plain', 1, 1, 0x161b20, 0x12161a, 0.3, 0x12161a, 0, 0.45), water: water(0x0a1a24, 0x050c12, 0.04, 0.96, 0.2), lamp: lamp(0xf4f9ff, 0.35, 0.2), pane: rgb(0xffffff), step: 'stone', room: { water: 'sheet', deep: 1.6, tall: 9.2, motif: 'bare', lamps: 'none', sun: 'row' } },
  { id: 'sunset', name: '夕陽粉池', wall: s('grid', 0.45, 0.15, 0xf2dfce, 0xe9cdb8, 0.5, 0xb99a86, 0.018, 0.62), floor: s('grid', 0.3, 0.3, 0xe8d4c5, 0xdcc2b0, 0.5, 0xb09582, 0.02, 0.45), ceiling: s('plain', 1, 1, 0xd9c5c8, 0xcbb3b8, 0.3, 0xcbb3b8, 0, 0.1), water: water(0xe59a78, 0x8a7aa3, 0.06, 0.8, 1), lamp: lamp(0xffb082, 1.05), pane: rgb(0xffc79a), step: 'tile', room: { water: 'wade', tall: 5.2, motif: 'bare', lamps: 'one', sun: 'row' }, put: [['chair', 1]] },
  { id: 'chess-well', name: '棋盤暈眩池', wall: s('check', 0.33, 0.33, 0xf0f2ee, 0x102642, 1, 0x8b98a8, 0.006, 0.72), ceiling: s('plain', 1, 1, 0xe5e9ea, 0xd8dddf, 0.3, 0xd8dddf, 0, 0.1), water: water(0x6fb2d6, 0x2e7ea8, 0.02, 0.5, 1.2), lamp: lamp(0xeff8ff, 1.15), step: 'tile', room: { water: 'sheet', deep: 2.8, tall: 6.8, motif: 'bare', lamps: 'all', sun: null } },
  { id: 'rust-tank', name: '鏽鐵蓄水窖', wall: s('rust', 0.3, 3, 0x6b3624, 0x3d1e14, 0.9, 0x20100a, 0.05, 0.25), floor: s('cast', 1.2, 1.2, 0x34302d, 0x292624, 0.6, 0x171514, 0.006, 0.2), ceiling: s('rust', 0.3, 3, 0x2a1d18, 0x1a1412, 0.7, 0x0d0907, 0.05, 0.1), water: water(0x5a4b28, 0x1d180c, 0.45, 0.7, 0.4), lamp: lamp(0xffae42, 0.8, 0.5), step: 'metal', room: { water: 'wade', tall: 6.8, motif: 'round', lamps: 'one', sun: null } },
  { id: 'pearl-vault', name: '焦散白瓷窟', wall: s('grid', 0.05, 0.05, 0xecefed, 0xdde4e2, 0.6, 0xb6c2bf, 0.09, 0.75), water: water(0x2bb8a8, 0x0f6a63, 0.05, 0.6, 2.4), lamp: lamp(0x9bf5e8, 0.85), step: 'tile', room: { water: 'sheet', deep: 0.8, tall: 4.4, motif: 'funnel', lamps: 'one', sun: null } },
  { id: 'sick-green', name: '綠瓷沉沒更衣室', wall: s('grid', 0.1, 0.1, 0x96c49e, 0x649172, 0.5, 0x395443, 0.05, 0.6), floor: s('stone', 0.6, 0.6, 0x3e5747, 0x6f8a76, 0.5, 0x24332a, 0.008, 0.4), ceiling: s('damp', 2, 2, 0xb8c2b6, 0x8c9a8c, 0.8, 0x6d786c, 0.004, 0.08), water: water(0x3d6f60, 0x1a3830, 0.32, 0.6, 0.6), lamp: lamp(0xb8ffd0, 0.8), step: 'tile', room: { water: 'wade', tall: 3.4, motif: 'square', lamps: 'all', sun: null }, put: [['lockers', 1]] },
  { id: 'black-gold', name: '黑金水龕', wall: s('grid', 0.4, 0.4, 0x23272c, 0x191c20, 0.5, 0x0e1012, 0.008, 0.25), ceiling: s('plain', 1, 1, 0x0c0d0f, 0x08090b, 0.3, 0x08090b, 0, 0.2), band: { at: 1.5, high: 0.15, c: rgb(0xb89342) }, water: water(0x0d1115, 0x07090c, 0.05, 0.95, 0.15), lamp: lamp(0xffe09c, 0.8, 0.4), step: 'stone', room: { water: 'wade', tall: 5.2, motif: 'bare', lamps: 'one', sun: null }, put: [['guard', 1]] },
];

// ---------- places with a name (js/styles/: each makes the shape of it) ----------
export const MARKED = {
  'black-pool': { name: '深水黑池', wall: s('bond', 0.4, 0.2, 0x242c34, 0x181e24, 0.6, 0x0f1317, 0.016, 0.35), floor: s('grid', 0.4, 0.4, 0x5d666e, 0x525b63, 0.5, 0x353c42, 0.01, 0.45), ceiling: s('plain', 1, 1, 0x1b2126, 0x14191d, 0.3, 0x14191d, 0, 0.1), water: water(0x050b11, 0x010204, 0.06, 0.95, 0), lamp: lamp(0xdceef5, 0.95, 0.3), step: 'stone' },
  'white-arches': { name: '無盡白拱水渠', wall: s('grid', 0.05, 0.05, 0xf4f6f4, 0xe6ebe8, 0.5, 0xc7d2d0, 0.09, 0.8), water: water(0x38c4c0, 0x146673, 0.06, 0.75, 1.2), lamp: lamp(0xf4fbff, 1.15), step: 'tile' },
  'sky-stair': { name: '螺旋天梯井', wall: s('grid', 0.1, 0.1, 0xb4b1a8, 0xa8a499, 0.5, 0x807c73, 0.05, 0.7), water: water(0x29a69a, 0x0f524e, 0.05, 0.65, 1.8), lamp: lamp(0xfffdf5, 1.1), step: 'tile' },
  'great-pipe': { name: '溢流巨管室', wall: s('grid', 0.05, 0.05, 0x1a3b36, 0x24504a, 0.7, 0x0b1a18, 0.09, 0.8), upper: s('cast', 1.2, 1.2, 0x353c3d, 0x2a3031, 0.7, 0x171b1c, 0.007, 0.15), split: 3, floor: s('grid', 0.15, 0.15, 0x3a4345, 0x2b3233, 0.6, 0x151a1b, 0.04, 0.5), ceiling: s('cast', 2.4, 1.2, 0x22292a, 0x191f20, 0.7, 0x0d1112, 0.008, 0.1), water: water(0x244d46, 0x0b1f1c, 0.3, 0.75, 0.6), lamp: lamp(0xe3f5ff, 0.45, 0.35), step: 'metal' },
  'locker-hall': { name: '沉沒更衣櫃廳', wall: s('grid', 0.15, 0.15, 0x78827c, 0x6a756e, 0.5, 0x49534f, 0.035, 0.45), floor: s('grid', 0.15, 0.15, 0x66706b, 0x5a645f, 0.5, 0x3e4843, 0.035, 0.45), ceiling: s('damp', 0.6, 0.6, 0x9da69e, 0x848d84, 0.8, 0x6a736b, 0.012, 0.05), water: water(0x426a74, 0x1c343c, 0.35, 0.6, 0.5), lamp: lamp(0xd2f2e8, 0.75), step: 'tile' },
  'hung-pool': { name: '倒懸藍光池', wall: s('bond', 0.6, 0.3, 0x2f3a42, 0x252e34, 0.5, 0x171d21, 0.01, 0.25), floor: s('grid', 0.6, 0.6, 0x1a2127, 0x12171b, 0.5, 0x0a0d10, 0.006, 0.8), ceiling: s('plain', 1, 1, 0x14191d, 0x101417, 0.3, 0x101417, 0, 0.1), water: water(0x3ec6f0, 0x1a7fb0, 0.02, 0.5, 2), lamp: lamp(0x7ae2ff, 0.6, 0.3), step: 'stone' },
  'guard-tower': { name: '孤島救生高塔', wall: s('grid', 0.2, 0.2, 0xedf0ec, 0xdfe4df, 0.5, 0xa9b6b6, 0.025, 0.7), water: water(0x2b8cb5, 0x13486b, 0.1, 0.72, 1), lamp: lamp(0xfff5de, 0.5, 0.3), step: 'tile' },
  'shower-woods': { name: '千柱淋浴林', wall: s('grid', 0.1, 0.1, 0xc9b199, 0xa68c74, 0.5, 0x6f5c4b, 0.05, 0.45), ceiling: s('damp', 2, 2, 0x524c46, 0x433d38, 0.6, 0x332e2a, 0.004, 0.08), water: water(0x8fb0ab, 0x698f8b, 0.12, 0.6, 0.9), lamp: lamp(0xffd8a6, 0.85), mist: 1.3, step: 'tile' },
  'eight-mouths': { name: '斜切八洞水廊', wall: s('grid', 0.1, 0.1, 0xe8ecec, 0xd8dede, 0.5, 0x99a6a6, 0.05, 0.75), water: water(0x23766f, 0x16524e, 0.08, 0.85, 1), lamp: lamp(0xfff2d6, 0.95), pane: rgb(0xfff2d6), step: 'tile' },
  'slow-orbit': { name: '公轉巨球圓池', wall: s('stone', 1.2, 1.2, 0x94939f, 0x636270, 0.5, 0x7e7d88, 0.004, 0.35), floor: s('stone', 1.2, 1.2, 0x8d8b97, 0x666475, 0.5, 0xa4a2ae, 0.004, 0.4), ceiling: s('plain', 1, 1, 0x9a99a3, 0x918f9a, 0.3, 0x918f9a, 0, 0.1), water: water(0x2c5c8c, 0x1e446e, 0.1, 0.8, 0.7), lamp: lamp(0xe8eeff, 1), step: 'stone' },
};

// some days they are not as they were: the same place, and something about it is wrong (js/field-deal.js mood; P.mood in js/styles/)
const MOODS = {
  'black-pool': { lamp: lamp(0xd03226, 1.1, 0.3), water: water(0x1c0606, 0x060101, 0.05, 0.9, 0) },
  'white-arches': { water: water(0x050a0e, 0x010203, 0.05, 0.96, 0.1), lamp: lamp(0xbfd6ea, 0.42) },
  'sky-stair': { lamp: lamp(0x42d6e0, 0.35), water: { ...water(0x2fd0da, 0x0c5f6c, 0.04, 0.5, 2), glow: 1.1 } },
  'great-pipe': { lamp: lamp(0xe0963e, 0.4, 0.35), water: water(0x382018, 0x120906, 0.45, 0.85, 0.2) },
  'locker-hall': { lamp: lamp(0xf2d28b, 0.6), water: water(0x1d2a2a, 0x0a1010, 0.4, 0.8, 0.2) },
  'hung-pool': { lamp: lamp(0xc8d8e2, 0.5, 0.3), water: water(0x08131a, 0x020608, 0.05, 0.9, 0.3) },
  'guard-tower': { lamp: lamp(0xa9c8e8, 0.55, 0.3), water: water(0x071018, 0x020406, 0.08, 0.92, 0.1) },
  'shower-woods': { lamp: lamp(0x82d9d0, 0.6), mist: 1.7, water: water(0x3f6f74, 0x1e3c42, 0.2, 0.7, 0.6) },
  'eight-mouths': { lamp: lamp(0xe2d2c4, 0.3), pane: rgb(0xc92424), water: water(0x160d0d, 0x060303, 0.08, 0.92, 0.3) },
  'slow-orbit': { lamp: lamp(0xe3f4ff, 0.5), water: water(0x0a141e, 0x03070b, 0.06, 0.94, 0.3) },
};
// ---------- all of them in one list ----------
const whole = (l, zone, id) => { const q = { upper: null, split: 0, band: null, foot: null, mist: 0, pane: [1, 1, 1], lit: [['one', 1]], air: 24, least: 0.2, step: 'tile', ...l, room: { ...(l.rare || l.marked ? { lampKind: 'round' } : {}), ...l.room }, zone, id }; q.floor ??= q.wall; q.column ??= q.wall; q.ceiling ??= q.wall; return q; };
export const LOOKS = [], FIRST = [];
ZONES.forEach((z, n) => { FIRST.push(LOOKS.length); for (const [share, more] of z.kin) LOOKS.push({ ...whole({ ...z.base, ...more, room: { ...z.base.room, ...more.room } }, n, more.id ?? `zone${n + 1}`), share }); });
for (const r of RARE) LOOKS.push(whole({ ...r, rare: true }, -1, r.id));
for (const [id, m] of Object.entries(MARKED)) { LOOKS.push(whole({ ...m, marked: true }, -1, id)); LOOKS.push(whole({ ...m, ...MOODS[id], marked: true }, -1, `${id}-b`)); }
export const numberOf = (id) => LOOKS.findIndex((l) => l.id === id);

const u = (seed, i, j, k) => hash2(seed, i, j, 9700 + k) / 4294967296;
const CELL = PITCH / PER, siteAt = (v) => Math.floor((v + PITCH / 2) / CELL);
// which of the five worlds a place belongs to: by the area along the main line; beyond either end of it the last goes on
export const zoneAt = (x) => Math.min(ZONES.length - 1, Math.max(0, Math.floor(siteAt(x) / PER)));
export const mainLook = (x) => FIRST[zoneAt(x)];   // of the great halls, and of the place one begins at
// what the ground about (x, z) is made of. (The one room to an area that is unlike the rest: js/field-plan.js rareReach)
export function lookOf(seed, x, z) {
  const I = siteAt(x), J = siteAt(z), zone = zoneAt(x), { kin } = ZONES[zone];
  let v = u(seed, I, J, 1), k = 0;
  if (I === (PER - 1) / 2 && J === (PER - 1) / 2) v = 0;   // (where one begins: the first of them)
  while (k < kin.length - 1 && (v -= kin[k][0]) >= 0) k++;
  return FIRST[zone] + k;
}

// ---------- as numbers ----------
// a row: wall, upper wall, floor, column, ceiling (4 x 4 numbers each: lay w h gloss | a vary | b wide | joint -), then
// split, band at, band high, foot high | band colour, band on columns | foot colour, cut | water near, murk | water deep, shine | net glow mist, the least a floor is seen by | pane | lamp
export const WIDE = 32, SURFACES = ['wall', 'upper', 'floor', 'column', 'ceiling'];
// Pieces on a wall fit the steps of the ground: a third of a metre along (or an even part of it) and a step of 0.4 m up, so that joints meet at
// rounded corners, at stairs and under ceilings
const along = (w) => (w > 0.34 ? Math.round(w * 3) / 3 : 1 / 3 / Math.round(1 / 3 / w)), upward = (h) => (h > 0.4 ? Math.round(h / 0.4) * 0.4 : 0.4 / Math.round(0.4 / h));
export function sheetOf() {
  const out = new Float32Array(WIDE * 4 * LOOKS.length);
  LOOKS.forEach((l, n) => {
    const at = n * WIDE * 4, put = (k, ...v) => out.set(v, at + k * 4);
    SURFACES.forEach((name, k) => { const q = l[name] ?? l.wall, level = name === 'floor' || name === 'ceiling'; put(k * 4, q.lay, level ? q.w : along(q.w), level ? q.h : upward(q.h), q.gloss); put(k * 4 + 1, ...q.a, q.vary); put(k * 4 + 2, ...q.b, q.wide); put(k * 4 + 3, ...q.joint, 0); });
    put(20, l.upper ? l.split : 1000, l.band?.at ?? -100, l.band?.high ?? 0, l.foot?.high ?? 0);
    put(21, ...(l.band?.c ?? [0, 0, 0]), l.band?.column ? 1 : 0); put(22, ...(l.foot?.c ?? [0, 0, 0]), l.foot?.cut ? 1 : 0);
    put(23, ...l.water.near, l.water.murk); put(24, ...l.water.deep, l.water.shine); put(25, l.water.net, l.water.glow ?? 0, l.mist, l.least); put(26, ...l.pane, 0); put(27, ...l.lamp.c, l.lamp.k);
  });
  return out;
}
