import { LatLon } from '../types/TeslaMateResponse';
import { getDistanceKm } from './Helper';

const MOVED_KM = 0.05; // less is GPS noise of a parked car

export interface Measurement {
  from: string; // the place from which it was measured
  at: LatLon | null; // where the car was; null when nothing was measured yet
}

// Each measurement asks OSRM, so a parked car is measured once at most, until it or the active place changes.
export const needsMeasuring = (last: Measurement | null, from: string, car: LatLon | null, moving: boolean, whileParked: boolean): boolean => {
  if (!from || !car) return false;
  if (moving) return true;
  if (last && last.from !== from) return true;
  return whileParked && (!last?.at || getDistanceKm(last.at, car) > MOVED_KM);
};
