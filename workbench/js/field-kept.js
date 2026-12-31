// STAGE 0, pure reckoning
// Areas made on this machine, kept by the browser (IndexedDB) so that going on where one left does not mean making them again.
// Only the last few, and only of the code that made them: `version` is that of workbench/field-worlds.mjs, null: nothing is kept.
// It is a convenience: whatever goes wrong here, the area is simply made.
/* global indexedDB, IDBKeyRange, Response, DecompressionStream, CompressionStream */
const MOST = 16, WAIT = 4000;   // areas; milliseconds until it is made after all: a store that never answers must not hold the game up
const through = (bytes, by) => new Response(new Blob([bytes]).stream().pipeThrough(by)).arrayBuffer();
// the bytes of an area packed small, and back. A browser that cannot pack leaves them as they are: only what is packed begins with 31, 139
export const shrink = async (bytes) => { try { return await through(bytes, new CompressionStream('gzip')); } catch { return new Uint8Array(bytes).slice().buffer; } };
export async function grow(small) {
  const [a, b] = new Uint8Array(small, 0, Math.min(2, small.byteLength));
  try { return a === 31 && b === 139 ? await through(small, new DecompressionStream('gzip')) : small.slice(0); } catch { return null; }
}
const done = (q) => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
let opened = null;
function store(mode) {
  opened ??= new Promise((ok, no) => {
    const q = indexedDB.open('field-areas', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('areas', { keyPath: 'key' }).createIndex('at', 'at');
    q.onsuccess = () => ok(q.result); q.onerror = q.onblocked = () => no(q.error);
  });
  return opened.then((db) => db.transaction('areas', mode).objectStore('areas'));
}
export const areaKey = (version, seed, i, j, styles, halls = null) => (version ? [version, seed, i, j, styles.join(), ...(halls ? [halls.join()] : [])].join('/') : null);

export const keptSmall = async (key) => (key ? Promise.race([look(key), new Promise((done) => { setTimeout(done, WAIT, null); })]) : null);
export const keptArea = async (key) => { const small = await keptSmall(key); return small && grow(small); };
async function look(key) {
  try {
    const s = await store('readwrite'), got = await done(s.get(key));
    if (!got) return null;
    s.put({ ...got, at: Date.now() });   // (used again: not the next to go)
    return got.bytes;
  } catch { return null; }
}
// small: as shrink() gives them. here: the areas [i, j] that are in the world now. They stay, however long ago they were made: one will come back to them, and to the
// first one every time
export async function keepArea(key, small, here = []) {
  if (!key) return;
  try {
    const s = await store('readwrite');
    await done(s.put({ key, at: Date.now(), bytes: small }));
    // those longest not used go, and so does all that other code has made
    const all = await done(s.index('at').getAllKeys(IDBKeyRange.lowerBound(0))), [version, seed, , , styles, ...rest] = key.split('/'), own = `${version}/`, mine = all.filter((k) => k.startsWith(own)), stay = here.map(([i, j]) => [version, seed, i, j, styles, ...rest].join('/'));
    for (const k of [...all.filter((q) => !q.startsWith(own)), ...mine.filter((q) => !stay.includes(q)).slice(0, Math.max(0, mine.length - MOST))]) s.delete(k);
  } catch { /* nothing is kept */ }
}
