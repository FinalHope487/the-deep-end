// The measures of js/field.js that its parts share (metres).
export const SIZE = 384, HALF = SIZE / 2, STEP = 0.4, TERRACE = 2.4, SLAB = 0.4;
// where the columns of the third landmark stand, from its middle; turn: a share of the gap between two of them
export const ringOf = (turn = 0) => Array.from({ length: 8 }, (_, k) => { const a = ((k + 0.5 + turn) / 4) * Math.PI; return [Math.cos(a) * 3.4, Math.sin(a) * 3.4]; });
// the funnel that brings the daylight of the second down from the sky: how wide at the top, how high its mouth hangs over span s
export const funnelOf = (s) => ({ r: 5.4, mouth: 1.7, y: s.hi - Math.min(11, (s.hi - s.lo) * 0.55) });
