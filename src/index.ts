/*
  # Author : Watchara Pongsri
  # [github/X-c0d3] https://github.com/X-c0d3/
  # Web Site: https://www.rockdevper.com
*/

import './util/CaptureConsole';
import net from 'net';
import path from 'path';
import io from 'socket.io-client';
import mqtt, { MqttClient } from 'mqtt';
import { AppConfig } from './constants/Constants';
import { carOpenings, publishStatus, recordBattery, recordInverter, recordMaxSky, recordPowerBackup, setMqttConnected, setSocketConnected } from './services/BridgeStatus';
import { createChargeCompleteNotifier } from './services/ChargeCompleteNotifier';
import { getFleetApiCounter, solarChargingControl } from './services/ChargeControl';
import { startDeviceWatch } from './services/DeviceWatch';
import { energyMeter } from './services/EnergyMeter';
import { fetchFtRate } from './services/FtRate';
import { fetchHolidays } from './services/HolidayPage';
import { createLowBatteryNotifier } from './services/LowBatteryNotifier';
import { parseMaxSky } from './services/MaxSky';
import { ConnectionKey } from './types/Connections';
import { isAtHome } from './services/Places';
import { settingsStore } from './services/Settings';
import { TariffWatch } from './services/TariffWatch';
import { startTokenRenewal } from './services/TeslaFleetApi';
import { getLatestTeslaSnapshot, refreshTeslaSnapshot } from './services/TeslaSnapshot';
import { describeError } from './util/SafeError';
import { sendTelegramNotify } from './util/TelegramNotify';
import { waitAtMost } from './util/WaitAtMost';
import { startWebServer } from './web';

// Node gives each address of a host only 250 ms to connect. Telegram takes about 300 ms from
// Thailand, so without this every notification fails with ETIMEDOUT.
net.setDefaultAutoSelectFamilyAttemptTimeout(2000);

const HUAWEI_DEVICE_KEY = 'Huawei_SUN2000_10K_LC0';
const BATTERY_DEVICE_KEY = 'LVTOPSUN_BATTERY';
const POWER_BACKUP_DEVICE_KEY = 'PowerBackup'; // off-grid backup; shown in the web UI only
// The MaxSky solar charger reaches the broker without this bridge; it is only read, for the web UI.
const maxSkyTopic = () => `${AppConfig.MQTT_TOPIC_BASE}/SOLAR_OF_THINGS/state`;
// Tesla services may delay an inverter publish by at most this long per step.
const TESLA_WAIT_MS = 2500;
const CONTROL_WAIT_MS = 1000;
const MAX_SNAPSHOT_AGE_MS = 15000;

const lastPublishTime: Record<string, number> = {};
const checkLowBattery = createLowBatteryNotifier(sendTelegramNotify);
const checkChargeComplete = createChargeCompleteNotifier((message) => void sendTelegramNotify(message));
const BATTERY_MAX_AGE_MS = 60000;
let batteryDischargePower = 0;
let batteryChargePower = 0;
let batteryUpdatedAt = 0;

let mqttClient: MqttClient | null = null;
let socket: ReturnType<typeof io> | null = null;

