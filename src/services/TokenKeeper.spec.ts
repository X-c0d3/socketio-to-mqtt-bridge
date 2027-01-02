import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTokenKeeper } from './TokenKeeper';

const MIN = 60000;
const setup = (expiresInMin: number, canRefresh = true) => {
  const state = { now: 1e12, expiresAt: 1e12 + expiresInMin * MIN, tries: [] as number[], messages: [] as string[], error: null as unknown, stored: null as number | null };
  const start = state.now;
  const ensure = createTokenKeeper({
    now: () => state.now,
    expiresAt: () => state.expiresAt,
    reload: async () => { if (state.stored !== null) state.expiresAt = state.stored; },
    canRefresh: () => canRefresh,
    refresh: async () => {
      state.tries.push((state.now - start) / MIN);
      await Promise.resolve();
      if (state.error) throw state.error;
      state.expiresAt = state.now + 480 * MIN;
    },
    notify: async (message) => { state.messages.push(message); },
    formatTime: () => 'then',
  });
  // Calls every 3 seconds, like the telemetry does.
  const run = async (minutes: number) => {
    let rejected = 0;
    for (let i = 0; i < minutes * 20; i++) {
      await ensure().catch(() => rejected++);
      state.now += 3000;
    }
    return rejected;
  };
  return { state, ensure, run };
};

test('the token is renewed once, 30 minutes before it expires', async () => {
  const { state, run } = setup(40);
  assert.equal(await run(60), 0);
  assert.equal(state.tries.length, 1);
  assert.ok(state.tries[0] >= 10 && state.tries[0] < 10.1);
  assert.deepEqual(state.messages, ['Access token has expired → Refresh...', 'Refresh success! Expires at: then']);
});

test('failed renewals wait 1, 5, and 15 minutes, with one message', async () => {
  const { state, ensure, run } = setup(30);
  state.error = new Error('offline');
  assert.equal(await run(29), 0); // the old token still works
  assert.deepEqual(state.tries, [0, 1, 6, 21]);
  assert.equal(state.messages.length, 2);
  assert.deepEqual(ensure.getFailure(), { attempts: 4, retryAt: 1e12 + 36 * MIN });
  assert.ok(await run(10) > 0); // expired meanwhile
  assert.deepEqual(state.tries, [0, 1, 6, 21, 36]);

  state.error = null;
  await run(20);
  assert.equal(await run(5), 0);
  assert.equal(ensure.getFailure(), null);
  assert.equal(state.messages.length, 3);
  assert.match(state.messages[2], /^Refresh success! \(attempt 6\)/);
});

test('a rejected refresh token is reported once', async () => {
  const { state, run } = setup(0);
  state.error = Object.assign(new Error('401'), { response: { data: { error: 'invalid_grant' } } });
  await run(60);
  assert.equal(state.messages.filter((message) => message.startsWith('refresh_token is expired')).length, 1);
  assert.equal(state.messages.length, 3);
});

test('simultaneous callers share one renewal', async () => {
  const { state, ensure } = setup(0);
  await Promise.all([ensure(), ensure(), ensure()]);
  assert.equal(state.tries.length, 1);
});

test('a replaced stored token ends the failures without a restart or a renewal', async () => {
  const { state, ensure, run } = setup(0);
  state.error = Object.assign(new Error('401'), { response: { data: { error: 'login_required' } } });
  await run(10);
  assert.deepEqual(state.tries, [0, 1, 6]);

  state.stored = state.now + 480 * MIN;
  await run(20);
  assert.equal(await run(5), 0);
  assert.deepEqual(state.tries, [0, 1, 6]);
  assert.equal(ensure.getFailure(), null);
  assert.equal(state.messages[state.messages.length - 1], 'New token loaded. Expires at: then');
});

test('a stored token that is still valid is used at startup without a renewal', async () => {
  const { state, ensure } = setup(0);
  state.stored = state.now + 480 * MIN;
  await ensure();
  assert.deepEqual(state.tries, []);
  assert.deepEqual(state.messages, []);
});

test('with renewal off the token is never renewed, but a replaced one is used', async () => {
  const { state, ensure, run } = setup(40, false);
  assert.equal(await run(39), 0);
  assert.ok(await run(10) > 0); // expired meanwhile
  await assert.rejects(ensure(), /token renewal is off/);

  state.stored = state.now + 480 * MIN;
  await run(1);
  assert.equal(await run(5), 0);
  assert.deepEqual(state.tries, []);
  assert.deepEqual(state.messages, []);
});
