import path from 'path';
import { AppConfig } from '../constants/Constants';
import { getBridgeStatus, statusEvents, updateCarPlace } from '../services/BridgeStatus';
import { rearmChargeCommand, sendWebCommand } from '../services/ChargeControl';
import { testConnection } from '../services/ConnectionTester';
import { energyMeter } from '../services/EnergyMeter';
import { fetchFtRate } from '../services/FtRate';
import { fetchHolidays } from '../services/HolidayPage';
import { history } from '../services/History';
import { placesStore } from '../services/Places';
import { settingsStore } from '../services/Settings';
import { tariffHistory } from '../services/TariffHistory';
import { ConnectionKey } from '../types/Connections';
import { logBuffer } from '../util/LogBuffer';
import { describeError } from '../util/SafeError';
import { createWebServer } from './Server';

// The bridge must keep running even if the web UI cannot start.
export const startWebServer = async (onConnectionsChanged: (changed: ConnectionKey[]) => void): Promise<void> => {
  const { WEB_PORT } = AppConfig;
  try {
    const app = await createWebServer({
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
      getHolidays: fetchHolidays,
      onSettingsChanged: (before, after, ftFrom) => tariffHistory.settingsChanged(before, after, ftFrom),
      onPlacesChanged: (places) => placesStore.save(places),
      onConnectionsChanged,
      testConnection,
      onChargeRequest: rearmChargeCommand,
      onCarCommand: sendWebCommand,
    });
    await app.listen({ port: WEB_PORT, host: '0.0.0.0' });
    console.log(`✅ Web UI: http://localhost:${WEB_PORT}${settingsStore.getConnections()?.webPasswordHash ? '' : ' (no login)'}`);
  } catch (error: unknown) {
    console.error('Web UI failed to start:', describeError(error));
  }
};
