<script lang="ts">
  import { t } from './i18n.svelte';
  import type { Status } from './bridge.svelte';
  import DeviceInfo from './DeviceInfo.svelte';
  import { power } from './energy';
  import { fixed, heat, STALE_MS } from './format';
  import Icon, { type IconName } from './Icon.svelte';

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
  const tone = $derived(soc < 25 ? 't-bad' : soc < 50 ? 't-warn' : 't-good');
  const flow = $derived(stale ? 't-idle' : state.isCharging ? 't-good' : battery?.isDischarging ? 't-warn' : 't-idle');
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
      <p class={['state num', flow]}>{label}{#if !stale && battery?.powerW}{' '}{power(Math.abs(battery.powerW) / 1000).join(' ')}{/if}</p>
    </div>
    <p class="big num">{fixed(battery?.soc, 0)}<small>%</small></p>
  </div>
  <div class="level" role="img" aria-label={`${t('Home battery')} ${soc}%`}><span class={{ flowing: !stale && !!state.isCharging }} style:width={`${soc}%`}></span></div>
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
        <li class={{ uneven: uneven && (cell === highest || cell === lowest) }}>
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
  .facts { margin-top: .5rem; }
  .cells-title { display: flex; justify-content: space-between; align-items: baseline; margin: .7rem 0 .35rem; }
  h3 { margin: 0; font-size: .9rem; font-weight: 600; }
  .cells-title > span { font-size: .8rem; color: var(--muted); }
  .cells-title b, .cells-title strong { font-weight: 600; color: var(--ink); }
  ol { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(4, 1fr); gap: .35rem; }
  li { position: relative; }
  ol li { padding: .3rem .4rem; border-radius: 7px; font-size: .88rem; font-weight: 600; text-align: center; color: #9fe3b7; background: linear-gradient(180deg, rgb(67 196 122 / .07), rgb(67 196 122 / .2)); border: 1px solid rgb(67 196 122 / .2); }
  ol span { display: block; font-size: .7rem; font-weight: 400; color: var(--muted); line-height: 1.2; }
  ol b { position: absolute; top: .2rem; right: .35rem; font-size: .6rem; color: var(--ink); }
  @container (min-width: 1020px) { ol { grid-template-columns: repeat(8, 1fr); } ol li { padding: .25rem .1rem; } ol b { right: .2rem; } }
  ol .uneven { color: #ffc266; background: rgb(255 159 28 / .16); border-color: var(--g-orange); }
</style>
