import assert from 'node:assert/strict';
import test from 'node:test';
import { classify, validateScenario, verdict } from '../src/compare.mjs';

test('only a failing baseline followed by a passing build verifies a fix', () => {
  assert.equal(classify('fail', 'pass'), 'fixed');
  assert.equal(classify('fail', 'fail'), 'unresolved');
  assert.equal(classify('pass', 'fail'), 'regressed');
  assert.equal(classify('pass', 'pass'), 'not-reproduced');
});

test('a run error on either build makes the comparison inconclusive', () => {
  for (const status of ['pass', 'fail', 'error']) {
    assert.equal(classify('error', status), 'inconclusive');
    assert.equal(classify(status, 'error'), 'inconclusive');
  }
});

test('the optional known bug constrains only the baseline', () => {
  const scenario = { expected: 2, broken: 0 };
  assert.equal(verdict(0, scenario, 'before'), 'fail');
  assert.equal(verdict(2, scenario, 'before'), 'pass');
  assert.throws(() => verdict(1, scenario, 'before'), /baseline/i);
  assert.equal(verdict(1, scenario, 'after'), 'fail');
  assert.equal(verdict(1, { expected: 2 }, 'before'), 'fail');
});

test('scenario values must be distinct and have the same supported type', () => {
  const scenario = { name: 'Visible', expected: true, run() {} };
  validateScenario(scenario);
  validateScenario({ ...scenario, broken: false });
  for (const invalid of [
    { name: ' ' }, { run: null }, { expected: Infinity },
    { broken: null }, { broken: true }, { broken: 'false' },
  ]) {
    assert.throws(() => validateScenario({ ...scenario, ...invalid }));
  }
});

test('invalid observations cannot count as a reproduced bug', () => {
  for (const value of [undefined, null, {}, NaN, Infinity, false, '2']) {
    assert.throws(() => verdict(value, { expected: 2 }, 'before'));
  }
});
