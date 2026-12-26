<script lang="ts">
  import { t } from './i18n.svelte';
  import { power, type Energy } from './energy';
  import { fixed } from './format';
  import Gauge from './Gauge.svelte';

  let { energy }: { energy: Energy } = $props();

  const [BLUE, GREEN, ORANGE, RED] = ['var(--g-blue)', 'var(--g-green)', 'var(--g-orange)', 'var(--g-red)'];
  const load = [{ to: 2, color: BLUE }, { to: 5, color: GREEN }, { to: 8, color: ORANGE }, { to: 10, color: RED }];
  const exporting = $derived((energy.exportKw ?? 0) > 0);

  const items = $derived([
    { label: t('Solar'), value: energy.pvKw, max: 10, segments: [{ to: 10, color: BLUE }] },
    exporting
      ? { label: t('Grid export'), value: energy.exportKw, max: 10, segments: [{ to: 10, color: GREEN }] }
      : { label: t('Grid import'), value: energy.importKw, max: 5, segments: [{ to: 0.25, color: GREEN }, { to: 2.5, color: ORANGE }, { to: 5, color: RED }] },
    { label: energy.discharging ? t('Battery discharge') : t('Battery charge'), value: energy.batteryKw, max: 5, segments: [{ to: 1, color: BLUE }, { to: 3, color: GREEN }, { to: 4.2, color: ORANGE }, { to: 5, color: RED }] },
    { label: t('Tesla charging'), value: energy.carKw, max: 7.4, segments: [{ to: 1.2, color: BLUE }, { to: 3.7, color: GREEN }, { to: 5.5, color: ORANGE }, { to: 7.4, color: RED }] },
    { label: t('Total use'), value: energy.totalKw, max: 10, segments: load },
  ]);
</script>

<div class="gauges">
  {#each items as item}
    <div class="panel"><Gauge {...item} text={power(item.value)[0]} unit={power(item.value)[1]} /><p>{item.label}</p></div>
  {/each}
  <div class="panel">
    <Gauge label={t('Home battery')} value={energy.batterySoc} max={100} text={fixed(energy.batterySoc, 0)} unit="%"
      segments={[{ to: 25, color: RED }, { to: 50, color: ORANGE }, { to: 100, color: GREEN }]} />
    <p>{t('Home battery')}</p>
  </div>
  <div class="panel">
    <Gauge label={t('Tesla battery')} value={energy.carSoc} max={100} text={fixed(energy.carSoc, 0)} unit="%"
      segments={[{ to: 25, color: RED }, { to: 50, color: ORANGE }, { to: 100, color: GREEN }]} />
    <p>{t('Tesla battery')}</p>
  </div>
  <div class="panel">
    <Gauge label={t('Imported today')} value={energy.importedToday} max={30} text={fixed(energy.importedToday, 2)} unit="kWh"
      segments={[{ to: 10, color: BLUE }, { to: 20, color: GREEN }, { to: 30, color: ORANGE }]} />
    <p>{t('Imported today')}</p>
  </div>
  <div class="panel">
    <Gauge label={t('Saved today')} value={energy.revenueToday} max={200} text={fixed(energy.revenueToday, (energy.revenueToday ?? 0) < 1 ? 2 : 0)} unit={t('THB')}
      segments={[{ to: 20, color: BLUE }, { to: 70, color: GREEN }, { to: 140, color: ORANGE }, { to: 200, color: RED }]} />
    <p>{t('Saved today')}</p>
  </div>
</div>

<style>
  .gauges { display: grid; grid-auto-rows: 1fr; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--gap); }
  .panel { padding: .8rem .7rem .6rem; display: grid; align-content: center; }
  .panel :global(svg) { max-width: 13rem; margin: auto; }
  p { text-align: center; font-size: .88rem; margin-top: .25rem; }
  @container (min-width: 640px) { .gauges { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
</style>
