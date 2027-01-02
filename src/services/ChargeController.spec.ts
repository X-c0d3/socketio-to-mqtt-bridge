import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Settings } from '../types/Settings';
import { createChargeController, decideSolarAmps } from './ChargeController';

const LIMITS = { minAmps: 5, maxAmps: 16, importThreshold: 130, zeroThreshold: 65, batteryChargeThreshold: 1000 };

const setup = (overrides: Partial<Settings> = {}, dailyCounter = 0) => {
  const settings: Settings = {
    chargeMode: 'solar', bypassAmps: null,
    minAmpsWeekday: 5, minAmpsWeekend: 10, minimizeGrid: false, maxAmps: 16, maxAmpsMobile: 13,
    chargeHourStart: 10, chargeHourEnd: 16, importThreshold: 130, zeroThreshold: 65, batteryChargeThreshold: 1000,
    adjustDelay: 40000, gridAvgSamples: 3, maxDailyCommands: 330, publishInterval: 3000, lowBatteryAlert: 25,
    utility: 'pea', tariffMode: 'tou' as const, tierLimit1: 200, tierLimit2: 400, tierRate1: 3, tierRate2: 4.1584, tierRate3: 4.3583, touPeakRate: 5.7982, touOffPeakRate: 2.6369, ftRate: 0.1623, serviceCharge: 24.62, vatPercent: 7, billingDay: 28, offPeakDays: '01-01',
    ...overrides,
  };
  const start = new Date(2026, 0, 5, 12).getTime();
  const state = { now: start, sent: [] as number[], messages: [] as string[], commandOk: true, inWindow: true, weekend: false, tokenChecks: 0, tokenOk: true, commands: [] as string[], refusal: null as string | null, saved: [] as number[] };
  const controller = createChargeController({
    getSettings: () => ({ ...settings }),
    loadFleetConfig: async () => ({ dailyCounter, lastUpdate: new Date(start).toISOString() }),
    ensureToken: async () => { state.tokenChecks++; if (!state.tokenOk) throw new Error('no token'); },
    setChargeCurrent: async (amps) => { state.sent.push(amps); return state.commandOk; },
    sendCarCommand: async (command) => { state.commands.push(command); return state.refusal; },
    saveCounter: async (counter) => { state.saved.push(counter); },
    notify: async (message) => { state.messages.push(message); },
    isInTimeWindow: () => state.inWindow,
    isWeekend: () => state.weekend,
    timestamp: () => 'now',
    now: () => state.now,
  });
  const tick = async (count: number, input: { amps?: number; gridKw?: number; charging?: boolean; mobile?: boolean; batteryW?: number; chargeW?: number } = {}) => {
    const { amps = 10, gridKw = 0, charging = true, mobile = false, batteryW = 0, chargeW = 0 } = input;
    for (let i = 0; i < count; i++) {
      state.now += 15000;
      await controller.process({
        deviceState: { grid_power: -gridKw, pv_power: 5 }, // the inverter reports imports as negative
        tesla: {
          wallCharge: { vehicle_current_a: amps, contactor_closed: charging, grid_v: 230 },
          teslaMate: { soc: 50, charge_limit: 80 },
        },
      }, { dischargeW: batteryW, chargeW }, mobile);
    }
  };
  return { settings, state, controller, tick };
};

test('solar decision lowers by the whole import above the threshold', () => {
  const cases: [number, number, number][] = [
    [10, 0, 11], [10, 64, 11], [10, 65, 10], [10, 130, 10], [10, 131, 9], [10, 501, 8],
    [16, 1280, 11], [16, 1281, 10], [10, 4001, 5], [12, 7001, 5], [6, 7001, 5], [16, 0, 16],
  ];
  for (const [current, grid, expected] of cases) {
    assert.equal(decideSolarAmps(current, grid, 0, LIMITS).amps, expected, `${current}A at ${grid}W`);
  }
});

test('solar raises and lowers current', async () => {
  const up = setup();
  await up.tick(4);
  assert.deepEqual(up.state.sent, [11]);

  const down = setup();
  await down.tick(4, { gridKw: 1 });
  assert.deepEqual(down.state.sent, [6]);
});

test('solar raises current while exporting, unless the battery is discharging', async () => {
  const exporting = setup();
  await exporting.tick(4, { gridKw: -3 });
  assert.deepEqual(exporting.state.sent, [11]);

  const discharging = setup();
  await discharging.tick(4, { gridKw: -3, batteryW: 1000 });
  assert.deepEqual(discharging.state.sent, [6]);
});

