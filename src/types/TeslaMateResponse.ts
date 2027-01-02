import { TeslaWallConnectorVitals } from './TeslaWallConnector';

export interface TeslaMateResponse {
  modelName: string;
  status: string;
  remaining_time: string;
  expected_finish_time: string;
  range_rated: number; // km
  range_estimated: number; // km
  charged: string;
  charger_power: string;
  scheduled_charging: string;
  charge_limit: number; // %
  soc: number; // %
  temp_outside: number; // °C
  temp_inside: number; // °C
  mileage: number; // km
  speed?: number; // km/h
  estimated_range_100: string;
  isLocked: boolean;
  isPluggedIn: boolean;
  doorsOpen: boolean | null; // any door; null when TeslaMate does not know
  windowsOpen: boolean | null;
  sentryMode: boolean | null;
  climateOn: boolean | null;
  isOnline: boolean;
  isCharging: boolean;
  lat?: number;
  lng?: number;
  distanceFromHomeKm: number | null; // OSRM road distance, with straight-line fallback; null for invalid coordinates.
  waypoint_name: string;

  version: string;
  lastUpdate: string;
}

export const createEmptyTeslaMate = (): TeslaMateResponse => ({
  modelName: '',
  remaining_time: '',
  expected_finish_time: '',
  range_rated: 0,
  range_estimated: 0,
  charged: '',
  charger_power: '',
  scheduled_charging: '',
  charge_limit: 0,
  soc: 0,
  temp_outside: 0,
  temp_inside: 0,
  mileage: -1,
  speed: -1,
  estimated_range_100: '',
  status: '',
  version: '',
  lastUpdate: '',
  isLocked: false,
  isPluggedIn: false,
  doorsOpen: null,
  windowsOpen: null,
  sentryMode: null,
  climateOn: null,
  isOnline: false,
  isCharging: false,
  distanceFromHomeKm: null,
  waypoint_name: '',
});

export type LatLon = { lat: number; lon: number };

// Wall Connector evse_state codes from actual API responses
// (these differ from the EvseState enum which covers the documented subset)
export const getStatusName = (wallCharge: TeslaWallConnectorVitals | null): string => {
  if (!wallCharge) return 'Unknown';

  switch (wallCharge.evse_state) {
    case 1:
      return 'Not Connected';
    case 2:
      return 'Ready';
    case 3:
      return 'Charging';
    case 4:
      return 'Finished';
    case 9:
      return 'Charging Stopped';
    case 11:
      return 'Charging';
    default:
      return 'Unknown';
  }
};
