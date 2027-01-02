// The pictures of art/marks with English on them: workbench/js/field-art-en.js, { ART_EN: { name: svg }, NAME_EN: the title in outlines }.
// Frame, colours, drawing and strokes are those of the picture itself; only the long filled paths, which are its writing, are taken out and
// English ones put where they stood. After any change of a picture or of a text here: node workbench/field-art-en.mjs
// Letters of Barlow, Caveat and Noto Serif (SIL Open Font License 1.1), whose files have to be in work/fonts (github.com/google/fonts, ofl/).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// name: [lines, the small one under them]
const TEXTS = {
  changing: [['CHANGING ROOM'], 'POOL ACCESS'],
  'closed-1987': [['CLOSED SINCE', '1987'], 'BY ORDER OF DEPT.'],
  closing: [['CLOSING 21:00'], 'CLEAR ALL BASINS'],
  'count-party': [['COUNT YOUR PARTY'], 'REPORT DISCREPANCIES'],
  'count-stairs': [['don\'t count them'], 'already at 41'],
  'deep-pool': [['DEEP POOL'], 'EXPERIENCED SWIMMERS'],
  'deep-water': [['DEEP WATER', 'NO DIVING']],
  'dont-answer': [['DO NOT ANSWER', 'THE WATER'], 'STAFF ADVISORY'],
  'dont-look-back': [['DO NOT LOOK BACK'], 'PROCEED FORWARD'],
  'empty-pool': [['NO SWIMMING', 'IF UNATTENDED']],
  'floor-3': [['3F'], 'THIRD FLOOR'],
  'floor-934': [['9¾'], 'LEVEL NINE ¾'],
  'floor-b7': [['B7'], 'SUB-BASEMENT 7'],
  'floor-minus': [['FLOOR -1'], 'BELOW GRADE'],
  'guard-in-water': [['LIFEGUARD IS', 'IN THE WATER']],
  'lane-4': [['LANE 4'], 'LAP SWIM ONLY'],
  lockers: [['LOCKERS 001-060'], 'KEEP KEYS ON WRIST'],
  'lockers-2': [['LOCKERS 113-180'], '061-112 SEALED'],
  'look-back': [['NO LOOKING BACK']],
  'lost-found': [['LOST AND FOUND'], 'HELD 30 DAYS'],
  'main-hall': [['MAIN HALL'], 'CENTRAL BASIN'],
  'no-diving': [['NO DIVING']],
  'no-food': [['NO FOOD OR DRINK']],
  'no-lifeguard': [['NO LIFEGUARD'], 'SWIM AT OWN RISK'],
  'no-running': [['NO RUNNING']],
  'no-shoes': [['REMOVE SHOES']],
  'no-swim-alone': [['NO SOLO SWIM']],
  'not-answering': [['i won\'t answer', 'i won\'t answer'], 'i won\'t answer'],
  'plant-room': [['PLANT ROOM'], 'AUTHORIZED ONLY'],
  refilling: [['POOL REFILLING'], 'STAY CLEAR'],
  'rinse-feet': [['RINSE YOUR FEET'], 'REQUIRED'],
  'shower-02': [['SHOWER 02'], 'COLD WATER ONLY'],
  'shower-07': [['SHOWER 07'], 'OUT OF ORDER'],
  'shower-first': [['SHOWER FIRST'], 'SOAP REQUIRED'],
  'shower-room': [['SHOWERS'], 'RINSE BEFORE POOL'],
  tally: [['one more floor']],
  'terrace-pool': [['TERRACE POOL'], 'UPPER DECK'],
  'water-writing': [['someone writes', 'under the water']],
  'we-are-here': [['we\'ve always been here'], '(no one)'],
  'wet-floor': [['WET FLOOR'], 'CAUTION'],
  'your-name': [['IF YOU HEAR', 'YOUR NAME'], 'KEEP WALKING'],
};
const HAND = ['count-stairs', 'not-answering', 'water-writing', 'we-are-here', 'tally'];
const at = (rel) => fileURLToPath(new URL(rel, import.meta.url));

