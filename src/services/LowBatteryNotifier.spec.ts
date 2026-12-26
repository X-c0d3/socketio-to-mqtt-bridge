import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLowBatteryNotifier } from './LowBatteryNotifier';

const HOUR = 3600000;
const setup = () => {
  const state = { messages: [] as string[], works: true };
  const check = createLowBatteryNotifier(async (message) => {
    state.messages.push(message);
    return state.works;
  });
  const feed = async (values: number[], level = 25) => {
    for (const soc of values) await check(soc, level, 0);
    return state.messages.length;
  };
  return { state, check, feed };
};

test('one message when the charge drops to the level, also past midnight', async () => {
  const { state, check, feed } = setup();
  assert.equal(await feed([40, 27, 26]), 0);
  assert.equal(await feed([25]), 1);
  assert.match(state.messages[0], /dropped to 25% \(alert level 25%\)/);
  for (let hour = 0; hour < 30; hour++) await check(24, 25, hour * HOUR);
  assert.equal(state.messages.length, 1);
});

test('wavering around the level is one drop; a real recharge arms it again', async () => {
  const { feed } = setup();
  assert.equal(await feed([30, 25, 26, 24, 27, 25, 29, 25]), 1);
  assert.equal(await feed([30, 60, 26]), 1);
  assert.equal(await feed([25, 24]), 2);
});

test('a jump past the level still counts as a drop', async () => {
  assert.equal(await setup().feed([26, 23]), 1);
});

test('a start or a changed level next to a low battery is silent', async () => {
  const { feed } = setup();
  assert.equal(await feed([24, 23, 26, 25]), 0);
  assert.equal(await feed([25, 24], 40), 0);
  assert.equal(await feed([50, 40], 40), 1);
});

test('a level of 0 turns the alert off', async () => {
  assert.equal(await setup().feed([10, 1, 0], 0), 0);
});

test('a message that was not sent is tried again after a minute', async () => {
  const { state, check } = setup();
  state.works = false;
  await check(30, 25, 0);
  await check(25, 25, 1000);
  await check(25, 25, 50000);
  assert.equal(state.messages.length, 1);
  state.works = true;
  await check(25, 25, 61000);
  await check(24, 25, 200000);
  assert.equal(state.messages.length, 2);
});

test('overlapping readings and invalid values send nothing extra', async () => {
  const { state, check } = setup();
  await check(30, 25, 0);
  for (const value of [undefined, null, '10', NaN, -1, 101]) await check(value, 25, 0);
  assert.equal(state.messages.length, 0);
  await Promise.all([check(20, 25, 0), check(20, 25, 0)]);
  assert.equal(state.messages.length, 1);
});
