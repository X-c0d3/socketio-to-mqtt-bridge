import { AutoPhase, AutoState } from '../types/AutoState';
import { CarCommand } from '../types/CarCommand';
import { Settings, ChargeMode } from '../types/Settings';
import { describeError } from '../util/SafeError';

// Kept for lowering the current, so the car cannot be left drawing from the grid without quota.
export const reservedForLowering = (maxDailyCommands: number): number => Math.min(30, Math.floor(maxDailyCommands / 10));

// The lowest current that is commanded. A car set to 5A often measures slightly less, so lower readings count as 5A.
const MIN_CHARGE_AMPS = 5;
// Below this the car is not really charging, for example when it is full.
const MIN_DRAW_AMPS = 1;

const DEFAULT_VOLTS = 230;
// An appliance such as a water heater must not wait for the full average. Readings in a row filter out short surges.
const URGENT_SAMPLES = 3;
const URGENT_EXCESS_AMPS = 2;
const LOAD_ENDED_RATIO = 0.4; // of the added house load that may remain
const MAX_LOAD_MS = 60 * 60000;
const MAX_SAMPLE_INTERVAL_MS = 60000;

// A raise that has to be undone within RAISE_TRIAL_MS wasted two commands, so wait longer before the next one.
const RAISE_TRIAL_MS = 5 * 60000;
const MIN_RAISE_PAUSE_MS = 3 * 60000;
// Without feed-in, unused solar power is lost, so do not wait too long to try again.
const MAX_RAISE_PAUSE_MS = 10 * 60000;

const MAX_ONE_SHOT_ATTEMPTS = 3;

export interface ChargeControllerDeps {
  getSettings: () => Settings;
  loadFleetConfig: () => Promise<{ dailyCounter: number; lastUpdate: string }>;
  ensureToken: () => Promise<unknown>;
  setChargeCurrent: (amps: number) => Promise<boolean>;
  sendCarCommand: (command: CarCommand) => Promise<string | null>;
  saveCounter: (counter: number) => Promise<void>;
  notify: (message: string) => Promise<unknown>;
  isInTimeWindow: (startHour: number, endHour: number) => boolean;
  isWeekend: () => boolean;
  timestamp: () => string;
  now: () => number;
}

