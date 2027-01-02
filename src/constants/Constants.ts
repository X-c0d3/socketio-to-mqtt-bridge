import path from 'path';
import dotenv from 'dotenv';
import fs from 'fs';
import { connectionsFromEnv, SECRET_CONNECTIONS, withDefaults } from '../services/Connections';
import { settingsStore } from '../services/Settings';
import { readFlag } from '../util/EnvFlag';
import { registerSecrets } from '../util/LogBuffer';
import { hashPassword } from '../util/PasswordHash';

const rootPath = process.cwd();
const envLocalPath = path.resolve(rootPath, '.env.local');
const envPath = path.resolve(rootPath, '.env');

if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath });
  console.log('✅ Loaded: .env.local');
} else if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
  console.log('ℹ️ Loaded: .env');
}

// Set by `npm start`. The server works with the same car, so a development copy sends it no commands unless told otherwise.
const isDevelopment = readFlag(process.env.SOLARFLOW_DEV, false);

// Connections were in the environment before; they are copied into settings.json once, and then only that file counts.
if (!settingsStore.getConnections()) {
  const found = connectionsFromEnv(process.env);
  const password = process.env.WEB_PASSWORD;
  if (password) found.webPasswordHash = hashPassword(password);
  if (Object.keys(found).length) {
    try {
      settingsStore.saveConnections(found);
      console.log('✅ The connections from the environment are now in data/settings.json; the env file no longer needs them');
    } catch (error: unknown) {
      settingsStore.keepConnections(found);
      console.error('⚠️ The connections from the environment are used, but could not be saved in settings.json:', (error as Error).message);
    }
  }
}
const connections = () => withDefaults(settingsStore.getConnections() ?? {});
registerSecrets(() => SECRET_CONNECTIONS.map((key) => connections()[key] ?? ''));

// Read when used, so that a change in the web UI counts at once. '' when not set.
const AppConfig = {
  get OSRM_URL() { return connections().osrmUrl!; },
  get OSRM_TIMEOUT_MS() { return Number(connections().osrmTimeoutMs); },
  get OSRM_MAX_SNAP_DISTANCE_METERS() { return Number(connections().osrmMaxSnapMeters); },
  get SOCKET_IO_URL() { return connections().socketUrl ?? ''; },
  get SOCKET_IO_EVENT() { return connections().socketEvent ?? ''; },

  get MQTT_BROKER() { return connections().mqttBroker ?? ''; },
  get MQTT_USERNAME() { return connections().mqttUsername ?? ''; },
  get MQTT_PASSWORD() { return connections().mqttPassword ?? ''; },
  get MQTT_TOPIC_BASE() { return connections().mqttTopicBase ?? ''; },

  get TESLA_WALLCONNECTOR_URL() { return connections().wallConnectorUrl ?? ''; },
  get TESLAMATE_URL() { return connections().teslaMateUrl ?? ''; },
  get TESLAMATE_MQTT_TOPIC() { return connections().teslaMateTopic!; }, // on the same broker

  get TESLA_CLIENT_ID() { return connections().teslaClientId ?? ''; },
  get TESLA_CLIENT_SECRET() { return connections().teslaClientSecret ?? ''; },
  get TESLA_OAUTH_BASE() { return connections().teslaOauthBase!; },
  get TESLA_API_BASE() { return connections().teslaApiBase!; },
  get TESLA_PROXY_BASE() { return connections().teslaProxyBase ?? ''; },
  get TESLA_VIN() { return connections().teslaVin ?? ''; },

  get TELEGRAM_API_KEY() { return connections().telegramApiKey ?? ''; },
  get TELEGRAM_CHAT_ID() { return connections().telegramChatId ?? ''; },

  // Of this machine, not of the installation: a copy of the data folder must not take them along.
  WEB_PORT: Number(process.env.WEB_PORT || 3080),
  TESLA_TOKEN_REFRESH: readFlag(process.env.TESLA_TOKEN_REFRESH, true), // false on a second copy: a refresh token works once
  TESLA_COMMANDS: readFlag(process.env.TESLA_COMMANDS, !isDevelopment), // charging commands, in Auto and Bypass
};

export { AppConfig };
