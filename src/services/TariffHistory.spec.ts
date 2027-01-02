import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { billPeriods } from './ElectricityBill';
import { TariffHistory } from './TariffHistory';
import type { Settings } from '../types/Settings';

const at = (date: string) => Date.parse(`${date}T12:00:00+07:00`);
const RATES = { tariffMode: 'tou', tierLimit1: 200, tierLimit2: 400, tierRate1: 3, tierRate2: 4, tierRate3: 5, touPeakRate: 6, touOffPeakRate: 2, ftRate: 0.1, serviceCharge: 0, vatPercent: 0, billingDay: 28, offPeakDays: '' } as Settings;
const newFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tariff-')), 'data', 'tariffs.json');
// 10 kWh Off-Peak in each of the bills of April, May and June 2027
const DAYS = ['2027-04-10', '2027-05-10', '2027-06-10'].map((date) => ({ date, gridPeak: 0, gridRest: 10, loadPeak: 0, loadRest: 0 }));
const bills = (settings: Settings, history: TariffHistory) =>
  billPeriods(DAYS, 'month', 3, '2027-06-20', { ...settings, past: history.get() }).map(({ grid }) => Math.round(grid.total * 100) / 100);

test('new rates count from the running bill and leave finished bills alone', () => {
  const file = newFile();
  const history = new TariffHistory(file);
  const may = { ...RATES, ftRate: 0.3 };
  history.settingsChanged(RATES, may, null, at('2027-05-03'));
  assert.deepEqual(bills(may, history), [21, 23, 23]);
  const typo = { ...may, touOffPeakRate: 25 };
  const june = { ...may, touOffPeakRate: 2.5 };
  history.settingsChanged(may, typo, null, at('2027-06-01'));
  history.settingsChanged(typo, june, null, at('2027-06-02')); // corrected within the same bill
  assert.deepEqual(bills(june, history), [21, 23, 28]);
  assert.deepEqual(bills(june, new TariffHistory(file)), [21, 23, 28]);
  assert.equal(history.get().length, 2);
});

test('an Ft that is entered late counts from the bill of its first month', () => {
  const history = new TariffHistory(newFile());
  const peak = { ...RATES, touOffPeakRate: 3 };
  history.settingsChanged(RATES, peak, null, at('2027-06-01'));
  const late = { ...peak, ftRate: 0.5 };
  history.settingsChanged(peak, late, '2027-05', at('2027-06-10'));
  assert.deepEqual(bills(late, history), [21, 25, 35]);
});

test('other settings keep no history, and an unreadable file is not overwritten', () => {
  const file = newFile();
  const history = new TariffHistory(file);
  history.settingsChanged(RATES, { ...RATES, offPeakDays: '01-01', maxAmps: 10 }, null, at('2027-05-03'));
  assert.equal(fs.existsSync(file), false);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '[{"before":"2027-04-28"}]');
  const broken = new TariffHistory(file);
  broken.settingsChanged(RATES, { ...RATES, ftRate: 0.3 }, null, at('2027-05-03'));
  assert.equal(fs.readFileSync(file, 'utf8'), '[{"before":"2027-04-28"}]');
});
