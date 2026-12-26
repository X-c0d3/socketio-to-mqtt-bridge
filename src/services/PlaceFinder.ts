import { Place, Position, ReverseAnswer } from '../types/Place';
import { describeError } from '../util/SafeError';

const MOVED_KM = 0.2;
const MIN_INTERVAL_MS = 15000;
const NEARBY_KM = 1; // large sites are measured to their middle
const OUTDATED_KM = 1; // an older answer says nothing about where the car is now
const RETRY_MS = [60000, 5 * 60000, 15 * 60000];

const distanceKm = (a: Position, b: Position): number =>
  Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180)) * 111.2;

// The same level is under a different key from province to province, so the names decide.
export const describeArea = (address: Record<string, string> = {}): string => {
  const values = Object.values(address);
  const pick = (pattern: RegExp) => values.find((value) => pattern.test(value));
  const parts = [
    pick(/^(ตำบล|แขวง)/) ?? address.city_district ?? address.village,
    pick(/^(อำเภอ|เขต)/) ?? address.town ?? address.county,
    pick(/^(จังหวัด|กรุงเทพ)/) ?? address.province ?? address.state ?? address.city,
  ];
  return [...new Set(parts.filter(Boolean))].join(' ');
};

export const describePlace = (nearest: ReverseAnswer, poi: ReverseAnswer, from: Position): Place => {
  const poiAt = { lat: Number(poi.lat), lng: Number(poi.lon) };
  return {
    road: nearest.address?.road ?? '',
    near: poi.name && distanceKm(from, poiAt) <= NEARBY_KM ? poi.name : '',
    area: describeArea(nearest.address),
  };
};

// Finds the names around the car. `position` is null whenever it must not leave this machine
// (at home, or home is unknown); that also forgets the last answer.
export const createPlaceFinder = (
  reverse: (position: Position, layer: 'address' | 'poi') => Promise<ReverseAnswer>,
  now: () => number = Date.now,
) => {
  let answer: { place: Place; at: Position } | null = null;
  let asked: Position | null = null;
  let nextAt = 0;
  let failures = 0;
  let busy = false;
  let trip = 0;

  const update = async (position: Position | null): Promise<void> => {
    if (!position) {
      if (answer || busy) trip++;
      answer = asked = null;
      return;
    }
    if (busy || now() < nextAt || (asked && distanceKm(asked, position) < MOVED_KM)) return;
    busy = true;
    const startedTrip = trip;
    try {
      const nearest = await reverse(position, 'address');
      if (startedTrip !== trip) return;
      const poi = await reverse(position, 'poi');
      if (startedTrip !== trip) return;
      answer = { place: describePlace(nearest, poi, position), at: position };
      asked = position;
      failures = 0;
      nextAt = now() + MIN_INTERVAL_MS;
    } catch (error) {
      nextAt = now() + RETRY_MS[Math.min(failures, RETRY_MS.length - 1)];
      if (failures++ === 0) console.warn('⚠️ Place name lookup failed:', describeError(error));
    } finally {
      busy = false;
      nextAt = Math.max(nextAt, now() + MIN_INTERVAL_MS);
    }
  };

  const get = (position: Position | null): Place | null =>
    answer && position && distanceKm(answer.at, position) <= OUTDATED_KM ? answer.place : null;

  return { update, get };
};
