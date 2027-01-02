// kWh of one Bangkok day. `peak` is 9:00-22:00 on any day; whether the day is charged On-Peak is
// decided when the bill is calculated, so a corrected holiday list also applies to past days.
export interface DayEnergy {
  date: string; // YYYY-MM-DD
  gridPeak: number;
  gridRest: number;
  loadPeak: number;
  loadRest: number;
}

// kWh into and out of the battery on one Bangkok day.
export interface BatteryDay {
  date: string;
  charged: number;
  discharged: number;
}

export interface EnergyReport {
  since: number | null; // start of counting
  days: DayEnergy[]; // oldest first
  battery: BatteryDay | null; // the last day with readings
}

// Lifetime counters of the inverter and its meter, in kWh.
export interface MeterReading {
  imported: number;
  exported: number;
  produced: number;
}