test('a fast-charging home battery raises current, but grid import above the limit still lowers it', () => {
  assert.equal(decideSolarAmps(11, 100, 1360, LIMITS).direction, 'UP');
  assert.equal(decideSolarAmps(11, 100, 1000, LIMITS).direction, null);
  // With spare solar there is room for one more amp of import before lowering.
  assert.equal(decideSolarAmps(11, 131, 1360, LIMITS).direction, null);
  assert.equal(decideSolarAmps(11, 360, 1370, LIMITS).direction, null);
  assert.equal(decideSolarAmps(11, 361, 1370, LIMITS).amps, 10);
  assert.equal(decideSolarAmps(11, 131, 1100, LIMITS).direction, 'DOWN'); // the battery takes too little
});

test('the controller averages battery charging power', async () => {
  const { state, tick } = setup();
  await tick(4, { amps: 11, gridKw: 0.1, chargeW: 1360 });
  assert.deepEqual(state.sent, [12]);
});

test('a raise that does not hold is retried less and less often', async () => {
  const { state, tick } = setup();
  let amps = 10;
  // Each extra amp causes import, so every raise must be undone.
  for (let i = 0; i < 8 * 240; i++) {
    await tick(1, { amps, gridKw: amps > 10 ? 0.2 : 0.02 });
    amps = state.sent[state.sent.length - 1] ?? amps;
  }
  assert.ok(state.sent.length > 4 && state.sent.length < 110, `${state.sent.length} commands in 8 hours`);
  assert.ok(amps <= 11);
});

test('the last commands of the day are kept for lowering', async () => {
  const { state, tick } = setup({}, 300);
  await tick(10);
  assert.deepEqual(state.sent, []);
  await tick(3, { gridKw: 1 });
  assert.deepEqual(state.sent, [6]);
});

test('solar sends nothing outside the window, when not charging, or at the quota', async () => {
  const closed = setup();
  closed.state.inWindow = false;
  await closed.tick(10);
  const idle = setup();
  await idle.tick(10, { charging: false });
  const quota = setup({}, 330);
  await quota.tick(10);
  assert.deepEqual([closed.state.sent, idle.state.sent, quota.state.sent], [[], [], []]);
});

test('bypass at 32A is sent once, even outside the solar window', async () => {
  const { state, tick } = setup({ chargeMode: 'bypass', bypassAmps: 32 });
  state.inWindow = false;
  await tick(20, { gridKw: 5 });
  assert.deepEqual(state.sent, [32]);
});

test('bypass sends nothing when the car already charges at that current', async () => {
  const { settings, state, tick } = setup({ chargeMode: 'bypass' });
  await tick(5, { amps: 32 }); // set from the phone
  settings.bypassAmps = 32;
  await tick(5, { amps: 32 });
  assert.deepEqual(state.sent, []);
  // Later changes made elsewhere are left alone.
  await tick(5, { amps: 20 });
  assert.deepEqual(state.sent, []);
  settings.chargeMode = 'solar';
  await tick(2, { amps: 32, gridKw: 1 });
  assert.deepEqual(state.sent, [16]);
});

test('bypass still sends when the reading may be older than the last command', async () => {
  const { settings, state, tick } = setup({ chargeMode: 'bypass', bypassAmps: 24 });
  await tick(2, { amps: 32 });
  settings.bypassAmps = 32; // the car still shows 32A, but is on its way to 24A
  await tick(1, { amps: 32 });
  assert.deepEqual(state.sent, [24, 32]);
});

test('bypass respects the mobile charger limit', async () => {
  const { state, tick } = setup({ chargeMode: 'bypass', bypassAmps: 32 });
  await tick(5, { mobile: true });
  assert.deepEqual(state.sent, [13]);
});

test('bypass waits for charging and stops retrying after three failures', async () => {
  const { state, tick } = setup({ chargeMode: 'bypass', bypassAmps: 32 });
  state.commandOk = false;
  await tick(10, { charging: false });
  assert.deepEqual(state.sent, []);
  await tick(30);
  assert.deepEqual(state.sent, [32, 32, 32]);
});

