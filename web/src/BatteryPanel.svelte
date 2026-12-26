<script lang="ts">
  import { t } from './i18n.svelte';
  import type { Status } from './bridge.svelte';
  import DeviceInfo from './DeviceInfo.svelte';
  import { power } from './energy';
  import { fixed, STALE_MS } from './format';

  let { battery, now }: { battery: Status['battery']; now: number } = $props();

  const numbers = (value: unknown): number[] => (Array.isArray(value) ? value.filter((item) => Number.isFinite(item)) : []);
  const state = $derived(battery?.state ?? {});
  const read = (key: string): number | null => (typeof state[key] === 'number' ? (state[key] as number) : null);
  const cells = $derived(numbers(state.cells));
  const temperatures = $derived(numbers(state.cellTemperatures));
  const highest = $derived(Math.max(...cells));
  const lowest = $derived(Math.min(...cells));
  // The arrows only mark the extremes; the colour is a warning that the cells drift apart.
  const UNEVEN_MV = 50;
  const spreadMv = $derived(Math.round((highest - lowest) * 1000));
  const uneven = $derived(spreadMv >= UNEVEN_MV);
  const hottest = $derived(Math.max(...temperatures));
  const coolest = $derived(Math.min(...temperatures));
  const stale = $derived(!battery || now - battery.at >= STALE_MS);
  const label = $derived(stale ? t('No recent data') : state.isCharging ? t('Charging') : battery?.isDischarging ? t('Discharging') : t('Idle'));
  const soc = $derived(battery?.soc ?? 0);
</script>

<section class={['panel', { stale }]} aria-label={t('LVTOPSUN battery')}>
  <div class="top">
    <div>
      <h2>{t('LVTOPSUN battery')}</h2>
      <p class="muted num">{label}{#if !stale && battery?.powerW}{' '}{power(Math.abs(battery.powerW) / 1000).join(' ')}{/if}</p>
    </div>
    <p class="soc num">{fixed(battery?.soc, 0)}<small>%</small></p>
  </div>
  <div class="bar" role="img" aria-label={`${t('Home battery')} ${soc}%`}><span class={[soc < 25 ? 'low' : soc < 50 ? 'mid' : '', { flowing: !stale && !!state.isCharging }]} style:width={`${soc}%`}></span></div>
  <dl class="num">
    <div><dt>{t('Voltage')}</dt><dd>{fixed(read('packVoltage'), 2)} V</dd></div>
    <div><dt>{t('Current')}</dt><dd>{fixed(read('current'), 2)} A</dd></div>
    <div><dt>{t('Remaining')}</dt><dd>{fixed(read('remainingAh'), 0)} / {fixed(read('fullAh'), 0)} Ah</dd></div>
    <div><dt>{t('Health (SOH)')}</dt><dd>{fixed(read('soh'), 0)} %</dd></div>
    <div><dt>{t('Cycles')}</dt><dd>{fixed(read('cycleCount'), 0)}</dd></div>
    <div><dt>MOS</dt><dd>{fixed(read('mosTemperature'))} °C</dd></div>
    <div><dt>{t('Ambient temp')}</dt><dd>{fixed(read('ambientTemperature'))} °C</dd></div>
    {#if temperatures.length}
      <div><dt>{t('Hottest / coolest')}</dt><dd>{fixed(hottest)} / {fixed(coolest)} °C</dd></div>
      <div><dt>{t('Temp spread')}</dt><dd>{fixed(hottest - coolest)} °C</dd></div>
      <div class="wide"><dt>{t('Cells')} C1–C{temperatures.length}</dt><dd>{temperatures.map((value) => fixed(value)).join(' / ')} °C</dd></div>
    {/if}
  </dl>
  {#if cells.length}
    <div class="cells-title"><h3>{t('Cell voltage (V)')}</h3><span class="muted num">{#if spreadMv}▲ {t('highest')} ▼ {t('lowest')}{' · '}{/if}<strong class={{ uneven }}>{t('Spread')} {spreadMv} mV</strong></span></div>
    <ol class="num">
      {#each cells as cell, index}
        <li class={{ uneven: uneven && (cell === highest || cell === lowest) }}>
          <span>{index + 1}</span>{fixed(cell, 3)}{#if highest !== lowest && cell === highest}<b aria-label={t('highest')}>▲</b>{:else if highest !== lowest && cell === lowest}<b aria-label={t('lowest')}>▼</b>{/if}
        </li>
      {/each}
    </ol>
  {/if}
  <DeviceInfo device={battery?.device} detailed />
</section>

<style>
  section { padding: 1rem 1.1rem; }
  .stale dl, .stale ol, .stale .soc { opacity: .5; }
  .top { display: flex; justify-content: space-between; align-items: center; gap: 1rem; }
  .top .muted { font-size: .88rem; }
  .soc { font-size: 2.6rem; font-weight: 600; line-height: 1.1; }
  small { font-size: .5em; color: var(--muted); margin-left: .1em; }
  .bar { height: 14px; border-radius: 4px; background: var(--raised); margin: .6rem 0 .8rem; overflow: hidden; }
  .bar span { display: block; height: 100%; background: var(--g-green); }
  .bar .mid { background: var(--g-orange); }
  .bar .low { background: var(--g-red); }
  dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(6.4rem, 1fr)); gap: .55rem .8rem; margin: 0; }
  dt { font-size: .84rem; color: var(--muted); }
  dd { margin: 0; font-weight: 600; }
  dd { overflow-wrap: anywhere; }
  .wide { grid-column: span 2; }
  .cells-title { display: flex; justify-content: space-between; align-items: baseline; margin: .8rem 0 .4rem; }
  h3 { margin: 0; font-size: .9rem; font-weight: 600; }
  .cells-title span { font-size: .82rem; }
  ol { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(4, 1fr); gap: .35rem; }
  li { position: relative; background: var(--raised); border-radius: 6px; padding: .3rem .4rem; font-size: .88rem; text-align: center; border: 1px solid transparent; }
  li span { display: block; font-size: .7rem; color: var(--muted); line-height: 1.2; }
  li b { position: absolute; top: .2rem; right: .35rem; font-size: .6rem; color: var(--muted); }
  @container (min-width: 1020px) { ol { grid-template-columns: repeat(8, 1fr); } li { padding: .25rem .1rem; } li b { right: .2rem; } }
  .cells-title strong { font-weight: 600; }
  strong.uneven, li.uneven b { color: var(--g-orange); }
  li.uneven { border-color: var(--g-orange); }
</style>
