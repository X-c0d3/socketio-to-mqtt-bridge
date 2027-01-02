import type { Places } from '../../src/types/Places';
import type { Status } from './bridge.svelte';
import { fixed } from './format';
import { t } from './i18n.svelte';

// The first place is suggested as "Home", which is shown in the language of the page.
export const placeName = (name: string): string => (name === 'Home' ? t('Home') : name);

// The list as edited in the settings: the position is one text, as Google Maps copies it.
export interface PlaceRows {
  rows: { id: number; name: string; position: string }[];
  active: number;
  solar: number;
  radiusM: number;
  whileParked: boolean;
}

const POSITION = /^\s*\(?\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*\)?\s*$/;
export const readPosition = (text: string): { lat: number; lng: number } | null => {
  const match = POSITION.exec(text);
  const lat = Number(match?.[1]);
  const lng = Number(match?.[2]);
  return match && lat && lng && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
};

let lastId = 0;
export const newRow = (name: string, position: string) => ({ id: ++lastId, name, position });

export const toRows = ({ list, active, solar, radiusM, whileParked }: Places): PlaceRows => ({
  rows: list.map(({ name, lat, lng }) => newRow(name, `${lat}, ${lng}`)), active, solar, radiusM, whileParked,
});
// The form does not submit while a position is invalid, so NaN never reaches the bridge.
export const fromRows = ({ rows, active, solar, radiusM, whileParked }: PlaceRows): Places => ({
  list: rows.map(({ name, position }) => ({ name: name.trim(), ...(readPosition(position) ?? { lat: NaN, lng: NaN }) })), active, solar, radiusM, whileParked,
});

const NEAR_KM = 0.003; // less is GPS noise
// By user decision shown while the car moves, and while it is parked only with the switch in the settings.
// At the active place itself there is nothing to show.
export const distanceText = (car: Status['car'], whileParked: boolean): string => {
  const km = car?.distanceFromHomeKm ?? null;
  const moving = (car?.speedKmh ?? 0) > 0;
  if (!car || km === null || km < NEAR_KM || (!moving && (!whileParked || car.atPlace === car.distanceFrom))) return '';
  return km < 1 ? `${Math.round(km * 1000)} m` : `${fixed(km)} km`;
};
