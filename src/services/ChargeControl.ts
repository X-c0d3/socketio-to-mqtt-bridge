/*
  # Author : Watchara Pongsri
  # [github/X-c0d3] https://github.com/X-c0d3/
  # Web Site: https://www.rockdevper.com
*/

import { isInTimeWindow, toLocalDateTimeTH } from '../util/Helper';
import { sendTelegramNotify } from '../util/TelegramNotify';
import { createChargeController } from './ChargeController';
import { settingsStore } from './Settings';
import { getValidToken, initialFleetAPIConfig, setChargeCurrent, updateCommandCounter } from './TeslaFleetApi';

const isWeekend = (): boolean => {
  const day = new Date().toLocaleDateString('en-US', { timeZone: 'Asia/Bangkok', weekday: 'short' });
  return day === 'Sat' || day === 'Sun';
};

const controller = createChargeController({
  getSettings: () => settingsStore.get(),
  loadFleetConfig: initialFleetAPIConfig,
  ensureToken: getValidToken,
  setChargeCurrent,
  saveCounter: updateCommandCounter,
  notify: sendTelegramNotify,
  isInTimeWindow,
  isWeekend,
  timestamp: toLocalDateTimeTH,
  now: Date.now,
});

export const solarChargingControl = controller.process;
export const lowerWithoutTelemetry = controller.lowerWithoutTelemetry;
export const getFleetApiCounter = controller.getCounter;
export const getAutoState = controller.getAutoState;
export const rearmChargeCommand = controller.rearm;
