/*
  # Author : Watchara Pongsri
  # [github/X-c0d3] https://github.com/X-c0d3/
  # Web Site: https://www.rockdevper.com
*/

import axios from 'axios';
import fs from 'fs-extra';
import path from 'path';
import https from 'https';
import { AppConfig } from '../constants/Constants';
import { createTokenKeeper } from './TokenKeeper';
import { TokenFleetTokenResponse } from '../types/TokenFleetTokenResponse';
import { sendTelegramNotify } from '../util/TelegramNotify';
import { dateToLocalDateTimeTH, getAuthorHeader } from '../util/Helper';
import { describeError } from '../util/SafeError';

axios.defaults.httpsAgent = new https.Agent({ rejectUnauthorized: false });

// A hung request would otherwise block charging control forever.
const FLEET_TIMEOUT_MS = 30000;
const TOKEN_PATH = path.join(process.cwd(), 'data', 'token.json');

var currentAccessToken = '';
var currentRefreshToken = '';
var accessTokenExpiresAt = 0;
var dailyCounter = 0;
var tokenRefreshedAt = 0;
var lastUpdateAt = 0;
// Tokens that could not be written to disk. The previous refresh token is already used up, so these must not be lost.
var unsavedTokens: Partial<TokenFleetTokenResponse> | null = null;

const TOKEN_CHECK_MS = 60000;

// Token renewal and the command counter change the same file; one at a time, so neither undoes the other.
let tokenFileQueue: Promise<unknown> = Promise.resolve();
const withTokenFile = <T>(task: () => Promise<T>): Promise<T> => {
  const result = tokenFileQueue.then(task);
  tokenFileQueue = result.catch((): void => undefined); // the caller handles the error
  return result;
};

const teslaProxyDomain = (endpoint: string) => `${AppConfig.TESLA_PROXY_BASE}/api/1/vehicles/${AppConfig.TESLA_VIN}/${endpoint}`;
const teslaOauthDomain = () => `${AppConfig.TESLA_OAUTH_BASE}/oauth2/v3/token`;

const readTokenFile = async (): Promise<any> => {
  if (!(await fs.pathExists(TOKEN_PATH))) {
    throw new Error('token.json not found');
  }
  return { ...(await fs.readJson(TOKEN_PATH)), ...unsavedTokens };
};

export const initialFleetAPIConfig = (): Promise<any> => withTokenFile(async () => {
  const config = await readTokenFile();

  currentAccessToken = config.access_token;
  currentRefreshToken = config.refresh_token;
  accessTokenExpiresAt = config.expires_at;
  dailyCounter = config.dailyCounter ?? dailyCounter;
  // Both fields are written together, so their difference is the time of the last renewal.
  tokenRefreshedAt = config.expires_in ? config.expires_at - config.expires_in * 1000 : 0;
  lastUpdateAt = Date.parse(config.lastUpdate) || 0;

  return { ...config, dailyCounter };
});

export const updateCommandCounter = (counter: number): Promise<void> => withTokenFile(async () => {
  dailyCounter = counter;

  const now = new Date();
  const config = await readTokenFile();
  config.dailyCounter = counter;
  config.lastUpdate = now.toISOString();
  await saveToken(config);
  unsavedTokens = null;
  lastUpdateAt = now.getTime();
});

export const saveToken = async (configFile: any): Promise<void> => await fs.writeJson(TOKEN_PATH, configFile, { spaces: 2 });

export const getPartnerToken = async (): Promise<string> => {
  try {
    const response = await axios.post(
      `${AppConfig.TESLA_OAUTH_BASE}/oauth2/v3/token`,
      {
        grant_type: 'client_credentials',
        client_id: AppConfig.TESLA_CLIENT_ID,
        client_secret: AppConfig.TESLA_CLIENT_SECRET,
        scope: 'openid vehicle_device_data vehicle_cmds vehicle_charging_cmds',
        audience: AppConfig.TESLA_API_BASE,
      },
      {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      },
    );
    return response.data.access_token;
  } catch (error) {
    console.error('Error getting token:', describeError(error));
    throw error;
  }
};

const ensureFreshToken = createTokenKeeper({
  now: Date.now,
  // Without a stored expiry, renew at once.
  expiresAt: () => accessTokenExpiresAt || 0,
  reload: async () => {
    await initialFleetAPIConfig();
  },
  canRefresh: AppConfig.TESLA_TOKEN_REFRESH,
  refresh: async () => {
    await refreshToken();
  },
  notify: async (message) => {
    await sendTelegramNotify(message);
  },
  formatTime: (time) => dateToLocalDateTimeTH(new Date(time)),
});

// For the web UI: times only, never a token. Null before token.json has been read.
export const getFleetTokenInfo = () =>
  accessTokenExpiresAt
    ? { expiresAt: accessTokenExpiresAt, refreshedAt: tokenRefreshedAt || null, lastUpdateAt: lastUpdateAt || null, renewal: AppConfig.TESLA_TOKEN_REFRESH, failure: ensureFreshToken.getFailure() }
    : null;