test('returning to solar lowers a high bypass current, then adjusts normally', async () => {
  const { settings, state, tick } = setup({ chargeMode: 'bypass', bypassAmps: 32 });
  await tick(3);
  settings.chargeMode = 'solar';
  state.inWindow = false;
  await tick(5, { amps: 32, gridKw: 1 });
  assert.deepEqual(state.sent, [32, 16]);
  state.inWindow = true;
  await tick(3, { amps: 16, gridKw: 1 });
  assert.deepEqual(state.sent, [32, 16, 12]);
});

test('bypass sends nothing by default but keeps the token fresh', async () => {
  const { state, tick } = setup({ chargeMode: 'bypass' });
  await tick(20, { gridKw: 5 });
  assert.deepEqual(state.sent, []);
  assert.ok(state.tokenChecks > 0);
});

test('without a token nothing is sent, and the command follows once it is back', async () => {
  for (const [settings, input, expected] of [
    [{ chargeMode: 'bypass', bypassAmps: 32 }, {}, [32]],
    [{}, { gridKw: 1 }, [6]],
  ] as [Partial<Settings>, { gridKw?: number }, number[]][]) {
    const { state, tick } = setup(settings);
    state.tokenOk = false;
    await tick(40, input); // 10 minutes
    assert.deepEqual(state.sent, []);
    assert.ok(state.tokenChecks > 5 && state.tokenChecks <= 28, `${state.tokenChecks} checks`);
    state.tokenOk = true;
    await tick(4, input);
    assert.deepEqual(state.sent, expected);
  }
});

test('bypass sends each chosen value once', async () => {
  const { settings, state, tick } = setup({ chargeMode: 'bypass', bypassAmps: 20 });
  await tick(5);
  settings.bypassAmps = 24;
  await tick(5);
  assert.deepEqual(state.sent, [20, 24]);
});

test('daily counter resets in every mode', async () => {
  const { state, controller, tick } = setup({ chargeMode: 'bypass' }, 200);
  await tick(2);
  assert.equal(controller.getCounter(), 200);
  state.now += 24 * 3600 * 1000;
  await tick(1);
  assert.equal(controller.getCounter(), 0);
});

test('missing Tesla data sends nothing', async () => {
  const { state, controller } = setup({ chargeMode: 'bypass' });
  await controller.process({ deviceState: {}, tesla: { wallCharge: null, teslaMate: null } }, { dischargeW: 0, chargeW: 0 }, false);
  assert.deepEqual(state.sent, []);
});

test('rearm repeats an unchanged bypass value', async () => {
  const { state, controller, tick } = setup({ chargeMode: 'bypass', bypassAmps: 20 });
  await tick(5);
  controller.rearm();
  await tick(5);
  assert.deepEqual(state.sent, [20, 20]);
  controller.rearm();
  await tick(5, { amps: 20 });
  assert.deepEqual(state.sent, [20, 20]);
});

test('auto state reports sampling, readiness, and limits', async () => {
  const { state, controller, tick } = setup();
  assert.equal(controller.getAutoState(), null);
  await tick(2, { gridKw: 0.1 }); // the first pass only synchronizes
  assert.deepEqual([controller.getAutoState()?.phase, controller.getAutoState()?.samples], ['sampling', 1]);
  await tick(2, { gridKw: 0.1 });
  assert.equal(controller.getAutoState()?.phase, 'ready');
  await tick(3, { amps: 5, gridKw: 1 });
  assert.deepEqual([controller.getAutoState()?.phase, controller.getAutoState()?.limitAmps], ['at-min', 5]);
  await tick(1, { charging: false });
  assert.equal(controller.getAutoState()?.phase, 'idle');
  state.inWindow = false;
  await tick(1);
  assert.equal(controller.getAutoState()?.phase, 'outside');
  assert.deepEqual(state.sent, []);
});

test('auto state returns to sampling after a command', async () => {
  const { state, controller, tick } = setup();
  await tick(4, { gridKw: 1 });
  assert.deepEqual(state.sent, [6]);
  assert.deepEqual([controller.getAutoState()?.phase, controller.getAutoState()?.samples], ['sampling', 0]);
});

test('auto state reports the maximum', async () => {
  const { state, controller, tick } = setup();
  await tick(4, { amps: 16 });
  assert.equal(controller.getAutoState()?.phase, 'at-max');
  assert.deepEqual(state.sent, []);
});

