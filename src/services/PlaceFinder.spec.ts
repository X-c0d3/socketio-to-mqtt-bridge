import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlaceFinder, describeArea } from './PlaceFinder';
import { Position, ReverseAnswer } from '../types/Place';

const MALL: Position = { lat: 13.9893, lng: 100.6177 };
const north = (km: number): Position => ({ lat: MALL.lat + km / 111.2, lng: MALL.lng });
const ADDRESS = { road: 'ถนนฟิวเจอร์พาร์ค', city_district: 'ตำบลประชาธิปัตย์', city: 'เทศบาลนครรังสิต', county: 'อำเภอธัญบุรี', province: 'จังหวัดปทุมธานี' };

const setup = () => {
  const state = { time: 0, works: true, asked: [] as string[], poi: { name: 'Future Park', lat: '13.9893', lon: '100.6177' } as ReverseAnswer };
  const finder = createPlaceFinder(async (_position, layer) => {
    state.asked.push(layer);
    if (!state.works) throw new Error('down');
    return layer === 'address' ? { address: ADDRESS } : state.poi;
  }, () => state.time);
  return { state, finder };
};

test('names the road, the place and the area', async () => {
  const { finder } = setup();
  await finder.update(MALL);
  assert.deepEqual(finder.get(MALL), { road: 'ถนนฟิวเจอร์พาร์ค', near: 'Future Park', area: 'ตำบลประชาธิปัตย์ อำเภอธัญบุรี จังหวัดปทุมธานี' });
});

test('nothing is asked without a position, and the last answer is forgotten', async () => {
  const { state, finder } = setup();
  await finder.update(null);
  assert.equal(state.asked.length, 0);
  await finder.update(MALL);
  await finder.update(null);
  assert.equal(finder.get(MALL), null);
  assert.equal(state.asked.length, 2);
});

test('arriving home during a lookup stops it and drops its answer', async () => {
  const { state, finder } = setup();
  const running = finder.update(MALL);
  await finder.update(null);
  await running;
  assert.deepEqual(state.asked, ['address']);
  assert.equal(finder.get(MALL), null);
});

test('asks again only after 200 m and 15 seconds', async () => {
  const { state, finder } = setup();
  await finder.update(MALL);
  state.time = 3600000;
  await finder.update(north(0.1));
  assert.equal(state.asked.length, 2);
  await finder.update(north(0.3));
  assert.equal(state.asked.length, 4);
  state.time += 14000;
  await finder.update(north(0.9));
  assert.equal(state.asked.length, 4);
  state.time += 1000;
  await finder.update(north(0.9));
  assert.equal(state.asked.length, 6);
});

test('waits longer after each failure and hides an answer from far behind', async () => {
  const { state, finder } = setup();
  await finder.update(MALL);
  state.works = false;
  state.time = 15000;
  await finder.update(north(0.5));
  assert.equal(state.asked.length, 3);
  assert.equal(finder.get(north(0.5))?.near, 'Future Park');
  assert.equal(finder.get(north(3)), null);
  state.time += 59000;
  await finder.update(north(3));
  assert.equal(state.asked.length, 3);
  state.time += 1000;
  await finder.update(north(3));
  state.time += 60000;
  await finder.update(north(3));
  assert.equal(state.asked.length, 4);
});

test('a place that is far away, or none, is left out', async () => {
  const { state, finder } = setup();
  state.poi = { name: 'Golf', lat: '14.1', lon: '100.6' };
  await finder.update(MALL);
  assert.equal(finder.get(MALL)?.near, '');
  state.poi = {};
  state.time = 15000;
  await finder.update(north(0.3));
  assert.equal(finder.get(north(0.3))?.near, '');
});

test('areas in Bangkok, in the provinces, and without the usual titles', () => {
  assert.equal(describeArea({ road: 'x', quarter: 'แขวงถนนพญาไท', suburb: 'เขตราชเทวี', city: 'กรุงเทพมหานคร' }), 'แขวงถนนพญาไท เขตราชเทวี กรุงเทพมหานคร');
  assert.equal(describeArea({ village: 'หมู่ที่ 1', city: 'ตำบลบึงยี่โถ', county: 'อำเภอธัญบุรี', province: 'จังหวัดปทุมธานี' }), 'ตำบลบึงยี่โถ อำเภอธัญบุรี จังหวัดปทุมธานี');
  assert.equal(describeArea({ town: 'Hua Hin', state: 'Prachuap' }), 'Hua Hin Prachuap');
  assert.equal(describeArea(), '');
});
