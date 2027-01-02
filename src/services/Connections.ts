import { ConnectionKey, Connections, ConnectionsView, StoredConnections } from '../types/Connections';

export const CONNECTION_DEFAULTS: Partial<Connections> = {
  teslaMateTopic: 'teslamate/cars/1',
  teslaApiBase: 'https://fleet-api.prd.na.vn.cloud.tesla.com',
  teslaOauthBase: 'https://fleet-auth.prd.vn.cloud.tesla.com',
  teslaTokenRenewal: 'off',
  osrmUrl: 'http://localhost:3002',
  osrmTimeoutMs: '2000',
  osrmMaxSnapMeters: '200',
};
export const REQUIRED_CONNECTIONS: ConnectionKey[] = ['socketUrl', 'socketEvent', 'mqttBroker', 'mqttTopicBase'];
export const SECRET_CONNECTIONS: ConnectionKey[] = ['mqttPassword', 'teslaClientSecret', 'telegramApiKey'];

// Each check returns what is wrong, or ''.
type Check = (value: string) => string;
const url = (...protocols: string[]): Check => (value) => {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return `must be an address such as ${protocols[0]}//192.168.1.10`;
  }
  if (!protocols.includes(parsed.protocol) || !parsed.hostname) return `must start with ${protocols.map((protocol) => `${protocol}//`).join(' or ')}`;
  // The address is shown and logged, so a password must not be part of it.
  return parsed.username || parsed.password ? 'must not contain a user name or password' : '';
};
// The client secret and the refresh token are sent there.
const teslaUrl: Check = (value) => url('https:')(value)
  || (/\.tesla\.(com|cn)$/.test(new URL(value).hostname) ? '' : 'must be an address of Tesla');
const pattern = (expression: RegExp, message: string): Check => (value) => (expression.test(value) ? '' : message);
const text = pattern(/^[^\x00-\x1f\x7f]{1,500}$/, 'is too long or has invalid characters');
const topic = pattern(/^[^\s#+/][^\s#+]{0,200}$/, 'must be a topic without spaces, # or +');
const integer = (min: number, max: number): Check => (value) => (/^\d+$/.test(value) && Number(value) >= min && Number(value) <= max ? '' : `must be ${min} to ${max}`);

const CHECKS: Record<ConnectionKey, Check> = {
  socketUrl: url('http:', 'https:', 'ws:', 'wss:'),
  socketEvent: text,
  mqttBroker: url('mqtt:', 'mqtts:', 'ws:', 'wss:', 'tcp:', 'ssl:'),
  mqttUsername: text,
  mqttPassword: text,
  mqttTopicBase: topic,
  teslaMateUrl: url('http:', 'https:'),
  teslaMateTopic: topic,
  wallConnectorUrl: url('http:', 'https:'),
  teslaClientId: text,
  teslaClientSecret: text,
  teslaVin: pattern(/^[\w-]{5,40}$/, 'must be the 17 characters of the car'),
  teslaProxyBase: url('https:', 'http:'),
  teslaApiBase: teslaUrl,
  teslaOauthBase: teslaUrl,
  teslaTokenRenewal: pattern(/^(on|off)$/, 'must be on or off'),
  telegramApiKey: pattern(/^[\w:-]{10,200}$/, 'must be the token from BotFather'),
  telegramChatId: pattern(/^(-?\d+|@\w+)$/, 'must be a number or @channel'),
  osrmUrl: url('http:', 'https:'),
  osrmTimeoutMs: integer(100, 30000),
  osrmMaxSnapMeters: integer(1, 10000),
};
export const CONNECTION_KEYS = Object.keys(CHECKS) as ConnectionKey[];

const clean = (key: ConnectionKey, value: string): string => {
  if (key === 'mqttPassword') return value;
  const trimmed = value.trim();
  return key === 'mqttTopicBase' || key === 'teslaMateTopic' || key.endsWith('Url') || key.endsWith('Base') ? trimmed.replace(/\/+$/, '') : trimmed;
};

// Returns the stored values with the changes, or throws an error that the web UI can show. Empty text removes a value.
export const changeConnections = (stored: StoredConnections, changes: unknown): StoredConnections => {
  if (typeof changes !== 'object' || changes === null || Array.isArray(changes)) throw new Error('Expected a JSON object');
  const next: StoredConnections = { ...stored };
  for (const [name, raw] of Object.entries(changes)) {
    const key = CONNECTION_KEYS.find((known) => known === name);
    if (!key) throw new Error(`unknown connection setting "${name}"`);
    if (typeof raw !== 'string') throw new Error(`"${key}" must be text`);
    const value = clean(key, raw);
    if (!value) {
      delete next[key];
      continue;
    }
    const problem = CHECKS[key](value);
    if (problem) throw new Error(`"${key}" ${problem}`);
    next[key] = value;
  }
  return next;
};

// The part of settings.json. A wrong value is left out, so the others still work.
export const readConnections = (raw: unknown): StoredConnections => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  let result: StoredConnections = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'webPasswordHash') {
      if (typeof value === 'string') result.webPasswordHash = value;
      continue;
    }
    try {
      result = changeConnections(result, { [key]: value });
    } catch (error: unknown) {
      console.warn(`⚠️ settings.json, connections: ${(error as Error).message}`);
    }
  }
  return result;
};

