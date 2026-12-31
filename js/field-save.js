// STAGE 0, pure reckoning
// What a game of the continuous world leaves behind: the seed makes the same world again, so a place and a tally are enough.
// Every field is checked by itself; a broken place means the start, a broken seed means no save. Without storage nothing is kept.
import { EXIT_MARK } from './field-areas.js';
const KEY = 'field-save', LAST = 'field-last';
// worlds whose main line and ways have been walked by workbench/field-check.mjs and workbench/field-seam-check.mjs: the
// checks take these, and their first areas are made at build time. A new game may be any world (user 2026-12-29)
export const SEEDS = [28, 42, 7, 101, 67, 5, 1, 2, 6, 13];

const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, v) => { try { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, v); } catch { /* nothing is kept */ } };
const count = (v, most) => (Number.isFinite(v) && v >= 0 ? Math.min(v, most) : 0);

export function parseSave(text) {
  let s;
  try { s = JSON.parse(text); } catch { return null; }
  if (!s || typeof s !== 'object' || s.v !== 1 || !Number.isInteger(s.seed) || s.seed < 0) return null;
  const p = s.at, at = p && [p.x, p.y, p.z, p.yaw].every(Number.isFinite) && Math.max(Math.abs(p.x), Math.abs(p.z)) < 100000 && Math.abs(p.y) < 200 ? { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: 0 } : null;
  return { seed: s.seed >>> 0, at, goal: Math.floor(count(s.goal, EXIT_MARK)), seconds: count(s.seconds, 1e7), distance: count(s.distance, 1e8), slides: Math.floor(count(s.slides, 1e6)) };
}
export const loadSave = () => parseSave(read(KEY));
export const keepSave = (s) => write(KEY, JSON.stringify({ v: 1, ...s }));
export const dropSave = () => write(KEY, null);

// a world for a new game: not the one just played
export function newSeed(random = Math.random) {
  const last = Number(read(LAST)), drawn = Math.floor(random() * 2 ** 32), seed = drawn === last ? (drawn + 1) >>> 0 : drawn;
  write(LAST, String(seed));
  return seed;
}
