<script lang="ts">
  import type { Status } from './bridge.svelte';
  import CarCommand from './CarCommand.svelte';
  import { fixed } from './format';
  import { power } from './energy';
  import { locale, t } from './i18n.svelte';
  import { MDI } from './mdi';

  let { car, charger, stale, distance }: { car: Status['car']; charger: Status['charger']; stale: boolean; distance: string } = $props();

  let message = $state<{ text: string; bad: boolean } | null>(null); // the answer to a button
  const soc = $derived(car?.soc ?? null);
  const charging = $derived(/^charging/i.test(car?.status ?? ''));
  const closed = $derived(car?.doorsOpen === false);
  // The Wall Connector knows more than TeslaMate, but only about a car that charges from it.
  const atWall = $derived(charging && charger?.charging ? charger : null);
  const driving = $derived((car?.speedKmh ?? 0) > 0);
  const chargePower = $derived(atWall ? `${power(((atWall.amps ?? 0) * (atWall.volts ?? 230)) / 1000).join(' ')} / ${fixed(atWall.amps, 0)} A` : car?.chargerPower || '');
  const charged = $derived(atWall?.sessionWh ? `${fixed(atWall.sessionWh / 1000, 2)} kWh` : car?.charged || '');
  // TeslaMate knows the lock whenever it knows the doors.
  const locked = $derived(car && car.doorsOpen !== null ? car.isLocked : null);
  const updated = $derived.by(() => {
    if (!car) return '';
    const at = new Date(car.at);
    const date = at.toLocaleDateString(locale.language === 'th' ? 'th-TH-u-ca-gregory' : 'en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric' });
    return t('Last update: {date} at {time}', { date, time: at.toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok' }) });
  });
  // TeslaMate leaves both temperatures out while the car sleeps, which arrives here as 0.
  const warm = $derived(!!car && !!(car.insideC || car.outsideC));
</script>

{#snippet icon(path: string, label = '')}<svg class="icon" viewBox="0 0 24 24" role={label ? 'img' : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : 'true'}>{#if label}<title>{label}</title>{/if}<path d={path} /></svg>{/snippet}

<!-- Arranged as the user's card in Home Assistant. -->
<div class={['view num', { stale }]}>
  <div class="side left">
    <div class="info">
      <p class={['status', { bad: message?.bad }]} role="status">{@render icon(MDI.bolt)}<span>{message?.text ?? (car?.status || t('No data'))}</span></p>
      {#if driving}
        <p>{t('Speed')}: <b class="red">{fixed(car?.speedKmh, 0)} km/h</b></p>
        {#if distance}<p>{t('From home')}: <b class="blue">{distance}</b></p>{/if}
      {/if}
      <p>{t('Mileage')}: {car && car.mileageKm > 0 ? car.mileageKm.toLocaleString('en-US') : '–'} km</p>
      <p>{t('Range')}: {fixed(car?.rangeKm, 0)} km</p>
      {#if charging && charged}<p>{t('Charged')}: <b class="blue">{charged}</b></p>{/if}
    </div>
    <div class="info">
      {#if charging}
        {#if chargePower}<p><b class="blue">{chargePower}</b></p>{/if}
        {#if car?.remainingTime}<p>{t('Time left')}<br /><b class="blue">{car.remainingTime}</b></p>{/if}
      {/if}
      {#if car}<CarCommand {car} {charger} {stale} bind:message />{/if}
    </div>
  </div>
  <div class="middle">
    <!-- The shapes lie over the picture and use its pixels. -->
    <svg class="car" viewBox="0 0 500 1030" aria-hidden="true">
      <image href="/model-y-juniper.webp" width="500" height="1030" />
      {#if car?.windowsOpen}<path class="window" d="M70 345 92 400 110 560 112 835 92 770 68 560ZM430 345 406 400 388 560 396 835 410 770 432 560Z" />{/if}
      {#if car?.doorsOpen}<path class="door" d="M76 300 36 298 40 552 42 774 94 770M40 552H70M424 300 463 298 461 552 463 774 410 770M461 552H432" />{/if}
      {#if warm}<text x="248" y="590">{fixed(car?.insideC)}°C</text><text class="small" x="248" y="640">{t('cabin temp')}</text>{/if}
      {#if car?.pluggedIn}<circle class={{ charging }} cx="52" cy="872" r="18" />{/if}
    </svg>
    <!-- TeslaMate reports all doors together: closed is true for each one, open is not. -->
    {#if closed}
      {#each ['front left', 'front right', 'rear left', 'rear right'] as place (place)}<p class={['label', place]}>{t('Closed')}{@render icon(MDI.doorLock)}</p>{/each}
    {:else if car?.doorsOpen}
      <p class="label front left orange"><b>{t('Doors open')}</b>{@render icon(MDI.door)}</p>
    {/if}
    {#if car?.windowsOpen}<p class={['label left orange', closed ? 'between' : 'rear']}><b>{t('Windows open')}</b></p>{/if}
  </div>
  <div class="side right">
    <div class="info">
      <p class="icons">
        {#if car?.climateOn}<span class="blue">{@render icon(MDI.fan, t('Climate on'))}</span>{/if}
        {#if locked !== null}<span class={{ blue: !locked }}>{@render icon(locked ? MDI.lock : MDI.unlock, t(locked ? 'Locked' : 'Unlocked'))}</span>{/if}
        {#if car && car.sentryMode !== null}<span class={{ red: !car.sentryMode }}>{@render icon(car.sentryMode ? MDI.shieldOn : MDI.shieldOff, t(car.sentryMode ? 'Sentry on' : 'Sentry off'))}</span>{/if}
        {#if car}{@render icon(car.pluggedIn ? MDI.plug : MDI.unplugged, t(car.pluggedIn ? 'Plugged in' : 'Unplugged'))}{/if}
        {#if car?.atHome}<span>{t('Home')}</span>{/if}
      </p>
      {#if warm}<p class="icons">{@render icon(MDI.thermometer)}<span>{fixed(car?.outsideC)}°C<br /><small>{t('outside temp')}</small></span></p>{/if}
    </div>
    <div class="info">
      {#if charging && car?.chargeLimit}<p>{t('Charge limit')}: {car.chargeLimit}%</p>{/if}
      <p class="soc red">{soc ?? '–'}%</p>
      <p><b>{car?.name || 'Tesla'}</b></p>
    </div>
  </div>
  <div class="foot">
    <div class={['charge', { low: soc !== null && soc <= 20, empty: soc !== null && soc <= 10 }]} role="img" aria-label={`${t('Car battery')} ${soc ?? '–'}%`}><i class={{ flowing: charging }} style:width={`${soc ?? 0}%`}></i><span>{soc ?? '–'} %</span></div>
    <p><b>{car?.version ? `v ${car.version}` : ''}</b><span>{updated}</span></p>
  </div>
</div>

<style>
  /* The font of Home Assistant. Thai falls back to the font of the page. */
  @font-face { font-family: 'Roboto'; font-weight: 400; font-display: swap; src: url('./fonts/roboto-400.woff2') format('woff2'); }
  @font-face { font-family: 'Roboto'; font-weight: 700; font-display: swap; src: url('./fonts/roboto-700.woff2') format('woff2'); }
  /* Takes the size of the map, so that switching does not move the cards beside it. */
  .view { position: absolute; inset: 0; display: grid; grid-template: minmax(0, 1fr) auto / minmax(0, 1fr) auto minmax(0, 1fr); gap: .35rem 0; padding: .7rem .9rem .5rem; color: #000; background: #fff; font-family: 'Roboto', 'Sukhumvit Set', 'Noto Sans Thai', 'Leelawadee UI', sans-serif; font-size: .95rem; line-height: 1.35; }
  .stale > * { opacity: .5; }
  p { margin: 0; }
  b { font-weight: 700; }
  .blue { color: #039be5; }
  .red { color: #f00; }
  .orange { color: #c75b00; }
  .icon { flex: none; width: 1.55rem; height: 1.55rem; fill: currentColor; }
  .side { display: flex; flex-direction: column; justify-content: space-between; min-width: 0; }
  .info { display: flex; flex-direction: column; gap: .15rem; white-space: nowrap; }
  .left .info { align-items: flex-start; }
  .right .info { align-items: flex-end; text-align: right; }
  .status { display: flex; align-items: center; gap: .2rem; margin: 0 0 .5rem -.25rem; color: green; }
  .status .icon { color: #44739e; }
  .status.bad { color: #c00; white-space: normal; }
  .left .info:last-child { gap: .35rem; padding-bottom: .5rem; }
  .icons { display: flex; align-items: center; gap: .4rem; line-height: 1.15; }
  .icons span { display: flex; align-items: center; }
  .icons + .icons { gap: .1rem; margin-top: .3rem; }
  .icons + .icons span { display: block; }
  small { font-size: .8em; }
  .soc { font-size: 3rem; font-weight: 700; line-height: 1; }
  .middle { position: relative; height: 100%; min-height: 0; }
  .car { display: block; height: 100%; }
  .label { position: absolute; display: grid; white-space: nowrap; line-height: 1.2; }
  .label .icon { width: 1.5rem; height: 1.5rem; color: #039be5; }
  .label.orange .icon { color: inherit; }
  .front { top: 37.5%; }
  .rear { top: 59%; }
  .between { top: 53%; }
  .label.left { right: calc(100% - .2rem); justify-items: end; }
  .label.right { left: calc(100% - .2rem); justify-items: start; }
  .foot { grid-column: 1 / -1; display: grid; gap: .3rem; }
  .foot p { display: flex; justify-content: space-between; gap: .8rem; white-space: nowrap; }
  .charge { position: relative; justify-self: center; width: 56%; height: 1.5rem; background: #e0e0e0; }
  .charge i { display: block; height: 100%; background: green; transition: width .6s ease-out; }
  .charge.low i { background: orange; }
  .charge.empty i { background: red; }
  .charge span { position: absolute; inset: 0 .5rem 0 auto; display: grid; align-items: center; color: #fff; mix-blend-mode: normal; text-shadow: 0 0 3px rgb(0 0 0 / .8); }
  .window { fill: #ffb74d; opacity: .85; }
  .door { fill: none; stroke: #ff9f1c; stroke-width: 10; stroke-linejoin: round; }
  text { fill: #fff; font-size: 54px; text-anchor: middle; paint-order: stroke; stroke: rgb(0 0 0 / .5); stroke-width: 6px; }
  text.small { font-size: 42px; }
  circle { fill: #7fd8ff; stroke: #10202a; stroke-width: 5; }
  circle.charging { fill: #43c47a; animation: pulse 1.6s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: .35; } }
  @media (max-width: 640px) { .view { padding: .6rem .6rem .5rem; font-size: .76rem; } .middle { height: 93%; } .soc { font-size: 2.3rem; } }
  @media (prefers-reduced-motion: reduce) { circle.charging { animation: none; } }
</style>
