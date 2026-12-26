import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMaxSky } from './MaxSky';

test('MaxSky values become plain numbers and texts', () => {
  const message = '{"pv1_power":{"value":"1.314","unit":"kW"},"battery_current":{"value":"-26.3","unit":""},"working_mode":{"value":"Hybrid Mode","unit":""},"empty":{"value":"","unit":"V"},"odd":null}';
  assert.deepEqual(parseMaxSky(message), { pv1_power: 1.314, battery_current: -26.3, working_mode: 'Hybrid Mode', empty: '' });
});

test('unusable MaxSky messages are ignored', () => {
  for (const message of ['', 'offline', 'null', '[]', '5', '{}', '{"a":1}']) assert.equal(parseMaxSky(message), null, message);
});
