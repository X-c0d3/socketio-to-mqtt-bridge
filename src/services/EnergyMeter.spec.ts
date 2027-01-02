import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { billingPeriod, billPeriods, isOffPeakDay } from './ElectricityBill';
import { EnergyMeter, readMeter, splitSpan } from './EnergyMeter';

const at = (text: string) => Date.parse(`${text}:00+07:00`);
const near = (actual: number, expected: number, tolerance = 0.005) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not ${expected}`);
const newFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'energy-')), 'energy.json');
const reading = (imported: number, produced: number, exported = 0) => ({ imported, produced, exported });
const TARIFF = { touPeakRate: 5.7982, touOffPeakRate: 2.6369, ftRate: 0.1623, serviceCharge: 24.62, vatPercent: 7, billingDay: 28, offPeakDays: '01-01, 2027-05-20' };

test('a span is cut at 9:00, 22:00 and midnight', () => {
  const parts = splitSpan(at('2027-01-04T21:00'), at('2027-01-05T10:00'));
  assert.deepEqual(parts.map(({ date, peak }) => [date, peak]), [['2027-01-04', true], ['2027-01-04', false], ['2027-01-05', false], ['2027-01-05', true]]);
  near(parts.reduce((sum, { share }) => sum + share, 0), 1, 1e-9);
  near(parts[2].share, 9 / 13, 1e-9);
});

test('use while the bridge was off is counted after a restart', () => {
  const file = newFile();
  const before = new EnergyMeter(file);
  before.add(reading(1000, 5000, 3), at('2027-01-04T10:00'));
  before.add(reading(1001, 5002, 3), at('2027-01-04T11:00'));
  const after = new EnergyMeter(file);
  after.add(reading(1003, 5007, 4), at('2027-01-04T13:00'));
  const [day] = after.report().days;
  near(day.gridPeak, 3);
  near(day.loadPeak, 3 + 7 - 1);
  assert.equal(day.gridRest, 0);
});

test('a wrong reading is ignored, a replaced meter continues from its own values', () => {
  const meter = new EnergyMeter(newFile());
  meter.add(reading(1000, 5000), at('2027-01-04T10:00'));
  meter.add(reading(10, 5000), at('2027-01-04T10:01'));
  meter.add(reading(1000.5, 5000), at('2027-01-04T10:02'));
  near(meter.report().days[0].gridPeak, 0.5);
  meter.add(reading(1, 5000), at('2027-01-04T10:03'));
  meter.add(reading(1.1, 5000.2), at('2027-01-04T10:14'));
  meter.add(reading(1.3, 5000.2), at('2027-01-04T10:20'));
  near(meter.report().days[0].gridPeak, 0.7);
  near(meter.report().days[0].loadPeak, 0.9);
});

test('missing or zero counters are not readings', () => {
  assert.equal(readMeter(undefined), null);
  assert.equal(readMeter({ gridImportEnergy: 0, gridExportEnergy: 0, accumulatedEnergy: 0 }), null);
  assert.deepEqual(readMeter({ gridImportEnergy: 5, gridExportEnergy: 0, accumulatedEnergy: 7 }), { imported: 5, exported: 0, produced: 7 });
});

test('an unreadable file is kept and counting starts again', () => {
  const file = newFile();
  fs.writeFileSync(file, '{broken');
  const meter = new EnergyMeter(file);
  meter.add(reading(1000, 5000), at('2027-01-04T10:00'));
  assert.equal(fs.readdirSync(path.dirname(file)).filter((name) => name.includes('.invalid-')).length, 1);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).last.imported, 1000);
});

test('weekends and listed days are off-peak', () => {
  assert.equal(isOffPeakDay('2027-01-02', ''), true); // Saturday
  assert.equal(isOffPeakDay('2027-01-04', TARIFF.offPeakDays), false);
  assert.equal(isOffPeakDay('2027-01-01', TARIFF.offPeakDays), true);
  assert.equal(isOffPeakDay('2027-05-20', TARIFF.offPeakDays), true);
  assert.equal(isOffPeakDay('2026-05-20', TARIFF.offPeakDays), false);
});

test('a billing period starts on the billing day', () => {
  assert.deepEqual(billingPeriod('2027-01-27', 28), { from: '2026-12-28', to: '2027-01-27' });
  assert.deepEqual(billingPeriod('2027-01-28', 28), { from: '2027-01-28', to: '2027-02-27' });
  assert.deepEqual(billingPeriod('2027-01-02', 28, 1), { from: '2026-11-28', to: '2026-12-27' });
  assert.deepEqual(billingPeriod('2027-02-10', 1), { from: '2027-02-01', to: '2027-02-28' });
});

test('bills add up per day and billing period; days without data cost nothing', () => {
  const days = [
    { date: '2026-12-27', gridPeak: 1, gridRest: 2, loadPeak: 10, loadRest: 5 }, // Sunday, last day of its period
    { date: '2026-12-28', gridPeak: 1, gridRest: 2, loadPeak: 10, loadRest: 5 }, // Monday, first day of the next
    { date: '2027-01-02', gridPeak: 1, gridRest: 2, loadPeak: 10, loadRest: 5 },
  ];
  const daily = billPeriods(days, 'day', 7, '2027-01-02', TARIFF);
  assert.deepEqual([daily[0].from, daily[6].to], ['2026-12-27', '2027-01-02']);
  assert.equal(daily[2].grid.total, 0);
  near(daily[0].grid.total, (3 * 2.6369 + 3 * 0.1623 + 24.62 / 30) * 1.07);
  near(daily[1].grid.total, (5.7982 + 2 * 2.6369 + 3 * 0.1623 + 24.62 / 31) * 1.07);
  const monthly = billPeriods(days, 'month', 6, '2027-01-02', TARIFF);
  assert.deepEqual(monthly.map(({ from }) => from), ['2026-07-28', '2026-08-28', '2026-09-28', '2026-10-28', '2026-11-28', '2026-12-28']);
  near(monthly[4].load.total, daily[0].load.total);
  near(monthly[5].load.total, daily[1].load.total + daily[6].load.total);
});

test('a full billing period has the whole service charge', () => {
  const days = Array.from({ length: 31 }, (_, index) => ({
    date: new Date(Date.UTC(2026, 11, 28 + index)).toISOString().slice(0, 10), gridPeak: 0, gridRest: 0, loadPeak: 0, loadRest: 0,
  }));
  near(billPeriods(days, 'month', 1, '2027-01-27', TARIFF)[0].grid.service, 24.62, 1e-9);
});
