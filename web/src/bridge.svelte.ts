import type { CarCommand } from '../../src/types/CarCommand';
import type { Connections, ConnectionsView, ConnectionTest, ConnectionTestResult, SetupState } from '../../src/types/Connections';
import type { Places } from '../../src/types/Places';
import type { PastRates } from '../../src/types/Settings';
import type { FtRate } from '../../src/types/FtRate';
import type { HolidayList } from '../../src/types/HolidayList';
import type { CarOpenings } from '../../src/types/CarOpenings';
import { t } from './i18n.svelte';
import type { HistoryPoint } from '../../src/services/History';
import type { EnergyReport } from '../../src/types/Energy';
import type { AutoState } from '../../src/types/AutoState';
import type { Settings } from '../../src/types/Settings';

export type { HistoryPoint, Settings };
export interface LogEntry {
  id: number;
  time: number;
  level: 'info' | 'warn' | 'error';
  text: string;
}
export interface Status {
  time: number;
  uptimeS: number;
  mqttConnected: boolean;
  socketConnected: boolean;
  inverter: { gridKw: number | null; pvKw: number | null; state: Record<string, unknown>; device: Record<string, unknown>; at: number } | null;
  battery: { soc: number | null; powerW: number | null; isDischarging: boolean; state: Record<string, unknown>; device: Record<string, unknown>; at: number } | null;
  maxSky: { values: Record<string, number | string>; at: number } | null;
  powerBackup: { ac: Record<string, unknown>; charger: Record<string, unknown>; at: number } | null;
  car: {
    name: string;
    status: string;
    soc: number;
    chargeLimit: number;
    rangeKm: number;
    distanceFromHomeKm: number | null;
    distanceFrom: string; // the active place
    remainingTime: string;
    insideC: number;
    outsideC: number;
    mileageKm: number;
    isLocked: boolean;
    pluggedIn: boolean;
    online: boolean;
    doorsOpen: boolean | null;
    windowsOpen: boolean | null;
    openings: CarOpenings;
    sentryMode: boolean | null;
    climateOn: boolean | null;
    version: string;
    lat: number | null;
    lng: number | null;
    speedKmh: number | null;
    road: string;
    atPlace: string; // the saved place where the car is, or ''
    place: { road: string; near: string; area: string } | null;
    chargerPower: string;
    charged: string;
    finishTime: string;
    at: number;
  } | null;
  charger: {
    charging: boolean;
    amps: number | null;
    volts: number | null;
    status: string;
    isMobileCharger: boolean;
    connected: boolean;
    hz: number | null;
    sessionWh: number | null;
    sessionS: number | null;
    handleC: number | null;
    boardC: number | null;
    uptimeS: number | null;
    alerts: number;
    at: number;
  } | null;
  auto: AutoState | null;
  commandsEnabled: boolean;
  commands: { used: number; limit: number; reserved: number };
  fleetToken: { expiresAt: number; refreshedAt: number | null; lastUpdateAt: number | null; renewal: boolean; failure: { attempts: number; retryAt: number } | null } | null;
  settings: Settings;
  settingsError: string | null;
  pastRates: PastRates[]; // of finished bills
  places: Places;
  setup: SetupState;
  loginRequired: boolean;
}

const MAX_LOGS = 1000;

export const bridge = $state({
  session: 'checking' as 'checking' | 'out' | 'in',
  connected: false,
  status: null as Status | null,
  clockOffset: 0, // server time minus browser time
});
export const logStore = $state({ entries: [] as LogEntry[] });

let source: EventSource | null = null;

const disconnect = () => {
  source?.close();
  source = null;
  bridge.connected = false;
};

const connect = () => {
  disconnect();
  source = new EventSource('/api/events');
  source.addEventListener('open', () => (bridge.connected = true));
  source.addEventListener('status', (event) => {
    const status = JSON.parse(event.data) as Status;
    bridge.clockOffset = status.time - Date.now();
    bridge.status = status;
  });
  source.addEventListener('logs', (event) => {
    const incoming = JSON.parse(event.data) as LogEntry[];
    const last = logStore.entries.at(-1);
    // A lower id means the bridge restarted and is numbering from the beginning.
    const restarted = !!last && incoming[0].id <= last.id;
    logStore.entries = (restarted ? incoming : [...logStore.entries, ...incoming]).slice(-MAX_LOGS);
  });
  source.addEventListener('error', () => {
    bridge.connected = false;
    // EventSource stops for good on an HTTP error, such as an expired session.
    if (source?.readyState === EventSource.CLOSED) setTimeout(checkSession, 3000);
  });
};

const request = async (method: string, url: string, body?: unknown): Promise<Response> => {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 401 && url !== '/api/login') {
    disconnect();
    bridge.session = 'out';
  }
  return response;
};

