import axios from 'axios';
import https from 'https';
import { FtRate } from '../types/FtRate';
import { Utility } from '../types/Settings';

// There is no official API. PEA shows one Ft as text, MEA a table of all years. Homes of both pay the same.
const PAGES: Record<Utility, string> = {
  pea: 'https://www.pea.co.th/our-services/tariff/ft',
  mea: 'https://www.mea.or.th/our-services/service-rates/ft/statistics',
};
const MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const MAX_RATE = 2; // higher than any Ft so far; more is a misread page

// Null when the page does not read as expected: a wrong rate would be worse than none.
export const parsePeaFt = (html: string): FtRate | null => {
  const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&ndash;|&#8211;/g, '–').replace(/\s+/g, ' ');
  const month = `(${MONTHS.join('|')})`;
  const found = new RegExp(`ค่า Ft ประจำเดือน ?${month} ?[–-] ?${month} ?(25\\d\\d) ?สำหรับผู้ใช้ไฟฟ้า ?ประเภทที่ 1 บ้านอยู่อาศัย((?:(?!หน่วยละ).){0,200})หน่วยละ ?(-?\\d+\\.\\d+) ?บาท`).exec(text);
  if (!found) return null;
  const [, first, last, buddhistYear, , amount] = found;
  const [from, to] = [first, last].map((name) => `${Number(buddhistYear) - 543}-${String(MONTHS.indexOf(name) + 1).padStart(2, '0')}`);
  const rate = Number(amount);
  return from <= to && Math.abs(rate) <= MAX_RATE ? { rate, from, to } : null;
};

const readCells = (row: string): string[] =>
  [...row.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map(([, cell]) => cell.replace(/<[^>]+>|&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ').trim());

// The Ft of `month` (YYYY-MM), or the latest one when that is not in the table yet. In satang; in years with two
// rates, each cell has the one of homes first, and the year says so.
export const parseMeaFt = (html: string, month: string): FtRate | null => {
  const table = [...html.matchAll(/<table\b[\s\S]*?<\/table>/gi)].map(([text]) => text).find((text) => /สตางค์\s*\/\s*หน่วย/.test(text.replace(/<[^>]+>/g, '')));
  if (!table) return null;
  const periods: FtRate[] = [];
  for (const [row] of table.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)) {
    const [title = '', ...cells] = readCells(row);
    const year = Number(/^25\d\d/.exec(title)?.[0]) - 543;
    if (!year || cells.length !== 12) continue;
    for (let start = 0; start < 12; start += 4) {
      const values = cells.slice(start, start + 4).map((cell) => cell.split(' ').filter(Boolean));
      const [first] = values;
      const homesFirst = first.length === 1 || (first.length === 2 && /^25\d\d ?\(ประเภทบ้านอยู่อาศัย/.test(title));
      if (!homesFirst || !/^-?\d+(\.\d+)?$/.test(first[0]) || values.some((value) => value[0] !== first[0])) continue;
      const rate = Math.round(Number(first[0]) * 100) / 10000;
      const name = (index: number) => `${year}-${String(index + 1).padStart(2, '0')}`;
      if (Math.abs(rate) <= MAX_RATE) periods.push({ rate, from: name(start), to: name(start + 3) });
    }
  }
  return periods.find(({ from, to }) => from <= month && month <= to) ?? periods.sort((a, b) => b.from.localeCompare(a.from))[0] ?? null;
};

// Its own agent, because the Fleet API module turns certificate checks off for the shared one.
const httpsAgent = new https.Agent({ rejectUnauthorized: true });

export const fetchFtRate = async (utility: Utility, month: string): Promise<FtRate | null> => {
  const { data } = await axios.get<string>(PAGES[utility], { httpsAgent, timeout: 15000, responseType: 'text', maxContentLength: 5 * 1024 * 1024 });
  return utility === 'mea' ? parseMeaFt(String(data), month) : parsePeaFt(String(data));
};