test('keeps adjusting when a car set to 5A measures slightly less', async () => {
  for (const amps of [4.4, 4.9]) {
    const { state, tick } = setup();
    await tick(4, { amps });
    assert.deepEqual(state.sent, [6], `${amps}A`);
  }
  const low = setup();
  await low.tick(8, { amps: 4.4, gridKw: 1 });
  assert.deepEqual(low.state.sent, []); // already at the minimum
  assert.equal(low.controller.getAutoState()?.phase, 'at-min');
});

test('does not send commands when the car draws no current', async () => {
  const { state, controller, tick } = setup();
  await tick(8, { amps: 0.3 });
  assert.deepEqual(state.sent, []);
  assert.equal(controller.getAutoState()?.phase, 'low');
});

test('notifies once when the daily command limit is reached', async () => {
  const { settings, state, tick } = setup({}, 328);
  const notices = () => state.messages.filter((message) => message.includes('daily limit reached'));
  await tick(5, { amps: 16, gridKw: 0.5 });
  assert.equal(state.sent.length, 1);
  assert.equal(notices().length, 0);
  await tick(20, { amps: state.sent[0], gridKw: 0.5 });
  assert.equal(state.sent.length, 2);
  assert.equal(notices().length, 1);
  assert.match(notices()[0], new RegExp(`330 / 330\\n.*stays at ${state.sent[1]}A`));
  settings.maxDailyCommands = 331;
  await tick(20, { amps: state.sent[1], gridKw: 0.5 });
  assert.equal(notices().length, 2);
});

test('a nearly full car does not use up the quota', async () => {
  const { state, tick } = setup();
  await tick(200, { amps: 3 });
  assert.deepEqual(state.sent, [6]);
});

test('auto state estimates when sampling completes', async () => {
  const { state, controller, tick } = setup({ gridAvgSamples: 10 });
  await tick(2, { gridKw: 0.1 });
  assert.equal(controller.getAutoState()?.readyAt, null); // one sample has no pace yet
  await tick(3, { gridKw: 0.1 });
  assert.equal(controller.getAutoState()?.readyAt, state.now + 6 * 15000); // 4 of 10 samples, 15 s apart
  state.now += 600000; // an outage does not change the pace
  await tick(1, { gridKw: 0.1 });
  assert.equal(controller.getAutoState()?.readyAt, state.now + 5 * 15000);
});

test('battery charging counts as spare solar only after subtracting grid import', () => {
  const limits = { ...LIMITS, zeroThreshold: 80, batteryChargeThreshold: 500 };
  const cases: [number, number, number][] = [
    [100, 601, 11], [100, 600, 10], [120, 550, 10], // 501, 500 and 430 W spare
    [131, 5000, 10], [361, 5000, 9], [700, 1000, 7], // 1A more import is allowed with spare solar only
    [79, 0, 11], // hardly any import still raises, for example with a full battery
  ];
  for (const [grid, battery, expected] of cases) {
    assert.equal(decideSolarAmps(10, grid, battery, limits).amps, expected, `grid ${grid}W, battery ${battery}W`);
  }
});

test('a load that has already ended lowers the current by only 1A', async () => {
  const ended = setup({ gridAvgSamples: 6 });
  await ended.tick(5, { amps: 16, gridKw: 0.5 }); // the first pass only synchronizes
  await ended.tick(2, { amps: 16, gridKw: 0 });
  assert.deepEqual(ended.state.sent, [15]);

  const ongoing = setup({ gridAvgSamples: 6 });
  await ongoing.tick(7, { amps: 16, gridKw: 0.5 });
  assert.deepEqual(ongoing.state.sent, [14]); // (500 - 130) / 230, rounded up
});

const heaterSetup = () => {
  const context = setup({ gridAvgSamples: 15 });
  // The car follows the last command; the house uses 500 W plus the heater, with 4 kW of sun available.
  const run = async (count: number, heaterKw: number) => {
    for (let i = 0; i < count; i++) {
      const { state, controller } = context;
      const amps = state.sent[state.sent.length - 1] ?? 14;
      const load = 0.5 + heaterKw + amps * 0.23;
      const pv = Math.min(4, load);
      state.now += 15000;
      await controller.process({
        deviceState: { grid_power: pv - load, pv_power: pv },
        tesla: { wallCharge: { vehicle_current_a: amps, contactor_closed: true, grid_v: 230 }, teslaMate: { soc: 50, charge_limit: 80 } },
      }, { dischargeW: 0, chargeW: 0 }, false);
    }
  };
  return { ...context, run };
};

