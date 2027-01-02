import fs from 'fs';
import path from 'path';
import { bangkokDate, billingPeriod, billOfMonth, changeRates, pickRates, RATE_KEYS } from './ElectricityBill';
import { PastRates, Rates, Settings } from '../types/Settings';
import { describeError } from '../util/SafeError';

const isPastRates = (value: unknown): value is PastRates => {
  const item = value as PastRates | null;
  return typeof item === 'object' && item !== null && /^\d{4}-\d\d-\d\d$/.test(item.before)
    && RATE_KEYS.every((key) => (key === 'tariffMode' ? item[key] === 'tou' || item[key] === 'tiered' : Number.isFinite(item[key])));
};

// The rates of finished bills, so that new rates in the settings leave those bills as they were. Kept apart from
// settings.json, where an older version would refuse the unknown key and turn charging control off.
export class TariffHistory {
  private past: PastRates[] = [];
  private loaded = false;
  private canSave = true;

  constructor(private readonly filePath: string) {}

  get(): PastRates[] {
    this.load();
    return this.past;
  }

  // After a change of the settings. New rates count from the running bill; an Ft that is known to have started
  // in an earlier month (YYYY-MM) counts from the bill of that month.
  settingsChanged(before: Settings, after: Settings, ftFrom: string | null = null, now = Date.now()): void {
    this.load();
    const changed = Object.fromEntries(RATE_KEYS.filter((key) => before[key] !== after[key]).map((key) => [key, after[key]])) as Partial<Rates>;
    if (!Object.keys(changed).length) return;
    const running = billingPeriod(bangkokDate(now), after.billingDay).from;
    const { ftRate, ...others } = changed;
    let current = pickRates(before);
    if (Object.keys(others).length) {
      this.past = changeRates(this.past, current, others, running);
      current = { ...current, ...others };
    }
    if (ftRate !== undefined) {
      const start = ftFrom ? billOfMonth(ftFrom, after.billingDay).from : running;
      this.past = changeRates(this.past, current, { ftRate }, start < running ? start : running);
    }
    this.save();
  }

  private save(): void {
    if (!this.canSave) return;
    const tempPath = `${this.filePath}.tmp`;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(tempPath, JSON.stringify(this.past, null, 2) + '\n');
      fs.renameSync(tempPath, this.filePath);
    } catch (error: unknown) {
      console.error('⚠️ Could not save tariffs.json; finished bills will use the new rates after a restart:', describeError(error));
    }
  }

  private load(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const data: unknown = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (!Array.isArray(data) || !data.every(isPastRates)) throw new Error('unexpected content');
      this.past = [...data].sort((a, b) => (a.before < b.before ? -1 : 1));
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      this.canSave = false; // never overwrite what could not be read
      console.error(`⚠️ Cannot read tariffs.json (${(error as Error).message}); finished bills use the present rates until it is fixed or deleted`);
    }
  }
}

export const tariffHistory = new TariffHistory(path.join(process.cwd(), 'data', 'tariffs.json'));
