import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSilenceNotifier, Source } from './SilenceNotifier';

const setup = () => {
  const state = { now: 1e12, messages: [] as string[], works: true };
  const check = createSilenceNotifier(async (message) => {
    state.messages.push(message);
    return state.works;
  });
  // Checks every 10 seconds; `live` lists the names that deliver data.
  const run = async (minutes: number, live: string[], extra: Record<string, Partial<Source>> = {}) => {
    for (let i = 0; i < minutes * 6; i++) {
      state.now += 10000;
      await check(['A', 'B'].map((name) => ({ name, seen: live.includes(name) ? state.now : null, ...extra[name] })), state.now);
    }
    return state.messages;
  };
  return { state, check, run };
};

test('silence is reported once after 5 minutes, and once when it ends', async () => {
  const { run } = setup();
  await run(1, ['A', 'B']);
  assert.deepEqual(await run(4.5, ['B']), []);
  assert.deepEqual(await run(120, ['B']), ['⚠️ No data for 5 minutes: A']);
  const messages = await run(10, ['A', 'B']);
  assert.equal(messages.length, 2);
  assert.match(messages[1], /^✅ Data is back: A \(after 12[45] min\)$/);
});

test('sources that stop together share one message', async () => {
  const { run } = setup();
  await run(1, ['A', 'B']);
  assert.deepEqual(await run(20, []), ['⚠️ No data for 5 minutes: A, B']);
});

test('short gaps and sources that never delivered are not reported, unless expected', async () => {
  const { run } = setup();
  for (let i = 0; i < 5; i++) {
    await run(4, []);
    await run(1, ['A']);
  }
  assert.deepEqual(await run(1, ['A']), []);
  assert.deepEqual(await run(6, ['A'], { B: { expected: true } }), []);
  const fresh = setup();
  assert.deepEqual(await fresh.run(6, ['A'], { B: { expected: true } }), ['⚠️ No data for 5 minutes: B']);
});

test('a paused source counts from the end of the pause', async () => {
  const { run } = setup();
  await run(1, ['A', 'B']);
  assert.deepEqual(await run(600, ['B'], { A: { paused: true } }), []);
  assert.deepEqual(await run(4.5, ['B']), []);
  assert.equal((await run(1, ['B'])).length, 1);
});

test('a computer that slept reports nothing, and a failed message is repeated', async () => {
  const { state, run } = setup();
  await run(1, ['A', 'B']);
  state.now += 8 * 3600000;
  assert.deepEqual(await run(1, ['A', 'B']), []);
  state.works = false;
  assert.equal((await run(7, ['B'])).length, 3);
  state.works = true;
  assert.equal((await run(10, ['B'])).length, 4);
});
