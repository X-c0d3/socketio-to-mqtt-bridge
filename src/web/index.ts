import path from 'path';
import { AppConfig } from '../constants/Constants';
import { getBridgeStatus, statusEvents, updateCarPlace } from '../services/BridgeStatus';
import { rearmChargeCommand, sendWebCommand } from '../services/ChargeControl';
import { energyMeter } from '../services/EnergyMeter';
import { fetchFtRate } from '../services/FtRate';
import { history } from '../services/History';
import { placesStore } from '../services/Places';
import { settingsStore } from '../services/Settings';
import { tariffHistory } from '../services/TariffHistory';
import { logBuffer } from '../util/LogBuffer';
import { describeError } from '../util/SafeError';
import { createWebServer } from './Server';

const MIN_PASSWORD_LENGTH = 8;

// The bridge must keep running even if the web UI cannot start.
export const startWebServer = async (): Promise<void> => {
  const { WEB_PASSWORD, WEB_PORT } = AppConfig;
  if (WEB_PASSWORD && WEB_PASSWORD.length < MIN_PASSWORD_LENGTH) {
    console.warn(`⚠️ Web UI is off: WEB_PASSWORD needs at least ${MIN_PASSWORD_LENGTH} characters. Remove it to use the UI without a login.`);
    return;
  }
  try {
    const app = await createWebServer({
      password: WEB_PASSWORD,
      staticDir: path.join(process.cwd(), 'dist', 'web'),
      settings: settingsStore,
      logs: logBuffer,
      statusEvents,
      getStatus: () => {
        updateCarPlace();
        return getBridgeStatus();
      },
      getHistory: () => history.all(),
      getEnergy: () => energyMeter.report(),
      getFtRate: fetchFtRate,
      onSettingsChanged: (before, after, ftFrom) => tariffHistory.settingsChanged(before, after, ftFrom),
      onPlacesChanged: (places) => placesStore.save(places),
      onChargeRequest: rearmChargeCommand,
      onCarCommand: sendWebCommand,
    });
    await app.listen({ port: WEB_PORT, host: '0.0.0.0' });
    console.log(`✅ Web UI: http://localhost:${WEB_PORT}${WEB_PASSWORD ? '' : ' (no login)'}`);
  } catch (error: unknown) {
    console.error('Web UI failed to start:', describeError(error));
  }
};
