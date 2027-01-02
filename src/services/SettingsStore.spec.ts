import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Settings } from '../types/Settings';
import { describeError } from '../util/SafeError';
import { SettingsStore } from './SettingsStore';

const DEFAULTS: Settings = {
  chargeMode: 'solar', bypassAmps: null,
  minAmpsWeekday: 5, minAmpsWeekend: 10, minimizeGrid: false, maxAmps: 16, maxAmpsMobile: 13,
  chargeHourStart: 9, chargeHourEnd: 16, importThreshold: 130, zeroThreshold: 65, batteryChargeThreshold: 1000,
  adjustDelay: 40000, gridAvgSamples: 10, maxDailyCommands: 330, publishInterval: 3000, lowBatteryAlert: 25,
    utility: 'pea', tariffMode: 'tou' as const, tierLimit1: 200, tierLimit2: 400, tierRate1: 3, tierRate2: 4.1584, tierRate3: 4.3583, touPeakRate: 5.7982, touOffPeakRate: 2.6369, ftRate: 0.1623, serviceCharge: 24.62, vatPercent: 7, billingDay: 28, offPeakDays: '01-01',
};
const tempFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'settings-')), 'settings.json');

test('uses defaults without a file, and picks up edits', () => {
  const file = tempFile();
  const store = new SettingsStore(file, DEFAULTS);
  assert.deepEqual(store.get(), DEFAULTS);
  fs.writeFileSync(file, '{"chargeMode":"bypass"}');
  assert.deepEqual(store.get(), { ...DEFAULTS, chargeMode: 'bypass' });
});

test('keeps the last good settings when an edit is invalid', () => {
  const file = tempFile();
  fs.writeFileSync(file, '{"maxAmps":20}');
  const store = new SettingsStore(file, DEFAULTS);
  assert.equal(store.get().maxAmps, 20);
  for (const bad of ['{"maxAmps":', '{"maxAmps":99}', '{"maxAmp":20}', '{"maxAmps":8}', '[]']) {
    fs.writeFileSync(file, bad);
    assert.equal(store.get().maxAmps, 20, bad);
    assert.throws(() => store.update({ chargeMode: 'solar' }));
  }
});

test('an invalid file at startup turns charging commands off', () => {
  const file = tempFile();
  fs.writeFileSync(file, 'oops');
  assert.equal(new SettingsStore(file, DEFAULTS).get().chargeMode, 'bypass');
});

test('update persists only overrides', () => {
  const file = tempFile();
  new SettingsStore(file, DEFAULTS).update({ chargeMode: 'bypass' });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { chargeMode: 'bypass' });
});

test('error summaries omit request secrets', () => {
  const error = { message: 'failed https://api.telegram.org/bot123:abc-DEF/send', config: { headers: { Authorization: 'Bearer secret' } } };
  assert.equal(describeError(error), 'failed https://api.telegram.org/bot[REDACTED]/send');
});
