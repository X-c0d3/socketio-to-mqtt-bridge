import assert from 'node:assert/strict';
import { test } from 'node:test';
import { needsMeasuring } from './DistanceCheck';

const CAR = { lat: 13.7563, lon: 100.5018 };
const NOISE = { lat: 13.7564, lon: 100.5018 }; // about 11 m
const MOVED = { lat: 13.7573, lon: 100.5018 }; // about 111 m

test('a moving car is always measured, a parked one only after a change of place', () => {
  assert.equal(needsMeasuring(null, 'A', CAR, true, false), true);
  assert.equal(needsMeasuring(null, 'A', CAR, false, false), false);
  assert.equal(needsMeasuring({ from: 'A', at: CAR }, 'A', MOVED, false, false), false);
  assert.equal(needsMeasuring({ from: 'A', at: CAR }, 'B', CAR, false, false), true);
});

test('with the switch on, a parked car is measured once per position', () => {
  assert.equal(needsMeasuring(null, 'A', CAR, false, true), true);
  assert.equal(needsMeasuring({ from: 'A', at: null }, 'A', CAR, false, true), true);
  assert.equal(needsMeasuring({ from: 'A', at: CAR }, 'A', NOISE, false, true), false);
  assert.equal(needsMeasuring({ from: 'A', at: CAR }, 'A', MOVED, false, true), true);
});

test('nothing is measured without a place or a position', () => {
  for (const moving of [true, false]) {
    assert.equal(needsMeasuring(null, '', CAR, moving, true), false);
    assert.equal(needsMeasuring(null, 'A', null, moving, true), false);
  }
});
