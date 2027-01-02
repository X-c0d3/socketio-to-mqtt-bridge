import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFlag } from './EnvFlag';

test('a flag is on, off, or the default', () => {
  for (const fallback of [true, false]) {
    for (const on of ['true', ' TRUE ', '1', 'on', 'yes']) assert.equal(readFlag(on, fallback), true);
    for (const off of ['false', 'False', '0', 'off', 'no']) assert.equal(readFlag(off, fallback), false);
    for (const other of [undefined, '', 'ture']) assert.equal(readFlag(other, fallback), fallback);
  }
});
