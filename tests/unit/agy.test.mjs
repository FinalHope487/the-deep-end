import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'agy-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'work/agy/sample');
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(root, 'tools'));
  copyFileSync(new URL('../../tools/agy.mjs', import.meta.url), join(root, 'tools/agy.mjs'));
  const put = (name, content) => writeFileSync(join(dir, name), content);
  put('plan.md', 'hello');
  put('feedback-1.md', 'again');
  // Replace only the external process in the isolated CLI. Never use a live account.
  const stub = `import cp from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    cp.spawnSync = (cmd, args) => {
      const resume = args.at(-1) === 'again';
      if (cmd !== 'agy' || (resume && args[args.indexOf('--conversation')+1] !== 'abc')) throw Error('bad invocation');
      const stdout = args.at(-1) === 'bad' ? 'broken' : JSON.stringify({
        status:'SUCCESS', response:'OK', conversation_id:'abc', usage:{input_tokens:8,output_tokens:2,thinking_tokens:1,total_tokens:10}
      });
      return {stdout, status:0};
    };
    syncBuiltinESMExports();`;
  function run(action, id = 'sample') {
    return spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(stub),
      'tools/agy.mjs', action, id], { cwd: root, encoding: 'utf8' });
  }
  return { put, run, unlock: () => rmSync(join(dir, '../active.json')) };
}

test('run, resume the recorded conversation and account for thinking only once', t => {
  const { run } = fixture(t);
  assert.equal(JSON.parse(run('status').stdout).state, 'pending');
  assert.equal(run('resume').status, 1);
  assert.equal(run('run').status, 0);
  assert.equal(run('run').status, 1);
  assert.equal(run('resume').status, 0);
  const usage = JSON.parse(run('usage').stdout);
  assert.equal(usage.calls, 2);
  assert.equal(usage.total_tokens, 20);
  assert.equal(usage.cache_read_tokens, null);
});

test('reject traversal, fail closed on a lock and preserve unmetered failure', t => {
  const { run, put, unlock } = fixture(t);
  assert.match(run('run', '../sample').stderr, /task-id/);
  put('../active.json', '{}');
  assert.match(run('run').stderr, /EEXIST/);
  put('plan.md', 'bad');
  unlock();

  assert.equal(run('run').status, 1);
  assert.match(JSON.parse(run('status').stdout).error, /Invalid agy JSON/);
  assert.equal(JSON.parse(run('usage').stdout).total_tokens, null);
});

test('budget stops a follow-up before another invocation', t => {
  const { run, put } = fixture(t);
  put('budget.json', '{"total_tokens":10}');
  assert.equal(run('run').status, 0);
  assert.match(run('resume').stderr, /budget reached/);
  assert.equal(JSON.parse(run('usage').stdout).calls, 1);
});
