import path from 'path';
import { SettingsStore } from './SettingsStore';

// Defaults for anything not set in data/settings.json, which the web UI writes.
export const settingsStore = new SettingsStore(path.join(process.cwd(), 'data', 'settings.json'), {
  chargeMode: 'solar',
  bypassAmps: null,
  minAmpsWeekday: 5,
  minAmpsWeekend: 10, // TOU off-peak on Saturday and Sunday
  minimizeGrid: false,
  maxAmps: 16,
  maxAmpsMobile: 13,
  chargeHourStart: 9,
  chargeHourEnd: 17,
  importThreshold: 130,
  zeroThreshold: 80,
  batteryChargeThreshold: 500,
  adjustDelay: 40000, // ms
  gridAvgSamples: 15,
  // $10 monthly credit: 330 * 30 = 9,900 commands at 1,000 per $1 (historical pricing, not verified)
  maxDailyCommands: 330,
  publishInterval: 3000, // ms
  lowBatteryAlert: 25, // %
});
