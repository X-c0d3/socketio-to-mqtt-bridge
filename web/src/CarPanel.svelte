<script lang="ts">
  import { t } from './i18n.svelte';
  import type { Status } from './bridge.svelte';
  import DeviceInfo from './DeviceInfo.svelte';
  import { fixed } from './format';
  import Icon, { type IconName } from './Icon.svelte';

  let { car }: { car: Status['car'] } = $props();

  // The card keeps its shape without data, so the page does not jump.
  const soc = $derived(car?.soc ?? null);
  const charging = $derived(/^charging/i.test(car?.status ?? ''));
  const tone = $derived(soc === null ? 't-idle' : soc < 20 ? 't-bad' : soc < 50 ? 't-warn' : 't-good');
  const activity = $derived(charging ? 't-good' : /^driving/i.test(car?.status ?? '') ? 't-power' : 't-idle');
  const tiles = $derived<{ icon: IconName; tone: string; label: string; value: string; unit: string }[]>([
    { icon: 'car', tone: 't-power', label: t('Range'), value: fixed(car?.rangeKm, 0), unit: 'km' },
    { icon: 'battery', tone: 't-solar', label: t('Charge limit'), value: car?.chargeLimit ? String(car.chargeLimit) : '–', unit: '%' },
    { icon: 'clock', tone: charging ? 't-good' : 't-idle', label: t('Time left'), value: car?.remainingTime || '–', unit: '' },
    { icon: 'gauge', tone: 't-info', label: t('Odometer'), value: car && car.mileageKm > 0 ? car.mileageKm.toLocaleString('en-US') : '–', unit: 'km' },
  ]);
  // TeslaMate leaves both temperatures out while the car sleeps, which arrives here as 0.
  const temperatures = $derived(car && (car.insideC || car.outsideC) ? `${fixed(car.insideC)} / ${fixed(car.outsideC)} °C` : '–');
</script>

<section class={['panel glow', tone]} aria-label={t('Car')}>
  <div class="device-top">
    <span class="badge-icon"><Icon name="car" size={24} /></span>
    <div>
      <h2>{car?.name || 'Tesla'}</h2>
      <p class={['state', activity]}>{car ? car.status || t('Unknown status') : t('No data from TeslaMate. Automatic adjustment is paused until it returns.')}</p>
    </div>
    <p class="big num">{soc ?? '–'}<small>%</small></p>
  </div>
  <div class="level" role="img" aria-label={`${t('Car battery')} ${soc ?? '–'}%`}>
    <span class={{ flowing: charging }} style:width={`${soc ?? 0}%`}></span>
    {#if car?.chargeLimit && car.chargeLimit < 100}<i style:left={`${car.chargeLimit}%`}></i>{/if}
  </div>
  <ul class="tiles num">
    {#each tiles as { icon, tone, label, value, unit } (label)}
      <li class={value === '–' ? 't-idle' : tone}><span class="mark"><Icon name={icon} size={18} /></span><div><span>{label}</span><strong>{value}{#if unit && value !== '–'}<small>{unit}</small>{/if}</strong></div></li>
    {/each}
  </ul>
  <dl class="facts num">
    <div class={temperatures === '–' ? 't-idle' : 't-power'}><dt>{t('Inside / outside')}</dt><dd>{temperatures}</dd></div>
    <div class={!car ? 't-idle' : car.isLocked ? 't-good' : 't-warn'}><dt>{t('Doors')}</dt><dd>{!car ? '–' : car.isLocked ? t('Locked') : t('Unlocked')}</dd></div>
    <div class={car?.version ? 't-plain' : 't-idle'}><dt>{t('Software')}</dt><dd>{car?.version || '–'}</dd></div>
  </dl>
  <DeviceInfo at={car?.at ?? null} />
</section>

<style>
  section { display: flex; flex-direction: column; padding: 1rem 1.1rem .8rem; }
  .level i { z-index: 1; position: absolute; top: -3px; bottom: -3px; width: 2px; background: var(--text); }
  .facts { margin-top: .5rem; }
</style>
