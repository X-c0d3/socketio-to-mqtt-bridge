<script lang="ts">
  import { t } from './i18n.svelte';
  import type { Status } from './bridge.svelte';
  import BatteryHistory from './BatteryHistory.svelte';
  import DeviceInfo from './DeviceInfo.svelte';
  import { power } from './energy';
  import { fixed, heat, STALE_MS } from './format';
  import Icon, { type IconName } from './Icon.svelte';

  let { battery, now }: { battery: Status['battery']; now: number } = $props();

  let readout = $state('');
  const numbers = (value: unknown): number[] => (Array.isArray(value) ? value.filter((item) => Number.isFinite(item)) : []);
  const values = $derived(battery?.state ?? {});
  const read = (key: string): number | null => (typeof values[key] === 'number' ? (values[key] as number) : null);
  const cells = $derived(numbers(values.cells));
  const temperatures = $derived(numbers(values.cellTemperatures));
  const highest = $derived(Math.max(...cells));
  const lowest = $derived(Math.min(...cells));
  // The arrows only mark the extremes; the colour is a warning that the cells drift apart.
  const UNEVEN_MV = 50;
  const spreadMv = $derived(Math.round((highest - lowest) * 1000));
  const uneven = $derived(spreadMv >= UNEVEN_MV);
  const hottest = $derived(Math.max(...temperatures));
  const coolest = $derived(Math.min(...temperatures));
  const stale = $derived(!battery || now - battery.at >= STALE_MS);
  const label = $derived(stale ? t('No recent data') : values.isCharging ? t('Charging') : battery?.isDischarging ? t('Discharging') : t('Idle'));
  const soc = $derived(battery?.soc ?? 0);
  const tone = $derived(soc < 25 ? 't-bad' : soc < 50 ? 't-warn' : 't-good');
  const flow = $derived(stale ? 't-idle' : values.isCharging ? 't-good' : battery?.isDischarging ? 't-warn' : 't-idle');
  const soh = $derived(read('soh'));
  // Many cells often share the same reading; arrows on all of them would say nothing.
  const MAX_MARKS = 3;
  const mark = (cell: number): 'highest' | 'lowest' | null => {
    if (highest === lowest || (cell !== highest && cell !== lowest)) return null;
    return cells.filter((other) => other === cell).length > MAX_MARKS ? null : cell === highest ? 'highest' : 'lowest';
  };
  const tiles = $derived<{ icon: IconName; tone: string; label: string; value: string; unit: string }[]>([
    { icon: 'battery', tone, label: t('Remaining'), value: fixed(read('remainingAh'), 0), unit: `/ ${fixed(read('fullAh'), 0)} Ah` },
    { icon: 'heart', tone: soh === null ? 't-idle' : soh >= 80 ? 't-good' : soh >= 70 ? 't-warn' : 't-bad', label: t('Health (SOH)'), value: fixed(soh, 0), unit: '%' },
    { icon: 'bolt', tone: 't-power', label: t('Voltage'), value: fixed(read('packVoltage'), 2), unit: 'V' },
    { icon: 'wave', tone: flow, label: t('Current'), value: fixed(read('current'), 2), unit: 'A' },
  ]);
  const facts = $derived<[string, string, string, boolean?][]>([
    [t('Cycles'), fixed(read('cycleCount'), 0), 't-info'],
    ['MOS', `${fixed(read('mosTemperature'))} °C`, heat(read('mosTemperature'), 50, 70)],
    [t('Ambient temp'), `${fixed(read('ambientTemperature'))} °C`, heat(read('ambientTemperature'), 45, 55)],
    ...(temperatures.length ? [
      [t('Temp spread'), `${fixed(hottest - coolest)} °C`, heat(hottest - coolest, 5, 10)],
      [t('Hottest / coolest'), `${fixed(hottest)} / ${fixed(coolest)} °C`, heat(hottest, 45, 55), true],
      [`${t('Cells')} C1–C${temperatures.length}`, `${temperatures.map((value) => fixed(value)).join(' / ')} °C`, heat(hottest, 45, 55), true],
    ] as [string, string, string, boolean?][] : []),
  ]);
