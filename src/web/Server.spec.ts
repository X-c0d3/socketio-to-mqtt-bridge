import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { History } from '../services/History';
import { validatePlaces } from '../services/PlacesStore';
import { SettingsStore } from '../services/SettingsStore';
import { FtRate } from '../types/FtRate';
import { LogBuffer, redactSecrets } from '../util/LogBuffer';
import { hashPassword } from '../util/PasswordHash';
import { Auth } from './Auth';
import { createWebServer } from './Server';

const PASSWORD = 'correct-horse';
const HASH = hashPassword(PASSWORD);

const setup = async (password: string | undefined = PASSWORD) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<h1>ui</h1>');
  const settings = new SettingsStore(path.join(dir, 'data', 'settings.json'), {
    chargeMode: 'solar', bypassAmps: null,
    minAmpsWeekday: 5, minAmpsWeekend: 10, minimizeGrid: false, maxAmps: 16, maxAmpsMobile: 13,
    chargeHourStart: 9, chargeHourEnd: 16, importThreshold: 130, zeroThreshold: 65, batteryChargeThreshold: 1000,
    adjustDelay: 40000, gridAvgSamples: 10, maxDailyCommands: 330, publishInterval: 3000, lowBatteryAlert: 25,
    utility: 'pea', tariffMode: 'tou' as const, tierLimit1: 200, tierLimit2: 400, tierRate1: 3, tierRate2: 4.1584, tierRate3: 4.3583, touPeakRate: 5.7982, touOffPeakRate: 2.6369, ftRate: 0.1623, serviceCharge: 24.62, vatPercent: 7, billingDay: 28, offPeakDays: '01-01',
  });
  if (password) settings.saveConnections({ webPasswordHash: hashPassword(password) });
  const logs = new LogBuffer();
  const state = { chargeRequests: 0, commands: [] as string[], commandError: null as string | null, utility: '', ftRate: null as FtRate | null, changes: [] as unknown[], changedConnections: [] as string[] };
  const app = await createWebServer({
    staticDir: dir, settings, logs, statusEvents: new EventEmitter(),
    getStatus: () => ({ settings: settings.get() }),
    getHistory: () => [],
    getEnergy: () => ({ since: null, days: [] }),
    getFtRate: async (utility) => { state.utility = utility; return state.ftRate; },
    getHolidays: async () => (state.ftRate ? { year: 2027, days: ['2027-01-01'] } : null),
    onSettingsChanged: (before, after, ftFrom) => { state.changes.push([before.ftRate, after.ftRate, ftFrom]); },
    onPlacesChanged: validatePlaces,
    onConnectionsChanged: (changed) => { state.changedConnections.push(...changed); },
    testConnection: async (test, values) => ({ ok: true, message: `${test} ${values.mqttPassword}` }),
    onChargeRequest: () => { state.chargeRequests++; },
    onCarCommand: async (command) => { state.commands.push(command); return state.commandError; },
  });
  const login = async () => {
    const response = await app.inject({ method: 'POST', url: '/api/login', payload: { password: PASSWORD } });
    return `${response.cookies[0].name}=${response.cookies[0].value}`;
  };
  return { app, settings, logs, state, login };
};

test('the Ft rate is passed on, or an error when it cannot be read', async () => {
  const { app, state, login } = await setup();
  const headers = { cookie: await login() };
  assert.equal((await app.inject({ url: '/api/ft-rate', headers })).statusCode, 502);
  state.ftRate = { rate: 0.1623, from: '2027-01', to: '2027-04' };
  assert.deepEqual((await app.inject({ url: '/api/ft-rate', headers })).json(), state.ftRate);
  assert.equal(state.utility, 'pea');
  await app.inject({ url: '/api/ft-rate?utility=mea', headers });
  assert.equal(state.utility, 'mea');
  await app.inject({ url: '/api/ft-rate?utility=other', headers });
  assert.equal(state.utility, 'pea');
  assert.equal((await app.inject({ url: '/api/holidays', headers })).json().year, 2027);
  await app.close();
});

test('places need a login, and invalid ones are refused', async () => {
  const { app, login } = await setup();
  const places = { list: [{ name: 'Home', lat: 13.7563, lng: 100.5018 }], active: 0, solar: 0 };
  const put = async (payload: object, headers: Record<string, string>) => (await app.inject({ method: 'PUT', url: '/api/places', headers, payload })).statusCode;
  assert.equal(await put(places, {}), 401);
  const cookie = await login();
  assert.equal(await put(places, { cookie }), 200);
  assert.equal(await put({ ...places, active: 3 }, { cookie }), 400);
  assert.equal(await put(places, { cookie, origin: 'http://elsewhere.example' }), 403);
  await app.close();
});

