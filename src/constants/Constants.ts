import path from 'path';
import dotenv from 'dotenv';
import fs from 'fs';
import { readFlag } from '../util/EnvFlag';

const rootPath = process.cwd();
const envLocalPath = path.resolve(rootPath, '.env.local');
const envPath = path.resolve(rootPath, '.env');

if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath });
  console.log('✅ Loaded: .env.local');
} else if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
  console.log('ℹ️ Loaded: .env');
} else {
  console.warn('⚠️ No .env or .env.local found');
}

// Set by `npm start`. The server works with the same car, so a development copy sends it no commands unless told otherwise.
const isDevelopment = readFlag(process.env.SOLARFLOW_DEV, false);

const AppConfig = {
  OSRM_URL: process.env.OSRM_URL || 'http://localhost:3002',
  OSRM_TIMEOUT_MS: Number(process.env.OSRM_TIMEOUT_MS || 2000),
  OSRM_MAX_SNAP_DISTANCE_METERS: Number(process.env.OSRM_MAX_SNAP_DISTANCE_METERS || 200),
  SOCKET_IO_URL: process.env.SOCKET_IO_URL,
  SOCKET_IO_EVENT: process.env.SOCKET_IO_EVENT,

  MQTT_BROKER: process.env.MQTT_BROKER,
  MQTT_USERNAME: process.env.MQTT_USERNAME,
  MQTT_PASSWORD: process.env.MQTT_PASSWORD,
  MQTT_TOPIC_BASE: process.env.MQTT_TOPIC_BASE,

  TESLA_WALLCONNECTOR_URL: process.env.TESLA_WALLCONNECTOR_URL,
  TESLAMATE_URL: process.env.TESLAMATE_URL,
  TESLAMATE_MQTT_TOPIC: process.env.TESLAMATE_MQTT_TOPIC || 'teslamate/cars/1', // on the same broker
  WEB_PASSWORD: process.env.WEB_PASSWORD,
  WEB_PORT: Number(process.env.WEB_PORT || 3080),

  TESLA_CLIENT_ID: process.env.TESLA_CLIENT_ID,
  TESLA_CLIENT_SECRET: process.env.TESLA_CLIENT_SECRET,
  TESLA_OAUTH_BASE: process.env.TESLA_OAUTH_BASE,
  TESLA_API_BASE: process.env.TESLA_API_BASE,
  TESLA_PROXY_BASE: process.env.TESLA_PROXY_BASE,
  TESLA_VIN: process.env.TESLA_VIN,
  TESLA_TOKEN_REFRESH: readFlag(process.env.TESLA_TOKEN_REFRESH, true), // false on a second copy: a refresh token works once
  TESLA_COMMANDS: readFlag(process.env.TESLA_COMMANDS, !isDevelopment), // charging commands, in Auto and Bypass

  LINE_TOKEN: process.env.LINE_TOKEN,
  LINE_SENDER_ID: process.env.LINE_SENDER_ID,

  TELEGRAM_API_KEY: process.env.TELEGRAM_API_KEY,
  TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID,

  HOME_LOCATION: process.env.HOME_LOCATION || undefined,
  HOME_RADIUS_KM: Number(process.env.HOME_RADIUS_KM || 0.2), // 200 meters; less may miss a parked car when GPS is inaccurate
};

export { AppConfig };
