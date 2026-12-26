import { TeslaMateResponse } from '../types/TeslaMateResponse';

type CarState = Pick<TeslaMateResponse, 'modelName' | 'status' | 'isCharging' | 'soc' | 'charge_limit' | 'range_rated' | 'speed'>;

const STOPPED_FOR_MS = 60000; // rules out a short interruption or a single bad reading
const SOC_TOLERANCE = 1; // the car can settle 1% below its limit
const NEW_SESSION_DROP = 5; // smaller top-ups of a parked car are not a new charge

// Notifies once when charging stops at the charge limit set in the car. State is in memory only, so charging
// has to be seen first: a restart next to an already full car stays silent.
export const createChargeCompleteNotifier = (notify: (message: string) => void) => {
  let sawCharging = false;
  let stoppedAt: number | null = null;
  let notifiedLimit: number | null = null;

  return (car: CarState, now: number): void => {
    const { soc, charge_limit: limit } = car;
    if (!car.status || !limit || !soc) return;

    const driving = (car.speed ?? 0) > 0 || /driving/i.test(car.status);
    if (driving) sawCharging = false;
    if (driving || limit !== notifiedLimit || soc <= limit - NEW_SESSION_DROP) notifiedLimit = null;

    if (car.isCharging) {
      sawCharging = true;
      stoppedAt = null;
      return;
    }
    if (!sawCharging || notifiedLimit !== null || soc < limit - SOC_TOLERANCE) {
      stoppedAt = null;
      return;
    }
    stoppedAt ??= now;
    if (now - stoppedAt < STOPPED_FOR_MS) return;

    // Latch before sending so overlapping events cannot notify twice.
    sawCharging = false;
    stoppedAt = null;
    notifiedLimit = limit;
    notify([
      `🔋 ${car.modelName || 'Tesla'} charging complete`,
      `Soc: ${soc}% | Charged Limit: ${limit}%`,
      `Range: ${Math.round(car.range_rated)} km`,
    ].join('\n'));
  };
};
