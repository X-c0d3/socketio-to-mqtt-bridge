<script lang="ts">
  import { t } from './i18n.svelte';
  import type { Status } from './bridge.svelte';
  import Icon, { type IconName } from './Icon.svelte';
  import { power } from './energy';
  import { placeName } from './places';
  import { dayTime, fixed, SLOW_MS, STALE_MS, uptime } from './format';

  let { status, now }: { status: Status; now: number } = $props();

  type Row = [label: string, value: string];
  // State: up, slow (nothing for 20 s), down, or wait for a device that has not reported since the bridge started.
  type Link = { name: string; icon: IconName; state: 'up' | 'slow' | 'down' | 'wait'; card?: { title: string; note: string; main: string; at?: number; rows: Row[] } };

  const read = (source: Record<string, unknown>, key: string): number | null => (typeof source[key] === 'number' ? (source[key] as number) : null);
  const unit = (value: number | null | undefined, digits: number, suffix: string) => (value === null || value === undefined ? '' : `${fixed(value, digits)} ${suffix}`);
  const kw = (value: number | null) => (value === null ? '' : power(value).join(' '));
  const watts = (value: number | null) => kw(value === null ? null : value / 1000);
  const text = (value: unknown) => (value === undefined || value === null ? '' : String(value));
  const freshness = (device: { at: number } | null) => (!device ? 'wait' : now - device.at < SLOW_MS ? 'up' : now - device.at < STALE_MS ? 'slow' : 'down');

  const wallConnector = $derived.by((): Link => {
    const charger = status.charger;
    if (!charger) return { name: 'Wall Connector', icon: 'charger', state: 'down' };
    return {
      name: 'Wall Connector', icon: 'charger', state: 'up',
      card: {
        title: 'Tesla Wall Connector', at: charger.at,
        note: charger.isMobileCharger ? t('Charging with Mobile Charger') : charger.status,
        main: kw(charger.charging ? ((charger.amps ?? 0) * (charger.volts ?? 230)) / 1000 : 0),
        rows: [
          [t('Current'), unit(charger.amps, 1, 'A')],
          [t('Voltage'), unit(charger.volts, 1, 'V')],
          [t('Frequency'), unit(charger.hz, 2, 'Hz')],
          [t('Session energy'), charger.sessionWh === null ? '' : `${fixed(charger.sessionWh / 1000, 2)} kWh`],
          [t('Session time'), charger.sessionS === null ? '' : uptime(charger.sessionS)],
          [t('Cable'), charger.connected ? t('Plugged in') : t('Unplugged')],
          [t('Handle temp'), unit(charger.handleC, 1, '°C')],
          [t('Board temp'), unit(charger.boardC, 1, '°C')],
          [t('Alerts'), charger.alerts ? String(charger.alerts) : t('None')],
          [t('Uptime'), charger.uptimeS === null ? '' : uptime(charger.uptimeS)],
        ],
      },
    };
  });

  const teslaMate = $derived.by((): Link => {
    const car = status.car;
    if (!car) return { name: 'TeslaMate', icon: 'car', state: 'down' };
    return {
      name: 'TeslaMate', icon: 'car', state: 'up',
      card: {
        title: car.name || 'Tesla', note: car.status, main: `${car.soc}%`, at: car.at,
        rows: [
          [t('Charge limit'), car.chargeLimit ? `${car.chargeLimit}%` : ''],
          [t('Charging power'), car.chargerPower],
          [t('Energy added'), car.charged],
          [t('Time left'), car.remainingTime],
          [t('Expected finish'), car.finishTime],
          [t('Range'), unit(car.rangeKm, 0, 'km')],
          [t('Speed'), car.speedKmh ? unit(car.speedKmh, 0, 'km/h') : ''],
          [t('Inside / outside'), `${fixed(car.insideC)} / ${fixed(car.outsideC)} °C`],
          [t('Location'), car.atPlace ? placeName(car.atPlace) : car.lat === null ? '' : t('Away')],
          [t('Doors'), car.isLocked ? t('Locked') : t('Unlocked')],
          [t('Odometer'), car.mileageKm > 0 ? `${car.mileageKm.toLocaleString('en-US')} km` : ''],
          [t('Software'), car.version],
        ],
      },
    };
  });

  const huawei = $derived.by((): Link => {
    const inverter = status.inverter;
    const link: Link = { name: 'Huawei', icon: 'inverter', state: freshness(inverter) };
    if (!inverter) return link;
    const { state, gridKw } = inverter;
    return {
      ...link,
      card: {
        title: 'Inverter Huawei', note: text(state.status), main: kw(inverter.pvKw), at: inverter.at,
        rows: [
          [gridKw !== null && gridKw > 0 ? t('Grid export') : t('Grid import'), kw(gridKw === null ? null : Math.abs(gridKw))],
          [t('AC output'), kw(read(state, 'activePower'))],
          [t('Produced today'), unit(read(state, 'dailyEnergyYield'), 1, 'kWh')],
          [t('Imported today'), unit(read(state, 'dailyGridImport'), 2, 'kWh')],
          [t('Saved today'), unit(read(state, 'dailyRevenue'), 2, t('THB'))],
          [t('Grid voltage'), unit(read(state, 'gridVolt'), 1, 'V')],
          [t('Temperature'), unit(read(state, 'temperature'), 1, '°C')],
          [t('Efficiency'), unit(read(state, 'efficiency'), 1, '%')],
        ],
      },
    };
  });

  const lvtopsun = $derived.by((): Link => {
    const battery = status.battery;
    const link: Link = { name: 'LVTOPSUN', icon: 'battery', state: freshness(battery) };
    if (!battery) return link;
    const { state } = battery;
    const cells = Array.isArray(state.cells) ? state.cells.filter((cell) => Number.isFinite(cell)) : [];
    return {
      ...link,
      card: {
        title: t('LVTOPSUN battery'), main: `${fixed(battery.soc, 0)}%`, at: battery.at,
        note: state.isCharging ? t('Charging') : battery.isDischarging ? t('Discharging') : t('Idle'),
        rows: [
          [t('Power'), watts(battery.powerW === null ? null : Math.abs(battery.powerW))],
          [t('Voltage'), unit(read(state, 'packVoltage'), 2, 'V')],
          [t('Current'), unit(read(state, 'current'), 2, 'A')],
          [t('Remaining'), `${fixed(read(state, 'remainingAh'), 0)} / ${fixed(read(state, 'fullAh'), 0)} Ah`],
          [t('Health (SOH)'), unit(read(state, 'soh'), 0, '%')],
          [t('Cycles'), fixed(read(state, 'cycleCount'), 0)],
          [t('MOS temp'), unit(read(state, 'mosTemperature'), 1, '°C')],
          [t('Cell spread'), cells.length ? `${fixed((Math.max(...cells) - Math.min(...cells)) * 1000, 0)} mV` : ''],
        ],
      },
    };
  });

  const maxSky = $derived.by((): Link => {
    const device = status.maxSky;
    const link: Link = { name: 'MaxSky', icon: 'panel', state: freshness(device) };
    if (!device) return link;
    const { values } = device;
    const battery = read(values, 'battery_power');
    return {
      ...link,
      card: {
        title: 'MaxSky', note: text(values.working_mode), main: kw(read(values, 'pv_total_power')), at: device.at,
        rows: [
          [`PV1 · ${t('Front')}`, kw(read(values, 'pv1_power'))],
          [`PV2 · ${t('Roof')}`, kw(read(values, 'pv2_power'))],
          [t('Energy today'), unit(read(values, 'pv_energy_today'), 1, 'kWh')],
          [t('Output'), kw(read(values, 'load_power'))],
          [battery !== null && battery < 0 ? t('Battery discharge') : t('Battery charge'), kw(battery === null ? null : Math.abs(battery))],
          [t('Status'), text(values.op_status)],
          [t('Heatsink / radiator'), `${fixed(read(values, 'temp_heatsink'))} / ${fixed(read(values, 'temp_radiator'))} °C`],
          [t('Txt / Env temp'), `${fixed(read(values, 'temp_txt'))} / ${fixed(read(values, 'temp_env'))} °C`],
          [t('Total produced'), unit(read(values, 'pv_energy_total'), 0, 'kWh')],
        ],
      },
    };
  });

  const offGrid = $derived.by((): Link => {
    const device = status.powerBackup;
    const link: Link = { name: 'OffGrid', icon: 'backup', state: freshness(device) };
    if (!device) return link;
    const { ac, charger } = device;
    return {
      ...link,
      card: {
        title: 'OffGrid Backup', note: text(charger.deviceStatus), main: watts(read(ac, 'active_power')), at: device.at,
        rows: [
          [t('AC voltage'), unit(read(ac, 'voltage_usage'), 1, 'V')],
          [t('AC current'), unit(read(ac, 'current_usage'), 2, 'A')],
          [t('Frequency'), unit(read(ac, 'frequency'), 1, 'Hz')],
          ['Power factor', fixed(read(ac, 'pf'), 2)],
          [t('Battery'), `${fixed(read(charger, 'batteryVoltage'))} V · ${fixed(read(charger, 'batteryCapacity'), 0)}%`],
          [t('Low / high today'), `${fixed(read(charger, 'batteryMinOfDay'))} / ${fixed(read(charger, 'batteryMaxOfDay'))} V`],
          [t('Solar panel'), watts(read(charger, 'solarPanelPower'))],
          [t('DC load'), charger.loadStatus === 'OFF' ? t('Off') : watts(read(charger, 'loadPower'))],
          [t('Device temp'), unit(read(charger, 'deviceTemperature'), 0, '°C')],
          [t('Operating'), `${read(charger, 'totalNumberOfOperatingDay')?.toLocaleString('en-US') ?? '–'} ${t('days')}`],
          [t('Battery status'), text(charger.batteryStatus)],
        ],
      },
    };
  });

  const fleetApi = $derived.by((): Link => {
    const token = status.fleetToken;
    const link = { name: 'Fleet API', icon: 'key' } as const;
    if (!token) return { ...link, state: 'wait' };
    const { expiresAt, refreshedAt, lastUpdateAt, renewal, failure } = token;
    const { used, limit } = status.commands;
    const expired = now >= expiresAt;
    const since = (at: number | null) => (at === null ? '' : `${dayTime(at)} · ${age(at)}`);
    return {
      ...link,
      // The bridge checks the token every minute, so an expired one without a failure is about to be renewed.
      state: failure || (expired && !renewal) ? 'down' : 'up',
      card: {
        title: 'Tesla Fleet API', main: `${used} / ${limit}`,
        note: failure ? t('Token renewal failed') : !renewal ? t('Token renewal is off') : expired ? t('Renewing soon') : t('Token is valid'),
        rows: [
          [expired ? t('Token expired') : t('Token expires'), expired ? since(expiresAt) : `${dayTime(expiresAt)} · ${t('in {time}', { time: uptime((expiresAt - now) / 1000) })}`],
          [t('Token renewed'), since(refreshedAt)],
          [t('Last update'), since(lastUpdateAt)],
          [t('Commands left today'), String(Math.max(0, limit - used))],
          [t('Next attempt'), failure ? dayTime(failure.retryAt) : ''],
        ],
      },
    };
  });

  const links = $derived<Link[]>([
    { name: 'MQTT', icon: 'broker', state: status.mqttConnected ? 'up' : 'down' },
    { name: 'Socket.IO', icon: 'socket', state: status.socketConnected ? 'up' : 'down' },
    wallConnector, teslaMate, huawei, lvtopsun, maxSky, offGrid, fleetApi,
  ]);
  const age = (at: number) => {
    const seconds = Math.max(0, Math.round((now - at) / 1000));
    return seconds < 60 ? t('{seconds}s ago', { seconds }) : t('{time} ago', { time: uptime(seconds) });
  };

  let open = $state('');
  let list: HTMLElement;
  // A mouse opens a card by pointing, a finger by tapping, a keyboard by moving the focus.
  let byMouse = false;
