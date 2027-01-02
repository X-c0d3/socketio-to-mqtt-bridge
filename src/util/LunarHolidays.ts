export type LunarHoliday = 'Makha Bucha' | 'Visakha Bucha' | 'Asalha Bucha' | 'Khao Phansa';

const DAY_MS = 86400000;
const MONTH_DAYS = 29.530588;
const FULL_MOON = Date.UTC(2000, 0, 21, 4, 40);

// Days since the nearest full moon, negative before it.
const fromFullMoon = (date: string): number => {
  const days = (Date.parse(`${date}T05:00:00Z`) - FULL_MOON) / DAY_MS; // noon in Bangkok
  return days - Math.round(days / MONTH_DAYS) * MONTH_DAYS;
};

// The name of a dated holiday, which the settings do not store. These days are at a full moon, Khao Phansa one day
// later; `days` tells the last two apart. Null for any other day.
export const lunarHoliday = (date: string, days: string[]): LunarHoliday | null => {
  if (Math.abs(fromFullMoon(date)) > 2.5) return null;
  const month = Number(date.slice(5, 7));
  if (month === 2 || month === 3) return 'Makha Bucha';
  if (month === 5 || month === 6) return 'Visakha Bucha';
  if (month !== 7 && month !== 8) return null;
  return days.includes(new Date(Date.parse(date) - DAY_MS).toISOString().slice(0, 10)) ? 'Khao Phansa' : 'Asalha Bucha';
};