// Also replaces a running connection after a change in the web UI. Late events of the old one are ignored.
const connectMqtt = (): void => {
  mqttClient?.end(true);
  mqttClient = null;
  carOpenings.clear();
  setMqttConnected(false);
  if (!AppConfig.MQTT_BROKER) return;

  const client = mqtt.connect(AppConfig.MQTT_BROKER, {
    username: AppConfig.MQTT_USERNAME || undefined,
    password: AppConfig.MQTT_PASSWORD || undefined,
    clientId: 'socketio_mqtt_bridge_' + Math.random().toString(16).slice(2, 10),
    reconnectPeriod: 5000,
  });
  mqttClient = client;

  client.on('connect', () => {
    if (client !== mqttClient) return;
    console.log('Connected to MQTT broker');
    setMqttConnected(true);
    client.subscribe(maxSkyTopic(), (err) => {
      if (err) console.warn('MaxSky subscription failed:', err.message);
    });
    client.subscribe(carOpenings.topics(), (err) => {
      if (err) console.warn('TeslaMate subscription failed:', err.message);
    });
  });
  client.on('message', (topic, message, packet) => {
    if (client !== mqttClient) return;
    // Retained ones count here: TeslaMate sends these only on a change.
    if (carOpenings.record(topic, message.toString())) {
      publishStatus();
      return;
    }
    // A retained message may be old; the next live one follows within seconds.
    if (topic !== maxSkyTopic() || packet.retain) return;
    const values = parseMaxSky(message.toString());
    if (values) recordMaxSky(values);
  });
  client.on('close', () => {
    if (client !== mqttClient) return;
    carOpenings.clear();
    setMqttConnected(false);
  });
  client.on('error', (err) => console.error('MQTT error:', err.message));
};

const connectSocket = (): void => {
  socket?.close();
  socket = null;
  setSocketConnected(false);
  if (!AppConfig.SOCKET_IO_URL || !AppConfig.SOCKET_IO_EVENT) return;

  const client = io(AppConfig.SOCKET_IO_URL, {
    path: '/socket.io/',
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    timeout: 20000,
    forceNew: true, // otherwise a changed event name would reuse the closed connection
  });
  socket = client;

  client.on('connect', () => {
    if (client !== socket) return;
    console.log('Connected to Socket.IO server');
    setSocketConnected(true);
  });
  client.on('disconnect', () => {
    if (client !== socket) return;
    console.log('Disconnected from Socket.IO');
    setSocketConnected(false);
  });
  client.io.on('error', (err: any) => console.error('Engine.IO level error:', err));
  client.on('connect_error', (err: any) => {
    console.error('Connect error details:', err);
    console.error('Message:', err.message);
    if (err.description) console.error('Description:', err.description);
    if (err.data) console.error('Data:', err.data);
  });
  client.on(AppConfig.SOCKET_IO_EVENT, (data: any) => {
    if (client !== socket) return;
    handleTelemetry(data).catch((err: unknown) => console.error('Telemetry error:', describeError(err)));
  });
};

const SOCKET_KEYS: ConnectionKey[] = ['socketUrl', 'socketEvent'];
const MQTT_KEYS: ConnectionKey[] = ['mqttBroker', 'mqttUsername', 'mqttPassword', 'mqttTopicBase', 'teslaMateTopic'];
// Everything else is read when it is used.
const connectionsChanged = (changed: ConnectionKey[]): void => {
  if (changed.some((key) => MQTT_KEYS.includes(key))) connectMqtt();
  if (changed.some((key) => SOCKET_KEYS.includes(key))) connectSocket();
};

const updateBattery = (deviceState: any): void => {
  const { soc, energy, isCharging, isDischarging } = deviceState;
  // need to add SOC in condition when battery less than 90%
  batteryDischargePower = isDischarging && soc < 90 ? Math.abs(energy) : 0;
  batteryChargePower = isCharging && Number.isFinite(energy) ? Math.abs(energy) : 0;
  batteryUpdatedAt = Date.now();

  void checkLowBattery(soc, settingsStore.get().lowBatteryAlert, Date.now());
};

