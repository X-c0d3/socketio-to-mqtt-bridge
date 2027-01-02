import fs from 'fs';
import path from 'path';
import { bangkokDate } from './ElectricityBill';
import { BatteryDay, DayEnergy, EnergyReport, MeterReading } from '../types/Energy';
import { describeError } from '../util/SafeError';

const HOUR_MS = 3600000;
const SAVE_INTERVAL_MS = 10 * 60000; // the file may be on an SD card
const ODD_READING_MS = 10 * 60000;
const BATTERY_GAP_MS = 5 * 60000; // the power in a longer gap is unknown
const MAX_KW = 30; // more than the house and the 10kW inverter can reach
const REPORT_DAYS = 200; // enough for six months
const COUNTERS = ['imported', 'exported', 'produced'] as const;

type DayValues = [gridPeak: number, gridRest: number, loadPeak: number, loadRest: number];
interface Stored {
  version: 1;
  since: number;
  last: MeterReading & { at: number };
  days: Record<string, DayValues>;
  battery?: BatteryDay;
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export const readMeter = (state: Record<string, unknown> | undefined): MeterReading | null => {
  const { gridImportEnergy: imported, gridExportEnergy: exported, accumulatedEnergy: produced } = state ?? {};
  // A lifetime counter at zero means that the value is missing; only export can really be zero.
  return isNumber(imported) && imported > 0 && isNumber(exported) && exported >= 0 && isNumber(produced) && produced > 0
    ? { imported, exported, produced } : null;
};

// Cuts a time span at 9:00, 22:00 and midnight in Bangkok. Shares add up to 1.
export const splitSpan = (from: number, to: number): { date: string; peak: boolean; share: number }[] => {
  const parts: { date: string; peak: boolean; share: number }[] = [];
  for (let start = from; start < to;) {
    const date = bangkokDate(start);
    const midnight = Date.parse(`${date}T00:00:00+07:00`);
    const end = Math.min(to, [9, 22, 24].map((hour) => midnight + hour * HOUR_MS).find((edge) => edge > start)!);
    const hour = (start - midnight) / HOUR_MS;
    parts.push({ date, peak: hour >= 9 && hour < 22, share: (end - start) / (to - from) });
    start = end;
  }
  return parts;
};

const parseStored = (text: string): Stored => {
  const data = JSON.parse(text) as Stored;
  const valid = data?.version === 1 && isNumber(data.since) && isNumber(data.last?.at) && COUNTERS.every((key) => isNumber(data.last[key]))
    && typeof data.days === 'object' && data.days !== null
    && Object.entries(data.days).every(([date, values]) => /^\d{4}-\d\d-\d\d$/.test(date) && Array.isArray(values) && values.length === 4 && values.every(isNumber));
  if (!valid) throw new Error('unexpected content');
  const { battery } = data;
  if (battery && !(typeof battery.date === 'string' && isNumber(battery.charged) && isNumber(battery.discharged))) delete data.battery;
  return data;
};

// Energy per day from the differences of the inverter's lifetime counters. What was used while the
// bridge was off is therefore added at the next reading, spread evenly over the time it was off.
export class EnergyMeter {
  private data: Stored | null = null;
  private loaded = false;
  private canSave = true;
  private savedAt = 0;
  private saveFailed = false;
  private oddSince: number | null = null;
  private batteryReading: { watts: number; at: number } | null = null;

  constructor(private readonly filePath: string) {}