type Direction = 'UP' | 'DOWN';
export interface BatteryPower {
  chargeW: number;
  dischargeW: number;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const formatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

// Lowers by the whole measured excess at once instead of in several commands.
// A load that has already ended must not count, because raising back takes a command per amp.
const getDownStep = (avgGridPower: number, recentGridPower: number, importThreshold: number, volts: number): number =>
  Math.max(1, Math.ceil((Math.min(avgGridPower, recentGridPower) - importThreshold) / volts));

export const decideSolarAmps = (
  currentAmps: number,
  avgGridPower: number,
  avgBatteryCharge: number,
  limits: { minAmps: number; maxAmps: number; importThreshold: number; zeroThreshold: number; batteryChargeThreshold: number },
  { recentGridPower = avgGridPower, volts = DEFAULT_VOLTS }: { recentGridPower?: number; volts?: number } = {},
): { amps: number; direction: Direction | null; step: number } => {
  const { minAmps, maxAmps, importThreshold, zeroThreshold, batteryChargeThreshold } = limits;
  // Imported power may be what charges the battery, so only the rest is spare solar power.
  const hasSpareSolar = avgBatteryCharge - avgGridPower > batteryChargeThreshold;
  // With spare solar, one more amp must fit before lowering; otherwise every raise near the threshold is undone.
  const lowerAbove = hasSpareSolar ? importThreshold + volts : importThreshold;
  if (avgGridPower > lowerAbove) {
    const step = getDownStep(avgGridPower, recentGridPower, lowerAbove, volts);
    return { amps: clamp(currentAmps - step, minAmps, maxAmps), direction: 'DOWN', step };
  }
  if (avgGridPower < zeroThreshold || (hasSpareSolar && avgGridPower <= importThreshold)) {
    return { amps: clamp(currentAmps + 1, minAmps, maxAmps), direction: 'UP', step: 1 };
  }
  return { amps: clamp(currentAmps, minAmps, maxAmps), direction: null, step: 1 };
};

export const createChargeController = (deps: ChargeControllerDeps) => {
  const maxCommands = (): number => deps.getSettings().maxDailyCommands;
  let currentAmps: number | null = null;
  let lastSentAmps: number | null = null;
  let lastAdjustTime = deps.now();
  let tokenRetryAt = 0;
  let gridHistory: number[] = [];
  let batteryChargeHistory: number[] = [];
  let lastRaiseTime: number | null = null;
  let raisePauseMs = 0;
  let houseHistory: number[] = []; // W used by the house without the car
  // The amps to return to in one command once a heavy house load has ended.
  let heavyLoad: { amps: number; endedBelowW: number; at: number } | null = null;
  let raisePausedUntil = 0;
  let counter = 0;
  let lastResetDate = '';
  let running = false;
  let lastSampleTime: number | null = null;
  let sampleIntervalMs: number | null = null;
  let autoView: { phase: AutoPhase; limitAmps: number | null; at: number } | null = null;

  let activeMode: ChargeMode | null = null;
  let oneShotKey = '';
  let oneShotDone = false;
  let oneShotAttempts = 0;
  let lastOneShotTime = 0;
  let lastTokenCheck = 0;
  // The car remembers its last amps, so a value above the solar maximum must be lowered explicitly.
  let restoreSolarMax = false;

  const resetDailyCounter = async (): Promise<void> => {
    const today = new Date(deps.now()).toDateString();
    if (lastResetDate === '' || today === lastResetDate) return;
    counter = 0;
    lastResetDate = today;
    await deps.saveCounter(0);
    await deps.notify('🔄 Daily counter reset');
  };

  const sendAmps = async (amps: number, details: string[], data: any): Promise<boolean> => {
    if (counter >= maxCommands()) {
      console.log('Daily command limit reached (prevent send)');
      return false;
    }

    const { vehicle_current_a, grid_v } = data.tesla.wallCharge;
    const { charge_limit, soc } = data.tesla.teslaMate;
    const volts = Number(grid_v) || 0;
    try {
      counter++;
      await deps.notify([
        `✅ Set charging ${lastSentAmps ?? currentAmps}A to ${amps}A`,
        ...details,
        `Daily Counter: ${counter} / ${maxCommands()} per days`,
        `Soc: ${soc}% | Charged Limit: ${charge_limit}%`,
        `Grid: ${volts.toFixed(0)} V / ${vehicle_current_a} A | Charging: ~ ${formatter.format(volts * vehicle_current_a)} W`,
        `LastUpdate: ${deps.timestamp()}`,
      ].join('\n'));
      // Saved first, because failed commands may also count toward the quota.
      await deps.saveCounter(counter);
      const success = await deps.setChargeCurrent(amps);
      if (success) {
        lastSentAmps = amps;
        // Older samples do not reflect the new current and would trigger needless commands.
        clearSamples();
      }
      return success;
    } catch (error: unknown) {
      await deps.notify('Error: ' + describeError(error));
      return false;
    } finally {
      // Commands stop at the limit, so this is reached once a day, or again after the limit was raised.
      if (counter === maxCommands()) {
        await deps.notify(`⛔ Fleet API daily limit reached: ${counter} / ${maxCommands()}\nThe charging current stays at ${lastSentAmps ?? vehicle_current_a}A until the counter resets at midnight.`);
      }
    }
  };

  const clearSamples = (): void => {
    gridHistory = [];
    batteryChargeHistory = [];
  };

  const average = (values: number[]): number => values.reduce((a, b) => a + b, 0) / values.length;

  const hasRaiseQuota = (): boolean => counter < maxCommands() - reservedForLowering(maxCommands());
  const canRaise = (now: number): boolean => now >= raisePausedUntil && hasRaiseQuota();

  const recordHouseLoad = (data: any, limit: number): void => {
    const { grid_power, pv_power } = data.deviceState;
    const { vehicle_current_a, grid_v } = data.tesla.wallCharge;
    const watts = (pv_power - grid_power) * 1000 - (vehicle_current_a || 0) * (Number(grid_v) || DEFAULT_VOLTS);
    if (!Number.isFinite(watts)) return;
    houseHistory.push(watts);
    while (houseHistory.length > limit) houseHistory.shift();
  };

  const rememberHeavyLoad = (amps: number, volts: number, importThreshold: number, now: number): void => {
    if (heavyLoad || houseHistory.length < URGENT_SAMPLES * 2) return;
    const before = average(houseHistory.slice(0, -URGENT_SAMPLES));
    const added = average(houseHistory.slice(-URGENT_SAMPLES)) - before;
    // Without an added load the cause is a cloud, and the earlier amps say nothing about the sun later.
    if (added <= URGENT_EXCESS_AMPS * volts) return;
    // Amps that already imported too much before the load must not come back in full.
    const earlierImport = gridHistory.slice(0, -URGENT_SAMPLES);
    const excess = earlierImport.length >= URGENT_SAMPLES ? average(earlierImport) - importThreshold : 0;
    heavyLoad = { amps: amps - Math.max(0, Math.ceil(excess / volts)), endedBelowW: before + LOAD_ENDED_RATIO * added, at: now };
  };

  // Sudden house loads: 'lower' at once, 'restore' when the load ends, or 'wait' while a surge is still being confirmed.
  const checkHeavyLoad = (amps: number, volts: number, settings: Settings, now: number): { action: 'lower' | 'restore' | 'wait'; amps: number } | null => {
    const recent = gridHistory.slice(-URGENT_SAMPLES);
    const urgentAbove = settings.importThreshold + URGENT_EXCESS_AMPS * volts;
    const sustained = recent.length === URGENT_SAMPLES ? Math.min(...recent) : 0;
    if (sustained > urgentAbove) {
      return { action: 'lower', amps: amps - Math.ceil((sustained - settings.importThreshold) / volts) };
    }
    if (recent[recent.length - 1] > urgentAbove) return { action: 'wait', amps };
    if (!heavyLoad) return null;
    if (now - heavyLoad.at > MAX_LOAD_MS || heavyLoad.amps <= amps) {
      heavyLoad = null;
      return null;
    }
    const ended = recent.length === URGENT_SAMPLES && average(recent) < settings.zeroThreshold
      && average(houseHistory.slice(-URGENT_SAMPLES)) <= heavyLoad.endedBelowW;
    return ended && hasRaiseQuota() ? { action: 'restore', amps: heavyLoad.amps } : null;
  };

  const trackRaises = (direction: Direction, now: number): void => {
    if (direction === 'UP') {
      lastRaiseTime = now;
    } else if (lastRaiseTime !== null) {
      raisePauseMs = Math.min(MAX_RAISE_PAUSE_MS, Math.max(MIN_RAISE_PAUSE_MS, raisePauseMs * 2));
      raisePausedUntil = now + raisePauseMs;
      lastRaiseTime = null;
      console.log(`Raise did not hold; next raise in ${raisePauseMs / 60000} min`);
    }
  };

  const enterMode = (mode: ChargeMode, settings: Settings): void => {
    if (mode === activeMode) return;
    if (activeMode !== null) {
      console.log(`Charge mode: ${activeMode} -> ${mode}`);
      if (mode === 'solar') {
        restoreSolarMax = lastSentAmps !== null && lastSentAmps > settings.maxAmps;
        // The amps may have been changed elsewhere meanwhile, so do not skip a repeated value.
        lastSentAmps = null;
        clearSamples();
        houseHistory = [];
        heavyLoad = null;
      } else {
        restoreSolarMax = false;
      }
    }
    activeMode = mode;
    oneShotKey = '';
  };

  // Without a usable token, do not ask again on every reading.
  const ensureToken = async (settings: Settings): Promise<void> => {
    try {
      await deps.ensureToken();
    } catch (error: unknown) {
      tokenRetryAt = deps.now() + settings.adjustDelay;
      throw error;
    }
  };

  // Sends one value, retrying a failed command a few times.
  const runOneShot = async (key: string, target: number, label: string, settings: Settings, data: any): Promise<boolean> => {
    if (key !== oneShotKey) {
      oneShotKey = key;
      oneShotDone = false;
      oneShotAttempts = 0;
    }
    if (oneShotDone) return true;
    if (oneShotAttempts >= MAX_ONE_SHOT_ATTEMPTS) return false;
    if (oneShotAttempts > 0 && deps.now() - lastOneShotTime < settings.adjustDelay) return false;

    if (deps.now() < tokenRetryAt) return false;
    await ensureToken(settings);
    oneShotAttempts++;
    lastOneShotTime = deps.now();
    lastAdjustTime = lastOneShotTime;
    oneShotDone = await sendAmps(target, [label], data);
    if (!oneShotDone && oneShotAttempts >= MAX_ONE_SHOT_ATTEMPTS) {
      await deps.notify(`⚠️ ${label}: could not set ${target}A after ${MAX_ONE_SHOT_ATTEMPTS} attempts`);
    }
    return oneShotDone;
  };

  const keepTokenFresh = async (settings: Settings): Promise<void> => {
    if (deps.now() - lastTokenCheck < settings.adjustDelay) return;
    lastTokenCheck = deps.now();
    await ensureToken(settings);
  };

  const runBypass = async (settings: Settings, data: any, mobileCharger: boolean): Promise<void> => {
    if (settings.bypassAmps === null || !data.tesla.wallCharge.contactor_closed) return;
    const target = mobileCharger ? Math.min(settings.bypassAmps, settings.maxAmpsMobile) : settings.bypassAmps;
    const key = `bypass:${settings.bypassAmps}`;
    // Soon after another value was sent, the reading may still show the current from before it.
    const readingIsCurrent = lastSentAmps === target || deps.now() - lastAdjustTime >= settings.adjustDelay;
    if (key !== oneShotKey && currentAmps === target && readingIsCurrent) {
      console.log(`Skip API (already charging at ${target}A)`);
      oneShotKey = key;
      oneShotDone = true;
      lastSentAmps = target;
      return;
    }
    await runOneShot(key, target, '✋ Bypass', settings, data);
  };

  const describeAuto = (settings: Settings, data: any, limits: { minAmps: number; maxAmps: number }): void => {
    const { vehicle_current_a, contactor_closed } = data.tesla.wallCharge;
    const amps = Math.max(MIN_CHARGE_AMPS, currentAmps ?? 0);
    const { amps: target, direction } = decideSolarAmps(amps, average(gridHistory), average(batteryChargeHistory), { ...settings, ...limits });
    let phase: AutoPhase = 'ready';
    if (!contactor_closed) phase = 'idle';
    else if (!deps.isInTimeWindow(settings.chargeHourStart, settings.chargeHourEnd)) phase = 'outside';
    else if (!(vehicle_current_a >= MIN_DRAW_AMPS)) phase = 'low';
    else if (!(data.deviceState.pv_power > 0)) phase = 'no-sun';
    else if (counter >= maxCommands()) phase = 'quota';
    else if (direction === 'DOWN' && target === amps) phase = 'at-min';
    else if (direction === 'UP' && target === amps) phase = 'at-max';
    else if (direction === 'UP' && !canRaise(deps.now())) phase = 'held';
    autoView = { phase, limitAmps: phase === 'at-min' || phase === 'at-max' ? target : null, at: deps.now() };
  };

  // Smoothed, because telemetry arrives unevenly. Long gaps are outages, not the normal pace.
  const trackSamplePace = (now: number): void => {
    const interval = lastSampleTime === null ? null : now - lastSampleTime;
    lastSampleTime = now;
    if (interval === null || interval > MAX_SAMPLE_INTERVAL_MS) return;
    sampleIntervalMs = sampleIntervalMs === null ? interval : sampleIntervalMs * 0.8 + interval * 0.2;
  };

  const getAutoState = (): AutoState | null => {
    if (!autoView) return null;
    const { gridAvgSamples: needed, adjustDelay } = deps.getSettings();
    const samples = Math.min(gridHistory.length, needed);
    let { phase } = autoView;
    if (['ready', 'at-min', 'at-max', 'held'].includes(phase)) {
      if (samples < needed) phase = 'sampling';
      else if (phase === 'ready' && deps.now() - lastAdjustTime < adjustDelay) phase = 'delay';
    }
    const samplesDoneAt = samples >= needed ? 0
      : sampleIntervalMs === null || lastSampleTime === null ? null : lastSampleTime + (needed - samples) * sampleIntervalMs;
    const readyAt = samplesDoneAt === null ? null : Math.round(Math.max(samplesDoneAt, lastAdjustTime + adjustDelay));
    return { ...autoView, phase, samples, needed, readyAt, raisePausedUntil };
  };

  const runSolar = async (settings: Settings, data: any, battery: BatteryPower, mobileCharger: boolean, minAmps: number): Promise<void> => {
    const { vehicle_current_a, contactor_closed } = data.tesla.wallCharge;
    const { grid_power, pv_power } = data.deviceState;
    const { charge_limit, soc } = data.tesla.teslaMate;
    const maxAmps = mobileCharger ? settings.maxAmpsMobile : settings.maxAmps;
    const amps = Math.max(MIN_CHARGE_AMPS, currentAmps ?? 0);

    // grid_power (kW) is negative when importing. Exported power is surplus, so it counts as no import.
    if (typeof grid_power !== 'number' || !Number.isFinite(grid_power)) return;
    const importPower = Math.max(0, -grid_power * 1000);
    gridHistory.push(Math.max(battery.dischargeW, importPower));
    batteryChargeHistory.push(battery.chargeW);
    trackSamplePace(deps.now());
    while (gridHistory.length > settings.gridAvgSamples) {
      gridHistory.shift();
      batteryChargeHistory.shift();
    }
    recordHouseLoad(data, settings.gridAvgSamples);
    const samples = gridHistory.length;
    const avgGridPower = average(gridHistory);
    const avgBatteryCharge = average(batteryChargeHistory);
    describeAuto(settings, data, { minAmps, maxAmps });

    if (restoreSolarMax) {
      if (!contactor_closed) return;
      const restored = await runOneShot('restore', maxAmps, '☀️ Back to Solar Auto', settings, data);
      if (restored || oneShotAttempts >= MAX_ONE_SHOT_ATTEMPTS) restoreSolarMax = false;
      return;
    }

    const now = deps.now();
    if (lastRaiseTime !== null && now - lastRaiseTime >= RAISE_TRIAL_MS) {
      lastRaiseTime = null;
      raisePauseMs = 0;
    }
    if (now - lastAdjustTime < settings.adjustDelay || now < tokenRetryAt) return;

    await ensureToken(settings);

    // Adjust only while the car draws current through a closed contactor and PV power is available.
    if (!(vehicle_current_a >= MIN_DRAW_AMPS && contactor_closed && pv_power > 0)) return;

    if (!deps.isInTimeWindow(settings.chargeHourStart, settings.chargeHourEnd)) {
      console.log('⏰ Outside time window');
      return;
    }

    const volts = Number(data.tesla.wallCharge.grid_v) || DEFAULT_VOLTS;
    const decision = decideSolarAmps(amps, avgGridPower, avgBatteryCharge, {
      minAmps,
      maxAmps,
      importThreshold: settings.importThreshold,
      zeroThreshold: settings.zeroThreshold,
      batteryChargeThreshold: settings.batteryChargeThreshold,
    }, { recentGridPower: average(gridHistory.slice(-Math.ceil(samples / 3))), volts });
    const heavy = checkHeavyLoad(amps, volts, settings, now);
    if (heavy?.action === 'lower' || heavy?.action === 'restore') {
      decision.amps = clamp(heavy.amps, minAmps, maxAmps);
      decision.direction = heavy.action === 'lower' ? 'DOWN' : 'UP';
      decision.step = Math.abs(decision.amps - amps);
      if (heavy.action === 'lower' && decision.amps < amps) rememberHeavyLoad(amps, volts, settings.importThreshold, now);
      if (heavy.action === 'restore') heavyLoad = null;
    }
    const raiseHeld = decision.direction === 'UP' && heavy?.action !== 'restore' && !canRaise(now);
    const ready = heavy ? heavy.action !== 'wait' : samples >= settings.gridAvgSamples;

    if (decision.direction && !raiseHeld && decision.amps !== amps && ready) {
      const secondsSinceLastAdjust = (now - lastAdjustTime) / 1000;
      lastAdjustTime = now;
      if (decision.amps === lastSentAmps) {
        console.log(`Skip API (same amps ${decision.amps})`);
      } else {
        const arrow = decision.direction === 'UP' ? '⬆️' : '⬇️';
        const sent = await sendAmps(decision.amps, [
          `${heavy?.action === 'lower' ? '⚡ Heavy house load\n' : heavy?.action === 'restore' ? '⚡ House load ended\n' : ''}Direction: ${arrow} (STEP: ${decision.step}A) ~ Grid: ${formatter.format(avgGridPower)} W | Battery charging: ${formatter.format(avgBatteryCharge)} W`,
          `⏱ ${secondsSinceLastAdjust.toFixed(1)}s since last adjust`,
        ], data);
        if (sent) trackRaises(decision.direction, now);
      }
    }

    console.log(
      `PV ${formatter.format(pv_power * 1000)} W Grid AVG: ${formatter.format(avgGridPower)} W | Battery charge AVG: ${formatter.format(avgBatteryCharge)} W | NewAmps: ${decision.amps} A CurrentAmps: ${currentAmps} A | Direction: ${decision.direction ?? 'None'}${raiseHeld ? ' (held to save quota)' : ''} | GridAvgSamples: ${samples} | FleetAPI Counter: ${counter}/${maxCommands()} | Soc: ${soc}/${charge_limit} %`,
    );
  };

  const minimumAmps = (settings: Settings): number => {
    if (settings.minimizeGrid) return MIN_CHARGE_AMPS;
    return deps.isWeekend() ? settings.minAmpsWeekend : settings.minAmpsWeekday;
  };

  const process = async (data: any, battery: BatteryPower, mobileCharger: boolean): Promise<number> => {
    // A command can outlast the telemetry interval; never run two control passes at once.
    if (running) return counter;
    running = true;
    try {
      const wallCharge = data?.tesla?.wallCharge;
      if (!wallCharge || !data.tesla.teslaMate || !data.deviceState) return counter;

      const settings = deps.getSettings();
      const minAmps = minimumAmps(settings);
      const actualAmps = Math.round(wallCharge.vehicle_current_a ?? 0);

      if (currentAmps === null) {
        const config = await deps.loadFleetConfig();
        counter = config.dailyCounter;
        lastResetDate = new Date(config.lastUpdate).toDateString();
        currentAmps = Math.max(actualAmps, minAmps);
        lastSentAmps = actualAmps;
        enterMode(settings.chargeMode, settings);
        const charging = wallCharge.contactor_closed ? `charging at ${actualAmps}A` : wallCharge.vehicle_connected ? 'plugged in, not charging' : 'car not plugged in';
        const source = mobileCharger ? 'Mobile Charger' : 'Wall Connector';
        await deps.notify(`🔄 Starting amps sync. ${source}: ${charging} | Mode: ${settings.chargeMode}`);
        return counter;
      }

      await resetDailyCounter();
      enterMode(settings.chargeMode, settings);
      currentAmps = actualAmps;

      if (settings.chargeMode === 'solar') {
        await runSolar(settings, data, battery, mobileCharger, minAmps);
        return counter;
      }

      await runBypass(settings, data, mobileCharger);
      await keepTokenFresh(settings);
    } catch (err: unknown) {
      console.error('Control loop error:', describeError(err));
    } finally {
      running = false;
    }
    return counter;
  };

  // Auto cannot see the sun without inverter data, and the car would keep its last amps.
  // Lowers them to the minimum once per silence; `silentSince` identifies it.
  const lowerWithoutTelemetry = async (tesla: any, mobileCharger: boolean, silentSince: number): Promise<void> => {
    const settings = deps.getSettings();
    if (running || currentAmps === null || settings.chargeMode !== 'solar') return;
    if (!tesla.wallCharge?.contactor_closed || !tesla.teslaMate) return;
    if (!deps.isInTimeWindow(settings.chargeHourStart, settings.chargeHourEnd)) return;
    const amps = Math.round(tesla.wallCharge.vehicle_current_a ?? 0);
    const minAmps = minimumAmps(settings);
    if (amps <= minAmps) return;

    running = true;
    try {
      await resetDailyCounter();
      enterMode(settings.chargeMode, settings);
      currentAmps = amps;
      const label = `⚠️ No inverter data; lowered to the minimum${mobileCharger ? ' (Mobile Charger)' : ''}`;
      // The amps from before the silence must not come back in one step.
      if (await runOneShot(`silent:${silentSince}`, minAmps, label, settings, { tesla })) heavyLoad = null;
    } catch (err: unknown) {
      console.error('Control loop error:', describeError(err));
    } finally {
      running = false;
    }
  };

  // A button in the web UI. Shares the counter and the lock with automatic control. Returns an error, or null.
  const sendCommand = async (command: CarCommand): Promise<string | null> => {
    if (running) return 'Another command is being sent. Try again in a moment.';
    running = true;
    try {
      // Without telemetry, no control pass has loaded the counter yet.
      if (lastResetDate === '') {
        const config = await deps.loadFleetConfig();
        counter = config.dailyCounter;
        lastResetDate = new Date(config.lastUpdate).toDateString();
      }
      await resetDailyCounter();
      if (counter >= maxCommands()) return `Daily command limit reached (${counter} / ${maxCommands()})`;
      await deps.ensureToken();
      counter++;
      await deps.saveCounter(counter);
      const refused = await deps.sendCarCommand(command);
      await deps.notify(`${refused ? '⚠️' : '✅'} Web: ${command}${refused ? ` refused (${refused})` : ''}\nDaily Counter: ${counter} / ${maxCommands()} per days`);
      return refused && `The car refused: ${refused}`;
    } catch (error: unknown) {
      const reason = describeError(error);
      console.error(`Car command ${command} failed:`, reason);
      return `Command failed: ${reason}`;
    } finally {
      running = false;
    }
  };

  // Lets the user repeat a one-shot command whose value has not changed.
  const rearm = (): void => {
    oneShotKey = '';
  };

  return { process, lowerWithoutTelemetry, getCounter: () => counter, getAutoState, rearm, sendCommand };
};
