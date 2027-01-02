import { bangkokDate } from '../../src/services/ElectricityBill';
import type { EnergyReport } from '../../src/types/Energy';
import type { Status } from './bridge.svelte';
import { STALE_MS } from './format';

// The inverter reports grid power as negative when importing. The home total therefore is PV minus grid,
// which matches the "Total" shown by Home Assistant.
export const totalKw = (pvKw: number | null, gridKw: number | null): number | null =>
  pvKw === null || gridKw === null ? null : Math.max(0, pvKw - gridKw);

// Energy in the battery now and when full, at the nominal voltage of its LFP cells; the present voltage would
// give a full battery more than its rated 16 kWh.
const CELL_VOLTS = 3.2;
const readStored = (battery: Status['battery']): { storedKwh: number | null; fullKwh: number | null } => {
  const { remainingAh, fullAh, cells } = battery?.state ?? {};
  const kwh = (ampHours: unknown) => (typeof ampHours === 'number' && Array.isArray(cells) && cells.length ? (ampHours * cells.length * CELL_VOLTS) / 1000 : null);
  return { storedKwh: kwh(remainingAh), fullKwh: kwh(fullAh) };
};

// Hours until the battery is full or empty at the present power; null when it is almost idle.
const IDLE_KW = 0.05;
export const batteryHours = ({ storedKwh, fullKwh, batteryKw, discharging }: Pick<Energy, 'storedKwh' | 'fullKwh' | 'batteryKw' | 'discharging'>): number | null => {
  if (storedKwh === null || fullKwh === null || batteryKw === null || batteryKw < IDLE_KW) return null;
  const hours = (discharging ? storedKwh : fullKwh - storedKwh) / batteryKw;
  return hours > 0 ? hours : null;
};

// Values are null when missing or older than a minute.
export const readEnergy = (status: Status, now: number) => {
  const fresh = <T extends { at: number }>(item: T | null): T | null => (item && now - item.at < STALE_MS ? item : null);
  const inverter = fresh(status.inverter);
  const battery = fresh(status.battery);
  const charger = fresh(status.charger);
  const gridKw = inverter?.gridKw ?? null;
  const daily = (key: string): number | null => {
    const value = inverter?.state?.[key];
    return typeof value === 'number' ? value : null;
  };
  // MaxSky feeds the inverter from the panels and the battery together, so only MaxSky knows the panels' share.
  const maxSky = fresh(status.maxSky)?.values;
  const panels = maxSky?.pv_total_power;
  const panelsToday = maxSky?.pv_energy_today;
  const panelKw = typeof panels === 'number' ? panels : null;
  const backupWatts = fresh(status.powerBackup)?.ac.active_power;
  const batteryKw = battery?.powerW == null ? null : Math.abs(battery.powerW) / 1000;
  return {
    pvKw: panelKw ?? inverter?.pvKw ?? null,
    batteryInPv: panelKw !== null,
    importKw: gridKw === null ? null : Math.max(0, -gridKw),
    exportKw: gridKw === null ? null : Math.max(0, gridKw),
    totalKw: inverter ? totalKw(inverter.pvKw, inverter.gridKw) : null,
    gridVolts: daily('gridVolt'),
    batterySoc: battery?.soc ?? null,
    batteryKw,
    ...readStored(battery),
    discharging: !!battery?.isDischarging,
    carKw: !charger ? null : charger.charging ? ((charger.amps ?? 0) * (charger.volts ?? 230)) / 1000 : 0,
    backupKw: typeof backupWatts === 'number' ? backupWatts / 1000 : null,
    carSoc: fresh(status.car)?.soc ?? null,
    // The inverter's own daily yield also counts the battery's power from MaxSky, so it is not used here.
    solarToday: typeof panelsToday === 'number' ? panelsToday : null,
    importedToday: daily('dailyGridImport'),
    yieldToday: daily('dailyEnergyYield'), // with the battery's power from MaxSky
    revenueToday: daily('dailyRevenue'),
  };
};

export type Energy = ReturnType<typeof readEnergy>;

// kWh used at home and bought today: from the bridge's own counting, or from the inverter's daily values (without
// export) when the counting began during the day.
export const energyToday = (report: EnergyReport | null, { importedToday, yieldToday }: Energy, now: number): { used: number; bought: number } | null => {
  const date = bangkokDate(now);
  const day = report?.days.find((item) => item.date === date);
  if (day && report?.since && report.since <= Date.parse(`${date}T00:00:00+07:00`)) return { used: day.loadPeak + day.loadRest, bought: day.gridPeak + day.gridRest };
  return importedToday === null || yieldToday === null ? null : { used: importedToday + yieldToday, bought: importedToday };
};

// Below 1 kW the value is shown in watts.
export const power = (kw: number | null): [text: string, unit: string] => {
  if (kw === null) return ['–', 'W'];
  const watts = Math.round(kw * 1000);
  return Math.abs(watts) < 1000 ? [String(watts), 'W'] : [kw.toFixed(2), 'kW'];
};