test('a water heater lowers the current after three readings, then restores it in one command', async () => {
  const { state, run } = heaterSetup();
  await run(10, 0);
  assert.deepEqual(state.sent, []);
  await run(2, 3.5);
  assert.deepEqual(state.sent, []);
  await run(1, 3.5);
  assert.deepEqual(state.sent, [5]);
  await run(20, 3.5);
  assert.deepEqual(state.sent, [5]); // at the minimum, so nothing more to send
  await run(3, 0);
  assert.deepEqual(state.sent, [5, 14]);
});

test('after a heavy load, amps that already imported too much are not restored in full', async () => {
  const { state, run } = heaterSetup();
  await run(10, 0.7); // 14A and 1.2 kW in the house import 420 W, but the average is not complete yet
  await run(3, 4.2);
  assert.deepEqual(state.sent, [5]);
  await run(6, 0.7);
  assert.deepEqual(state.sent, [5, 12]);
});

test('a raise next to the import threshold holds while the home battery takes the spare solar', async () => {
  const { state, tick } = setup({ gridAvgSamples: 15, zeroThreshold: 80, batteryChargeThreshold: 500 });
  await tick(16, { amps: 5, gridKw: 0.09, chargeW: 2490 });
  assert.deepEqual(state.sent, [6]);
  await tick(14, { amps: 6, gridKw: 0.134, chargeW: 2545 });
  assert.deepEqual(state.sent, [6]);
  await tick(20, { amps: 6, gridKw: 0.12, chargeW: 2400 });
  assert.equal(state.sent[1], 7);
});

test('a short surge sends nothing', async () => {
  const { state, run } = heaterSetup();
  await run(10, 0);
  await run(2, 2);
  await run(1, 0);
  assert.deepEqual(state.sent, []);
});

test('a cloud lowers the current at once, and the sun coming back raises it step by step', async () => {
  const { state, controller } = setup({ gridAvgSamples: 15 });
  const run = async (count: number, sunKw: number) => {
    for (let i = 0; i < count; i++) {
      const amps = state.sent[state.sent.length - 1] ?? 14;
      const load = 0.5 + amps * 0.23;
      const pv = Math.min(sunKw, load);
      state.now += 15000;
      await controller.process({
        deviceState: { grid_power: pv - load, pv_power: pv },
        tesla: { wallCharge: { vehicle_current_a: amps, contactor_closed: true, grid_v: 230 }, teslaMate: { soc: 50, charge_limit: 80 } },
      }, { dischargeW: 0, chargeW: 0 }, false);
    }
  };
  await run(10, 4);
  await run(3, 2);
  assert.deepEqual(state.sent, [7]);
  await run(16, 4);
  assert.deepEqual(state.sent, [7, 8]);
});

test('the daily command limit comes from the settings and applies without a restart', async () => {
  const { settings, state, tick } = setup({ maxDailyCommands: 100 }, 100);
  await tick(5, { gridKw: 0.5 });
  assert.deepEqual(state.sent, []);
  settings.maxDailyCommands = 101;
  await tick(3, { gridKw: 0.5 }); // adjustDelay still applies
  assert.deepEqual(state.sent, [8]);
  await tick(5, { amps: 8, gridKw: 0.5 });
  assert.deepEqual(state.sent, [8]); // the limit is reached again
});

test('minimizeGrid lets Auto lower to 5A on a weekend, and turning it off restores the minimum', async () => {
  const { settings, state, controller, tick } = setup();
  state.weekend = true;
  await tick(6, { amps: 10, gridKw: 2 });
  assert.deepEqual(state.sent, []);
  assert.deepEqual([controller.getAutoState()?.phase, controller.getAutoState()?.limitAmps], ['at-min', 10]);
  settings.minimizeGrid = true;
  await tick(1, { amps: 10, gridKw: 2 });
  assert.deepEqual(state.sent, [5]);
  settings.minimizeGrid = false;
  await tick(6, { amps: 5, gridKw: 0.02 });
  assert.deepEqual(state.sent, [5, 10]);
});

