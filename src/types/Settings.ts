// solar: adjust amps automatically. bypass: leave charging alone; a non-null bypassAmps is sent once.
// The mode affects only charging commands, never telemetry or MQTT publishing.
export type ChargeMode = 'solar' | 'bypass';

export interface Settings {
  chargeMode: ChargeMode;
  bypassAmps: number | null;

  minAmpsWeekday: number;
  minAmpsWeekend: number;
  minimizeGrid: boolean; // Auto may lower to 5A on any day, ignoring the two minimums above
  maxAmps: number;
  maxAmpsMobile: number;
  chargeHourStart: number;
  chargeHourEnd: number;
  importThreshold: number; // W
  zeroThreshold: number; // W
  batteryChargeThreshold: number; // W; home battery charging minus grid import above this means spare solar power
  adjustDelay: number; // ms
  gridAvgSamples: number;
  maxDailyCommands: number; // Tesla Fleet API commands per day

  publishInterval: number; // ms; shortest time between MQTT messages of one device
  lowBatteryAlert: number; // %; Telegram message when the home battery drops to this, 0 = off

  // Electricity bill in the web UI; THB without VAT
  touPeakRate: number; // per kWh
  touOffPeakRate: number; // per kWh
  ftRate: number; // per kWh
  serviceCharge: number; // per month
  vatPercent: number;
  billingDay: number; // day of the month on which a new billing period starts
  offPeakDays: string; // holidays besides weekends: MM-DD (every year) or YYYY-MM-DD, separated by commas
}
