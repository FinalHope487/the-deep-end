// The page one enters by: both versions of the game in one HTML file, side by side to choose from.
// usage: node tools/build-picker.mjs [--out DIR]     default <root>/dist; needs dist/field.html (npm run build:field) and makes the old one itself
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url)), at = process.argv.indexOf('--out'), OUT = at < 0 ? join(ROOT, 'dist') : resolve(process.argv[at + 1]);
const NEW = join(ROOT, 'dist', 'field.html');
if (!existsSync(NEW)) { console.error('build-picker: dist/field.html is missing: npm run build:field'); process.exit(1); }
const dir = mkdtempSync(join(tmpdir(), 'deepend-old-'));
let old;
try {
  execFileSync(process.execPath, [join(ROOT, 'tools', 'build-delivery.mjs'), '--out', dir], { stdio: ['ignore', 'ignore', 'inherit'] });
  old = readFileSync(join(dir, 'index.html'), 'utf8');
} finally { rmSync(dir, { recursive: true }); }

const fill = { NEW_PICTURE: () => picture('new'), OLD_PICTURE: () => picture('old'), GAMES: () => game('new', readFileSync(NEW, 'utf8')) + game('old', old) };
const picture = (name) => `data:image/jpeg;base64,${readFileSync(join(ROOT, 'tools', 'picker', `${name}.jpg`)).toString('base64')}`;
// as text that nothing runs until it is chosen
const game = (name, html) => `<script type="application/json" id="game-${name}">${JSON.stringify(html).replace(/</g, '\\u003c')}</script>\n`;
const page = readFileSync(join(ROOT, 'tools', 'picker', 'index.html'), 'utf8').replace(/<!--([A-Z_]+)-->/g, (all, name) => fill[name]());
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'index.html'), page);
console.log(`${join(OUT, 'index.html')}  ${(Buffer.byteLength(page) / 1048576).toFixed(2)} MiB`);
