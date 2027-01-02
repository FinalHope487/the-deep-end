// Packs the letters of js/field-words.js into workbench/js/field-type.js, and the English ones of js/field-words-en.js into field-type-en.js: one grey picture in which each spot says how far it is from
// the edge of the stroke (white inside, black outside, the edge at a half), so that a letter as high as a man still has a clean edge.
// Drawn with Noto Sans TC and Noto Serif TC, which have to be on this machine, and for English with Noto Serif, Oswald, Barlow and Barlow
// Semi Condensed, whose files have to be in work/fonts (from github.com/google/fonts, ofl/). All SIL Open Font License 1.1; the game needs no font.
//   node workbench/field-type.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { LETTERS, WORDS } from '../js/field-words.js';
import { lettersOf } from '../js/field-words-en.js';

const SANS = '"Noto Sans TC"', SERIF = '"Noto Serif TC"';
// wide, tall: pressed together and drawn out; cut: the bridges that hold a stencil together
const FONTS = { serif: { face: SERIF, weight: 700 }, narrow: { face: SANS, weight: 700, wide: 0.8, tall: 1.08 }, stencil: { face: SANS, weight: 500, cut: true }, plain: { face: SANS, weight: 800 }, thin: { face: SERIF, weight: 400 } };
// (file: in work/fonts; caps: the line is set so that capitals stand in the middle of their square)
const LATIN = { serif: { file: 'NotoSerif.ttf', weight: 700 }, narrow: { file: 'Oswald.ttf', weight: 600, wide: 0.92 }, stencil: { file: 'BarlowSemi-600.ttf', weight: 400, cut: true }, plain: { file: 'Barlow-800.ttf', weight: 400 }, thin: { file: 'NotoSerif.ttf', weight: 400 } };
const letters = (b) => Object.fromEntries(Object.entries(b).map(([font, f]) => [font, { ...f, caps: true, face: `"${font} latin", "Noto Sans TC"`, name: `${font} latin`, data: readFileSync(fileURLToPath(new URL(`../work/fonts/${f.file}`, import.meta.url))).toString('base64') }]));
const zoneOf = (id) => WORDS.find((q) => q.id === id).zone;
await pack(LETTERS, FONTS, './js/field-type.js', ['TYPE', 'SHEET'], 'js/field-words.js', 'Noto Sans TC and Noto Serif TC, (c) The Noto Project Authors');
await pack(lettersOf(zoneOf), letters(LATIN), './js/field-type-en.js', ['TYPE_EN', 'SHEET_EN'], 'js/field-words-en.js', 'Noto Serif, (c) The Noto Project Authors, Oswald, (c) The Oswald Project Authors, and Barlow, (c) The Barlow Project Authors');