// the outlines of a TrueType file: of(text, size, gap) -> { w, cap, d(x, y) } with y at the foot of the letters
function face(file) {
  const b = readFileSync(at(`../work/fonts/${file}`)), u16 = (o) => b.readUInt16BE(o), i16 = (o) => b.readInt16BE(o), u32 = (o) => b.readUInt32BE(o), T = {};
  for (let k = 0; k < u16(4); k++) T[b.toString('latin1', 12 + k * 16, 16 + k * 16)] = u32(20 + k * 16);
  const em = u16(T.head + 18), long = i16(T.head + 50), metrics = u16(T.hhea + 34);
  let map = 0; for (let k = 0; k < u16(T.cmap + 2); k++) { const o = T.cmap + u32(T.cmap + 8 + k * 8); if (u16(o) === 4) map = o; }
  const glyphOf = (c) => { const n = u16(map + 6), ends = map + 14; for (let k = 0; k < n; k += 2) if (u16(ends + k) >= c) { const from = u16(ends + n + 2 + k), by = i16(ends + 2 * n + 2 + k), ro = ends + 3 * n + 2 + k, r = u16(ro); if (from > c) return 0; if (!r) return (c + by) & 65535; const g = u16(ro + r + (c - from) * 2); return g ? (g + by) & 65535 : 0; } return 0; };
  const where = (g) => (long ? [u32(T.loca + g * 4), u32(T.loca + g * 4 + 4)] : [u16(T.loca + g * 2) * 2, u16(T.loca + g * 2 + 2) * 2]), wide = (g) => u16(T.hmtx + Math.min(g, metrics - 1) * 4);
  // -> contours of [x, y, on the line]
  function shape(g) {
    const [from, to] = where(g); if (from === to) return [];
    let o = T.glyf + from; const n = i16(o); o += 10;
    if (n < 0) { const all = []; for (;;) { const flags = u16(o), part = u16(o + 2), words = flags & 1; o += 4; const dx = words ? i16(o) : b.readInt8(o), dy = words ? i16(o + 2) : b.readInt8(o + 1); o += words ? 4 : 2; let a = 1, d = 1; if (flags & 8) { a = d = i16(o) / 16384; o += 2; } else if (flags & 64) { a = i16(o) / 16384; d = i16(o + 2) / 16384; o += 4; } else if (flags & 128) throw new Error('a turned part of a letter'); all.push(...shape(part).map((c) => c.map(([x, y, on]) => [x * a + dx, y * d + dy, on]))); if (!(flags & 32)) return all; } }
    const ends = []; for (let k = 0; k < n; k++, o += 2) ends.push(u16(o));
    o += 2 + u16(o); const count = ends.at(-1) + 1, flags = []; while (flags.length < count) { const f = b[o++]; flags.push(f); if (f & 8) for (let r = b[o++]; r; r--) flags.push(f); }
    const line = (short, same) => { let v = 0; return flags.map((f) => { if (f & short) v += f & same ? b[o++] : -b[o++]; else if (!(f & same)) { v += i16(o); o += 2; } return v; }); }, xs = line(2, 16), ys = line(4, 32);
    return ends.map((e, k) => flags.slice(k ? ends[k - 1] + 1 : 0, e + 1).map((f, q) => { const i = (k ? ends[k - 1] + 1 : 0) + q; return [xs[i], ys[i], f & 1]; }));
  }
  const top = Math.max(...shape(glyphOf(72)).flat().map((p) => p[1])) / em, r = (v) => Math.round(v * 10) / 10;
  return (text, size, gap = 0) => {
    const list = [...text].map((c) => { const g = glyphOf(c.codePointAt(0)); if (!g) throw new Error(`${file} has no ${c}`); return g; }), s = size / em;
    const w = list.reduce((n, g) => n + wide(g) * s + gap * size, -gap * size);
    return { w, cap: top * size, d: (x, y) => { let out = ''; for (const g of list) {
      for (const c of shape(g)) {
        const p = ([a, e]) => `${r(x + a * s)} ${r(y - e * s)}`, mid = (a, e) => [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2, 1], k = c.findIndex((q) => q[2]), ring = k < 0 ? [mid(c.at(-1), c[0]), ...c] : [...c.slice(k), ...c.slice(0, k)];
        out += `M${p(ring[0])}`; for (let i = 1; i <= ring.length; i++) { const q = ring[i % ring.length]; if (q[2]) { if (i < ring.length) out += `L${p(q)}`; continue; } const next = ring[(i + 1) % ring.length], e = next[2] ? next : mid(q, next); out += `Q${p(q)} ${p(e)}`; if (next[2]) i++; } out += 'Z';
      } x += wide(g) * s + gap * size; } return out; } };
  };
}
const BIG = face('Barlow-700.ttf'), SMALL = face('Barlow-600.ttf'), PEN = face('Caveat.ttf'), FINE = face('NotoSerif-300.ttf');

