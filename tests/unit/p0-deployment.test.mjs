// Check IDs: P0-D02
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const WORKFLOW = fileURLToPath(new URL('../../.github/workflows/pages.yml', import.meta.url));
const text = readFileSync(WORKFLOW, 'utf8').replace(/\r\n/g, '\n');

function requireMatch(expression, why) {
  assert.match(text, expression,
    `[P0-D02] ${why}; workflow=${WORKFLOW}`);
}

function position(expression, why) {
  const match = expression.exec(text);
  assert.ok(match,
    `[P0-D02] missing ${why}; pattern=${expression}; workflow=${WORKFLOW}`);
  return match.index;
}

test('[P0-D02] Pages runs on main and uploads the built dist directory', () => {
  requireMatch(/^name:\s*pages\s*$/m, 'workflow name must be pages');
  requireMatch(/^on:\s*$/m, 'workflow must define trigger on:');
  requireMatch(/^\s+push:\s*$/m, 'workflow must deploy after push');
  requireMatch(/^\s+branches:\s*\[main\]\s*$/m, 'push branch must be main');
  requireMatch(/actions\/checkout@v4/, 'workflow must check out the revision');
  requireMatch(/actions\/upload-pages-artifact@v3/, 'workflow must upload Pages artifact');
  requireMatch(/actions\/deploy-pages@v4/, 'workflow must deploy Pages artifact');
  requireMatch(/^\s+path:\s*dist\/?\s*$/m, 'Pages artifact must be dist');
});

test('[P0-D02] version copy runs after the front page build and before Pages upload', () => {
  const build = position(/^\s*-\s*run:\s*node\s+tools\/build-picker\.mjs\s+--out\s+dist\s*$/m,
    'front page release build step');
  const upload = position(/^\s*-\s*uses:\s*actions\/upload-pages-artifact@v3\s*$/m,
    'Pages upload step');
  const segment = text.slice(build, upload);
  const src = /\bversions\//.exec(segment);
  const target = /\bdist\/versions\//.exec(segment);
  assert.ok(src,
    `[P0-D02] missing versions/ source between build and upload; segment=${segment}`);
  assert.ok(target,
    `[P0-D02] missing dist/versions/ destination between build and upload; segment=${segment}`);
  assert.ok(src.index < target.index,
    `[P0-D02] source appears after destination; srcIndex=${src.index}, destIndex=${target.index}`);
  assert.ok(build < upload,
    `[P0-D02] buildIndex=${build}; uploadIndex=${upload}`);
  assert.match(segment, /(?:\bcp\b|\brsync\b|\bcopy\b|\bCopy-Item\b)/,
    `[P0-D02] no explicit copy operation from versions/ to dist/versions/; segment=${segment}`);
  assert.match(segment, /(?:\bif\b|\btest\b|\bexists\b|\bTest-Path\b)[^\n]*\bversions\/?/,
    `[P0-D02] optional versions/ folder is not checked before copying; segment=${segment}`);
});

test('[P0-D02] publishing preserves the front page, all legacy pins/paths, and deployment order', () => {
  const endless = position(/node\s+workbench\/field-build\.mjs\s*$/m, 'endless game build');
  const front = position(/node\s+tools\/build-picker\.mjs\s+--out\s+dist\b/, 'front page build');
  const latest = position(/node\s+latest-src\/tools\/build\.mjs\s+--out\s+dist\/legacy\/latest\b/, 'legacy latest build');
  const preCol = position(/node\s+legacy-src\/tools\/build\.mjs\s+--out\s+dist\/legacy\/pre-column\b/, 'legacy pre-column build');
  const noCol = position(/node\s+nocol-src\/tools\/build\.mjs\s+--out\s+dist\/legacy\/no-colonnade\b/, 'legacy no-colonnade build');
  const upload = position(/actions\/upload-pages-artifact@v3/, 'Pages upload');
  const deploy = position(/actions\/deploy-pages@v4/, 'Pages deployment');
  assert.ok(endless < front && front < latest && latest < preCol && preCol < noCol && noCol < upload && upload < deploy,
    `[P0-D02] step order invalid: endless=${endless}, front=${front}, latest=${latest}, preCol=${preCol}, noCol=${noCol}, upload=${upload}, deploy=${deploy}`);
  requireMatch(/ref:\s*2495187e80331e448d8cd2e026414e4ea8f7ac15/,
    'legacy latest source revision pin missing or changed');
  requireMatch(/ref:\s*b2683e67f5d04c7aee4cadab6b395c0e58bb3692/,
    'legacy pre-column source revision pin changed');
  requireMatch(/ref:\s*a7ad18b8bccbd709afcd2628503cb86ef1dd918e/,
    'legacy no-colonnade source revision pin changed');
  requireMatch(/git\s+-C\s+nocol-src\s+apply[^\n]*tools\/legacy\/no-colonnade\.patch/,
    'no-colonnade patch application missing');
  assert.doesNotMatch(text, /nocol-src\/tools\/build\.mjs\s+--out\s+dist\s*$/m,
    '[P0-D02] no-colonnade must not overwrite root dist/index.html');
  assert.doesNotMatch(text, /tools\/build-delivery\.mjs\s+--out\s+dist\s*$/m,
    '[P0-D02] the delivery game alone must not overwrite the front page');
  assert.doesNotMatch(text, /^\s*-\s*run:\s*node\s+tools\/build\.mjs\s*(?:--out\s+dist)?\s*$/m,
    '[P0-D02] legacy tools/build.mjs must not overwrite root dist/index.html');
  assert.doesNotMatch(text, /\brm\s+(?:-rf|-fr)\s+(?:versions|dist)(?:\s|\/|$)/m,
    '[P0-D02] workflow deletes versions/ or dist/ during deployment');
});
