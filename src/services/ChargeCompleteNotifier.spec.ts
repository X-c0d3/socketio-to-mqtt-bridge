import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createChargeCompleteNotifier } from './ChargeCompleteNotifier';

const setup = () => {
  const sent: string[] = [];
  const check = createChargeCompleteNotifier((message) => sent.push(message));
  let now = 0;
  // Reports the same state every 5 seconds for two minutes.
  const see = (state: { soc: number; limit?: number; charging?: boolean; status?: string; speed?: number }, times = 24) => {
    for (let i = 0; i < times; i++) {
      now += 5000;
      const isCharging = !!state.charging;
      check({
        modelName: 'Model Y', status: state.status ?? (isCharging ? 'charging for 3 h' : 'online'), isCharging,
        soc: state.soc, charge_limit: state.limit ?? 100, range_rated: 480, speed: state.speed ?? 0,
      }, now);
    }
  };
  return { sent, see };
};

test('notifies once when charging stops at the limit', () => {
  const { sent, see } = setup();
  see({ soc: 99, charging: true });
  see({ soc: 100, charging: true });
  assert.equal(sent.length, 0); // still topping up at 100%
  see({ soc: 100 });
  see({ soc: 100, status: 'asleep' });
  assert.equal(sent.length, 1);
  assert.match(sent[0], /Soc: 100% \| Charged Limit: 100%/);
});

test('follows the limit set in the car and accepts 1% below it', () => {
  const { sent, see } = setup();
  see({ soc: 78, limit: 80, charging: true });
  see({ soc: 79, limit: 80 });
  assert.equal(sent.length, 1);
});

test('stays silent when charging stops early, after a restart next to a full car, and without data', () => {
  const { sent, see } = setup();
  see({ soc: 100 });
  see({ soc: 60, charging: true });
  see({ soc: 60 });
  see({ soc: 0, limit: 0, status: '' });
  assert.equal(sent.length, 0);
});

test('ignores a short interruption', () => {
  const { sent, see } = setup();
  see({ soc: 100, charging: true });
  see({ soc: 100 }, 5);
  see({ soc: 100, charging: true });
  assert.equal(sent.length, 0);
});

test('a small top-up does not notify again; a new charge or a higher limit does', () => {
  const { sent, see } = setup();
  see({ soc: 79, limit: 80, charging: true });
  see({ soc: 80, limit: 80 });
  see({ soc: 78, limit: 80, charging: true });
  see({ soc: 80, limit: 80 });
  assert.equal(sent.length, 1);
  see({ soc: 85, limit: 100, charging: true });
  see({ soc: 100, limit: 100 });
  assert.equal(sent.length, 2);
  see({ soc: 98, status: 'driving', speed: 40 });
  see({ soc: 98 });
  assert.equal(sent.length, 2);
  see({ soc: 98, charging: true });
  see({ soc: 100 });
  assert.equal(sent.length, 3);
});
