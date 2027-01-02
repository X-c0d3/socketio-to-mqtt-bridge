import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { FtRate } from '../types/FtRate';
import { HolidayList } from '../types/HolidayList';
import { Settings } from '../types/Settings';
import { TariffWatch } from './TariffWatch';

const DAY = 24 * 60 * 60 * 1000;
const FT: FtRate = { rate: 0.1623, from: '2027-01', to: '2027-04' };
const HOLIDAYS: HolidayList = { year: 2027, days: ['2027-01-01', '2027-02-21', '2027-05-20'] }; // 21 February is a Sunday

const setup = (date = '2027-01-10T10:00:00+07:00') => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'watch-')), 'data', 'tariff-watch.json');
  const state = {
    now: Date.parse(date), ft: FT as FtRate | null | Error, holidays: HOLIDAYS as HolidayList | null | Error, calls: [] as string[], messages: [] as string[], telegram: true,
    settings: { utility: 'pea', billingDay: 28, tariffMode: 'tou', ftRate: 0.1623, offPeakDays: '01-01, 2027-05-20' } as Settings,
  };
  const give = async <T>(name: string, value: T | Error): Promise<T> => {
    state.calls.push(name);
    if (value instanceof Error) throw value;
    return value;
  };
  const create = () => new TariffWatch(file, {
    now: () => state.now, getSettings: () => state.settings,
    fetchFt: () => give('ft', state.ft), fetchHolidays: () => give('holidays', state.holidays),
    notify: async (message) => { if (state.telegram) state.messages.push(message); return state.telegram; },
  });
  let watch = create();
  // Once an hour, as in the bridge.
  const pass = async (days: number) => {
    for (let hour = 0; hour < days * 24; hour++) {
      await watch.check();
      state.now += DAY / 24;
    }
  };
  return { state, pass, restart: () => { watch = create(); } };
};

test('asks each website once per period, also after a restart, and says nothing when all is right', async () => {
  const { state, pass, restart } = setup();
  await pass(30);
  restart();
  await pass(30);
  assert.deepEqual(state.calls, ['ft', 'holidays']);
  assert.deepEqual(state.messages, []);
});

test('tells once about a new Ft, from the first bill that uses it', async () => {
  const { state, pass, restart } = setup('2027-04-20T00:00:00+07:00');
  await pass(7);
  state.ft = { rate: 0.2, from: '2027-05', to: '2027-08' };
  state.calls = [];
  await pass(0.9);
  assert.deepEqual(state.calls, [], '27 April still belongs to the April bill');
  await pass(3);
  restart();
  await pass(3);
  assert.deepEqual(state.calls, ['ft']);
  assert.equal(state.messages.length, 1);
  assert.match(state.messages[0], /2027-05 to 2027-08 is 0\.2 THB; saved is 0\.1623/);
});

test('tells about missing holidays, but not about those on a weekend', async () => {
  const { state, pass } = setup();
  state.settings = { ...state.settings, offPeakDays: '01-01' };
  await pass(5);
  assert.equal(state.messages.length, 1);
  assert.match(state.messages[0], /of 2027 are missing: 2027-05-20\./);
});

test('a website that fails is reported on the third day, once, and then asked weekly until it works', async () => {
  for (const broken of [null, new Error('ETIMEDOUT')]) {
    const { state, pass } = setup();
    state.ft = broken;
    await pass(2);
    assert.equal(state.messages.length, 0);
    await pass(28);
    assert.equal(state.messages.length, 1);
    assert.match(state.messages[0], /PEA website/);
    assert.ok(state.calls.filter((name) => name === 'ft').length <= 7);
    state.ft = FT;
    await pass(8);
    state.calls = [];
    await pass(20);
    assert.deepEqual(state.calls, []);
    assert.equal(state.messages.length, 1);
  }
});

test('old data counts as not published yet, and a short outage stays silent', async () => {
  const { state, pass } = setup('2028-01-02T10:00:00+07:00');
  state.ft = new Error('down');
  await pass(1);
  state.ft = { rate: 0.1623, from: '2028-01', to: '2028-04' };
  await pass(4);
  assert.equal(state.messages.length, 1);
  assert.match(state.messages[0], /The Off-Peak holidays of 2028 are not published yet/);
});

test('a message that Telegram did not accept is sent later, and the tiered tariff needs no holidays', async () => {
  const { state, pass } = setup();
  state.settings = { ...state.settings, tariffMode: 'tiered', ftRate: 0.1 };
  state.telegram = false;
  await pass(2);
  state.telegram = true;
  await pass(3);
  assert.equal(state.messages.length, 1);
  assert.ok(!state.calls.includes('holidays'));
});

test('after a change of the utility, its website is asked and named', async () => {
  const { state, pass } = setup();
  await pass(2);
  state.settings = { ...state.settings, utility: 'mea', ftRate: 0.1 };
  await pass(3);
  assert.deepEqual(state.calls, ['ft', 'holidays', 'ft']);
  assert.match(state.messages.join(), /Get Ft from MEA/);
});
