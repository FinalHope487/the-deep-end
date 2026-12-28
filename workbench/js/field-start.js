// STAGE 4, showing
// The areas a new game begins in, made before (workbench/field-worlds.mjs). In the one file they are in the page
// (globalThis.__fieldWorlds: seed -> base64); workbench/serve.mjs has them at /worlds/<seed> once they have been made.
// -> the bytes for field-worker.js, or null: then the area is made here, which takes its time
// the version of the code that makes the areas, null where nobody knows it
export const worldVersion = async () => { try { return globalThis.__fieldWorlds?.version ?? ((await (await fetch('/worlds/version')).text()) || null); } catch { return null; } };
export async function startArea(seed) {
/* global atob, Response, DecompressionStream */
  try {
    const all = globalThis.__fieldWorlds, text = all?.[seed];
    if (all && !text) return null;
    const kept = text ? Uint8Array.from(atob(text), (c) => c.charCodeAt(0)) : await fetch(`/worlds/${seed}`).then((r) => (r.status === 200 ? r.arrayBuffer() : null));
    return kept && await new Response(new Blob([kept]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  } catch { return null; }   // (an old browser cannot unpack them)
}
