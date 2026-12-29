// STAGE 0, pure reckoning
// Areas made on this machine, kept by the browser (IndexedDB) so that going on where one left does not mean making them again.
// Only the last few, and only of the code that made them: `version` is that of workbench/field-worlds.mjs, null: nothing is kept.
// It is a convenience: whatever goes wrong here, the area is simply made.
/* global indexedDB, IDBKeyRange, Response, DecompressionStream, CompressionStream */
const MOST = 8, WAIT = 4000;   // areas; milliseconds until it is made after all: a store that never answers must not hold the game up
const through = (bytes, by) => new Response(new Blob([bytes]).stream().pipeThrough(by)).arrayBuffer();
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
export const areaKey = (version, seed, i, j, styles) => (version ? [version, seed, i, j, styles.join()].join('/') : null);

export const keptArea = (key) => (key ? Promise.race([look(key), new Promise((done) => { setTimeout(done, WAIT, null); })]) : null);
async function look(key) {
  try {
    const s = await store('readwrite'), got = await done(s.get(key));
    if (!got) return null;
    s.put({ ...got, at: Date.now() });   // (used again: not the next to go)
    return await through(got.bytes, new DecompressionStream('gzip'));
  } catch { return null; }
}
// how many seconds this machine takes to make an area, as last seen (0: never seen). One that is read says nothing about it
const TOOK = 'field-took';
export const tookToMake = () => { try { return Number(localStorage.getItem(TOOK)) || 0; } catch { return 0; } };
export const keepTook = (seconds) => { try { localStorage.setItem(TOOK, seconds.toFixed(1)); } catch { /* nothing is kept */ } };
// here: the areas [i, j] that are in the world now. They stay, however long ago they were made: one will come back to them, and to the
// first one every time
export async function keepArea(key, bytes, here = []) {
  try {
    const small = await through(bytes, new CompressionStream('gzip')), s = await store('readwrite');
    await done(s.put({ key, at: Date.now(), bytes: small }));
    // those longest not used go, and so does all that other code has made
    const all = await done(s.index('at').getAllKeys(IDBKeyRange.lowerBound(0))), [version, seed, , , styles] = key.split('/'), own = `${version}/`, mine = all.filter((k) => k.startsWith(own)), stay = here.map(([i, j]) => [version, seed, i, j, styles].join('/'));
    for (const k of [...all.filter((q) => !q.startsWith(own)), ...mine.filter((q) => !stay.includes(q)).slice(0, Math.max(0, mine.length - MOST))]) s.delete(k);
  } catch { /* nothing is kept */ }
}
