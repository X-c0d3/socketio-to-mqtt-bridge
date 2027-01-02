import path from 'path';
import { AppConfig } from '../constants/Constants';
import { SavedPlace } from '../types/Places';
import { TeslaMateResponse } from '../types/TeslaMateResponse';
import { getDistanceKm } from '../util/Helper';
import { PlacesStore } from './PlacesStore';

export const placesStore = new PlacesStore(path.join(process.cwd(), 'data', 'places.json'));

type Car = Pick<TeslaMateResponse, 'lat' | 'lng'>;
const isNear = (car: Car, place: SavedPlace): boolean =>
  getDistanceKm({ lat: car.lat!, lon: car.lng! }, { lat: place.lat, lon: place.lng }) < AppConfig.HOME_RADIUS_KM;

// The place from which the distance is measured.
export const getActivePlace = (): SavedPlace | null => {
  const { list, active } = placesStore.get();
  return list[active] ?? null;
};

// The saved place where the car is; '' when it is at none of them. Null: it cannot be told,
// because the position or every place is missing.
export const findPlace = (car: Car): string | null => {
  const { list } = placesStore.get();
  if (!car.lat || !car.lng || !list.length || !Number.isFinite(AppConfig.HOME_RADIUS_KM)) return null;
  return list.find((place) => isNear(car, place))?.name ?? '';
};

// At the home with the solar panels, whichever place is active: only there may Auto change the charging.
// A car without coordinates counts as at home. Without a known home it does not.
export const isAtHome = (car: Car | null): boolean => {
  if (!car?.lat || !car?.lng) return true;
  const { list, solar } = placesStore.get();
  return !!list[solar] && isNear(car, list[solar]);
};
