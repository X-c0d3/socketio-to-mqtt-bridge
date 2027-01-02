import axios from 'axios';
import https from 'https';
import { HolidayList } from '../types/HolidayList';

// There is no official API. MEA publishes the days as a table, PEA the same days as a picture: both follow the
// Energy Regulatory Commission. Calendars of public holidays do not fit, because substitution days and special
// holidays are On-Peak.
const PAGE = 'https://www.mea.or.th/electricity/electricity-tariffs/B0kv94Yol';
const MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const MIN_DAYS = 15;
const MAX_DAYS = 25;

const readCells = (row: string): string[] =>
  [...row.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map(([, cell]) => cell.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ').trim());

const readDay = (text: string, year: number): string | null => {
  const [, day, name] = /^(\d{1,2}) ?([ก-๙]+)$/.exec(text) ?? [];
  const month = MONTHS.indexOf(name);
  if (month < 0) return null;
  const date = new Date(Date.UTC(year, month, Number(day)));
  return date.getUTCMonth() === month ? date.toISOString().slice(0, 10) : null;
};

// The latest year of the table. Null when it does not read as expected: wrong days would be worse than none.
export const parseHolidayPage = (html: string): HolidayList | null => {
  for (const [table] of html.matchAll(/<table\b[\s\S]*?<\/table>/gi)) {
    const [head, ...rows] = [...table.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)].map(([row]) => readCells(row))
      .filter((cells) => cells.some(Boolean)); // the table ends with an empty row
    if (!head?.some((cell) => cell.includes('วันหยุด'))) continue;
    const years = head.map((cell) => (/^25\d\d$/.test(cell) ? Number(cell) - 543 : 0));
    const year = Math.max(...years);
    if (!year) continue;
    const column = years.indexOf(year);
    const days = rows.map((cells) => (cells.length === head.length ? readDay(cells[column], year) : null));
    if (days.some((day) => !day)) return null;
    const list = [...new Set(days as string[])].sort();
    return list.length >= MIN_DAYS && list.length <= MAX_DAYS && list[0] === `${year}-01-01` ? { year, days: list } : null;
  }
  return null;
};

// Its own agent, because the Fleet API module turns certificate checks off for the shared one.
const httpsAgent = new https.Agent({ rejectUnauthorized: true });

export const fetchHolidays = async (): Promise<HolidayList | null> => {
  const { data } = await axios.get<string>(PAGE, { httpsAgent, timeout: 15000, responseType: 'text', maxContentLength: 5 * 1024 * 1024 });
  return parseHolidayPage(String(data));
};
