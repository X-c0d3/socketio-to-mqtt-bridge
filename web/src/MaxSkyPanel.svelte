<script lang="ts">
  import { t } from './i18n.svelte';
  import type { Status } from './bridge.svelte';
  import { power } from './energy';
  import { fixed, STALE_MS } from './format';

  let { device, now }: { device: Status['maxSky']; now: number } = $props();

  const values = $derived(device?.values ?? {});
  const read = (key: string): number | null => (typeof values[key] === 'number' ? (values[key] as number) : null);
  const kwh = (key: string, digits = 1) => `${read(key)?.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }) ?? '–'} kWh`;
  const stale = $derived(!device || now - device.at >= STALE_MS);
  const solar = $derived(power(read('pv_total_power')));
  const strings = $derived([
    { name: `PV1 · ${t('Front')}`, key: 'pv1' },
    { name: `PV2 · ${t('Roof')}`, key: 'pv2' },
  ].map(({ name, key }) => ({ name, kw: read(`${key}_power`), volts: read(`${key}_voltage`), amps: read(`${key}_current`) })));
  const battery = $derived(read('battery_power'));
  const rated = $derived(read('output_rated_power'));
  const load = $derived.by(() => {
    const output = read('load_power');
    return output === null || !rated ? null : Math.round((output * 100000) / rated);
  });
</script>

<section class={['panel', { stale }]} aria-label="MaxSky">
  <div class="top">
    <div>
      <h2>MaxSky</h2>
      <p class="muted">{stale ? t('No recent data') : values.working_mode || '–'}</p>
    </div>
    <p class="output num">{solar[0]}<small>{solar[1]}</small></p>
  </div>
  <ul class="num">
    {#each strings as { name, kw, volts, amps } (name)}
      <li class={{ idle: !kw }}><span>{name}</span><strong>{kw ? power(kw).join(' ') : t('Inactive')}</strong><span>{fixed(volts)} V · {fixed(amps)} A</span></li>
    {/each}
    <li><span>{t('Energy today')}</span><strong>{kwh('pv_energy_today')}</strong><span>{t('This month')} {kwh('pv_energy_month', 0)}</span></li>
  </ul>
  <div class="load num">
    <p>
      <span>{t('Output')} <strong>{power(read('load_power')).join(' ')}</strong> <span class="muted">· {fixed(read('output_voltage'))} V · {fixed(read('output_current'))} A</span></span>
      {#if load !== null && rated}<strong>{t('{percent}% of {rated} kW', { percent: load, rated: rated / 1000 })}</strong>{/if}
    </p>
    <div class="track" aria-hidden="true"><i class={load === null ? '' : load >= 95 ? 'full' : load >= 80 ? 'near' : ''} style:width={`${Math.min(100, load ?? 0)}%`}></i></div>
  </div>
  <dl class="num">
    <div><dt>{t('Output today')}</dt><dd>{kwh('load_energy_today', 2)}</dd></div>
    <div><dt>{t('Battery')} · SOH</dt><dd>{fixed(read('battery_soc'), 0)}% · {fixed(read('battery_soh'), 0)}%</dd></div>
    <div><dt>{battery !== null && battery < 0 ? t('Battery discharge') : t('Battery charge')}</dt><dd>{power(battery === null ? null : Math.abs(battery)).join(' ')}</dd></div>
    <div><dt>{t('Battery voltage')}</dt><dd>{fixed(read('battery_voltage'))} V · {fixed(read('battery_current'))} A</dd></div>
    <div><dt>{t('Heatsink / radiator')}</dt><dd>{fixed(read('temp_heatsink'))} / {fixed(read('temp_radiator'))} °C</dd></div>
    <div><dt>{t('Txt / Env temp')}</dt><dd>{fixed(read('temp_txt'))} / {fixed(read('temp_env'))} °C</dd></div>
  </dl>
</section>

<style>
  section { padding: 1rem 1.1rem; }
  .stale dl, .stale ul, .stale .load, .stale .output { opacity: .5; }
  .top { display: flex; justify-content: space-between; align-items: center; gap: 1rem; margin-bottom: .7rem; }
  .top .muted { font-size: .88rem; }
  .output { font-size: 2.2rem; font-weight: 600; line-height: 1.1; white-space: nowrap; }
  small { font-size: .5em; color: var(--muted); margin-left: .15em; }
  ul { list-style: none; margin: 0 0 .5rem; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr)); gap: .4rem; }
  li { background: var(--raised); border-radius: 6px; padding: .45rem .6rem; display: grid; }
  li span { font-size: .78rem; color: var(--muted); }
  .idle strong { color: var(--muted); font-weight: 500; }
  .load { margin-bottom: .6rem; }
  .load p { display: flex; justify-content: space-between; align-items: baseline; margin: 0 0 .25rem; font-size: .9rem; }
  .track { height: 8px; border-radius: 4px; background: var(--raised); overflow: hidden; }
  .track i { display: block; height: 100%; background: var(--g-green); transition: width .6s ease-out; }
  .track i.near { background: var(--g-orange); }
  .track i.full { background: var(--g-red); }
  dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(7.2rem, 1fr)); gap: .55rem .8rem; margin: 0; }
  dt { font-size: .84rem; color: var(--muted); }
  dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
</style>
