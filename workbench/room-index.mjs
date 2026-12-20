// Writes workbench/room-index.json: the entrance and size of each room the v1 world takes in (MAIN_ROOMS).
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { prepareRoom, MAIN_ROOMS } from './js/v1-room-adapter.js';

const dir = new URL('./rooms/', import.meta.url);
export function buildIndex() {
  return MAIN_ROOMS.map((key) => {
    const text = readFileSync(new URL(`${key}.room.json`, dir), 'utf8');
    try {
      const P = prepareRoom(text);
      return { key, id: P.id, w: P.w, d: P.d, side: P.side, floorCells: P.floorCells, reach: P.reach };
    } catch (e) { return { key, error: e.message }; }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = buildIndex();
  writeFileSync(new URL('./room-index.json', import.meta.url), `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
  const bad = rows.filter((r) => r.error);
  console.log(`${rows.length} rooms, ${bad.length} without an entrance`);
  for (const r of bad) console.log(r.key, r.error);
  for (const r of rows.filter((r) => !r.error && r.reach < 0.5 * r.floorCells)) console.log('partly reached', r.key, `${r.reach}/${r.floorCells}`, r.side);
}
