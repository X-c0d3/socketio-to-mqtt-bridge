import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Settings } from '../types/Settings';
import { hashPassword, isPassword } from '../util/PasswordHash';
import { changeConnections, connectionsFromEnv, missingConnections, readConnections, viewConnections, withDefaults } from './Connections';
import { SettingsStore } from './SettingsStore';

const DEFAULTS: Settings = {
  chargeMode: 'solar', bypassAmps: null,
  minAmpsWeekday: 5, minAmpsWeekend: 10, minimizeGrid: false, maxAmps: 16, maxAmpsMobile: 13,
  chargeHourStart: 9, chargeHourEnd: 16, importThreshold: 130, zeroThreshold: 65, batteryChargeThreshold: 1000,
  adjustDelay: 40000, gridAvgSamples: 10, maxDailyCommands: 330, publishInterval: 3000, lowBatteryAlert: 25,
    utility: 'pea', tariffMode: 'tou' as const, tierLimit1: 200, tierLimit2: 400, tierRate1: 3, tierRate2: 4.1584, tierRate3: 4.3583, touPeakRate: 5.7982, touOffPeakRate: 2.6369, ftRate: 0.1623, serviceCharge: 24.62, vatPercent: 7, billingDay: 28, offPeakDays: '01-01',
};
const newFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'connections-')), 'settings.json');

test('values are checked and tidied; empty text removes one', () => {
  const saved = changeConnections({}, { socketUrl: ' http://10.0.0.1:4000/ ', mqttPassword: ' a b ' });
  assert.deepEqual(saved, { socketUrl: 'http://10.0.0.1:4000', mqttPassword: ' a b ' });
  assert.deepEqual(changeConnections(saved, { mqttPassword: '' }), { socketUrl: 'http://10.0.0.1:4000' });
  for (const wrong of [
    { socketUrl: '10.0.0.1' }, { mqttBroker: 'http://10.0.0.1' }, { mqttBroker: 'mqtt://user:pass@10.0.0.1' }, { mqttTopicBase: 'home/#' },
    { teslaOauthBase: 'https://tesla.com.example.org' }, { teslaApiBase: 'http://fleet-api.prd.na.vn.cloud.tesla.com' },
    { osrmTimeoutMs: '1' }, { teslaTokenRenewal: 'maybe' }, { webPasswordHash: 'x' }, { unknown: 'x' }, { socketEvent: 5 }, [], null,
  ]) assert.throws(() => changeConnections({}, wrong), JSON.stringify(wrong));
});

test('the view names saved secrets but never holds them', () => {
  const view = viewConnections({ mqttUsername: 'ha', mqttPassword: 'secret-1', telegramApiKey: 'secret-2', webPasswordHash: 'secret-3' });
  assert.deepEqual(view.secretsSet, ['mqttPassword', 'telegramApiKey']);
  assert.equal(view.values.mqttUsername, 'ha');
  assert.ok(!JSON.stringify(view).includes('secret-'));
});

test('the environment of an older installation is taken over', () => {
  const found = connectionsFromEnv({ SOCKET_IO_URL: '10.0.0.1:4000', SOCKET_IO_EVENT: 'ESP', MQTT_BROKER: 'mqtt://ha:p%40ss@10.0.0.2:1883', MQTT_TOPIC_BASE: 'home/esp32', TESLA_VIN: '', OSRM_TIMEOUT_MS: 'wrong' });
  assert.deepEqual(found, { socketUrl: 'http://10.0.0.1:4000', socketEvent: 'ESP', mqttBroker: 'mqtt://10.0.0.2:1883', mqttUsername: 'ha', mqttPassword: 'p@ss', mqttTopicBase: 'home/esp32' });
  assert.deepEqual(missingConnections(found), []);
  assert.deepEqual(missingConnections({}), ['socketUrl', 'socketEvent', 'mqttBroker', 'mqttTopicBase']);
  assert.equal(withDefaults(found).osrmTimeoutMs, '2000');
});

test('a wrong value in the file leaves the others working', () => {
  assert.deepEqual(readConnections({ socketUrl: 'nonsense', socketEvent: 'ESP', webPasswordHash: 'h' }), { socketEvent: 'ESP', webPasswordHash: 'h' });
});

test('connections share settings.json but stay out of the settings', () => {
  const file = newFile();
  const store = new SettingsStore(file, DEFAULTS);
  assert.equal(store.getConnections(), null);
  store.saveConnections({ mqttPassword: 'secret-1' });
  store.update({ maxAmps: 20 });
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.ok(!JSON.stringify(store.get()).includes('secret-1'));

  const reopened = new SettingsStore(file, DEFAULTS);
  assert.deepEqual(reopened.getConnections(), { mqttPassword: 'secret-1' });
  assert.equal(reopened.get().maxAmps, 20);

  // A wrong setting does not cut the connections.
  fs.writeFileSync(file, JSON.stringify({ maxAmps: 900, connections: { socketEvent: 'ESP' } }));
  const broken = new SettingsStore(file, DEFAULTS);
  assert.deepEqual(broken.getConnections(), { socketEvent: 'ESP' });
  assert.throws(() => broken.saveConnections({}));
});

test('connections that cannot be saved still count', () => {
  const file = newFile();
  fs.writeFileSync(file, '{ broken');
  const store = new SettingsStore(file, DEFAULTS);
  assert.throws(() => store.saveConnections({ socketEvent: 'ESP' }));
  store.keepConnections({ webPasswordHash: 'h' });
  assert.deepEqual(store.getConnections(), { webPasswordHash: 'h' });
});

test('a password is stored as a salted hash', () => {
  const hash = hashPassword('correct-horse');
  assert.ok(isPassword('correct-horse', hash) && !isPassword('wrong-horse', hash) && !isPassword('', '') && !isPassword('x', 'x'));
  assert.notEqual(hash, hashPassword('correct-horse'));
});
