import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHmsInput } from '../js/time-math.js';

test('hours accept 0 through 167, including leading zeroes, and reject 168 or more', () => {
  for (let h = 0; h <= 167; h++) {
    assert.equal(parseHmsInput(String(h), '59', '59'), h * 3600 + 3599);
  }
  assert.equal(parseHmsInput('03', '0', '0'), 10800);
  for (const hours of ['168', '999', '0168']) {
    assert.equal(parseHmsInput(hours, '0', '0'), null);
  }
});

test('time fields accept zero through 59 with or without a leading zero', () => {
  for (let n = 0; n <= 59; n++) {
    for (const text of [String(n), String(n).padStart(2, '0')]) {
      assert.equal(parseHmsInput('27', text, text), 97200 + n * 61);
    }
  }
  assert.equal(parseHmsInput('', '', ''), 0);
});

test('invalid minutes or seconds are rejected instead of truncated or carried into other fields', () => {
  for (const invalid of ['60', '99', '-1', '1.5', '3x', '1e1', '003']) {
    assert.equal(parseHmsInput('1', invalid, '0'), null, `minutes: ${invalid}`);
    assert.equal(parseHmsInput('1', '0', invalid), null, `seconds: ${invalid}`);
  }
  for (const invalid of ['-1', '1.5', '1e1', 'abc']) {
    assert.equal(parseHmsInput(invalid, '0', '0'), null);
  }
});
