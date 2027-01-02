import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCarOpenings } from './CarOpenings';

const BASE = 'teslamate/cars/1';

test('reads doors, windows, and trunks from the TeslaMate topics', () => {
  const openings = createCarOpenings(() => BASE);
  assert.equal(openings.topics().length, 10);
  assert.ok(openings.topics().includes(`${BASE}/trunk_open`));
  assert.equal(openings.record(`${BASE}/trunk_open`, 'true'), true);
  openings.record(`${BASE}/frunk_open`, 'false');
  openings.record(`${BASE}/driver_rear_door_open`, 'true');
  openings.record(`${BASE}/passenger_front_window_open`, 'true');
  const { doors, windows, trunk, frunk } = openings.get();
  assert.deepEqual([trunk, frunk], [true, false]);
  assert.deepEqual(doors, { driverFront: null, driverRear: true, passengerFront: null, passengerRear: null });
  assert.equal(windows.passengerFront, true);
});

test('other topics are left alone, and an unusable value or a lost broker means unknown', () => {
  const openings = createCarOpenings(() => BASE);
  for (const topic of ['teslamate/cars/2/trunk_open', `${BASE}/locked`, 'home/SOLAR_OF_THINGS/state', 'trunk_open']) {
    assert.equal(openings.record(topic, 'true'), false, topic);
  }
  openings.record(`${BASE}/trunk_open`, 'true');
  openings.record(`${BASE}/trunk_open`, 'nil');
  assert.equal(openings.get().trunk, null);
  openings.record(`${BASE}/trunk_open`, 'false');
  openings.clear();
  assert.equal(openings.get().trunk, null);
});
