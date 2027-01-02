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
  utility: 'pea',
  tariffMode: 'tou',
  // Residential above 150 kWh a month (type 1.2), since the bills of September 2026
  tierLimit1: 200,
  tierLimit2: 400,
  tierRate1: 3,
  tierRate2: 4.1584,
  tierRate3: 4.3583,
  // Residential TOU at low voltage, the same for PEA and MEA (checked 2027-01); Ft is for January to April 2027
  touPeakRate: 5.7982,
  touOffPeakRate: 2.6369,
  ftRate: 0.1623,
  serviceCharge: 24.62,
  vatPercent: 7,
  billingDay: 28,
  // Public holidays without substitution days. Those of the lunar calendar differ every year (2027: Visakha, Khao Phansa).
  offPeakDays: '01-01, 04-06, 04-13, 04-14, 04-15, 05-01, 05-04, 06-03, 07-28, 08-12, 10-13, 10-23, 12-05, 12-10, 12-31, 2027-05-20, 2027-07-19',
});