// where a picture has its writing: the box round its long filled paths
const WRITING = /<path(?=[^>]*fill="#)[^>]* d="([^"]{700,})"[^>]*>/g;
const boxOf = (ds) => { const n = ds.flatMap((d) => [...d.matchAll(/(-?[\d.]+)[ ,](-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])])), x = n.map((p) => p[0]), y = n.map((p) => p[1]); return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]; };
const out = {};
for (const [name, [lines, small]] of Object.entries(TEXTS)) {
  const svg = readFileSync(at(`../art/marks/${name}.svg`), 'utf8').trim(), [, W, H] = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg).map(Number), found = [...svg.matchAll(WRITING)], hand = HAND.includes(name);
  if (!found.length) throw new Error(`${name}: no writing found in it`);
  const ink = /fill="(#\w+)"/.exec(found.at(0)[0])[1], [x0, y0, x1, y1] = boxOf(found.map((m) => m[1])), framed = svg.includes('stroke-width="5"'), mid = framed && name !== 'wet-floor' ? W / 2 : (x0 + x1) / 2;
  // as wide as the frame leaves room for; what hangs free keeps its own width
  const floor = name.startsWith('floor-'), cone = name === 'wet-floor', room = hand ? Math.max(x1 - x0, W * 0.72) : cone ? 150 : W - 62, type = hand ? PEN : BIG, gap = hand ? 0 : 0.05;
  // how high the capitals of each row are: the large ones all alike, the small row by itself, never too small to be read from a few steps off
  const fit = (t, f, g, most) => { const one = f(t, 100, g); return Math.min(most, (room * one.cap) / one.w); };
  const c = Math.min(...lines.map((t) => fit(t, type, gap, hand ? 62 : floor ? 110 : cone ? 30 : lines.length > 1 ? 44 : 50))), low = small ? (hand ? (name === 'not-answering' ? c : c * 0.75) : fit(small, SMALL, 0.1, cone ? 13 : floor ? 20 : 17)) : 0;
  const rows = [...lines.map((t) => [t, type, gap, c]), ...(small ? [[small, hand ? PEN : SMALL, hand ? 0 : 0.1, low]] : [])], air = hand ? c * 0.6 : cone ? 12 : floor ? 26 : 20;
  const all = rows.reduce((n, q) => n + q[3], 0) + air * (rows.length - 1); let y = (framed && !cone && !floor ? H / 2 : floor ? 150 : (y0 + y1) / 2) - all / 2 - (name === 'we-are-here' ? 20 : 0), d = '';
  for (const [t, f, g, cap] of rows) { const set = f(t, (100 * cap) / f(t, 100, g).cap, g); y += cap; d += set.d(mid - set.w / 2, y); y += air; }
  let first = true; out[name] = svg.replace(WRITING, () => { if (!first) return ''; first = false; return `<path d="${d}" fill="${ink}"${hand ? ` stroke="${ink}" stroke-width="1.4" stroke-linejoin="round"` : ''}/>`; });
}
// the title: each word by itself, so that a narrow page can break it
const words = ['THE', 'DEEP', 'END'].map((t) => { const s = FINE(t, 100, 0.34); return [Math.round(s.w + 2), Math.round(s.cap + 4), s.d(1, s.cap + 2)]; });
writeFileSync(at('./js/field-art-en.js'), `// STAGE 0, pure reckoning\n// Generated by workbench/field-art-en.mjs from art/marks/*.svg. Do not edit.\n// Letters of Barlow, (c) The Barlow Project Authors, Caveat, (c) The Caveat Project Authors, and Noto Serif, (c) The Noto Project Authors, SIL Open Font License 1.1 (https://openfontlicense.org), as outlines\nexport const ART_EN = ${JSON.stringify(out)};\n// [wide, high, outline] of each word of the title\nexport const NAME_EN = ${JSON.stringify(words)};\n`);
console.log(Object.keys(out).length, 'pictures in English,', Math.round(JSON.stringify(out).length / 1024), 'KiB');
