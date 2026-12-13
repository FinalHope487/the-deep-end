import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  list: { type: 'boolean' },
  group: { type: 'string', multiple: true },
  case: { type: 'string', multiple: true },
} });
const groups = new Set(values.group);
const ids = new Set(values.case);
const dir = new URL('./checks/', import.meta.url);
const cases = new Map();
const validId = id => typeof id === 'string' && /^[a-z][a-z0-9-]*$/.test(id);
for (const file of readdirSync(dir).sort()) {
  if (!file.endsWith('.cases.mjs')) continue;
  const group = file.slice(0, -'.cases.mjs'.length);
  if (!validId(group)) throw new Error(`${file}: invalid group name`);
  const { default: entries } = await import(new URL(file, dir));
  for (const [id, run] of entries) {
    if (!validId(id) || cases.has(id) || typeof run !== 'function') {
      throw new Error(`${file}: invalid or duplicate case ${id}`);
    }
    cases.set(id, { group, run });
  }
}

const all = !groups.size && !ids.size;
const selected = [...cases].filter(([id, { group }]) => all || groups.has(group) || ids.has(id));
const knownGroups = new Set([...cases.values()].map(c => c.group));
for (const group of groups) if (!knownGroups.has(group)) throw new Error(`Unknown group "${group}". Use --list.`);
for (const id of ids) if (!cases.has(id)) throw new Error(`Unknown case "${id}". Use --list.`);
if (!selected.length) throw new Error('No cases selected');

// Check each selected file once, before any expensive case runs.
if (!values.list) {
  const files = new Set(selected.map(([, { group }]) =>
    fileURLToPath(new URL(group + '.cases.mjs', dir))));
  try {
    const { ESLint } = await import('eslint');
    const lint = new ESLint({ cwd: fileURLToPath(new URL('../', import.meta.url)) });
    const results = await lint.lintFiles([...files]);
    for (const { filePath, messages } of results) {
      for (const m of messages) {
        console.error(`${filePath}:${m.line ?? 0}:${m.column ?? 0} ${m.ruleId ?? 'lint'} ${m.message}`);
      }
    }
  } catch (error) {
    console.error('feel-check: ESLint 檢查未完成，繼續執行選定案例。', error);
  }
}

let total = 0, fails = 0;
function report(preset, name, ok, detail) {
  total++;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${preset.padEnd(6)} ${name}${detail ? '  (' + detail + ')' : ''}`);
}

for (const [id, { group, run }] of selected) {
  if (values.list) {
    console.log(group, id);
    continue;
  }
  console.log(`CASE ${group} ${id}`);
  const before = total;
  await run(report);
  if (total === before) throw new Error(`${id}: no checks reported`);
}
if (!values.list) {
  console.log(`\n${total - fails}/${total} PASS${fails ? `, ${fails} FAIL` : ''}`);
  if (fails) process.exitCode = 1;
}
