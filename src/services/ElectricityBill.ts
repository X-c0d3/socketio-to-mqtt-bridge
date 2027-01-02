import type { DayEnergy } from '../types/Energy';
import type { Settings } from '../types/Settings';

// Pure calculations, shared with the web UI.
export type Tariff = Pick<Settings, 'touPeakRate' | 'touOffPeakRate' | 'ftRate' | 'serviceCharge' | 'vatPercent' | 'billingDay' | 'offPeakDays'>;

export interface Bill {
  peakKwh: number;
  offPeakKwh: number;
  energy: number;
  ft: number;
  service: number;
  vat: number;
  total: number;
}
export interface PeriodBill {
  from: string; // first and last day, YYYY-MM-DD
  to: string;
  grid: Bill;
  load: Bill; // what the same use would cost without solar
}

const BANGKOK_OFFSET_MS = 7 * 3600000; // no daylight saving time
export const bangkokDate = (time: number): string => new Date(time + BANGKOK_OFFSET_MS).toISOString().slice(0, 10);

export const isOffPeakDay = (date: string, offPeakDays: string): boolean => {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  if (weekday === 0 || weekday === 6) return true;
  const listed = offPeakDays.split(',').map((day) => day.trim());
  return listed.includes(date) || listed.includes(date.slice(5));
};

const isoDate = (year: number, monthIndex: number, day: number): string => new Date(Date.UTC(year, monthIndex, day)).toISOString().slice(0, 10);

// The billing period that contains a date, or one `back` periods earlier. The billing day starts a new
// period: with 28, a period runs from the 28th to the 27th of the next month.
export const billingPeriod = (date: string, billingDay: number, back = 0): { from: string; to: string } => {
  const [year, month, day] = date.split('-').map(Number);
  const startMonth = month - 1 - (day < billingDay ? 1 : 0) - back;
  return { from: isoDate(year, startMonth, billingDay), to: isoDate(year, startMonth + 1, billingDay - 1) };
};

const emptyBill = (): Bill => ({ peakKwh: 0, offPeakKwh: 0, energy: 0, ft: 0, service: 0, vat: 0, total: 0 });

const dayBill = (date: string, peak: number, rest: number, tariff: Tariff): Bill => {
  const offPeakDay = isOffPeakDay(date, tariff.offPeakDays);
  const peakKwh = offPeakDay ? 0 : Math.max(0, peak);
  const offPeakKwh = Math.max(0, rest) + (offPeakDay ? Math.max(0, peak) : 0);
  const period = billingPeriod(date, tariff.billingDay);
  const periodDays = Math.round((Date.parse(period.to) - Date.parse(period.from)) / 86400000) + 1;
  const energy = peakKwh * tariff.touPeakRate + offPeakKwh * tariff.touOffPeakRate;
  const ft = (peakKwh + offPeakKwh) * tariff.ftRate;
  const service = tariff.serviceCharge / periodDays;
  const vat = ((energy + ft + service) * tariff.vatPercent) / 100;
  return { peakKwh, offPeakKwh, energy, ft, service, vat, total: energy + ft + service + vat };
};

export const addBills = (bills: Bill[]): Bill => bills.reduce((sum, bill) => {
  for (const key of Object.keys(sum) as (keyof Bill)[]) sum[key] += bill[key];
  return sum;
}, emptyBill());

const lastPeriods = (unit: 'day' | 'month', count: number, today: string, billingDay: number): { from: string; to: string }[] => {
  const [year, month, day] = today.split('-').map(Number);
  return Array.from({ length: count }, (_, index) => {
    const back = count - 1 - index;
    if (unit === 'month') return billingPeriod(today, billingDay, back);
    const date = isoDate(year, month - 1, day - back);
    return { from: date, to: date };
  });
};

// The last `count` days or billing periods up to today. Days without data cost nothing, not even the service charge.
export const billPeriods = (days: DayEnergy[], unit: 'day' | 'month', count: number, today: string, tariff: Tariff): PeriodBill[] =>
  lastPeriods(unit, count, today, tariff.billingDay).map(({ from, to }) => {
    const included = days.filter(({ date }) => date >= from && date <= to);
    return {
      from,
      to,
      grid: addBills(included.map((day) => dayBill(day.date, day.gridPeak, day.gridRest, tariff))),
      load: addBills(included.map((day) => dayBill(day.date, day.loadPeak, day.loadRest, tariff))),
    };
  });
