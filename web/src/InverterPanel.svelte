<script lang="ts">
  import { t } from './i18n.svelte';
  import type { Status } from './bridge.svelte';
  import DeviceInfo from './DeviceInfo.svelte';
  import { power } from './energy';
  import { fixed, STALE_MS } from './format';

  let { inverter, now }: { inverter: Status['inverter']; now: number } = $props();

  const state = $derived(inverter?.state ?? {});
  const read = (key: string): number | null => (typeof state[key] === 'number' ? (state[key] as number) : null);
  const text = (key: string): string => (state[key] === undefined || state[key] === '' ? '–' : String(state[key]));
  const amount = (key: string, digits = 1): string =>
    read(key)?.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }) ?? '–';
  const stale = $derived(!inverter || now - inverter.at >= STALE_MS);
  const strings = $derived([1, 2, 3].map((index) => ({ index, volts: read(`pv${index}_voltage`), amps: read(`pv${index}_current`) })).filter(({ volts }) => volts !== null));
  const output = $derived(power(read('activePower')));
</script>

<section class={['panel', { stale }]} aria-label="Inverter Huawei">
  <div class="top">
    <div>
      <h2>Inverter Huawei</h2>
      <p class="muted">{stale ? t('No recent data') : text('status')}</p>
    </div>
    <p class="output num">{output[0]}<small>{output[1]}</small></p>
  </div>

  <dl class="num">
    <div><dt>{t('Produced today')}</dt><dd>{amount('dailyEnergyYield')} kWh</dd></div>
    <div><dt>{t('Total produced')}</dt><dd>{amount('accumulatedEnergy', 0)} kWh</dd></div>
    <div><dt>{t('Total imported')}</dt><dd>{amount('gridImportEnergy', 0)} kWh</dd></div>
    <div><dt>{t('Total exported')}</dt><dd>{amount('gridExportEnergy', 2)} kWh</dd></div>
  </dl>

  {#if strings.length}
    <h3>{t('Solar strings')}</h3>
    <ul class="num">
      {#each strings as { index, volts, amps }}
        <li class={{ idle: !volts }}><span>PV{index}</span><strong>{volts ? power(((volts ?? 0) * (amps ?? 0)) / 1000).join(' ') : t('Inactive')}</strong><span>{fixed(volts)} V · {fixed(amps, 2)} A</span></li>
      {/each}
    </ul>
  {/if}

  <h3>{t('Grid and meter')}</h3>
  <dl class="num">
    <div><dt>{t('Grid voltage')}</dt><dd>{fixed(read('gridVolt'))} V</dd></div>
    <div><dt>{t('Grid current')}</dt><dd>{fixed(read('gridCurrent'), 2)} A</dd></div>
    <div><dt>{t('Frequency')}</dt><dd>{fixed(read('gridFrequency'), 2)} Hz</dd></div>
    <div><dt>{t('Efficiency')}</dt><dd>{fixed(read('efficiency'))} %</dd></div>
    <div><dt>{t('Temperature')}</dt><dd>{fixed(read('temperature'))} °C</dd></div>
    <div><dt>Power factor</dt><dd>{fixed(read('gridPowerFactor'))}</dd></div>
    <div><dt>{t('Meter')}</dt><dd>{text('meterType')}</dd></div>
    <div><dt>{t('Meter status')}</dt><dd>{text('meterStatus')}</dd></div>
    <div><dt>{t('Grid code')}</dt><dd>{text('grid_code')}</dd></div>
  </dl>

  <DeviceInfo device={inverter?.device} />
</section>

<style>
  section { padding: 1rem 1.1rem; }
  .stale dl, .stale ul, .stale .output { opacity: .5; }
  .top { display: flex; justify-content: space-between; align-items: center; gap: 1rem; margin-bottom: .7rem; }
  .top .muted { font-size: .88rem; }
  .output { font-size: 2.2rem; font-weight: 600; line-height: 1.1; white-space: nowrap; }
  small { font-size: .5em; color: var(--muted); margin-left: .15em; }
  h3 { margin: .8rem 0 .4rem; font-size: .9rem; font-weight: 600; }
  dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr)); gap: .55rem .8rem; margin: 0; }
  dt { font-size: .84rem; color: var(--muted); }
  dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr)); gap: .4rem; }
  li { background: var(--raised); border-radius: 6px; padding: .45rem .6rem; display: grid; }
  li span { font-size: .78rem; color: var(--muted); }
  .idle strong { color: var(--muted); font-weight: 500; }
</style>