export const checkSession = async (): Promise<void> => {
  try {
    const response = await request('GET', '/api/status');
    if (response.status === 401) return;
    if (!response.ok) throw new Error();
    bridge.status = await response.json();
    bridge.session = 'in';
    connect();
  } catch {
    setTimeout(checkSession, 3000);
  }
};

export const clearLogs = async (): Promise<boolean> => {
  try {
    const response = await request('DELETE', '/api/logs');
    if (response.ok) logStore.entries = [];
    return response.ok;
  } catch {
    return false;
  }
};

const fetchHistory = async (): Promise<HistoryPoint[] | null> => {
  try {
    const response = await request('GET', '/api/history');
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
};

// Several charts show the same points, so those that ask at about the same time share one answer.
const SHARE_HISTORY_MS = 20000;
let sharedHistory: { at: number; points: Promise<HistoryPoint[] | null> } | null = null;
export const loadHistory = async (): Promise<HistoryPoint[] | null> => {
  if (!sharedHistory || Date.now() - sharedHistory.at >= SHARE_HISTORY_MS) sharedHistory = { at: Date.now(), points: fetchHistory() };
  const current = sharedHistory;
  const points = await current.points;
  if (!points && sharedHistory === current) sharedHistory = null; // do not keep a failure
  return points;
};

export const loadEnergy = async (): Promise<EnergyReport | null> => {
  try {
    const response = await request('GET', '/api/energy');
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
};

// Returns an error message, or null on success.
export const login = async (password: string): Promise<string | null> => {
  try {
    const response = await request('POST', '/api/login', { password });
    if (response.ok) {
      await checkSession();
      return null;
    }
    return response.status === 429 ? t('Too many attempts. Wait 1 minute and try again.') : t('Wrong password');
  } catch {
    return t('Cannot reach the bridge');
  }
};

export const logout = async (): Promise<void> => {
  try {
    await request('POST', '/api/logout');
  } finally {
    disconnect();
    logStore.entries = [];
    bridge.status = null;
    bridge.session = 'out';
  }
};

export const loadFtRate = async (utility: Settings['utility']): Promise<FtRate | { error: string }> => {
  try {
    const response = await request('GET', `/api/ft-rate?utility=${utility}`);
    return await response.json();
  } catch {
    return { error: t('Cannot reach the bridge') };
  }
};

// Returns an error message, or null when the car accepted the command.
export const sendCarCommand = async (command: CarCommand): Promise<string | null> => {
  try {
    const response = await request('POST', '/api/car-command', { command });
    return response.ok ? null : (await response.json()).error ?? t('Command failed');
  } catch {
    return t('Cannot reach the bridge');
  }
};

export const savePlaces = async (places: Places): Promise<string | null> => {
  try {
    const response = await request('PUT', '/api/places', places);
    const body = await response.json();
    if (!response.ok) return body.error ?? t('Could not save');
    if (bridge.status) bridge.status.places = body;
    return null;
  } catch {
    return t('Cannot reach the bridge');
  }
};

export const saveSettings = async (patch: Partial<Settings> & { ftFrom?: string }): Promise<string | null> => {
  try {
    const response = await request('PATCH', '/api/settings', patch);
    const body = await response.json();
    if (!response.ok) return body.error ?? t('Could not save');
    if (bridge.status) bridge.status.settings = body;
    return null;
  } catch {
    return t('Cannot reach the bridge');
  }
};

const ask = async <T>(method: string, url: string, body?: unknown): Promise<T | { error: string }> => {
  try {
    const response = await request(method, url, body);
    const answer = await response.json();
    return response.ok ? answer : { error: answer.error ?? t('Could not save') };
  } catch {
    return { error: t('Cannot reach the bridge') };
  }
};
export const loadConnections = () => ask<ConnectionsView>('GET', '/api/connections');
export const loadHolidays = () => ask<HolidayList>('GET', '/api/holidays');
export const saveConnections = (changes: Partial<Connections>) => ask<ConnectionsView>('PATCH', '/api/connections', changes);
export const testConnection = (test: ConnectionTest, values: Partial<Connections>) =>
  ask<ConnectionTestResult>('POST', '/api/connections/test', { test, values });

// Returns an error message, or null on success.
export const savePassword = async (password: string, current: string): Promise<string | null> => {
  const answer = await ask<{ ok: true }>('POST', '/api/password', { password, current });
  if ('error' in answer) {
    if (answer.error === 'locked') return t('Too many attempts. Wait 1 minute and try again.');
    return ['invalid', 'wrong'].includes(answer.error) ? t('Wrong password') : answer.error;
  }
  if (bridge.status) {
    bridge.status.setup.passwordSet = !!password;
    bridge.status.loginRequired = !!password;
  }
  return null;
};