async function pack(LETTERS, FONTS, file, names, from, whose) {
const ALL = Object.entries(LETTERS).flatMap(([font, letters]) => letters.map((ch) => ({ font, ch })));
const CELL = 64, EM = 52, REACH = 5, FINE = 8;   // pixels: a letter's square, the height of the type in it, how far the edge is felt; how much finer it is drawn first
const browser = await chromium.launch(), page = await browser.newPage();
/* global FontFace */
const got = await page.evaluate(async ({ all, fonts, CELL, EM, REACH, FINE }) => {
  for (const f of Object.values(fonts)) if (f.data) document.fonts.add(await new FontFace(f.name, `url(data:font/ttf;base64,${f.data})`, { weight: '100 900' }).load());
  const S = CELL * FINE, c = Object.assign(document.createElement('canvas'), { width: S, height: S }), g = c.getContext('2d', { willReadFrequently: true }), there = (face) => { g.font = `700 100px ${face}, monospace`; const mine = g.measureText('池W').width; g.font = '700 100px monospace'; return Math.abs(mine - g.measureText('池W').width) > 0.01; };
  // (is the font there at all? one that is not measures like the one put in its place)
  const INF = 1e20, line = (f, n, d, v, z) => { let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF; for (let q = 1; q < n; q++) { let s; do { const r = v[k]; s = (f[q] + q * q - f[r] - r * r) / (2 * (q - r)); } while (s <= z[k] && --k > -1); k++; v[k] = q; z[k] = s; z[k + 1] = INF; } for (let q = 0, k2 = 0; q < n; q++) { while (z[k2 + 1] < q) k2++; d[q] = (q - v[k2]) ** 2 + f[v[k2]]; } };
  const away = (on) => { const a = Float64Array.from(on, (b) => (b ? 0 : INF)), f = new Float64Array(S), d = new Float64Array(S), v = new Int32Array(S), z = new Float64Array(S + 1); for (let x = 0; x < S; x++) { for (let y = 0; y < S; y++) f[y] = a[y * S + x]; line(f, S, d, v, z); for (let y = 0; y < S; y++) a[y * S + x] = d[y]; } for (let y = 0; y < S; y++) { f.set(a.subarray(y * S, y * S + S)); line(f, S, d, v, z); a.set(d, y * S); } return a; };
  return { there: Object.values(fonts).every((f) => there(f.face)), cells: all.map(({ font, ch }) => {
    const f = fonts[font];
    g.clearRect(0, 0, S, S); g.font = `${f.weight} ${EM * FINE}px ${f.face}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.save(); g.translate(S / 2, S / 2 + (f.caps ? g.measureText('H').actualBoundingBoxAscent / 2 : EM * FINE * 0.38)); g.scale(f.wide ?? 1, f.tall ?? 1); g.fillText(ch, 0, 0); g.restore();
    if (f.cut) for (const y of [0.37, 0.64]) g.clearRect(0, S * y, S, FINE * 2.6);
    const p = g.getImageData(0, 0, S, S).data, on = new Uint8Array(S * S); for (let i = 0; i < on.length; i++) on[i] = p[i * 4 + 3] > 127 ? 1 : 0;
    const out = away(on), inn = away(on.map((b) => 1 - b)), cell = [];
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) { let n = 0; for (let b = 2; b < FINE; b += 4) for (let a = 2; a < FINE; a += 4) { const i = (y * FINE + b) * S + x * FINE + a; n += Math.sqrt(inn[i]) - Math.sqrt(out[i]); } cell.push(Math.max(0, Math.min(255, Math.round((127.5 + (n / 4 / FINE / REACH) * 127.5) / 4) * 4))); }
    return { cell, wide: (g.measureText(ch).width * (f.wide ?? 1)) / (EM * FINE) };
  }) };
}, { all: ALL, fonts: FONTS, CELL, EM, REACH, FINE });
await browser.close();
if (!got.there) throw new Error('Noto Sans TC and Noto Serif TC are not on this machine');

const ACROSS = 16, W = ACROSS * CELL, H = Math.ceil(ALL.length / ACROSS) * CELL, grey = new Uint8Array(W * H);
got.cells.forEach(({ cell }, n) => { for (let y = 0; y < CELL; y++) grey.set(cell.slice(y * CELL, y * CELL + CELL), (Math.floor(n / ACROSS) * CELL + y) * W + (n % ACROSS) * CELL); });
// a grey PNG, each row against the one above it
const crcs = Int32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; }), crc = (b) => { let c = -1; for (const v of b) c = crcs[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const part = (name, data) => { const b = Buffer.concat([Buffer.from(name), data]), n = Buffer.alloc(4), e = Buffer.alloc(4); n.writeUInt32BE(data.length); e.writeUInt32BE(crc(b)); return Buffer.concat([n, b, e]); };
const rows = Buffer.alloc((W + 1) * H); for (let y = 0; y < H; y++) { rows[y * (W + 1)] = 2; for (let x = 0; x < W; x++) rows[y * (W + 1) + 1 + x] = grey[y * W + x] - (y ? grey[(y - 1) * W + x] : 0); }
const size = Buffer.alloc(13); size.writeUInt32BE(W, 0); size.writeUInt32BE(H, 4); size[8] = 8;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', size), part('IDAT', deflateSync(rows, { level: 9 })), part('IEND', Buffer.alloc(0))]);
writeFileSync(fileURLToPath(new URL(file, import.meta.url)), `// STAGE 0, pure reckoning\n// Generated by workbench/field-type.mjs from ${from}. Do not edit.
// Letters of ${whose}, SIL Open Font License 1.1 (https://openfontlicense.org), as distances from their edges
export const ${names[0]} = ${JSON.stringify({ cell: CELL, em: EM, reach: REACH, across: ACROSS, w: W, h: H, letters: Object.fromEntries(Object.entries(LETTERS).map(([font, l]) => [font, l.join('')])), wide: got.cells.map((c) => Math.round(c.wide * 1000) / 1000) })};
export const ${names[1]} = 'data:image/png;base64,${png.toString('base64')}';\n`);
console.log(file, ALL.length, 'letters,', Math.round(png.length / 1024), 'KiB');
}
