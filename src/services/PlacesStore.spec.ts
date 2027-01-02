import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { PlacesStore, validatePlaces } from './PlacesStore';

const tempFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'places-')), 'data', 'places.json');
const BANGKOK = { name: 'Home', lat: 13.7563, lng: 100.5018 };
const CHIANG_MAI = { name: 'Office', lat: 18.7883, lng: 98.9853 };

test('there is no place before the first save, and saved places survive a restart', () => {
  const file = tempFile();
  const store = new PlacesStore(file);
  assert.deepEqual(store.get(), { list: [], active: 0, solar: 0, radiusM: 200, whileParked: false });
  const places = { list: [BANGKOK, CHIANG_MAI], active: 1, solar: 0, radiusM: 500, whileParked: true };
  store.save(places);
  assert.deepEqual(store.get(), places);
  assert.deepEqual(new PlacesStore(file).get(), places);
});

test('invalid places are refused and the saved ones stay', () => {
  const store = new PlacesStore(tempFile());
  const good = { list: [BANGKOK], active: 0, solar: 0, radiusM: 200, whileParked: false };
  store.save(good);
  for (const bad of [
    null, [], { list: [], active: 0, solar: 0 },
    { list: [BANGKOK], active: 1, solar: 0 }, { list: [BANGKOK], active: 0, solar: -1 }, { list: [BANGKOK], active: 0 },
    { list: [BANGKOK, BANGKOK], active: 0, solar: 0 }, { list: [{ ...BANGKOK, name: '  ' }], active: 0, solar: 0 },
    { list: [{ ...BANGKOK, lat: 91 }], active: 0, solar: 0 }, { list: [{ ...BANGKOK, lng: null }], active: 0, solar: 0 },
    { list: [{ ...BANGKOK, lat: '13.7' }], active: 0, solar: 0 }, { list: [null], active: 0, solar: 0 },
  ]) assert.throws(() => store.save(bad), Error, JSON.stringify(bad));
  assert.deepEqual(store.get(), good);
});

test('only the known fields are kept, and names are trimmed', () => {
  assert.deepEqual(validatePlaces({ list: [{ ...BANGKOK, name: ' Home ', extra: 1 }], active: 0, solar: 0, more: 2 }), { list: [BANGKOK], active: 0, solar: 0, radiusM: 200, whileParked: false });
  assert.throws(() => validatePlaces({ list: [BANGKOK], active: 0, solar: 0, whileParked: 1 }));
  for (const radiusM of [0, 19, 2001, 50.5, '200', null]) assert.throws(() => validatePlaces({ list: [BANGKOK], active: 0, solar: 0, radiusM }), Error, String(radiusM));
});

test('an unreadable file is not overwritten', () => {
  const file = tempFile();
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, 'oops');
  const store = new PlacesStore(file);
  assert.deepEqual(store.get().list, []);
  assert.throws(() => store.save({ list: [BANGKOK], active: 0, solar: 0 }));
  assert.equal(fs.readFileSync(file, 'utf8'), 'oops');
});
