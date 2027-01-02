/*
  # Author : Watchara Pongsri
  # [github/X-c0d3] https://github.com/X-c0d3/
  # Web Site: https://www.rockdevper.com
*/

import axios from 'axios';
import { AppConfig } from '../constants/Constants';
import { readCarIcons } from '../util/CarIcons';
import { describeError } from '../util/SafeError';
import { JSDOM } from 'jsdom';
import { createEmptyTeslaMate, TeslaMateResponse } from '../types/TeslaMateResponse';
import { Measurement, needsMeasuring } from '../util/DistanceCheck';
import { getActivePlace, placesStore } from './Places';
import { getDistanceKm, toLocalDateTimeTH } from '../util/Helper';

const notChargeStatus: string[] = ['offline', 'sleep'];
const chargingStatus: string[] = ['charging'];
let lastDistanceFromHomeKm: number | null = null;
let measured: Measurement | null = null;
let waypointName: string = '';
// Published over MQTT, so the text stays as Home Assistant already knows it; the web UI hides it.
export const UNKNOWN_ROAD = 'ไม่ทราบชื่อถนน';
const getRowValue = (document: Document, label: string): { value: string; tooltip: string } => {
  const rows = document.querySelectorAll('tbody tr');

  for (const row of rows) {
    const labelTd = row.querySelector('td.has-text-weight-medium');
    if (!labelTd) continue;

    if (labelTd.textContent?.trim() === label) {
      const valueTd = labelTd.nextElementSibling as HTMLElement | null;
      if (!valueTd) return { value: '', tooltip: '' };

      const tooltip = valueTd.querySelector('[data-tooltip]')?.getAttribute('data-tooltip') ?? '';
      const span = row.querySelector('span[id^="scheduled_start_time_"]');
      if (span && label === 'Scheduled Charging') {
        const dataDate = span.getAttribute('data-date') as any;
        const date = new Date(dataDate);
        return {
          value: date.toLocaleTimeString('en-US', {
            timeZone: 'Asia/Bangkok',
            hour: 'numeric',
            minute: '2-digit',
            second: '2-digit',
            hour12: true,
          }),
          tooltip: '',
        };
      }

      return {
        value: valueTd.textContent?.replace(/\s+/g, ' ').trim() ?? '',
        tooltip: tooltip.replace(/\s+/g, ' ').trim(),
      };
    }
  }

  return { value: '', tooltip: '' };
};

const parseLocation = (document: Document): { lat?: number; lng?: number } => {
  const input = document.querySelector('input[id^="position_"]') as HTMLInputElement | null;
  if (!input?.value) return {};

  const [lat, lng] = input.value.split(',').map(Number);

  return {
    lat: isFinite(lat) ? lat : undefined,
    lng: isFinite(lng) ? lng : undefined,
  };
};

const getDistanceFromHomeKm = (lat?: number, lng?: number): number | null => {
  if (lat === undefined || lng === undefined) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)
    || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const place = getActivePlace();
  return place && getDistanceKm({ lat, lon: lng }, { lat: place.lat, lon: place.lng });
};

// Null while OSRM works. Logged only on a change, because the car is polled every few seconds.
let osrmFailure: string | null = null;

const reportOsrmFailure = (reason: string): void => {
  // The last road name no longer matches the position.
  waypointName = UNKNOWN_ROAD;
  if (reason === osrmFailure) return;
  osrmFailure = reason;
  console.warn(`OSRM unavailable (${reason}); using straight-line distance until it recovers`);
};

const describeOsrmError = (error: unknown): string => {
  if (!axios.isAxiosError(error)) return 'unexpected error';
  const code = error.response?.data?.code;
  if (code === 'NoSegment') return 'NoSegment: no road near the car or home, probably outside the map';
  if (typeof code === 'string') return code;
  return error.response ? `HTTP ${error.response.status}` : error.code || 'no response';
};

const getPreferredDistanceFromHomeKm = async (lat?: number, lng?: number): Promise<number | null> => {
  const fallback = getDistanceFromHomeKm(lat, lng);
  if (fallback === null) return null;
  const { lat: homeLat, lng: homeLon } = getActivePlace()!;
  const radius = AppConfig.OSRM_MAX_SNAP_DISTANCE_METERS;
  const timeout = AppConfig.OSRM_TIMEOUT_MS;
  if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(timeout) || timeout <= 0) {
    console.warn('Invalid OSRM settings; using straight-line distance');
    return fallback;
  }

  try {
    const baseUrl = AppConfig.OSRM_URL.replace(/\/+$/, '');

    //console.log('OSRM request:', `${baseUrl}/route/v1/driving/${lng},${lat};${homeLon},${homeLat}`);
    const response = await axios.get<{
      code?: string;
      routes?: {
        distance?: number;
        legs?: {
          steps?: { name?: string }[];
        }[];
      }[];
      waypoints?: {
        distance?: number;
        name?: string;
      }[];
    }>(`${baseUrl}/route/v1/driving/${lng},${lat};${homeLon},${homeLat}`, {
      timeout,
      params: { overview: false, radiuses: `${radius};${radius}`, steps: false },
    });

    //console.log('OSRM response:', JSON.stringify(response.data, null, 2) || response.data);
    const { code, routes, waypoints } = response.data;
    const distance = routes?.[0]?.distance;

    // Limit snapping: a regional map must not pull distant coordinates onto its edge.
    if (code === 'Ok' && typeof distance === 'number' && Number.isFinite(distance)
      && distance >= 0 && waypoints?.length === 2
      && waypoints.every(point => typeof point.distance === 'number'
        && Number.isFinite(point.distance) && point.distance >= 0 && point.distance <= radius)) {
      if (osrmFailure !== null) {
        osrmFailure = null;
        console.log('OSRM is available again; using road distance');
      }
      waypointName = waypoints[0].name || UNKNOWN_ROAD;
      console.log('OSRM road name:', waypointName);
      return distance / 1000;
    }
    reportOsrmFailure('no usable route');
  } catch (error: unknown) {
    reportOsrmFailure(describeOsrmError(error));
  }
  return fallback;
};

