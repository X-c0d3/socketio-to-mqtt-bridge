import axios from 'axios';
import https from 'https';
import { FtRate } from '../types/FtRate';

// There is no official API. This page shows the running Ft as text; MEA charges homes the same.
const PAGE = 'https://www.pea.co.th/our-services/tariff/ft';
const MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const MAX_RATE = 2; // higher than any Ft so far; more is a misread page

// Null when the page does not read as expected: a wrong rate would be worse than none.
export const parseFtPage = (html: string): FtRate | null => {
  const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&ndash;|&#8211;/g, '–').replace(/\s+/g, ' ');
  const month = `(${MONTHS.join('|')})`;
  const found = new RegExp(`ค่า Ft ประจำเดือน ?${month} ?[–-] ?${month} ?(25\\d\\d) ?สำหรับผู้ใช้ไฟฟ้า ?ประเภทที่ 1 บ้านอยู่อาศัย((?:(?!หน่วยละ).){0,200})หน่วยละ ?(-?\\d+\\.\\d+) ?บาท`).exec(text);
  if (!found) return null;
  const [, first, last, buddhistYear, , amount] = found;
  const [from, to] = [first, last].map((name) => `${Number(buddhistYear) - 543}-${String(MONTHS.indexOf(name) + 1).padStart(2, '0')}`);
  const rate = Number(amount);
  return from <= to && Math.abs(rate) <= MAX_RATE ? { rate, from, to } : null;
};

// Its own agent, because the Fleet API module turns certificate checks off for the shared one.
const httpsAgent = new https.Agent({ rejectUnauthorized: true });

export const fetchFtRate = async (): Promise<FtRate | null> => {
  const { data } = await axios.get<string>(PAGE, { httpsAgent, timeout: 15000, responseType: 'text', maxContentLength: 5 * 1024 * 1024 });
  return parseFtPage(String(data));
};
