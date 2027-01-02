import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMeaFt, parsePeaFt } from './FtRate';

const page = (rate: string, period = 'มกราคม – เมษายน 2570') => `<title>ค่า Ft</title><script>var a = "หน่วยละ 9.9999 บาท";</script>
  <p><strong>ค่า Ft ประจำเดือน${period}</strong></p><p>สำหรับผู้ใช้ไฟฟ้า ประเภทที่ 1 บ้านอยู่อาศัย&nbsp;ประเภทที่ 2 กิจการขนาดเล็ก และประเภทที่ 7 สูบน้ำเพื่อการเกษตร
  <b>หน่วยละ ${rate} บาท</b></p><p>สำหรับผู้ใช้ไฟฟ้า ประเภทอื่นๆ (ที่ไม่ใช่ประเภทที่ 1 บ้านอยู่อาศัย) หน่วยละ 1.0334 บาท</p>`;

test('reads the Ft of homes and its months from the PEA page', () => {
  assert.deepEqual(parsePeaFt(page('0.1623')), { rate: 0.1623, from: '2027-01', to: '2027-04' });
  assert.deepEqual(parsePeaFt(page('-0.1160', 'กันยายน - ธันวาคม 2570')), { rate: -0.116, from: '2027-09', to: '2027-12' });
});

test('a page that reads differently gives no rate', () => {
  assert.equal(parsePeaFt('<p>ปิดปรับปรุง</p>'), null);
  assert.equal(parsePeaFt(page('16.23')), null);
  assert.equal(parsePeaFt(page('–')), null); // must not take the rate of the other customers
});

const row = (title: string, ...periods: string[]) => `<tr><td><p>${title}</p></td>${periods.map((value) => `<td><p>${value}</p></td>`.repeat(4)).join('')}</tr>`;
const table = (...rows: string[]) => `<table><tr><td>อื่น</td></tr></table><table><tr><td>ปี</td><td>ค่า Ft ขายปลีก<br>(สตางค์/หน่วย)</td></tr>${rows.join('')}</table>`;
const TWO = '2570<br>(ประเภทบ้านอยู่อาศัย กิจการขนาดเล็ก)<br>(ประเภทอื่น ๆ)';

test('reads the Ft of homes for a month from the MEA table, or the latest one', () => {
  const html = table(row(TWO, '16.23<br>103.34', '-5<br>90', '&nbsp;'), row('2569', '9.72', '16.23', '16.23'));
  assert.deepEqual(parseMeaFt(html, '2027-04'), { rate: 0.1623, from: '2027-01', to: '2027-04' });
  assert.deepEqual(parseMeaFt(html, '2027-05'), { rate: -0.05, from: '2027-05', to: '2027-08' });
  assert.deepEqual(parseMeaFt(html, '2027-09'), { rate: -0.05, from: '2027-05', to: '2027-08' });
});

test('an MEA table that reads differently gives no rate', () => {
  assert.equal(parseMeaFt('<p>ปิดปรับปรุง</p>', '2027-01'), null);
  assert.equal(parseMeaFt(table(row('2570 (ประเภทอื่น ๆ) (ประเภทบ้านอยู่อาศัย)', '103.34<br>16.23', '', '')), '2027-01'), null);
  assert.equal(parseMeaFt(table(row('2570', '1623', '', '')), '2027-01'), null);
});