export const getValidToken = async (): Promise<string> => {
  await ensureFreshToken();
  return currentAccessToken;
};

// Keeps the token valid without inverter data, a car at home, or an open web page.
export const startTokenRenewal = (): (() => void) => {
  if (!AppConfig.TESLA_TOKEN_REFRESH) console.log('ℹ️ Tesla token renewal is off (TESLA_TOKEN_REFRESH)');
  const check = async (): Promise<void> => {
    try {
      if (await fs.pathExists(TOKEN_PATH)) await ensureFreshToken();
    } catch {
      // The failed renewal is already logged, and control reports the expired token when it needs one.
    }
  };
  void check();
  const timer = setInterval(() => void check(), TOKEN_CHECK_MS);
  return () => clearInterval(timer);
};

export const refreshToken = async (): Promise<TokenFleetTokenResponse> => {
  const response = await axios.post<TokenFleetTokenResponse>(
    teslaOauthDomain(),
    new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: AppConfig.TESLA_CLIENT_ID || '',
      client_secret: AppConfig.TESLA_CLIENT_SECRET || '',
      refresh_token: currentRefreshToken || '',
    }),
    {
      timeout: FLEET_TIMEOUT_MS,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    },
  );

  const newToken = response.data;
  console.log('Refresh success!');

  const tokens = {
    access_token: newToken.access_token,
    refresh_token: newToken.refresh_token || currentRefreshToken,
    expires_in: newToken.expires_in,
    id_token: newToken.id_token,
    expires_at: Date.now() + newToken.expires_in * 1000,
  };
  // Use the new tokens even when they cannot be saved: the old refresh token no longer works.
  currentAccessToken = tokens.access_token;
  currentRefreshToken = tokens.refresh_token;
  accessTokenExpiresAt = tokens.expires_at;
  tokenRefreshedAt = tokens.expires_at - tokens.expires_in * 1000;
  unsavedTokens = tokens;

  try {
    await withTokenFile(async () => {
      const now = new Date();
      // The date in lastUpdate belongs to the counter; a renewal must not turn yesterday's count into today's.
      if (new Date(lastUpdateAt).toDateString() !== now.toDateString()) dailyCounter = 0;
      await saveToken({ ...tokens, dailyCounter, lastUpdate: now.toISOString() });
      unsavedTokens = null;
      lastUpdateAt = now.getTime();
    });
  } catch (error: unknown) {
    const message = `⚠️ The new Tesla token could not be saved to data/token.json: ${describeError(error)}. A restart now would need a new login.`;
    console.error(message);
    await sendTelegramNotify(message);
  }

  return newToken;
};

export const getVehicleData = async (): Promise<any> => {
  try {
    const response = await axios.get(teslaProxyDomain('vehicle_data'), getAuthorHeader(currentAccessToken));
    return response.data;
  } catch (error: any) {
    console.error('Error getting vehicle data:', describeError(error));
    return null;
  }
};

export const wakeUp = async (): Promise<any> => {
  try {
    const response = await axios.post(teslaProxyDomain('wake_up'), {}, getAuthorHeader(currentAccessToken));
    return response.data;
  } catch (error: any) {
    console.error('Error flashing lights:', describeError(error));
    throw error;
  }
};

//https://developer.tesla.com/docs/fleet-api/endpoints/vehicle-commands
export const setChargeCurrent = async (amps: number): Promise<boolean> => {
  try {
    const response = await axios.post(teslaProxyDomain('command/set_charging_amps'), { charging_amps: amps }, { ...getAuthorHeader(currentAccessToken), timeout: FLEET_TIMEOUT_MS });
    return response.data.response.result;
  } catch (error: any) {
    console.error('Error setting amps:', describeError(error));
    throw error;
  }
};

export const startCharged = async (): Promise<boolean> => {
  try {
    const response = await axios.post(teslaProxyDomain('command/charge_start'), {}, getAuthorHeader(currentAccessToken));
    return response.data.response.result;
  } catch (error: any) {
    console.error('Error setting amps:', describeError(error));
    throw error;
  }
};

export const stopCharged = async (): Promise<boolean> => {
  try {
    const response = await axios.post(teslaProxyDomain('command/charge_stop'), {}, getAuthorHeader(currentAccessToken));
    return response.data.response.result;
  } catch (error: any) {
    console.error('Error setting amps:', describeError(error));
    throw error;
  }
};

export const actuateTrunk = async (trunk: 'front' | 'rear'): Promise<boolean> => {
  try {
    const response = await axios.post(teslaProxyDomain('command/actuate_trunk'), { which_trunk: trunk }, getAuthorHeader(currentAccessToken));
    return response.data.response.result;
  } catch (error: any) {
    console.error('Error setting amps:', describeError(error));
    throw error;
  }
};

export const flashLights = async (): Promise<boolean> => {
  try {
    const { data } = await axios.post(teslaProxyDomain('command/flash_lights'), {}, getAuthorHeader(currentAccessToken));
    return data.response?.result;
  } catch (error: any) {
    console.error('Error flashing lights:', describeError(error));
    throw error;
  }
};