test('the start message shows the charger state and sends no command', async () => {
  const cases: [Parameters<ReturnType<typeof setup>['tick']>[1], RegExp][] = [
    [{ amps: 0.4, charging: false }, /Wall Connector: car not plugged in \| Mode: solar/],
    [{ amps: 12.2 }, /Wall Connector: charging at 12A \| Mode/],
    [{ amps: 13, mobile: true }, /Mobile Charger: charging at 13A \| Mode/],
  ];
  for (const [input, expected] of cases) {
    const { state, tick } = setup();
    state.weekend = true;
    await tick(1, input);
    assert.match(state.messages[0], expected);
    assert.deepEqual([state.sent.length, state.tokenChecks], [0, 0]);
  }
});

test('without inverter data Auto lowers to the minimum once', async () => {
  const tesla = (amps: number, charging = true) => ({
    wallCharge: { vehicle_current_a: amps, contactor_closed: charging, grid_v: 230 },
    teslaMate: { soc: 50, charge_limit: 80 },
  });
  const start = async (overrides: Partial<Settings> = {}) => {
    const context = setup(overrides);
    await context.tick(1, { amps: 14 });
    return context;
  };

  const { state, controller, tick } = await start();
  for (let i = 0; i < 20; i++) {
    state.now += 10000;
    await controller.lowerWithoutTelemetry(tesla(14), false, 1);
  }
  assert.deepEqual(state.sent, [5]);
  await tick(4, { amps: 5 }); // the data is back: Auto continues
  assert.deepEqual(state.sent, [5, 6]);
  await controller.lowerWithoutTelemetry(tesla(6), false, 2);
  assert.deepEqual(state.sent, [5, 6, 5]);

  const weekend = await start();
  weekend.state.weekend = true;
  await weekend.controller.lowerWithoutTelemetry(tesla(14), false, 1);
  assert.deepEqual(weekend.state.sent, [10]);

  const bypass = await start({ chargeMode: 'bypass' });
  await bypass.controller.lowerWithoutTelemetry(tesla(32), false, 1);
  const idle = await start();
  await idle.controller.lowerWithoutTelemetry(tesla(14, false), false, 1);
  await idle.controller.lowerWithoutTelemetry(tesla(5), false, 1);
  await idle.controller.lowerWithoutTelemetry({ wallCharge: null, teslaMate: null }, false, 1);
  idle.state.inWindow = false;
  await idle.controller.lowerWithoutTelemetry(tesla(14), false, 1);
  const unknown = setup();
  await unknown.controller.lowerWithoutTelemetry(tesla(14), false, 1);
  assert.deepEqual([bypass.state.sent, idle.state.sent, unknown.state.sent], [[], [], []]);
});

test('a failed lowering without inverter data is tried 3 times', async () => {
  const { state, controller, tick } = setup();
  await tick(1, { amps: 14 });
  state.commandOk = false;
  for (let i = 0; i < 60; i++) {
    state.now += 10000;
    await controller.lowerWithoutTelemetry({ wallCharge: { vehicle_current_a: 14, contactor_closed: true, grid_v: 230 }, teslaMate: { soc: 50, charge_limit: 80 } }, false, 1);
  }
  assert.deepEqual(state.sent, [5, 5, 5]);
});

test('a command from the web counts toward the quota, also before any telemetry', async () => {
  const { state, controller } = setup({}, 7);
  assert.equal(await controller.sendCommand('wake_up'), null);
  assert.deepEqual(state.commands, ['wake_up']);
  assert.deepEqual(state.saved, [8]);
  assert.equal(controller.getCounter(), 8);
  assert.equal(await controller.sendCommand('trunk_rear'), null);
  state.refusal = 'complete';
  assert.equal(await controller.sendCommand('charge_start'), 'The car refused: complete');
  assert.equal(controller.getCounter(), 10);
});

test('a command from the web is not sent without quota or a token, or beside another one', async () => {
  const full = setup({ maxDailyCommands: 5 }, 5);
  assert.match(await full.controller.sendCommand('charge_stop') ?? '', /limit/);
  const expired = setup();
  expired.state.tokenOk = false;
  assert.match(await expired.controller.sendCommand('charge_stop') ?? '', /failed/);
  assert.equal(expired.controller.getCounter(), 0);
  const busy = setup();
  const [first, second] = await Promise.all([busy.controller.sendCommand('charge_stop'), busy.controller.sendCommand('charge_stop')]);
  assert.equal(first, null);
  assert.match(second ?? '', /Another command/);
  assert.deepEqual([full.state.commands, expired.state.commands, busy.state.commands], [[], [], ['charge_stop']]);
});
