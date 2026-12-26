// The areas a new game begins in (area 0,0 of every seed in js/field-save.js), made beforehand: making one takes a player's machine
// ten seconds to a minute, unpacking it a moment. They are the same areas a page would make; nothing of the map is decided here.
//   node workbench/field-worlds.mjs        makes those that are missing, some at a time beside each other
// They lie in workbench/out/worlds/<version>/, which git leaves out. The version is that of all the code that makes them: when that
// changes they are made again. workbench/field-build.mjs calls this and puts them into dist/field.html.
import { createHash } from 'node:crypto';
import { fork } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { availableParallelism, freemem } from 'node:os';
import { join, posix, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const self = fileURLToPath(import.meta.url), ROOT = join(dirname(self), '..'), OUT = join(ROOT, 'workbench', 'out', 'worlds');
const placed = (from, spec) => (spec.startsWith('/v1js/') ? `js/${spec.slice(6)}` : posix.join(posix.dirname(from), spec));

export function worldsVersion() {
  const seen = new Set(), todo = ['workbench/js/field-make.js'], sum = createHash('sha1');
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    for (const [, to] of readFileSync(join(ROOT, f), 'utf8').matchAll(/^\s*(?:import|export)\b[^;'"]*?\bfrom\s*['"]([^'"]+)['"]/gm)) todo.push(placed(f, to));
  }
  for (const f of [...seen].sort()) sum.update(`${f}\n${readFileSync(join(ROOT, f), 'utf8').replace(/\r\n/g, '\n')}`);
  return sum.digest('hex').slice(0, 16);
}
// the file of a seed, whether it is there or not
export const worldFile = (seed, version = worldsVersion()) => join(OUT, version, `${seed}.gz`);

async function make(seed, to) {
  registerHooks({ resolve: (spec, at, next) => next(spec.startsWith('/v1js/') ? pathToFileURL(join(ROOT, 'js', spec.slice(6))).href : spec, at) });
  const load = (f) => import(pathToFileURL(join(ROOT, f)).href);
  const [{ Field }, { areaPlan }, { freezeArea }] = [await load('js/field.js'), await load('js/field-areas.js'), await load('workbench/js/field-make.js')];
  const bytes = gzipSync(freezeArea(new Field(seed, areaPlan(0, 0))), { level: 9 });
  writeFileSync(`${to}.part`, bytes); renameSync(`${to}.part`, to);   // (never half a file)
}

// -> Map: seed -> its file. All of them are there afterwards
export async function worlds(say = console.log) {
  const { SEEDS } = await import('../js/field-save.js'), version = worldsVersion(), files = new Map(SEEDS.map((s) => [s, worldFile(s, version)])), todo = SEEDS.filter((s) => !existsSync(files.get(s)));
  if (!todo.length) return files;
  mkdirSync(join(OUT, version), { recursive: true });
  const t = Date.now(), beside = Math.max(1, Math.min(todo.length, 5, availableParallelism() - 1, Math.floor(freemem() / 2 ** 30)));   // (each wants a core and up to 1 GB)
  say(`field-worlds: making ${todo.length} areas, ${beside} at a time`);
  const next = async () => {
    for (let seed; (seed = todo.shift()) !== undefined;) {
      await new Promise((done, no) => fork(self, ['--make', String(seed), files.get(seed)], { execArgv: ['--no-warnings'] }).on('error', no).on('exit', (code) => (code === 0 ? done() : no(new Error(`field-worlds: seed ${seed} could not be made`)))));
      say(`field-worlds: seed ${seed}, ${((Date.now() - t) / 1000).toFixed(0)} s`);
    }
  };
  await Promise.all(Array.from({ length: beside }, next));
  for (const old of readdirSync(OUT)) if (old !== version && /^[0-9a-f]{16}$/.test(old)) rmSync(join(OUT, old), { recursive: true });   // (made by older code)
  return files;
}

if (process.argv[1] === self) {
  if (process.argv[2] === '--make') await make(Number(process.argv[3]), process.argv[4]);
  else await worlds();
}
