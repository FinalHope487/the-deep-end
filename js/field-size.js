// STAGE 0, pure reckoning
// The measures of js/field.js that its parts share (metres).
export const SIZE = 288, HALF = SIZE / 2, STEP = 0.4, TERRACE = 2.4, SLAB = 0.4;
// where the columns of the third landmark stand, from its middle; turn: a share of the gap between two of them
export const ringOf = (turn = 0) => Array.from({ length: 8 }, (_, k) => { const a = ((k + 0.5 + turn) / 4) * Math.PI; return [Math.cos(a) * 3.4, Math.sin(a) * 3.4]; });
// the funnel that brings the daylight of the second down from the sky: how wide at the top, how high its mouth hangs over span s
export const funnelOf = (s) => ({ r: 5.4, mouth: 1.7, y: s.hi - Math.min(11, (s.hi - s.lo) * 0.55) });
// How far out a place of the world lies, 0 where one begins to 1 some seven hundred metres away. The building asks less and less
// of people out there: more ground under water, narrower causeways, deeper pools, ceilings very low or very high, longer
// flights, all of it further down. It goes by the place alone, never by the clock: so a place is the same whenever one comes
export const howFar = (x, z) => Math.min(1, Math.max(0, (Math.hypot(x, z) - 90) / 620));
export const between = (near, far, t) => near + (far - near) * t;
// how high water stands beside a floor at y. All of it, or a pool that meets another ends in a step
export const levelBy = (y) => Math.round((y - 0.12) * 100) / 100;
// what a body gets over: up, and down; how tall it is, and the air it asks for
export const STEP_UP = 0.45, STEP_DOWN = 0.7, BODY = 1.75, HEAD = 1.9;
// m: what stands out from a wall, or back into it, by less than this and is not wider either, is evened out
export const BLOCK = 5;
// how large signs are; those to the way out are wider: they say so
export const SIGN_W = 0.96, EXIT_W = 1.5, SIGN_H = 0.46;