  add(reading: MeterReading | null, at: number): void {
    this.load();
    if (!reading) return;
    if (!this.data) {
      this.data = { version: 1, since: at, last: { ...reading, at }, days: {} };
      this.save(at);
      return;
    }
    const { last, days } = this.data;
    if (at <= last.at) return; // the clock was set back

    const limit = 1 + (MAX_KW * (at - last.at)) / HOUR_MS;
    const used = { imported: 0, exported: 0, produced: 0 };
    let odd = false;
    for (const key of COUNTERS) {
      const difference = reading[key] - last[key];
      if (difference < 0 || difference > limit) odd = true;
      else used[key] = difference;
    }
    // A wrong value passes; a replaced inverter or meter stays, and then counting goes on from its values.
    if (odd) {
      this.oddSince = this.oddSince ?? at;
      if (at - this.oddSince < ODD_READING_MS) return;
      console.warn('⚠️ The energy counters of the inverter jumped; counting continues from the new values');
    }
    this.oddSince = null;

    const load = used.imported + used.produced - used.exported;
    for (const { date, peak, share } of splitSpan(last.at, at)) {
      const day = days[date] ?? (days[date] = [0, 0, 0, 0]);
      day[peak ? 0 : 1] += used.imported * share;
      day[peak ? 2 : 3] += load * share;
    }
    this.data.last = { ...reading, at };
    if (at - this.savedAt >= SAVE_INTERVAL_MS) this.save(at);
  }

  // The battery has no energy counter, so its power (positive when charging) is added up over time. What it
  // does while the bridge is off is missing. Saved together with the counters.
  addBattery(watts: number | null, at: number): void {
    this.load();
    const last = this.batteryReading;
    if (watts === null || !this.data || (last && at <= last.at)) return;
    this.batteryReading = { watts, at };
    const date = bangkokDate(at);
    if (this.data.battery?.date !== date) this.data.battery = { date, charged: 0, discharged: 0 };
    if (!last || at - last.at > BATTERY_GAP_MS) return;
    const kwh = (from: number, to: number) => ((Math.max(0, from) + Math.max(0, to)) / 2 / 1000) * ((at - last.at) / HOUR_MS);
    this.data.battery.charged += kwh(last.watts, watts);
    this.data.battery.discharged += kwh(-last.watts, -watts);
  }

  report(): EnergyReport {
    this.load();
    if (!this.data) return { since: null, days: [], battery: null };
    const days = Object.entries(this.data.days)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .slice(-REPORT_DAYS)
      .map(([date, [gridPeak, gridRest, loadPeak, loadRest]]): DayEnergy => ({ date, gridPeak, gridRest, loadPeak, loadRest }));
    return { since: this.data.since, days, battery: this.data.battery ?? null };
  }

  save(at: number = Date.now()): void {
    if (!this.data || !this.canSave) return;
    this.savedAt = at;
    const tempPath = `${this.filePath}.tmp`;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const text = JSON.stringify(this.data, (_key, value) => (isNumber(value) ? Math.round(value * 1e5) / 1e5 : value));
      // Written out before the rename, so that a power cut leaves the old or the new file, never half of one.
      const file = fs.openSync(tempPath, 'w');
      try {
        fs.writeSync(file, text);
        fs.fsyncSync(file);
      } finally {
        fs.closeSync(file);
      }
      fs.renameSync(tempPath, this.filePath);
      this.saveFailed = false;
    } catch (error: unknown) {
      if (!this.saveFailed) console.error('⚠️ Could not save energy.json; trying again every 10 minutes:', describeError(error));
      this.saveFailed = true;
    }
  }

  private load(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      this.data = parseStored(fs.readFileSync(this.filePath, 'utf8'));
      this.savedAt = this.data.last.at;
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      const backup = `${this.filePath}.invalid-${Date.now()}`;
      try {
        fs.renameSync(this.filePath, backup);
        console.error(`⚠️ Invalid energy.json (${(error as Error).message}); kept as ${path.basename(backup)}, counting starts again`);
      } catch {
        // Never overwrite totals that could not be read.
        this.canSave = false;
        console.error(`⚠️ Cannot read energy.json (${(error as Error).message}); today's energy is kept in memory only`);
      }
    }
  }
}

export const energyMeter = new EnergyMeter(path.join(process.cwd(), 'data', 'energy.json'));
