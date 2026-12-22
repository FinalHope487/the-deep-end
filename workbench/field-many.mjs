// Makes many areas of the world at a time on several threads (Node only), for the checks: many(seed, [[i, j], ...]) -> [Field]
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Field } from '../js/field.js';
import { areaPlan } from '../js/field-areas.js';

export async function many(seed, list, threads = Math.min(6, Math.max(1, availableParallelism() - 2))) {
  const out = new Array(list.length), left = list.map((a, n) => [n, a]);
  await Promise.all(Array.from({ length: Math.min(threads, list.length) }, () => new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: seed }), more = () => { const job = left.shift(); if (job) w.postMessage(job); else { w.terminate(); resolve(); } };
    w.on('message', ([n, data]) => { out[n] = Field.from(data); more(); }); w.on('error', reject); more();
  })));
  return out;
}
if (!isMainThread) parentPort.on('message', ([n, [i, j]]) => { const F = new Field(workerData, areaPlan(i, j)); parentPort.postMessage([n, { ...F.pack(), keep: F.keep }]); });
