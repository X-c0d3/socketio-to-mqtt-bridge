import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCarIcons } from './CarIcons';

test('reads the icons that TeslaMate shows', () => {
  assert.deepEqual(readCarIcons(['Plugged In', 'Windows open', 'Sentry Mode', 'Locked']), {
    isLocked: true, isPluggedIn: true, doorsOpen: false, windowsOpen: true, sentryMode: true, climateOn: false,
  });
  assert.equal(readCarIcons(['Doors open', 'Unlocked']).doorsOpen, true);
  assert.equal(readCarIcons(['Doors open', 'Unlocked']).isLocked, false);
});

test('a missing icon means nothing while the state of the car is unknown', () => {
  assert.deepEqual(readCarIcons([]), {
    isLocked: false, isPluggedIn: false, doorsOpen: null, windowsOpen: null, sentryMode: null, climateOn: null,
  });
});
