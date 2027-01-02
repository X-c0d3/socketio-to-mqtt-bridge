import type { DayEnergy } from '../types/Energy';
import type { PastRates, Rates, Settings } from '../types/Settings';

// Pure calculations, shared with the web UI.
export type Tariff = Rates & Pick<Settings, 'billingDay' | 'offPeakDays'> & { past?: PastRates[] }; // past: oldest first

export interface Bill {
  peakKwh: number;
  offPeakKwh: number;
  tier1Kwh: number; // the tiers stay 0 with the TOU tariff
  tier2Kwh: number;
  tier3Kwh: number;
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

// The bill that is named after a month (YYYY-MM): the one that ends in it.
export const billOfMonth = (month: string, billingDay: number): { from: string; to: string } => billingPeriod(`${month}-01`, billingDay);

// A bill is named after the month in which it ends, and uses the Ft of that month.
export const billMonth = (date: string, billingDay: number): string => billingPeriod(date, billingDay).to.slice(0, 7);

export const RATE_KEYS = ['tariffMode', 'tierLimit1', 'tierLimit2', 'tierRate1', 'tierRate2', 'tierRate3', 'touPeakRate', 'touOffPeakRate', 'ftRate', 'serviceCharge', 'vatPercent'] as const;
export const pickRates = (rates: Rates): Rates => Object.fromEntries(RATE_KEYS.map((key) => [key, rates[key]])) as unknown as Rates;
const sameRates = (a: Rates, b: Rates): boolean => RATE_KEYS.every((key) => a[key] === b[key]);

// The tariff on one day, with the rates of that time.
export const tariffOn = (date: string, tariff: Tariff): Tariff => ({ ...tariff, ...tariff.past?.find(({ before }) => date < before) });

// The past rates after some of the current ones change from the day `from` on.
export const changeRates = (past: PastRates[], current: Rates, changes: Partial<Rates>, from: string): PastRates[] => {
  const spans = [...past.map(({ before, ...rates }) => ({ before, rates: rates as Rates })), { before: null, rates: current }];
  const next: { before: string | null; rates: Rates }[] = [];
  let start = '';
  for (const { before, rates } of spans) {
    if (before !== null && before <= from) next.push({ before, rates });
    else {
      if (start < from) next.push({ before: from, rates });
      next.push({ before, rates: { ...rates, ...changes } });
    }
    start = before ?? '';
  }
  return next.slice(0, -1)
    .filter(({ rates }, index) => !sameRates(rates, next[index + 1].rates))
    .map(({ before, rates }) => ({ ...rates, before: before! }));
};

const emptyBill = (): Bill => ({ peakKwh: 0, offPeakKwh: 0, tier1Kwh: 0, tier2Kwh: 0, tier3Kwh: 0, energy: 0, ft: 0, service: 0, vat: 0, total: 0 });

// The part of a day's use that falls into each tier, after `before` kWh earlier in the billing period.
const splitTiers = (before: number, used: number, { tierLimit1, tierLimit2 }: Tariff): [number, number, number] => {
  const inTier = (from: number, to: number) => Math.max(0, Math.min(before + used, to) - Math.max(before, from));
  return [inTier(0, tierLimit1), inTier(tierLimit1, tierLimit2), inTier(tierLimit2, Infinity)];
};

const dayBill = (date: string, peak: number, rest: number, before: number, present: Tariff): Bill => {
  const tariff = tariffOn(date, present);
  const offPeakDay = isOffPeakDay(date, tariff.offPeakDays);
  const peakKwh = offPeakDay ? 0 : Math.max(0, peak);
  const offPeakKwh = Math.max(0, rest) + (offPeakDay ? Math.max(0, peak) : 0);
  const period = billingPeriod(date, tariff.billingDay);
  const periodDays = Math.round((Date.parse(period.to) - Date.parse(period.from)) / 86400000) + 1;
  const tiered = tariff.tariffMode === 'tiered';
  const [tier1Kwh, tier2Kwh, tier3Kwh] = tiered ? splitTiers(before, peakKwh + offPeakKwh, tariff) : [0, 0, 0];
  const energy = tiered
    ? tier1Kwh * tariff.tierRate1 + tier2Kwh * tariff.tierRate2 + tier3Kwh * tariff.tierRate3
    : peakKwh * tariff.touPeakRate + offPeakKwh * tariff.touOffPeakRate;
  const ft = (peakKwh + offPeakKwh) * tariff.ftRate;
  const service = tariff.serviceCharge / periodDays;
  const vat = ((energy + ft + service) * tariff.vatPercent) / 100;
  return { peakKwh, offPeakKwh, tier1Kwh, tier2Kwh, tier3Kwh, energy, ft, service, vat, total: energy + ft + service + vat };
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

// One bill per day, oldest first. Tiers fill up over the billing period, so later days may cost more.
const dayBills = (days: DayEnergy[], tariff: Tariff): { date: string; grid: Bill; load: Bill }[] => {
  let period = '';
  let gridBefore = 0;
  let loadBefore = 0;
  return days.map((day) => {
    const { from } = billingPeriod(day.date, tariff.billingDay);
    if (from !== period) {
      period = from;
      gridBefore = loadBefore = 0;
    }
    const grid = dayBill(day.date, day.gridPeak, day.gridRest, gridBefore, tariff);
    const load = dayBill(day.date, day.loadPeak, day.loadRest, loadBefore, tariff);
    gridBefore += grid.peakKwh + grid.offPeakKwh;
    loadBefore += load.peakKwh + load.offPeakKwh;
    return { date: day.date, grid, load };
  });
};

// The last `count` days or billing periods up to today. Days without data cost nothing, not even the service charge.
export const billPeriods = (days: DayEnergy[], unit: 'day' | 'month', count: number, today: string, tariff: Tariff): PeriodBill[] => {
  const bills = dayBills(days, tariff);
  return lastPeriods(unit, count, today, tariff.billingDay).map(({ from, to }) => {
    const included = bills.filter(({ date }) => date >= from && date <= to);
    return { from, to, grid: addBills(included.map(({ grid }) => grid)), load: addBills(included.map(({ load }) => load)) };
  });
};

const DAY_MS = 86400000;
const addDays = (date: string, count: number): string => new Date(Date.parse(date) + count * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

export interface CurrentBill {
  from: string;
  to: string;
  daysLeft: number; // after today
  elapsed: number; // share of the period's days, today included
  soFar: number; // THB for grid power
  estimate: number | null; // THB for the whole period; null before the first complete day
}

const AVERAGE_DAYS = 14;

// The bill of the running period. For the estimate, every day without complete data (today, the days to
// come, and those before counting began) gets the average use of the last complete days.
export const currentBill = (days: DayEnergy[], since: number, today: string, tariff: Tariff): CurrentBill => {
  const { from, to } = billingPeriod(today, tariff.billingDay);
  const length = daysBetween(from, to) + 1;
  const firstDay = bangkokDate(since);
  const complete = days.filter(({ date }) => date > firstDay && date < today);
  const recent = complete.slice(-AVERAGE_DAYS);
  const mean = (key: 'gridPeak' | 'gridRest'): number => recent.reduce((sum, day) => sum + day[key], 0) / recent.length;

  let estimate: number | null = null;
  if (recent.length) {
    const average = { gridPeak: mean('gridPeak'), gridRest: mean('gridRest'), loadPeak: 0, loadRest: 0 };
    const known = new Map(complete.map((day) => [day.date, day]));
    const filled = Array.from({ length }, (_, index) => {
      const date = addDays(from, index);
      return known.get(date) ?? { ...average, date };
    });
    estimate = billPeriods(filled, 'month', 1, to, tariff)[0].grid.total;
  }
  return {
    from,
    to,
    daysLeft: daysBetween(today, to),
    elapsed: (daysBetween(from, today) + 1) / length,
    soFar: billPeriods(days, 'month', 1, today, tariff)[0].grid.total,
    estimate,
  };
};