test('the first month of a new Ft is passed on but not saved as a setting', async () => {
  const { app, settings, state, login } = await setup();
  const patch = async (payload: object) => (await app.inject({ method: 'PATCH', url: '/api/settings', headers: { cookie: await login() }, payload })).statusCode;
  assert.equal(await patch({ ftRate: 0.3, ftFrom: '2027-05' }), 200);
  assert.equal(await patch({ ftRate: 0.4, ftFrom: '2027-13' }), 400);
  assert.equal(await patch({ ftRate: 'x' }), 400);
  assert.deepEqual(state.changes, [[0.1623, 0.3, '2027-05']]);
  assert.equal('ftFrom' in settings.get(), false);
  await app.close();
});

test('API needs a login; the page itself does not', async () => {
  const { app, settings } = await setup();
  assert.equal((await app.inject('/')).statusCode, 200);
  for (const url of ['/api/status', '/api/history', '/api/energy', '/api/ft-rate', '/api/holidays', '/api/events', '/%61pi/status']) assert.equal((await app.inject(url)).statusCode, 401, url);
  const patch = await app.inject({ method: 'PATCH', url: '/api/settings', payload: { chargeMode: 'bypass' } });
  assert.equal(patch.statusCode, 401);
  assert.equal(settings.get().chargeMode, 'solar');
  await app.close();
});

test('without a password the UI is open, but only through local addresses', async () => {
  const { app, settings } = await setup('');
  const patch = (host: string, origin: string) => app.inject({ method: 'PATCH', url: '/api/settings', payload: { chargeMode: 'bypass' }, headers: { host, origin } });
  assert.equal((await patch('evil.example', 'http://evil.example')).statusCode, 403);
  assert.equal((await patch('192.168.1.5:3080', 'http://evil.example')).statusCode, 403);
  assert.equal(settings.get().chargeMode, 'solar');
  for (const host of ['192.168.1.5:3080', 'localhost:3080', 'raspberrypi.local:3080', '[::1]:3080']) {
    const response = await app.inject({ url: '/api/status', headers: { host } });
    assert.equal(response.statusCode, 200, host);
    assert.equal(response.json().loginRequired, false);
  }
  assert.equal((await patch('192.168.1.5:3080', 'http://192.168.1.5:3080')).statusCode, 200);
  assert.equal(settings.get().chargeMode, 'bypass');
  await app.close();
});

test('car commands need a login, the same origin, and a known name', async () => {
  const { app, state, login } = await setup();
  const send = (payload: any, headers = {}) => app.inject({ method: 'POST', url: '/api/car-command', payload, headers });
  assert.equal((await send({ command: 'wake_up' })).statusCode, 401);
  const cookie = await login();
  assert.equal((await send({ command: 'wake_up' }, { cookie, origin: 'http://evil.example' })).statusCode, 403);
  assert.equal((await send({ command: 'actuate_trunk' }, { cookie })).statusCode, 400);
  assert.equal((await send({}, { cookie })).statusCode, 400);
  assert.deepEqual(state.commands, []);
  assert.equal((await send({ command: 'wake_up' }, { cookie })).statusCode, 200);
  state.commandError = 'The car refused: complete';
  const refused = await send({ command: 'charge_start' }, { cookie });
  assert.equal(refused.statusCode, 409);
  assert.equal(refused.json().error, 'The car refused: complete');
  assert.deepEqual(state.commands, ['wake_up', 'charge_start']);
  await app.close();
});

test('settings are validated and charge requests re-arm the controller', async () => {
  const { app, settings, state, login } = await setup();
  const cookie = await login();
  const patch = (payload: any, headers = {}) => app.inject({ method: 'PATCH', url: '/api/settings', payload, headers: { cookie, ...headers } });
  assert.equal((await patch({ chargeMode: 'bypass', bypassAmps: 20 })).statusCode, 200);
  assert.equal(settings.get().bypassAmps, 20);
  assert.equal((await patch({ maxAmps: 15 })).statusCode, 200);
  assert.equal(state.chargeRequests, 1);
  assert.equal((await patch({ bypassAmps: 99 })).statusCode, 400);
  assert.equal((await patch([])).statusCode, 400);
  assert.equal((await patch({ chargeMode: 'solar' }, { origin: 'http://evil.example' })).statusCode, 403);
  assert.equal((await patch('{"chargeMode":"solar"}', { 'content-type': 'text/plain' })).statusCode, 415);
  assert.equal(settings.get().chargeMode, 'bypass');
  await app.close();
});

test('login locks after repeated failures and sessions end on logout', async () => {
  let now = 0;
  const auth = new Auth(() => HASH, () => now);
  for (let i = 0; i < 5; i++) assert.deepEqual(auth.login('nope', 'a'), { error: 'wrong' });
  assert.deepEqual(auth.login(PASSWORD, 'a'), { error: 'locked' });
  assert.ok('token' in auth.login(PASSWORD, 'b'));
  now = 60000;
  assert.ok('token' in auth.login(PASSWORD, 'a'));

  const { app, login } = await setup();
  const cookie = await login();
  assert.equal((await app.inject({ url: '/api/status', headers: { cookie } })).statusCode, 200);
  await app.inject({ method: 'POST', url: '/api/logout', headers: { cookie } });
  assert.equal((await app.inject({ url: '/api/status', headers: { cookie } })).statusCode, 401);
  await app.close();
});

