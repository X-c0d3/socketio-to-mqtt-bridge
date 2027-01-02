import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lunarHoliday } from './LunarHolidays';

test('names the lunar holidays of several years', () => {
  for (const [makha, visakha, asalha, phansa] of [
    ['2023-03-06', '2023-06-03', '2023-08-01', '2023-08-02'],
    ['2024-02-24', '2024-05-22', '2024-07-20', '2024-07-21'],
    ['2025-02-12', '2025-05-11', '2025-07-10', '2025-07-11'],
    ['2026-03-03', '2026-05-31', '2026-07-29', '2026-07-30'],
    ['2027-02-21', '2027-05-20', '2027-07-18', '2027-07-19'],
  ]) {
    const days = [makha, visakha, asalha, phansa];
    assert.deepEqual(days.map((day) => lunarHoliday(day, days)), ['Makha Bucha', 'Visakha Bucha', 'Asalha Bucha', 'Khao Phansa'], makha);
  }
  for (const day of ['2027-05-10', '2027-07-28', '2027-11-14']) assert.equal(lunarHoliday(day, []), null, day);
});