const addTeslaData = async (data: any): Promise<any> => {
  await waitAtMost(refreshTeslaSnapshot(), TESLA_WAIT_MS);
  const { wallCharge, teslaMate, isMobileCharger, fetchedAt } = getLatestTeslaSnapshot();
  const enriched = { ...data, tesla: { wallCharge, teslaMate, fleetApiCounter: 0 } };

  if (teslaMate && Date.now() - fetchedAt <= MAX_SNAPSHOT_AGE_MS) checkChargeComplete(teslaMate, Date.now());

  // Control only charging at home, and never from outdated Tesla data.
  const outsideCharging = !!teslaMate?.isCharging && !isAtHome(teslaMate);
  if (outsideCharging) return enriched;
  if (Date.now() - fetchedAt > MAX_SNAPSHOT_AGE_MS) {
    // Home Assistant shows this counter; a slow Tesla service must not make it drop to 0.
    enriched.tesla.fleetApiCounter = getFleetApiCounter();
    return enriched;
  }

  const battery = {
    dischargeW: batteryDischargePower,
    // Never raise the current because of an outdated reading.
    chargeW: Date.now() - batteryUpdatedAt < BATTERY_MAX_AGE_MS ? batteryChargePower : 0,
  };
  const counter = await waitAtMost(solarChargingControl(enriched, battery, isMobileCharger), CONTROL_WAIT_MS);
  enriched.tesla.fleetApiCounter = counter ?? getFleetApiCounter();
  return enriched;
};

const handleTelemetry = async (data: any): Promise<void> => {
  const deviceKey = data?.deviceName?.replace(/[^a-zA-Z0-9]/g, '_');
  if (!deviceKey) return;

  // Throttle before enrichment so suppressed events make no HTTP requests.
  const now = Date.now();
  if (now - (lastPublishTime[deviceKey] || 0) < settingsStore.get().publishInterval) return;
  lastPublishTime[deviceKey] = now;

  // Tesla or battery failures must not stop the bridge from publishing.
  let payload = data;
  if (deviceKey === BATTERY_DEVICE_KEY) recordBattery(data);
  if (deviceKey === HUAWEI_DEVICE_KEY) recordInverter(data);
  if (deviceKey === POWER_BACKUP_DEVICE_KEY) recordPowerBackup(data);
  try {
    if (deviceKey === BATTERY_DEVICE_KEY) updateBattery(data.deviceState);
    if (deviceKey === HUAWEI_DEVICE_KEY) payload = await addTeslaData(data);
  } catch (err: unknown) {
    console.error(`Processing error for ${deviceKey}:`, describeError(err));
    if (deviceKey === HUAWEI_DEVICE_KEY) {
      const { wallCharge, teslaMate } = getLatestTeslaSnapshot();
      payload = { ...data, tesla: { wallCharge, teslaMate, fleetApiCounter: getFleetApiCounter() } };
    }
  }

  publishStatus();

  if (!mqttClient || !AppConfig.MQTT_TOPIC_BASE) return;
  const topic = `${AppConfig.MQTT_TOPIC_BASE}/${deviceKey}/state`;
  mqttClient.publish(topic, JSON.stringify(payload), { qos: 1, retain: true }, (err) => {
    if (err) console.error('Publish error:', err.message);
  });
};

connectMqtt();
connectSocket();
void startWebServer(connectionsChanged);
const stopDeviceWatch = startDeviceWatch();
const stopTokenRenewal = startTokenRenewal();

// Hourly, but it asks a website only once per period, or once a day while that fails.
const tariffWatch = new TariffWatch(path.join(process.cwd(), 'data', 'tariff-watch.json'), {
  now: Date.now, getSettings: () => settingsStore.get(), fetchFt: fetchFtRate, fetchHolidays, notify: sendTelegramNotify,
});
const checkTariff = () => void tariffWatch.check().catch((err: unknown) => console.error('Tariff check failed:', describeError(err)));
const tariffTimers = [setTimeout(checkTariff, 60 * 1000), setInterval(checkTariff, 60 * 60 * 1000)];

// Graceful shutdown
// Docker stops the container with SIGTERM.
const shutDown = (): void => {
  stopDeviceWatch();
  stopTokenRenewal();
  tariffTimers.forEach(clearTimeout);
  energyMeter.save();
  mqttClient?.end();
  socket?.disconnect();
  process.exit(0);
};
process.on('SIGINT', shutDown);
process.on('SIGTERM', shutDown);
