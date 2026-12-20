import test from 'node:test';
import assert from 'node:assert/strict';
import { PARAMS, DIAGNOSTICS } from '../../workbench/js/params.js';
import { zh } from '../../workbench/js/panel-lang.js';

test('every parameter label and group has Chinese', () => {
  const entries = [...Object.values(PARAMS).flat(), ...DIAGNOSTICS];
  const texts = [...entries.flatMap(e => [e.label, e.group])];
  assert.deepEqual([...new Set(texts.filter(t => zh(t) === t))], []);
});

test('lines with values keep their values, and unknown text stays', () => {
  assert.equal(zh('Rebuilt · Short walls off · Pools 60% · Water 65%'), '已重建 · 短牆關 · 水池 60% · 水面 65%');
  assert.equal(zh(' Advanced'), ' 進階');
  assert.equal(zh('light-test-sky'), 'light-test-sky');
});
