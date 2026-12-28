// STAGE 0, pure reckoning
// Areas made on this machine, kept by the browser (IndexedDB) so that going on where one left does not mean making them again.
// Only the last few, and only of the code that made them: `version` is that of workbench/field-worlds.mjs, null: nothing is kept.
// It is a convenience: whatever goes wrong here, the area is simply made.
/* global indexedDB, IDBKeyRange, Response, DecompressionStream, CompressionStream */
const MOST = 8;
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

export async function keptArea(key) {
  if (!key) return null;
  try { const got = await done((await store('readonly')).get(key)); return got ? await through(got.bytes, new DecompressionStream('gzip')) : null; } catch { return null; }
}
export async function keepArea(key, bytes) {
  try {
    const small = await through(bytes, new CompressionStream('gzip')), s = await store('readwrite');
    await done(s.put({ key, at: Date.now(), bytes: small }));
    // the oldest go, and so does all that other code has made
    const all = await done(s.index('at').getAllKeys(IDBKeyRange.lowerBound(0))), own = `${key.split('/')[0]}/`, mine = all.filter((k) => k.startsWith(own));
    for (const k of [...all.filter((q) => !q.startsWith(own)), ...mine.slice(0, Math.max(0, mine.length - MOST))]) s.delete(k);
  } catch { /* nothing is kept */ }
}