test('event stream sends status, past logs, and new logs', async () => {
  const { app, logs, login } = await setup();
  const cookie = await login();
  logs.add('info', ['before']);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const response = await fetch(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/events`, { headers: { cookie } });
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const readUntil = async (part: string) => {
    while (!text.includes(part)) {
      const { value, done } = await reader.read();
      assert.ok(!done, `stream ended before "${part}"`);
      text += decoder.decode(value);
    }
  };
  await readUntil('event: status');
  await readUntil('before');
  logs.add('error', ['after %s', 'connect']);
  await readUntil('after connect');
  await app.close();
  for (let i = 0; i < 50 && logs.listenerCount('entry') > 0; i++) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(logs.listenerCount('entry'), 0);
});

test('logs can be cleared, but only after login', async () => {
  const { app, logs, login } = await setup();
  logs.add('info', ['old']);
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/logs' })).statusCode, 401);
  assert.equal(logs.since(0).length, 1);
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/logs', headers: { cookie: await login() } })).statusCode, 200);
  assert.equal(logs.since(0).length, 0);
  logs.add('info', ['new']);
  assert.deepEqual(logs.since(1).map((entry) => entry.text), ['new']);
  await app.close();
});

test('history keeps one point per minute for 24 hours', () => {
  const history = new History();
  for (let i = 0; i < 3000; i++) history.add({ at: i * 30000, pvKw: i, panelKw: null, gridKw: 0, carKw: 0, batterySoc: null, batteryKw: null });
  assert.equal(history.all().length, 1440);
  assert.equal(history.all()[1439].at, 2998 * 30000);
});

test('log buffer is bounded and redacts secrets', () => {
  const logs = new LogBuffer();
  for (let i = 0; i < 1005; i++) logs.add('info', [i]);
  assert.equal(logs.since(0).length, 1000);
  logs.add('info', ['\x1b[2mdim\x1b[0m']);
  assert.equal(logs.since(0)[999].text, 'dim');
  assert.equal(redactSecrets('Bearer abc.def bot12:xy-z eyJab.cd.ef'), 'Bearer [REDACTED] bot[REDACTED] [REDACTED]');
});

test('connections work without a password, and secrets never come back or reach the logs', async () => {
  const { app, settings, state } = await setup('');
  const headers = { host: 'localhost' };
  assert.equal((await app.inject({ url: '/api/connections', headers })).statusCode, 200);
  assert.equal((await app.inject({ url: '/api/connections', headers: { host: 'example.org' } })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: '/api/password', headers, payload: { password: 'short' } })).statusCode, 400);

  const first = await app.inject({ method: 'POST', url: '/api/password', headers, payload: { password: PASSWORD } });
  assert.equal(first.statusCode, 200);
  const cookies = { [first.cookies[0].name]: first.cookies[0].value };
  assert.equal((await app.inject({ url: '/api/connections', headers })).statusCode, 401);

  const lines: string[] = [];
  const original = console.log;
  console.log = (...args: unknown[]) => { lines.push(args.join(' ')); };
  const saved = await app.inject({ method: 'PATCH', url: '/api/connections', headers, cookies, payload: { mqttUsername: 'ha', mqttPassword: 'hidden-value' } });
  console.log = original;
  assert.equal(saved.statusCode, 200);
  assert.deepEqual(saved.json().secretsSet, ['mqttPassword']);
  assert.ok(![saved.body, ...lines].join().includes('hidden-value'));
  assert.deepEqual(state.changedConnections, ['mqttUsername', 'mqttPassword']);
  assert.ok(settings.getConnections()?.webPasswordHash);

  // A test uses the saved secret together with the unsaved changes.
  const tried = await app.inject({ method: 'POST', url: '/api/connections/test', headers, cookies, payload: { test: 'mqtt', values: { mqttUsername: 'other' } } });
  assert.equal(tried.json().message, 'mqtt hidden-value');
  assert.equal(settings.getConnections()?.mqttUsername, 'ha');

  const change = (current: string) => app.inject({ method: 'POST', url: '/api/password', headers, cookies, payload: { password: 'another-horse', current } });
  assert.equal((await change('wrong')).statusCode, 403);
  assert.equal((await change(PASSWORD)).statusCode, 200);
  assert.equal((await app.inject({ url: '/api/connections', headers, cookies })).statusCode, 401, 'old sessions end');

  const again = (await app.inject({ method: 'POST', url: '/api/login', headers, payload: { password: 'another-horse' } })).cookies[0];
  const remove = (current: string) => app.inject({ method: 'POST', url: '/api/password', headers, cookies: { [again.name]: again.value }, payload: { password: '', current } });
  assert.equal((await remove('wrong')).statusCode, 403);
  assert.equal((await remove('another-horse')).statusCode, 200);
  assert.equal((await app.inject({ url: '/api/connections', headers })).statusCode, 200, 'no login any more');
  assert.equal(settings.getConnections()?.mqttPassword, 'hidden-value');
});
