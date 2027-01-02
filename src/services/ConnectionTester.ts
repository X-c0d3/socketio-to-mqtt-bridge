import axios from 'axios';
import mqtt from 'mqtt';
import io from 'socket.io-client';
import { ConnectionKey, Connections, ConnectionTest, ConnectionTestResult } from '../types/Connections';
import { describeError } from '../util/SafeError';

const CONNECT_MS = 6000;
const LISTEN_MS = 8000; // devices send every few seconds
type Values = Partial<Connections>;

const testSocket = (values: Values): Promise<ConnectionTestResult> => new Promise((resolve) => {
  const socket = io(values.socketUrl!, { transports: ['websocket', 'polling'], reconnection: false, timeout: CONNECT_MS, forceNew: true });
  const devices = new Set<string>();
  let timer: NodeJS.Timeout;
  const finish = (ok: boolean, message: string): void => {
    clearTimeout(timer);
    socket.close();
    resolve({ ok, message, devices: [...devices] });
  };
  timer = setTimeout(() => finish(false, 'No answer from the Socket.IO server'), CONNECT_MS + 1000);
  socket.on('connect', () => {
    clearTimeout(timer);
    timer = setTimeout(() => (devices.size
      ? finish(true, `Connected; data from ${[...devices].join(', ')}`)
      : finish(false, `Connected, but no device sent "${values.socketEvent}" within ${LISTEN_MS / 1000} seconds. Check the event name`)), LISTEN_MS);
  });
  socket.on('connect_error', () => finish(false, 'Cannot reach the Socket.IO server'));
  socket.on(values.socketEvent!, (data: any) => {
    if (typeof data?.deviceName === 'string') devices.add(data.deviceName.replace(/[^a-zA-Z0-9]/g, '_'));
  });
});

const testMqtt = (values: Values): Promise<ConnectionTestResult> => new Promise((resolve) => {
  const client = mqtt.connect(values.mqttBroker!, {
    username: values.mqttUsername, password: values.mqttPassword,
    clientId: `solarflow_test_${Math.random().toString(16).slice(2, 10)}`, reconnectPeriod: 0, connectTimeout: CONNECT_MS,
  });
  let done = false;
  const finish = (ok: boolean, message: string): void => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    client.end(true);
    resolve({ ok, message });
  };
  const timer = setTimeout(() => finish(false, 'No answer from the MQTT broker'), CONNECT_MS + 1000);
  client.on('connect', () => finish(true, 'Connected to the MQTT broker'));
  client.on('error', (error) => finish(false, `The MQTT broker refused: ${error.message || (error as NodeJS.ErrnoException).code}`));
  client.on('close', () => finish(false, 'The MQTT broker closed the connection'));
});

const TESTS: Record<ConnectionTest, { needs: ConnectionKey[]; run: (values: Values) => Promise<ConnectionTestResult> }> = {
  socket: { needs: ['socketUrl', 'socketEvent'], run: testSocket },
  mqtt: { needs: ['mqttBroker'], run: testMqtt },
  teslaMate: { needs: ['teslaMateUrl'], run: async ({ teslaMateUrl }) => {
    const { data } = await axios.get(teslaMateUrl!, { timeout: CONNECT_MS });
    return /teslamate/i.test(String(data)) ? { ok: true, message: 'TeslaMate answers' } : { ok: false, message: 'Something answers there, but it is not TeslaMate' };
  } },
  wallConnector: { needs: ['wallConnectorUrl'], run: async ({ wallConnectorUrl }) => {
    const { data } = await axios.get(`${wallConnectorUrl}/api/1/vitals`, { timeout: CONNECT_MS });
    return typeof data?.contactor_closed === 'boolean' ? { ok: true, message: 'The Wall Connector answers' } : { ok: false, message: 'Something answers there, but it is not a Wall Connector' };
  } },
  telegram: { needs: ['telegramApiKey', 'telegramChatId'], run: async ({ telegramApiKey, telegramChatId }) => {
    await axios.post(`https://api.telegram.org/bot${telegramApiKey}/sendMessage`, { chat_id: telegramChatId, text: 'SolarFlow: test message' }, { timeout: 8000 });
    return { ok: true, message: 'Test message sent' };
  } },
  osrm: { needs: ['osrmUrl'], run: async ({ osrmUrl }) => {
    // Any answer of OSRM will do, also that this point is not on its map.
    const { data } = await axios.get(`${osrmUrl}/nearest/v1/driving/100.5018,13.7563`, { timeout: CONNECT_MS, validateStatus: (status) => status < 500 });
    return typeof data?.code === 'string' ? { ok: true, message: 'OSRM answers' } : { ok: false, message: 'Something answers there, but it is not OSRM' };
  } },
};

// Never changes anything, apart from the Telegram test message.
export const testConnection = async (test: ConnectionTest, values: Values): Promise<ConnectionTestResult> => {
  const { needs, run } = TESTS[test];
  if (needs.some((key) => !values[key])) return { ok: false, message: 'Fill in the fields first' };
  try {
    return await run(values);
  } catch (error: unknown) {
    return { ok: false, message: `No connection: ${describeError(error)}` };
  }
};
