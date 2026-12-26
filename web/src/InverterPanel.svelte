<script lang="ts">
  import { t } from './i18n.svelte';
  import type { Status } from './bridge.svelte';
  import { power } from './energy';
  import DeviceInfo from './DeviceInfo.svelte';
  import { fixed, heat, STALE_MS } from './format';
  import Icon, { type IconName } from './Icon.svelte';

  let { inverter, now }: { inverter: Status['inverter']; now: number } = $props();

  const state = $derived(inverter?.state ?? {});
  const read = (key: string): number | null => (typeof state[key] === 'number' ? (state[key] as number) : null);
  const text = (key: string): string => (state[key] === undefined || state[key] === '' ? '–' : String(state[key]));
  const amount = (key: string, digits = 1): string =>
    read(key)?.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }) ?? '–';
  const stale = $derived(!inverter || now - inverter.at >= STALE_MS);
  const strings = $derived([1, 2, 3].map((index) => ({ index, volts: read(`pv${index}_voltage`), amps: read(`pv${index}_current`) })).filter(({ volts }) => volts !== null));
  const activeKw = $derived(read('activePower'));
  const output = $derived(power(activeKw));
  const producing = $derived(!stale && (activeKw ?? 0) > 0);
  const rated = $derived(read('inverterPowerRate'));
  const load = $derived(activeKw === null || !rated ? null : Math.min(100, Math.max(0, Math.round((activeKw / rated) * 100))));
  const energy = $derived<{ icon: IconName; tone: string; label: string; value: string }[]>([
    { icon: 'solar', tone: 't-solar', label: t('Produced today'), value: amount('dailyEnergyYield') },
    { icon: 'panel', tone: 't-solar', label: t('Total produced'), value: amount('accumulatedEnergy', 0) },
    { icon: 'grid', tone: 't-power', label: t('Total imported'), value: amount('gridImportEnergy', 0) },
    { icon: 'bolt', tone: 't-good', label: t('Total exported'), value: amount('gridExportEnergy', 2) },
  ]);
  const details = $derived<[string, string, string][]>([
    [t('Grid voltage'), `${fixed(read('gridVolt'))} V`, 't-power'],
    [t('Grid current'), `${fixed(read('gridCurrent'), 2)} A`, 't-power'],
    [t('Frequency'), `${fixed(read('gridFrequency'), 2)} Hz`, 't-power'],
    [t('Efficiency'), `${fixed(read('efficiency'))} %`, producing ? 't-good' : 't-idle'],
    [t('Temperature'), `${fixed(read('temperature'))} °C`, heat(read('temperature'), 55, 70)],
    ['Power factor', fixed(read('gridPowerFactor')), 't-info'],
    [t('Meter'), text('meterType'), 't-plain'],
    [t('Meter status'), text('meterStatus'), text('meterStatus') === 'Normal' ? 't-good' : 't-warn'],
    [t('Grid code'), text('grid_code'), 't-plain'],
  ]);
</script>

<section class={['panel', { stale, glow: producing, 't-solar': producing }]} aria-label="Inverter Huawei">
  <div class={['device-top', producing ? 't-solar' : 't-idle']}>
    <span class="badge-icon"><Icon name="inverter" size={24} /></span>
    <div>
      <h2>Inverter Huawei</h2>
      <p class="state">{stale ? t('No recent data') : text('status')}</p>
    </div>
    <p class="big num">{output[0]}<small>{output[1]}</small></p>
  </div>
  {#if load !== null && rated}
    <div class="load num">
      <div class="track" aria-hidden="true"><span class={{ flowing: producing }} style:width={`${load}%`}></span></div>
      <span>{t('{percent}% of {rated} kW', { percent: load, rated })}</span>
    </div>
  {/if}

  <ul class="tiles num">
    {#each energy as { icon, tone, label, value } (label)}
      <li class={tone}><span class="mark"><Icon name={icon} size={18} /></span><div><span>{label}</span><strong>{value}<small>kWh</small></strong></div></li>
    {/each}
  </ul>

  {#if strings.length}
    <h3 class="device-title">{t('Solar strings')}</h3>
    <ul class="strings num">
      {#each strings as { index, volts, amps } (index)}
        <li class={{ on: !!volts && !stale }}><span>PV{index}</span><strong>{volts ? power(((volts ?? 0) * (amps ?? 0)) / 1000).join(' ') : t('Inactive')}</strong><span>{fixed(volts)} V · {fixed(amps, 2)} A</span></li>
      {/each}
    </ul>
  {/if}

  <h3 class="device-title">{t('Grid and meter')}</h3>
  <dl class="facts num">
    {#each details as [label, value, tone] (label)}<div class={tone}><dt>{label}</dt><dd>{value}</dd></div>{/each}
  </dl>
  <DeviceInfo device={inverter?.device} />
</section>

<style>
  section { display: flex; flex-direction: column; padding: 1rem 1.1rem .8rem; }
  .stale dl, .stale ul, .stale .big, .stale .load { opacity: .5; }
  .load { display: flex; align-items: center; gap: .7rem; margin: .55rem 0 .7rem; font-size: .8rem; color: var(--muted); white-space: nowrap; }
  .track { flex: 1; height: 8px; border-radius: 4px; background: var(--raised); overflow: hidden; }
  .track span { display: block; height: 100%; border-radius: 4px; background: linear-gradient(90deg, #c98500, var(--g-orange)); transition: width .6s ease-out; }
</style>
