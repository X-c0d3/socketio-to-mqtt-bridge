import { AppConfig } from '../constants/Constants';
import { isInTimeWindow } from '../util/Helper';
import { describeError } from '../util/SafeError';
import { sendTelegramNotify } from '../util/TelegramNotify';
import { getBridgeStatus, publishStatus } from './BridgeStatus';
import { lowerWithoutTelemetry } from './ChargeControl';
import { isAtHome } from './Places';
import { createSilenceNotifier, SILENT_MS } from './SilenceNotifier';
import { getLatestTeslaSnapshot, refreshTeslaSnapshot } from './TeslaSnapshot';

const CHECK_EVERY_MS = 10000;
const MAX_SNAPSHOT_AGE_MS = 15000;

const checkSilence = createSilenceNotifier(sendTelegramNotify);
let checking = false;

const check = async (): Promise<void> => {
  // Normally the inverter telemetry refreshes the Tesla data; this takes over when it stops.
  if (Date.now() - getLatestTeslaSnapshot().fetchedAt >= CHECK_EVERY_MS) {
    await refreshTeslaSnapshot();
    publishStatus();
  }
  const { inverter, battery, powerBackup, maxSky, socketConnected, mqttConnected } = getBridgeStatus();
  const { wallCharge, teslaMate, isMobileCharger, fetchedAt } = getLatestTeslaSnapshot();
  const now = Date.now();
  const paused = !socketConnected;

  void checkSilence([
    { name: 'Socket.IO server', seen: socketConnected ? now : null, expected: !!AppConfig.SOCKET_IO_URL },
    { name: 'MQTT broker', seen: mqttConnected ? now : null, expected: !!AppConfig.MQTT_BROKER },
    { name: 'Huawei', seen: inverter?.at ?? null, paused },
    { name: 'LVTOPSUN', seen: battery?.at ?? null, paused },
    { name: 'OffGrid', seen: powerBackup?.at ?? null, paused },
    { name: 'TeslaMate', seen: teslaMate ? fetchedAt : null },
    { name: 'Wall Connector', seen: wallCharge ? fetchedAt : null },
    // It arrives through MQTT and stops reporting without sun.
    { name: 'MaxSky', seen: maxSky?.at ?? null, paused: !mqttConnected || !isInTimeWindow(9, 17) },
  ], now);

  const awayFromHome = !!teslaMate?.isCharging && !isAtHome(teslaMate);
  if (inverter && now - inverter.at >= SILENT_MS && now - fetchedAt <= MAX_SNAPSHOT_AGE_MS && !awayFromHome) {
    await lowerWithoutTelemetry({ wallCharge, teslaMate }, isMobileCharger, inverter.at);
  }
};

// Returns a function that stops the watch.
export const startDeviceWatch = (): (() => void) => {
  const timer = setInterval(() => {
    if (checking) return;
    checking = true;
    check()
      .catch((error: unknown) => console.error('Device watch error:', describeError(error)))
      .finally(() => { checking = false; });
  }, CHECK_EVERY_MS);
  return () => clearInterval(timer);
};