export const withDefaults = (stored: StoredConnections): Partial<Connections> => ({ ...CONNECTION_DEFAULTS, ...stored });

export const missingConnections = (stored: StoredConnections): ConnectionKey[] => REQUIRED_CONNECTIONS.filter((key) => !stored[key]);

export const viewConnections = (stored: StoredConnections): ConnectionsView => {
  const values: Partial<Connections> = {};
  for (const key of CONNECTION_KEYS) if (!SECRET_CONNECTIONS.includes(key) && stored[key]) values[key] = stored[key];
  return { values, defaults: CONNECTION_DEFAULTS, secretsSet: SECRET_CONNECTIONS.filter((key) => stored[key]) };
};

const ENV_NAMES: Record<string, ConnectionKey> = {
  SOCKET_IO_URL: 'socketUrl', SOCKET_IO_EVENT: 'socketEvent',
  MQTT_BROKER: 'mqttBroker', MQTT_USERNAME: 'mqttUsername', MQTT_PASSWORD: 'mqttPassword', MQTT_TOPIC_BASE: 'mqttTopicBase',
  TESLAMATE_URL: 'teslaMateUrl', TESLAMATE_MQTT_TOPIC: 'teslaMateTopic', TESLA_WALLCONNECTOR_URL: 'wallConnectorUrl',
  TESLA_CLIENT_ID: 'teslaClientId', TESLA_CLIENT_SECRET: 'teslaClientSecret', TESLA_VIN: 'teslaVin', TESLA_PROXY_BASE: 'teslaProxyBase',
  TESLA_API_BASE: 'teslaApiBase', TESLA_OAUTH_BASE: 'teslaOauthBase',
  TELEGRAM_API_KEY: 'telegramApiKey', TELEGRAM_CHAT_ID: 'telegramChatId',
  OSRM_URL: 'osrmUrl', OSRM_TIMEOUT_MS: 'osrmTimeoutMs', OSRM_MAX_SNAP_DISTANCE_METERS: 'osrmMaxSnapMeters',
};

// The values of an installation from before these settings moved out of the environment.
export const connectionsFromEnv = (env: Record<string, string | undefined>): StoredConnections => {
  let result: StoredConnections = {};
  for (const [name, key] of Object.entries(ENV_NAMES)) {
    let value = env[name];
    if (!value) continue;
    if (key === 'socketUrl' && !value.includes('://')) value = `http://${value}`;
    if (key === 'mqttBroker' && /\/\/[^/]*@/.test(value)) {
      try {
        const broker = new URL(value);
        result = changeConnections(result, { mqttUsername: decodeURIComponent(broker.username), mqttPassword: decodeURIComponent(broker.password) });
        broker.username = broker.password = '';
        value = broker.toString();
      } catch {
        // Reported below.
      }
    }
    try {
      result = changeConnections(result, { [key]: value });
    } catch {
      console.warn(`⚠️ ${name} could not be taken over; enter it in the settings of the web UI`); // the value may be secret
    }
  }
  return result;
};
