import fs from 'fs';
import path from 'path';
import { Places, SavedPlace } from '../types/Places';
import { describeError } from '../util/SafeError';

const MAX_PLACES = 20;
const MAX_NAME = 40;
const DEFAULT_RADIUS_M = 200; // less may miss a parked car when GPS is inaccurate
const MIN_RADIUS_M = 20;
const MAX_RADIUS_M = 2000;
const EMPTY: Places = { list: [], active: 0, solar: 0, radiusM: DEFAULT_RADIUS_M, whileParked: false };

const isCoordinate = (value: unknown, limit: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value !== 0 && Math.abs(value) <= limit;

// Returns a clean copy, or throws an error that the web UI can show.
export const validatePlaces = (raw: unknown): Places => {
  const { list, active, solar, radiusM = DEFAULT_RADIUS_M, whileParked = false } = (raw ?? {}) as Partial<Places>;
  if (!Array.isArray(list) || !list.length) throw new Error('keep at least one place');
  if (list.length > MAX_PLACES) throw new Error(`no more than ${MAX_PLACES} places`);
  const clean = list.map((item: Partial<SavedPlace> | null): SavedPlace => {
    const name = typeof item?.name === 'string' ? item.name.trim() : '';
    if (!name || name.length > MAX_NAME) throw new Error(`every place needs a name of up to ${MAX_NAME} characters`);
    if (!isCoordinate(item?.lat, 90) || !isCoordinate(item?.lng, 180)) throw new Error(`invalid location for "${name}"`);
    return { name, lat: item.lat, lng: item.lng };
  });
  if (new Set(clean.map(({ name }) => name)).size !== clean.length) throw new Error('two places have the same name');
  const isIndex = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) < clean.length;
  if (!isIndex(active) || !isIndex(solar)) throw new Error('choose the active place and the solar home');
  if (!Number.isInteger(radiusM) || radiusM < MIN_RADIUS_M || radiusM > MAX_RADIUS_M) throw new Error(`the radius must be ${MIN_RADIUS_M} to ${MAX_RADIUS_M} m`);
  if (typeof whileParked !== 'boolean') throw new Error('invalid value for "whileParked"');
  return { list: clean, active, solar, radiusM, whileParked };
};

// The saved places in data/places.json, empty until the first save. Kept apart from settings.json,
// where an older version would refuse the unknown key and turn charging control off.
export class PlacesStore {
  private places: Places | null = null;
  private canSave = true;

  constructor(private readonly filePath: string) {}

  get(): Places {
    return (this.places ??= this.load());
  }

  save(raw: unknown): Places {
    const next = validatePlaces(raw);
    this.get();
    if (!this.canSave) throw new Error('places.json is invalid; fix or delete it, then restart');
    const tempPath = `${this.filePath}.tmp`;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(tempPath, JSON.stringify(next, null, 2) + '\n');
      fs.renameSync(tempPath, this.filePath);
    } catch (error: unknown) {
      console.error('⚠️ Could not save places.json:', describeError(error));
      throw new Error('could not write places.json');
    }
    this.places = next;
    return next;
  }

  private load(): Places {
    try {
      return validatePlaces(JSON.parse(fs.readFileSync(this.filePath, 'utf8')));
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.canSave = false; // never overwrite what could not be read
        console.error(`⚠️ Cannot read places.json (${(error as Error).message}); no place is known, so Auto leaves charging alone until it is fixed or deleted`);
      }
      return EMPTY;
    }
  }
}
