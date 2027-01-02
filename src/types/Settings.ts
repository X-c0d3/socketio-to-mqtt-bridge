// solar: adjust amps automatically. bypass: leave charging alone; a non-null bypassAmps is sent once.
// The mode affects only charging commands, never telemetry or MQTT publishing.
export type ChargeMode = 'solar' | 'bypass';

// tou: by time of day. tiered: the more used in a billing period, the higher the rate.
export type TariffMode = 'tou' | 'tiered';

// PEA: the provinces. MEA: Bangkok, Nonthaburi, and Samut Prakan. Homes pay the same rates; the websites differ.
export type Utility = 'pea' | 'mea';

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
  utility: Utility;
  tariffMode: TariffMode;
  tierLimit1: number; // kWh per billing period up to which tierRate1 applies, then tierRate2 up to tierLimit2
  tierLimit2: number;
  tierRate1: number; // per kWh
  tierRate2: number;
  tierRate3: number;
  touPeakRate: number; // per kWh
  touOffPeakRate: number; // per kWh
  ftRate: number; // per kWh
  serviceCharge: number; // per month
  vatPercent: number;
  billingDay: number; // day of the month on which a new billing period starts
  offPeakDays: string; // holidays besides weekends: MM-DD (every year) or YYYY-MM-DD, separated by commas
}

// The settings that are kept per bill, and those of finished bills: valid for the days before `before` (YYYY-MM-DD).
// The holidays are not among them, because a correction should reach past days.
export type Rates = Pick<Settings, 'tariffMode' | 'tierLimit1' | 'tierLimit2' | 'tierRate1' | 'tierRate2' | 'tierRate3' | 'touPeakRate' | 'touOffPeakRate' | 'ftRate' | 'serviceCharge' | 'vatPercent'>;
export type PastRates = Rates & { before: string };