const getModelName = (document: Document): string => {
  const modelElement = document.querySelector('.media-content .subtitle');
  return modelElement?.textContent?.replace(/\s+/g, ' ').trim() || '';
};

const extractTooltipsFromIcons = (document: Document): string[] => {
  const iconsDiv = document.querySelector('.icons.ml-5');
  if (!iconsDiv) return [];

  const tooltipElements = iconsDiv.querySelectorAll('[data-tooltip]');
  const tooltips = Array.from(tooltipElements)
    .filter((el) => !el.classList.contains('spinner'))
    .map((el) => el.getAttribute('data-tooltip')?.trim() || '')
    .filter((text) => text !== '');

  return tooltips;
};

const parseTeslaMateHtml = (dom: any): TeslaMateResponse => {
  const document = dom.window.document;

  const tesla = createEmptyTeslaMate();

  let r;

  // Status
  r = getRowValue(document, 'Status');
  tesla.status = r.value;

  //Remaining Time'
  r = getRowValue(document, 'Remaining Time');
  tesla.remaining_time = r.value;

  //Expected Finish Time
  r = getRowValue(document, 'Expected Finish Time');
  tesla.expected_finish_time = r.value;

  // Range (rated)
  r = getRowValue(document, 'Range (rated)');
  tesla.range_rated = parseFloat(r.value.replace('km', '')) || 0;

  //Charged
  r = getRowValue(document, 'Charged');
  tesla.charged = r.value;

  //Charger Power
  r = getRowValue(document, 'Charger Power');
  tesla.charger_power = r.value;

  r = getRowValue(document, 'Scheduled Charging');
  tesla.scheduled_charging = r.value;

  r = getRowValue(document, 'Charge Limit');
  tesla.charge_limit = parseInt(r.value.replace('%', ''), 10) || 0;

  // Range (est.)
  r = getRowValue(document, 'Range (est.)');
  tesla.range_estimated = parseFloat(r.value.replace('km', '')) || 0;

  // SOC + tooltip
  r = getRowValue(document, 'State of Charge');
  tesla.soc = parseInt(r.value.replace('%', ''), 10) || 0;
  tesla.estimated_range_100 = r.tooltip;

  // Outside temp
  r = getRowValue(document, 'Outside Temperature');
  tesla.temp_outside = parseFloat(r.value.replace('°C', '')) || 0;

  // Inside temp
  r = getRowValue(document, 'Inside Temperature');
  tesla.temp_inside = parseFloat(r.value.replace('°C', '')) || 0;

  // Mileage
  r = getRowValue(document, 'Mileage');
  tesla.mileage = parseInt(r.value.replace(/km|,/g, ''), 10) || -1;

  // Speed
  r = getRowValue(document, 'Speed');
  tesla.speed = r.value ? parseFloat(r.value.replace(/[^0-9.]/g, '')) : 0;

  // Version (inside the <a>)
  const versionLink = document.querySelector('a[href*="software-updates/version"]');
  if (versionLink) {
    tesla.version = versionLink.textContent?.trim() ?? '';
  }

  Object.assign(tesla, readCarIcons(extractTooltipsFromIcons(document)));

  const loc = parseLocation(document);
  tesla.lat = loc.lat;
  tesla.lng = loc.lng;
  tesla.distanceFromHomeKm = lastDistanceFromHomeKm;
  tesla.waypoint_name = waypointName;

  tesla.lastUpdate = toLocalDateTimeTH().replace(',', ' at');
  tesla.isOnline = !notChargeStatus.some(x => tesla?.status.toLowerCase().includes(x.toLowerCase()));
  tesla.isCharging = chargingStatus.some(x => tesla?.status.toLowerCase().includes(x.toLowerCase()));
  tesla.modelName = getModelName(document);

  return tesla;
};

const getTeslaMateInfo = async (): Promise<TeslaMateResponse | null> => {
  if (!AppConfig.TESLAMATE_URL) return null;
  try {
    const res = await axios.get(`${AppConfig.TESLAMATE_URL}`, {
      timeout: 5000,
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
      },
    });

    const dom = new JSDOM(res.data);
    const tesla = parseTeslaMateHtml(dom);
    const isMoving = typeof tesla.speed === 'number' && Number.isFinite(tesla.speed) && tesla.speed > 0;
    const place = getActivePlace();
    const from = place ? `${place.lat},${place.lng}` : '';
    const car = tesla.lat && tesla.lng ? { lat: tesla.lat, lon: tesla.lng } : null;
    const measure = needsMeasuring(measured, from, car, isMoving, placesStore.get().whileParked);
    if (measured?.from !== from) {
      lastDistanceFromHomeKm = null; // it was measured from another place
      measured = { from, at: null };
    }
    if (measure) {
      const distance = await getPreferredDistanceFromHomeKm(tesla.lat, tesla.lng);
      if (distance !== null) {
        lastDistanceFromHomeKm = Number(distance.toFixed(3));
        measured = { from, at: car };
      }
    }
    tesla.distanceFromHomeKm = lastDistanceFromHomeKm;
    return tesla;
  } catch (err) {
    console.error('TeslaMate request failed:', describeError(err));
    return null;
  }
};

export { getTeslaMateInfo };
