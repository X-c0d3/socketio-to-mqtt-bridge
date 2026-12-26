<script lang="ts">
  import { t } from './i18n.svelte';
  import type { Status } from './bridge.svelte';
  import { fixed } from './format';

  let { car }: { car: Status['car'] } = $props();
</script>

<section class="panel" aria-label={t('Car')}>
  {#if car}
    <div class="top">
      <div><h2>{car.name || 'Tesla'}</h2><p class="muted">{car.status || t('Unknown status')}</p></div>
      <p class="soc num">{car.soc}<small>%</small></p>
    </div>
    <div class="bar" role="img" aria-label={`${t('Car battery')} ${car.soc}%`}>
      <span class={{ low: car.soc < 20, flowing: /^charging/i.test(car.status) }} style:width={`${car.soc}%`}></span>
      {#if car.chargeLimit && car.chargeLimit < 100}<i style:left={`${car.chargeLimit}%`}></i>{/if}
    </div>
    <dl class="num">
      <div><dt>{t('Charge limit')}</dt><dd>{car.chargeLimit ? `${car.chargeLimit}%` : '–'}</dd></div>
      <div><dt>{t('Range')}</dt><dd>{fixed(car.rangeKm, 0)} km</dd></div>
      <div><dt>{t('Time left')}</dt><dd>{car.remainingTime || '–'}</dd></div>
      <div><dt>{t('Inside / outside')}</dt><dd>{fixed(car.insideC)} / {fixed(car.outsideC)} °C</dd></div>
      <div><dt>{t('Odometer')}</dt><dd>{car.mileageKm > 0 ? `${car.mileageKm.toLocaleString('en-US')} km` : '–'}</dd></div>
      <div><dt>{t('Doors')}</dt><dd class={{ unlocked: !car.isLocked }}>{car.isLocked ? t('Locked') : t('Unlocked')}</dd></div>
      <div><dt>{t('Software')}</dt><dd>{car.version || '–'}</dd></div>
    </dl>
  {:else}
    <h2>Tesla</h2>
    <p class="muted">{t('No data from TeslaMate. Automatic adjustment is paused until it returns.')}</p>
  {/if}
</section>

<style>
  section { padding: 1rem 1.1rem; }
  .top { display: flex; justify-content: space-between; align-items: center; gap: 1rem; }
  .top .muted { font-size: .88rem; }
  .soc { font-size: 2.6rem; font-weight: 600; line-height: 1.1; }
  small { font-size: .5em; color: var(--muted); margin-left: .1em; }
  .bar { position: relative; height: 14px; border-radius: 4px; background: var(--raised); margin: .6rem 0 .8rem; }
  .bar span { display: block; height: 100%; border-radius: 4px; background: var(--g-green); }
  .bar span.low { background: var(--g-red); }
  .bar i { z-index: 1; position: absolute; top: -3px; bottom: -3px; width: 2px; background: var(--text); }
  dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(6.4rem, 1fr)); gap: .55rem .8rem; margin: 0; }
  dt { font-size: .84rem; color: var(--muted); }
  dd { margin: 0; font-weight: 600; }
  .unlocked { color: var(--warn); }
</style>