</script>

<section class={['panel glow', tone, { stale }]} aria-label={t('LVTOPSUN battery')}>
  <div class="device-top">
    <span class="badge-icon"><Icon name="battery" size={24} /></span>
    <div>
      <h2>{t('LVTOPSUN battery')}</h2>
      <p class={['state num', flow]}>{#if readout}{readout}{:else}{label}{#if !stale && battery?.powerW}{' '}{power(Math.abs(battery.powerW) / 1000).join(' ')}{/if}{/if}</p>
    </div>
    <p class="big num">{fixed(battery?.soc, 0)}<small>%</small></p>
  </div>
  <BatteryHistory bind:readout />
  <ul class="tiles num">
    {#each tiles as { icon, tone, label, value, unit } (label)}
      <li class={tone}><span class="mark"><Icon name={icon} size={18} /></span><div><span>{label}</span><strong>{value}<small>{unit}</small></strong></div></li>
    {/each}
  </ul>
  <dl class="facts num" style:--cols={4}>
    {#each facts as [name, value, tone, wide] (name)}<div class={[tone, { wide }]}><dt>{name}</dt><dd>{value}</dd></div>{/each}
  </dl>
  {#if cells.length}
    <div class="cells-title"><h3>{t('Cell voltage (V)')}</h3><span class="num">{#if spreadMv}<b class="t-warn">▲</b> {t('highest')} <b class="t-power">▼</b> {t('lowest')}{' · '}{/if}<strong class={uneven ? 't-warn' : 't-good'}>{t('Spread')} {spreadMv} mV</strong></span></div>
    <ol class="num">
      {#each cells.map((cell) => ({ cell, extreme: mark(cell) })) as { cell, extreme }, index}
        <li class={{ marked: !!extreme, 't-warn': extreme === 'highest', 't-power': extreme === 'lowest', uneven: uneven && (cell === highest || cell === lowest) }}>
          <span>{index + 1}</span>{fixed(cell, 3)}{#if extreme}<b class={extreme === 'highest' ? 't-warn' : 't-power'} aria-label={t(extreme)}>{extreme === 'highest' ? '▲' : '▼'}</b>{/if}
        </li>
      {/each}
    </ol>
  {/if}
  <DeviceInfo device={battery?.device} />
</section>

<style>
  section { display: flex; flex-direction: column; padding: 1rem 1.1rem .8rem; }
  .stale dl, .stale ol, .stale ul, .stale .big { opacity: .5; }
  /* Tighter than the shared styles: this pays for the chart, so that the card does not make its row higher. */
  .tiles li { padding-block: .2rem; }
  .facts { margin-top: .4rem; }
  .facts div { padding-block: .2rem; }
  .cells-title { display: flex; justify-content: space-between; align-items: baseline; margin: .7rem 0 .35rem; }
  h3 { margin: 0; font-size: .9rem; font-weight: 600; }
  .cells-title > span { font-size: .8rem; color: var(--muted); }
  .cells-title b, .cells-title strong { font-weight: 600; color: var(--ink); }
  ol { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(4, 1fr); gap: .35rem; }
  li { position: relative; }
  ol li { display: flex; justify-content: center; align-items: baseline; gap: .25rem; padding: .1rem; border-radius: 6px; font-size: .82rem; font-weight: 600; color: #9fe3b7; background: rgb(67 196 122 / .13); border: 1px solid rgb(67 196 122 / .2); }
  ol span { font-size: .62rem; font-weight: 400; color: var(--muted); }
  /* On the edge of the cell, so that it needs no room beside the value. */
  ol b { position: absolute; top: -.42rem; right: .1rem; font-size: .58rem; line-height: 1; color: var(--ink); }
  @container (min-width: 1020px) { ol { grid-template-columns: repeat(8, 1fr); gap: .35rem .25rem; } }
  ol .marked { border-color: var(--ink); }
  ol .uneven { color: #ffc266; background: rgb(255 159 28 / .16); border-color: var(--g-orange); }
</style>
