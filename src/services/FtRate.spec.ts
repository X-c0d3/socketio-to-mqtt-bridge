import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFtPage } from './FtRate';

const page = (rate: string, period = 'มกราคม – เมษายน 2570') => `<title>ค่า Ft</title><script>var a = "หน่วยละ 9.9999 บาท";</script>
  <p><strong>ค่า Ft ประจำเดือน${period}</strong></p><p>สำหรับผู้ใช้ไฟฟ้า ประเภทที่ 1 บ้านอยู่อาศัย&nbsp;ประเภทที่ 2 กิจการขนาดเล็ก และประเภทที่ 7 สูบน้ำเพื่อการเกษตร
  <b>หน่วยละ ${rate} บาท</b></p><p>สำหรับผู้ใช้ไฟฟ้า ประเภทอื่นๆ (ที่ไม่ใช่ประเภทที่ 1 บ้านอยู่อาศัย) หน่วยละ 1.0334 บาท</p>`;

test('reads the Ft of homes and its months from the PEA page', () => {
  assert.deepEqual(parseFtPage(page('0.1623')), { rate: 0.1623, from: '2027-01', to: '2027-04' });
  assert.deepEqual(parseFtPage(page('-0.1160', 'กันยายน - ธันวาคม 2570')), { rate: -0.116, from: '2027-09', to: '2027-12' });
});

test('a page that reads differently gives no rate', () => {
  assert.equal(parseFtPage('<p>ปิดปรับปรุง</p>'), null);
  assert.equal(parseFtPage(page('16.23')), null);
  assert.equal(parseFtPage(page('–')), null); // must not take the rate of the other customers
});
