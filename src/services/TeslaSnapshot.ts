import { getStatusName, TeslaMateResponse } from '../types/TeslaMateResponse';
import { TeslaWallConnectorVitals } from '../types/TeslaWallConnector';
import { getTeslaMateInfo } from './TeslaMate';
import { getWallConnector } from './Wallconnector';

export interface TeslaSnapshot {
  wallCharge: TeslaWallConnectorVitals | null;
  teslaMate: TeslaMateResponse | null;
  isMobileCharger: boolean;
  fetchedAt: number;
}

let latest: TeslaSnapshot = { wallCharge: null, teslaMate: null, isMobileCharger: false, fetchedAt: 0 };
let inFlight: Promise<void> | null = null;

export const getLatestTeslaSnapshot = (): TeslaSnapshot => latest;

const fetchSnapshot = async (): Promise<void> => {
  const [teslaMate, wallCharge] = await Promise.all([
    getTeslaMateInfo(),
    getWallConnector<TeslaWallConnectorVitals>('vitals'),
  ]);
  let isMobileCharger = false;

  if (wallCharge?.evse_state) {
    wallCharge.statusName = getStatusName(wallCharge);
  }

  // Support charging status from TeslaMate when using Mobile Charger (Not wallcharger)
  if (teslaMate?.isCharging && wallCharge && !wallCharge.contactor_closed) {
    isMobileCharger = true;
    wallCharge.contactor_closed = true;
    if (teslaMate.charger_power) {
      // TeslaMate reports kW; convert to current (I = P / V), assuming 230V
      wallCharge.vehicle_current_a = Math.round((parseFloat(teslaMate.charger_power.replace('kW', '')) * 1000 / 230) * 100) / 100;
    }
  }

  latest = { wallCharge, teslaMate, isMobileCharger, fetchedAt: Date.now() };
};

// Concurrent callers share one refresh.
export const refreshTeslaSnapshot = (): Promise<void> => {
  if (!inFlight) {
    inFlight = fetchSnapshot().finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
};
