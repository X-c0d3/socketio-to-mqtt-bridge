<script lang="ts">
  import { t } from './i18n.svelte';
  import type { Status } from './bridge.svelte';
  import DeviceInfo from './DeviceInfo.svelte';
  import { power } from './energy';
  import { fixed, heat, STALE_MS } from './format';
  import Icon from './Icon.svelte';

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
  const producing = $derived(!stale && (read('pv_total_power') ?? 0) > 0);
  // At night the charger still runs from the battery: green is online, orange is making solar power.
  const tone = $derived(producing ? 't-solar' : stale ? 't-idle' : 't-good');
  const loadTone = $derived(load === null ? 't-idle' : load >= 95 ? 't-bad' : load >= 80 ? 't-warn' : 't-good');
  const soc = $derived(read('battery_soc'));
  const hotter = (first: string, second: string) => {
    const known = [read(first), read(second)].filter((value) => value !== null);
    return heat(known.length ? Math.max(...known) : null, 65, 80);
  };
  const facts = $derived<[string, string, string][]>([
    [t('Output today'), kwh('load_energy_today', 2), 't-solar'],
    [`${t('Battery')} · SOH`, `${fixed(soc, 0)}% · ${fixed(read('battery_soh'), 0)}%`, soc === null ? 't-idle' : soc < 25 ? 't-bad' : soc < 50 ? 't-warn' : 't-good'],
    [battery !== null && battery < 0 ? t('Battery discharge') : t('Battery charge'), power(battery === null ? null : Math.abs(battery)).join(' '), !battery ? 't-idle' : battery < 0 ? 't-warn' : 't-good'],
    [t('Battery voltage'), `${fixed(read('battery_voltage'))} V · ${fixed(read('battery_current'))} A`, 't-power'],
    [t('Heatsink / radiator'), `${fixed(read('temp_heatsink'))} / ${fixed(read('temp_radiator'))} °C`, hotter('temp_heatsink', 'temp_radiator')],
    [t('Txt / Env temp'), `${fixed(read('temp_txt'))} / ${fixed(read('temp_env'))} °C`, hotter('temp_txt', 'temp_env')],
  ]);
</script>

<section class={['panel', { stale, glow: producing, 't-solar': producing }]} aria-label="MaxSky">
  <div class={['device-top', tone]}>
    <span class="badge-icon"><Icon name="panel" size={24} /></span>
    <div>
      <h2>MaxSky</h2>
      <p class="state">{stale ? t('No recent data') : values.working_mode || '–'}</p>
    </div>
    <p class={['big num', { 't-idle': !producing }]}>{solar[0]}<small>{solar[1]}</small></p>
  </div>
  <ul class="strings num">
    {#each strings as { name, kw, volts, amps } (name)}
      <li class={{ on: !!kw && !stale }}><span>{name}</span><strong>{kw ? power(kw).join(' ') : t('Inactive')}</strong><span>{fixed(volts)} V · {fixed(amps)} A</span></li>
    {/each}
    <li class={['today', device ? 't-solar' : 't-idle']}><span>{t('Energy today')}</span><strong>{kwh('pv_energy_today')}</strong><span>{t('This month')} {kwh('pv_energy_month', 0)}</span></li>
  </ul>
  <div class={['load num', loadTone]}>
    <p>
      <span>{t('Output')} <strong>{power(read('load_power')).join(' ')}</strong> <span class="muted">· {fixed(read('output_voltage'))} V · {fixed(read('output_current'))} A</span></span>
      {#if load !== null && rated}<strong>{t('{percent}% of {rated} kW', { percent: load, rated: rated / 1000 })}</strong>{/if}
    </p>
    <div class="level" aria-hidden="true"><span style:width={`${Math.min(100, load ?? 0)}%`}></span></div>
  </div>
  <dl class="facts num">
    {#each facts as [name, value, tone] (name)}<div class={device ? tone : 't-idle'}><dt>{name}</dt><dd>{value}</dd></div>{/each}
  </dl>
  <DeviceInfo at={device?.at ?? null} />
</section>

<style>
  section { display: flex; flex-direction: column; padding: 1rem 1.1rem .8rem; }
  .stale dl, .stale ul, .stale .load, .stale .big { opacity: .6; }
  .strings { margin: .6rem 0 .5rem; }
  .strings .today strong { color: var(--ink); font-weight: 650; }
  .load p { display: flex; justify-content: space-between; align-items: baseline; font-size: .88rem; }
  .load strong { color: var(--ink); }
  .load .level { height: 8px; margin: .25rem 0 .55rem; }
</style>