</script>

<svelte:window
  onkeydown={(event) => { if (event.key === 'Escape') open = ''; }}
  onpointerdown={(event) => { if (!list?.contains(event.target as Node)) open = ''; }}
/>

<ul bind:this={list} aria-label={t('Connections')}>
  {#each links as { name, icon, state, card } (name)}
    <li
      class={state}
      onpointerenter={(event) => { byMouse = event.pointerType === 'mouse'; if (byMouse) open = name; }}
      onpointerleave={(event) => { if (event.pointerType === 'mouse') open = ''; }}
    >
      {#snippet label()}<i><Icon name={icon} size={18} /></i>{name}{#if state === 'down'}<span class="spoken">{t('offline')}</span>{:else if state === 'wait'}<span>{t('waiting')}</span>{:else if state === 'slow' && card?.at}<span class="silence num">{t('{seconds}s', { seconds: Math.round((now - card.at) / 1000) })}</span>{/if}{/snippet}
      {#if card}
        <button
          aria-expanded={open === name}
          aria-controls={open === name ? 'link-card' : undefined}
          onclick={() => { open = open === name && !byMouse ? '' : name; }}
          onfocus={(event) => { if (event.currentTarget.matches(':focus-visible')) open = name; }}
          onblur={() => { if (open === name) open = ''; }}
        >{@render label()}</button>
        {#if open === name}
          <div class="holder">
            <section id="link-card" aria-label={`${t('Details')}: ${card.title}`}>
              <div class="top">
                <div><h2>{card.title}</h2><p class="muted">{card.note || '–'}</p></div>
                <p class="main num">{card.main || '–'}</p>
              </div>
              <dl class="num">
                {#each card.rows.filter(([, value]) => value) as [title, value] (title)}<div><dt>{title}</dt><dd>{value}</dd></div>{/each}
              </dl>
              {#if card.at}<p class={['age num', { late: now - card.at >= STALE_MS }]}>{t('Updated')} {age(card.at)}</p>{/if}
            </section>
          </div>
        {/if}
      {:else}<span class="plain">{@render label()}</span>{/if}
    </li>
  {/each}
</ul>

<style>
  ul { display: flex; flex-wrap: wrap; gap: .1rem .15rem; list-style: none; margin: 0; padding: 0; font-size: .88rem; }
  li { position: relative; }
  button, .plain { display: flex; align-items: center; gap: .4rem; padding: .25rem .5rem; border: 0; border-radius: 999px; background: none; white-space: nowrap; }
  button[aria-expanded='true'] { background: var(--raised); }
  i { position: relative; display: flex; color: var(--good); }
  .down button, .down .plain { color: var(--bad); }
  .down i { color: #ff5449; }
  /* The red, crossed-out icon replaces the word, so it does not depend on color alone. */
  .down i::after { content: ''; position: absolute; top: 50%; left: -2px; right: -2px; height: 2px; border-radius: 1px; background: currentColor; box-shadow: 0 0 0 1.500px var(--bg); transform: rotate(-45deg); }
  /* Screen readers still get the word. */
  .spoken { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .slow button, .slow i { color: #ffab40; }
  /* Below the name, so that several slow devices do not wrap the header. */
  .silence { position: absolute; top: calc(100% - .5rem); left: 1.9rem; font-size: .68rem; line-height: 1; }
  .wait .plain { color: var(--muted); }
  .wait i { color: var(--muted); }
  /* The padding bridges the gap, so the card stays open while the mouse moves onto it. */
  .holder { position: absolute; z-index: 10; top: 100%; left: 0; width: 25rem; padding-top: .4rem; }
  section { padding: 1rem 1.1rem .8rem; background: var(--panel); border: 1px solid #565656; border-radius: var(--radius); box-shadow: 0 12px 32px rgb(0 0 0 / .55); animation: open .16s ease-out; }
  @keyframes open { from { opacity: 0; transform: translateY(-6px); } }
  .top { display: flex; justify-content: space-between; align-items: center; gap: 1rem; margin-bottom: .7rem; }
  .main { font-size: 1.9rem; font-weight: 600; line-height: 1.1; white-space: nowrap; }
  dl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .5rem 1rem; margin: 0; }
  dt { font-size: .84rem; color: var(--muted); }
  dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
  .age { margin-top: .7rem; padding-top: .5rem; border-top: 1px solid var(--line); font-size: .84rem; color: var(--muted); }
  .late { color: var(--bad); }
  @media (max-width: 860px) {
    ul { position: relative; }
    li { position: static; }
    .holder { width: min(25rem, 100%); }
  }
</style>
