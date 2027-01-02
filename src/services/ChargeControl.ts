/*
  # Author : Watchara Pongsri
  # [github/X-c0d3] https://github.com/X-c0d3/
  # Web Site: https://www.rockdevper.com
*/

import { AppConfig } from '../constants/Constants';
import { isInTimeWindow, toLocalDateTimeTH } from '../util/Helper';
import { sendTelegramNotify } from '../util/TelegramNotify';
import { createChargeController } from './ChargeController';
import { settingsStore } from './Settings';
import { getValidToken, initialFleetAPIConfig, sendCarCommand, setChargeCurrent, updateCommandCounter } from './TeslaFleetApi';

const isWeekend = (): boolean => {
  const day = new Date().toLocaleDateString('en-US', { timeZone: 'Asia/Bangkok', weekday: 'short' });
  return day === 'Sat' || day === 'Sun';
};

const controller = createChargeController({
  getSettings: () => settingsStore.get(),
  loadFleetConfig: initialFleetAPIConfig,
  ensureToken: getValidToken,
  setChargeCurrent,
  sendCarCommand,
  saveCounter: updateCommandCounter,
  notify: sendTelegramNotify,
  isInTimeWindow,
  isWeekend,
  timestamp: toLocalDateTimeTH,
  now: Date.now,
});

if (!AppConfig.TESLA_COMMANDS) console.log('ℹ️ Tesla charging commands are off (TESLA_COMMANDS)');

// With commands off the controller never runs, so it sends no charging notifications and counts nothing either.
export const solarChargingControl: typeof controller.process = async (...args) =>
  AppConfig.TESLA_COMMANDS ? controller.process(...args) : controller.getCounter();
export const lowerWithoutTelemetry: typeof controller.lowerWithoutTelemetry = async (...args) => {
  if (AppConfig.TESLA_COMMANDS) await controller.lowerWithoutTelemetry(...args);
};
export const sendWebCommand: typeof controller.sendCommand = async (command) =>
  AppConfig.TESLA_COMMANDS ? controller.sendCommand(command) : 'Commands are off on this machine (TESLA_COMMANDS)';
export const getFleetApiCounter = controller.getCounter;
export const getAutoState = controller.getAutoState;
export const rearmChargeCommand = controller.rearm;
