import type { Status } from './bridge.svelte';
import { STALE_MS } from './format';

// The inverter reports grid power as negative when importing. The home total therefore is PV minus grid,
// which matches the "Total" shown by Home Assistant.
export const totalKw = (pvKw: number | null, gridKw: number | null): number | null =>
  pvKw === null || gridKw === null ? null : Math.max(0, pvKw - gridKw);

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
  const panels = fresh(status.maxSky)?.values.pv_total_power;
  const panelKw = typeof panels === 'number' ? panels : null;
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
    discharging: !!battery?.isDischarging,
    carKw: !charger ? null : charger.charging ? ((charger.amps ?? 0) * (charger.volts ?? 230)) / 1000 : 0,
    carSoc: fresh(status.car)?.soc ?? null,
    importedToday: daily('dailyGridImport'),
    revenueToday: daily('dailyRevenue'),
  };
};

export type Energy = ReturnType<typeof readEnergy>;

// Below 1 kW the value is shown in watts.
export const power = (kw: number | null): [text: string, unit: string] => {
  if (kw === null) return ['–', 'W'];
  const watts = Math.round(kw * 1000);
  return Math.abs(watts) < 1000 ? [String(watts), 'W'] : [kw.toFixed(2), 'kW'];
};
