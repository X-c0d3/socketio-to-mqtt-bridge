import fs from 'fs';
import path from 'path';
import { FtRate } from '../types/FtRate';
import { HolidayList } from '../types/HolidayList';
import { Settings, Utility } from '../types/Settings';
import { describeError } from '../util/SafeError';
import { bangkokDate, billMonth, isOffPeakDay } from './ElectricityBill';

const DAY_MS = 24 * 60 * 60 * 1000;
const REPORT_AFTER = 3; // failed tries, one a day, so that a short outage stays silent
const SLOW_RETRY_DAYS = 7; // between tries after that
const FROM_HOUR = 9; // messages come in the daytime
const TO_HOUR = 20;

type Source = 'ft' | 'holidays';
interface SourceState {
  target: string; // what is being checked: the first month of an Ft period with the utility, or a year
  done: boolean;
  tries: number;
  nextAt: number;
}
type State = Partial<Record<Source, SourceState>>;
// Null: everything is as it should be. `problem`: try again later. `message`: tell the user, and done.
type Outcome = null | { problem: string } | { message: string };

export interface TariffWatchDeps {
  now: () => number;
  getSettings: () => Settings;
  fetchFt: (utility: Utility, month: string) => Promise<FtRate | null>;
  fetchHolidays: () => Promise<HolidayList | null>;
  notify: (message: string) => Promise<boolean>;
}

const isSourceState = (value: unknown): value is SourceState => {
  const item = value as SourceState | null;
  return typeof item === 'object' && item !== null && typeof item.target === 'string' && typeof item.done === 'boolean'
    && Number.isFinite(item.tries) && Number.isFinite(item.nextAt);
};

// Ft changes every four months, from January.
const ftPeriod = (month: string): string => `${month.slice(0, 5)}${String(Math.floor((Number(month.slice(5)) - 1) / 4) * 4 + 1).padStart(2, '0')}`;

// Looks once per period whether the saved Ft and holidays are still those that the utilities publish, and tells the
// user. It never changes a setting. The state is kept in a file, so a restart neither asks nor tells again.
export class TariffWatch {
  private state: State | null = null;
  private running = false;

  constructor(private readonly filePath: string, private readonly deps: TariffWatchDeps) {}

  async check(): Promise<void> {
    const hour = new Date(this.deps.now() + 7 * 3600000).getUTCHours();
    if (this.running || hour < FROM_HOUR || hour >= TO_HOUR) return;
    this.running = true;
    try {
      const { billingDay, tariffMode, utility } = this.deps.getSettings();
      const today = bangkokDate(this.deps.now());
      const month = billMonth(today, billingDay);
      await this.run('ft', `${ftPeriod(month)} ${utility}`, () => this.checkFt(utility, month));
      if (tariffMode === 'tou') await this.run('holidays', today.slice(0, 4), () => this.checkHolidays(Number(today.slice(0, 4))));
    } finally {
      this.running = false;
    }
  }

  private async run(source: Source, target: string, look: () => Promise<Outcome>): Promise<void> {
    const states = this.load();
    const saved = states[source];
    const state: SourceState = saved?.target === target ? { ...saved } : { target, done: false, tries: 0, nextAt: 0 };
    if (state.done || this.deps.now() < state.nextAt) return;

    const outcome = await look();
    if (outcome && 'problem' in outcome) {
      state.tries++;
      console.warn(`⚠️ ${outcome.problem} (try ${state.tries})`);
      const report = state.tries === REPORT_AFTER;
      const sent = !report || await this.deps.notify(`⚠️ ${outcome.problem}. The saved values stay in use. Check them under Settings > Electricity bill.`);
      if (!sent) state.tries--; // tell it at the next try
      state.nextAt = this.deps.now() + (state.tries >= REPORT_AFTER ? SLOW_RETRY_DAYS : 1) * DAY_MS;
    } else if (outcome && !(await this.deps.notify(outcome.message))) {
      state.nextAt = this.deps.now() + DAY_MS;
    } else {
      state.done = true;
    }
    states[source] = state;
    this.save();
  }

  private async checkFt(utility: Utility, month: string): Promise<Outcome> {
    const name = utility.toUpperCase();
    let ft: FtRate | null;
    try {
      ft = await this.deps.fetchFt(utility, month);
    } catch (error: unknown) {
      return { problem: `Cannot reach the ${name} website for the Ft: ${describeError(error).slice(0, 120)}` };
    }
    if (!ft) return { problem: `The Ft cannot be read from the ${name} website any more; the page has changed` };
    if (ft.to < month) return { problem: `${name} has not published the Ft for ${month} yet` };
    // A page that already shows the next Ft says nothing about this one.
    const { ftRate } = this.deps.getSettings();
    if (ft.from > month || Math.abs(ft.rate - ftRate) < 1e-6) return null;
    return { message: `💡 The Ft from ${ft.from} to ${ft.to} is ${ft.rate} THB; saved is ${ftRate}. Press "Get Ft from ${name}" under Settings > Electricity bill and save.` };
  }

  private async checkHolidays(year: number): Promise<Outcome> {
    let list: HolidayList | null;
    try {
      list = await this.deps.fetchHolidays();
    } catch (error: unknown) {
      return { problem: `Cannot reach the MEA website for the Off-Peak holidays: ${describeError(error).slice(0, 120)}` };
    }
    if (!list) return { problem: 'The Off-Peak holidays cannot be read from the MEA website any more; the page has changed' };
    if (list.year < year) return { problem: `The Off-Peak holidays of ${year} are not published yet` };
    const { offPeakDays } = this.deps.getSettings();
    const missing = list.year === year ? list.days.filter((day) => !isOffPeakDay(day, offPeakDays)) : [];
    if (!missing.length) return null;
    return { message: `💡 Off-Peak holidays of ${year} are missing: ${missing.join(', ')}. Press "Update holidays" under Settings > Electricity bill and save.` };
  }

  private load(): State {
    if (this.state) return this.state;
    this.state = {};
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      for (const source of ['ft', 'holidays'] as const) if (isSourceState(raw?.[source])) this.state[source] = raw[source];
    } catch {
      // Missing or damaged: look once more.
    }
    return this.state;
  }

  private save(): void {
    const tempPath = `${this.filePath}.tmp`;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(tempPath, JSON.stringify(this.state, null, 2) + '\n');
      fs.renameSync(tempPath, this.filePath);
    } catch (error: unknown) {
      console.error('⚠️ Could not save tariff-watch.json; the Ft and holidays are checked again after a restart:', describeError(error));
    }
  }
}
