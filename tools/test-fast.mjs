import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';

// Reuse npm's CLI on Windows as well, without a shell or a second script list.
function run(script) {
  const start = performance.now();
  console.log(`[${script}] start`);
  const child = spawn(process.execPath, [process.env.npm_execpath, 'run', script], {
    stdio: 'inherit',
  });
  child.on('error', error => {
    console.error(`[${script}]`, error);
    process.exitCode = 1;
  });
  child.on('close', (code, signal) => {
    const elapsed = Math.round(performance.now() - start);
    console.log(`[${script}] exit=${signal ?? code} (${elapsed} ms)`);
    if (code !== 0) process.exitCode = 1;
  });
}

run('test:unit');
run('test:e2e');
