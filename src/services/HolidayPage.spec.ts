import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHolidayPage } from './HolidayPage';

const DAYS = ['1 มกราคม', '21 กุมภาพันธ์', '6 เมษายน', '13 เมษายน', '14 เมษายน', '15 เมษายน', '1 พฤษภาคม', '4 พฤษภาคม', '20 พฤษภาคม', '3 มิถุนายน', '18 กรกฎาคม', '19 กรกฎาคม', '28 กรกฎาคม', '12 สิงหาคม', '13 ตุลาคม', '23 ตุลาคม', '5 ธันวาคม', '10 ธันวาคม', '31 ธันวาคม'];
const page = (days: string[], other = '<br>', otherYear = '<br>') => `<table><tr><td>1 มกราคม</td></tr></table>
  <table class="table"><thead><tr><th>ลำดับ</th><th style="a">วันหยุด / ปี พ.ศ.</th><th>${otherYear}</th><th>2570</th></tr></thead>
  <tbody>${days.map((day, i) => `<tr><td>${i + 1}</td><td>วันหยุด&nbsp; ปี</td><td>${other}</td>\n<td align="center">${day}</td></tr>`).join('')}<tr><td><br></td><td>&nbsp;</td><td></td><td></td></tr></tbody></table>`;

test('reads the days of the latest year from the MEA table', () => {
  const list = parseHolidayPage(page(DAYS));
  assert.equal(list?.year, 2027);
  assert.equal(list?.days.length, 19);
  assert.deepEqual([list?.days[1], list?.days[8], list?.days[18]], ['2027-02-21', '2027-05-20', '2027-12-31']);
  assert.deepEqual(parseHolidayPage(page(DAYS, '2 มกราคม', '2569')), list, 'not the year before');
});

test('a table that reads differently gives no days', () => {
  for (const days of [DAYS.slice(0, 5), DAYS.slice(1), [...DAYS, '13 - 15 เมษายน'], [...DAYS, '31 เมษายน'], [...DAYS, '']]) assert.equal(parseHolidayPage(page(days)), null);
  assert.equal(parseHolidayPage('<p>ปิดปรับปรุง</p>'), null);
});
