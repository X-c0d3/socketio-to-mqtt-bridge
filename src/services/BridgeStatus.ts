import { EventEmitter } from 'events';
import { getAutoState, getFleetApiCounter } from './ChargeControl';
import { reservedForLowering } from './ChargeController';
import { history } from './History';
import { MaxSkyValues } from './MaxSky';
import { settingsStore } from './Settings';
import { getFleetTokenInfo } from './TeslaFleetApi';
import { UNKNOWN_ROAD } from './TeslaMate';
import { getLatestTeslaSnapshot } from './TeslaSnapshot';
import { AppConfig } from '../constants/Constants';
import { TeslaMateResponse } from '../types/TeslaMateResponse';
import { isAtHome } from '../util/Helper';

const numberOrNull = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

// isAtHome assumes home without coordinates and throws without HOME_LOCATION; the page must do neither.
// Checked again only when the position changes, so a parked car costs nothing.
let homeCheck = { position: '', atHome: false };
const isKnownAtHome = (teslaMate: TeslaMateResponse): boolean => {
  if (!teslaMate.lat || !teslaMate.lng || !AppConfig.HOME_LOCATION) return false;
  const position = `${teslaMate.lat},${teslaMate.lng}`;
  if (position === homeCheck.position) return homeCheck.atHome;
  let atHome = false;
  try {
    atHome = isAtHome(teslaMate);
  } catch {
    // Invalid HOME_LOCATION; TeslaMate.ts already warns about it.
  }
  homeCheck = { position, atHome };
  return atHome;
};

let mqttConnected = false;
let socketConnected = false;
let inverter: { gridKw: number | null; pvKw: number | null; state: Record<string, unknown>; device: Record<string, unknown>; at: number } | null = null;
let battery: { soc: number | null; powerW: number | null; isDischarging: boolean; state: Record<string, unknown>; device: Record<string, unknown>; at: number } | null = null;
let maxSky: { values: MaxSkyValues; at: number } | null = null;
let powerBackup: { ac: Record<string, unknown>; charger: Record<string, unknown>; at: number } | null = null;

export const statusEvents = new EventEmitter();
statusEvents.setMaxListeners(0);
export const publishStatus = (): void => {
  statusEvents.emit('change');
};

export const setMqttConnected = (connected: boolean): void => {
  mqttConnected = connected;
  publishStatus();
};
export const setSocketConnected = (connected: boolean): void => {
  socketConnected = connected;
  publishStatus();
};
export const recordInverter = (data: any): void => {
  const { deviceState, ...device } = data;
  const at = Date.now();
  inverter = { gridKw: numberOrNull(deviceState?.grid_power), pvKw: numberOrNull(deviceState?.pv_power), state: deviceState ?? {}, device, at };

  const { wallCharge, fetchedAt } = getLatestTeslaSnapshot();
  let carKw: number | null = null;
  if (wallCharge && at - fetchedAt < 60000) {
    carKw = wallCharge.contactor_closed ? ((wallCharge.vehicle_current_a || 0) * (wallCharge.grid_v || 230)) / 1000 : 0;
  }
  const panelKw = maxSky && at - maxSky.at < 60000 ? numberOrNull(maxSky.values.pv_total_power) : null;
  history.add({ at, pvKw: inverter.pvKw, panelKw, gridKw: inverter.gridKw, carKw });
};
export const recordBattery = (data: any): void => {
  const { deviceState, ...device } = data;
  battery = {
    soc: numberOrNull(deviceState?.soc),
    powerW: numberOrNull(deviceState?.energy),
    isDischarging: !!deviceState?.isDischarging,
    state: deviceState ?? {},
    device,
    at: Date.now(),
  };
};
export const recordMaxSky = (values: MaxSkyValues): void => {
  maxSky = { values, at: Date.now() };
};
export const recordPowerBackup = (data: any): void => {
  powerBackup = { ac: data.sensor?.ac ?? {}, charger: data.sensor?.charger ?? {}, at: Date.now() };
};

export const getBridgeStatus = () => {
  const { wallCharge, teslaMate, isMobileCharger, fetchedAt } = getLatestTeslaSnapshot();
  const settings = settingsStore.get();
  return {
    time: Date.now(),
    uptimeS: Math.round(process.uptime()),
    mqttConnected,
    socketConnected,
    inverter,
    battery,
    maxSky,
    powerBackup,
    car: teslaMate && {
      name: teslaMate.modelName,
      status: teslaMate.status,
      soc: teslaMate.soc,
      chargeLimit: teslaMate.charge_limit,
      rangeKm: teslaMate.range_rated,
      distanceFromHomeKm: teslaMate.distanceFromHomeKm,
      remainingTime: teslaMate.remaining_time,
      insideC: teslaMate.temp_inside,
      outsideC: teslaMate.temp_outside,
      mileageKm: teslaMate.mileage,
      isLocked: teslaMate.isLocked,
      version: teslaMate.version,
      lat: numberOrNull(teslaMate.lat),
      lng: numberOrNull(teslaMate.lng),
      speedKmh: numberOrNull(teslaMate.speed),
      road: teslaMate.waypoint_name === UNKNOWN_ROAD ? '' : teslaMate.waypoint_name,
      atHome: isKnownAtHome(teslaMate),
      chargerPower: teslaMate.charger_power,
      charged: teslaMate.charged,
      finishTime: teslaMate.expected_finish_time,
      at: fetchedAt,
    },
    charger: wallCharge && {
      charging: !!wallCharge.contactor_closed,
      amps: numberOrNull(wallCharge.vehicle_current_a),
      volts: numberOrNull(wallCharge.grid_v),
      status: wallCharge.statusName || '',
      isMobileCharger,
      connected: !!wallCharge.vehicle_connected,
      hz: numberOrNull(wallCharge.grid_hz),
      sessionWh: numberOrNull(wallCharge.session_energy_wh),
      sessionS: numberOrNull(wallCharge.session_s),
      handleC: numberOrNull(wallCharge.handle_temp_c),
      boardC: numberOrNull(wallCharge.pcba_temp_c),
      uptimeS: numberOrNull(wallCharge.uptime_s),
      alerts: wallCharge.current_alerts?.length ?? 0,
      at: fetchedAt,
    },
    auto: getAutoState(),
    commands: { used: getFleetApiCounter(), limit: settings.maxDailyCommands, reserved: reservedForLowering(settings.maxDailyCommands) },
    fleetToken: getFleetTokenInfo(),
    settings,
    settingsError: settingsStore.getError(),
  };
};
