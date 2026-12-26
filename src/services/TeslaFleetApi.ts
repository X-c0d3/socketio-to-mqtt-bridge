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
let refreshTokenProcessRunning = false;

const teslaProxyDomain = (endpoint: string) => `${AppConfig.TESLA_PROXY_BASE}/api/1/vehicles/${AppConfig.TESLA_VIN}/${endpoint}`;
const teslaOauthDomain = () => `${AppConfig.TESLA_OAUTH_BASE}/oauth2/v3/token`;

export const initialFleetAPIConfig = async (): Promise<any> => {
  if (!(await fs.pathExists(TOKEN_PATH))) {
    throw new Error('token.json not found');
  }

  let config = await fs.readJson(TOKEN_PATH);

  currentAccessToken = config.access_token;
  currentRefreshToken = config.refresh_token;
  accessTokenExpiresAt = config.expires_at;
  dailyCounter = config.dailyCounter;

  return config;
};

export const updateCommandCounter = async (counter: number): Promise<void> => {
  if (!(await fs.pathExists(TOKEN_PATH))) {
    throw new Error('token.json not found');
  }
  dailyCounter = counter;

  const now = new Date();
  let config = await fs.readJson(TOKEN_PATH);
  config.dailyCounter = counter;
  config.lastUpdate = now.toISOString();
  await saveToken(config);
};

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

export const getValidToken = async (): Promise<string> => {
  const REFRESH_BEFORE_MS = 30 * 60 * 1000; // refresh token 30 minutes before expiration
  // Check token expiration
  if (Date.now() < accessTokenExpiresAt - REFRESH_BEFORE_MS) {
    return currentAccessToken;
  }

  try {
    if (!refreshTokenProcessRunning) {
      refreshTokenProcessRunning = true;
      await sendTelegramNotify('Access token has expired → Refresh...');
      await refreshToken();
      await initialFleetAPIConfig();
      await sendTelegramNotify('Refresh success! Expires at: ' + dateToLocalDateTimeTH(new Date(accessTokenExpiresAt)));
      refreshTokenProcessRunning = false;
    }

    return currentAccessToken;
  } catch (error: any) {
    refreshTokenProcessRunning = false;
    throw error;
  }
};

export const refreshToken = async (): Promise<TokenFleetTokenResponse> => {
  try {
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

    const now = new Date();
    const tokenData = {
      access_token: newToken.access_token,
      refresh_token: newToken.refresh_token || currentRefreshToken,
      expires_in: newToken.expires_in,
      id_token: newToken.id_token,
      expires_at: Date.now() + newToken.expires_in * 1000,
      dailyCounter: dailyCounter,
      lastUpdate: now.toISOString(),
    };

    await saveToken(tokenData);

    return newToken;
  } catch (error: any) {
    await sendTelegramNotify('Token refresh failed: ' + describeError(error));
    if (error.response?.data?.error === 'login_required' || error.response?.data?.error === 'invalid_grant') {
      await sendTelegramNotify('refresh_token is expired or invalid. Run the OAuth flow again (authorize in a browser).');
    }

    throw error;
  }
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