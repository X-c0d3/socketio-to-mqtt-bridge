import fs from 'fs';
import path from 'path';
import { StoredConnections } from '../types/Connections';
import { Settings } from '../types/Settings';
import { readConnections } from './Connections';

type Validator = (value: unknown) => boolean;

const intBetween = (min: number, max: number): Validator => (value) => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const numberBetween = (min: number, max: number): Validator => (value) => typeof value === 'number' && value >= min && value <= max;
const isDay = (text: string): boolean => {
  const match = /^(?:(\d{4})-)?(\d\d-\d\d)$/.exec(text);
  if (!match) return false;
  const date = new Date(`${match[1] ?? '2024'}-${match[2]}T00:00:00Z`); // a leap year, so that 02-29 is accepted
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(5, 10) === match[2];
};
const isDayList: Validator = (value) => typeof value === 'string' && value.length <= 2000
  && (value.trim() === '' || value.split(',').every((day) => isDay(day.trim())));
const isAmps = intBetween(5, 32);

const VALIDATORS: Record<keyof Settings, Validator> = {
  chargeMode: (value) => value === 'solar' || value === 'bypass',
  bypassAmps: (value) => value === null || isAmps(value),
  minAmpsWeekday: isAmps,
  minAmpsWeekend: isAmps,
  minimizeGrid: (value) => typeof value === 'boolean',
  maxAmps: isAmps,
  maxAmpsMobile: isAmps,
  chargeHourStart: intBetween(0, 23),
  chargeHourEnd: intBetween(1, 24),
  importThreshold: intBetween(0, 20000),
  zeroThreshold: intBetween(0, 20000),
  batteryChargeThreshold: intBetween(100, 20000),
  adjustDelay: intBetween(10000, 3600000),
  gridAvgSamples: intBetween(1, 1000),
  maxDailyCommands: intBetween(10, 5000),
  publishInterval: intBetween(1000, 30000),
  lowBatteryAlert: intBetween(0, 90),
  utility: (value) => value === 'pea' || value === 'mea',
  tariffMode: (value) => value === 'tou' || value === 'tiered',
  tierLimit1: intBetween(1, 100000),
  tierLimit2: intBetween(1, 100000),
  tierRate1: numberBetween(0, 100),
  tierRate2: numberBetween(0, 100),
  tierRate3: numberBetween(0, 100),
  touPeakRate: numberBetween(0, 100),
  touOffPeakRate: numberBetween(0, 100),
  ftRate: numberBetween(-10, 10), // Ft can be a discount
  serviceCharge: numberBetween(0, 10000),
  vatPercent: numberBetween(0, 100),
  billingDay: intBetween(1, 28),
  offPeakDays: isDayList,
};

export const validateOverrides = (raw: unknown, defaults: Settings): Partial<Settings> => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('settings must be a JSON object');

  for (const [key, value] of Object.entries(raw)) {
    if (!Object.prototype.hasOwnProperty.call(VALIDATORS, key)) throw new Error(`unknown setting "${key}"`);
    if (!VALIDATORS[key as keyof Settings](value)) throw new Error(`invalid value for "${key}"`);
  }

  const merged = { ...defaults, ...(raw as Partial<Settings>) };
  if (Math.max(merged.minAmpsWeekday, merged.minAmpsWeekend) > Math.min(merged.maxAmps, merged.maxAmpsMobile)) {
    throw new Error('minimum amps must not exceed maximum amps');
  }
  if (merged.chargeHourStart >= merged.chargeHourEnd) throw new Error('chargeHourStart must be before chargeHourEnd');
  if (merged.zeroThreshold > merged.importThreshold) throw new Error('zeroThreshold must not exceed importThreshold');
  if (merged.tierLimit1 >= merged.tierLimit2) throw new Error('tierLimit1 must be below tierLimit2');
  return raw as Partial<Settings>;
};

// The file holds only overrides, so the defaults still apply to every key it omits.
// It is re-read when it changes, so edits take effect without a restart.
export class SettingsStore {
  private overrides: Partial<Settings> = {};
  // Apart from the settings, because those are sent to the web page and logged, and these hold secrets.
  private connections: StoredConnections | null = null; // null: the file has none yet
  private unsaved: StoredConnections | null = null; // used while they cannot be written
  private signature: string | null = null;
  private fileError: string | null = null;

  constructor(private readonly filePath: string, private readonly defaults: Settings) {}

  get(): Settings {
    this.reloadIfChanged();
    return { ...this.defaults, ...this.overrides };
  }

  getError(): string | null {
    return this.fileError;
  }

  update(patch: Partial<Settings>): Settings {
    this.reloadIfChanged();
    if (this.fileError) throw new Error('settings file is invalid; fix it before updating');

    this.write(validateOverrides({ ...this.overrides, ...patch }, this.defaults), this.connections);
    return this.get();
  }

  getConnections(): StoredConnections | null {
    this.reloadIfChanged();
    return this.connections ?? this.unsaved;
  }

  // For values that could not be saved; the web password among them must still count.
  keepConnections(unsaved: StoredConnections): void {
    this.unsaved = unsaved;
  }

  saveConnections(next: StoredConnections): void {
    this.reloadIfChanged();
    if (this.fileError) throw new Error('settings file is invalid; fix it before updating');
    this.write(this.overrides, next);
  }

  private write(overrides: Partial<Settings>, connections: StoredConnections | null): void {
    const tempPath = `${this.filePath}.tmp`;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(tempPath, JSON.stringify(connections ? { ...overrides, connections } : overrides, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(tempPath, this.filePath);
    this.reloadIfChanged();
  }

  private readSignature(): string {
    try {
      const stat = fs.statSync(this.filePath);
      return `${stat.ino}:${stat.mtimeMs}:${stat.size}`;
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'missing';
      return 'unreadable';
    }
  }

  private reloadIfChanged(): void {
    const signature = this.readSignature();
    if (signature === this.signature) return;
    const firstLoad = this.signature === null;
    this.signature = signature;

    try {
      // Environment defaults are used as they are when there is no file.
      const raw: unknown = signature === 'missing' ? {} : JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      let settings = raw;
      if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
        const { connections, ...others } = raw as Record<string, unknown>;
        // Read first, so that a wrong setting does not cut the connections.
        this.connections = connections === undefined ? null : readConnections(connections);
        settings = others;
      }
      this.overrides = validateOverrides(settings, this.defaults);
      this.fileError = null;
      if (signature !== 'missing') console.log('✅ Loaded settings.json');
    } catch (error: unknown) {
      this.fileError = (error as Error).message;
      // Without a last good version the intended mode is unknown, so send no charging commands.
      if (firstLoad) this.overrides = { chargeMode: 'bypass', bypassAmps: null };
      const fallback = firstLoad ? 'charging control is off until it is fixed' : 'keeping the previous settings';
      console.error(`⚠️ Invalid settings.json (${this.fileError}); ${fallback}`);
    }
  }
}
