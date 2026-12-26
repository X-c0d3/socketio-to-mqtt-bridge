<script lang="ts">
  import { fullTime } from './format';
  import { t } from './i18n.svelte';

  // `at` is for sources that send no Wi-Fi, address, or time of their own.
  let { device, at }: { device?: Record<string, unknown>; at?: number | null } = $props();

  const wifi = $derived(typeof device?.wifiSignal === 'number' ? device.wifiSignal : null);
  const bars = $derived(wifi === null ? 0 : wifi >= -55 ? 4 : wifi >= -67 ? 3 : wifi >= -75 ? 2 : 1);
  const items = $derived(([
    [t('Last update'), at === undefined ? device?.lastUpdated : at ? fullTime(at) : '–'],
    ['IP', device?.ipAddress],
    ['Firmware', [device?.firmware_version, device?.firmware_lastupdate].filter(Boolean).join(' · ')],
  ] as [string, unknown][]).filter(([, value]) => value));
</script>

<footer><p class="num">
  {#if at === undefined}<span title={t('Wi-Fi signal')}><i class={['bars', bars > 2 ? 't-good' : bars === 2 ? 't-warn' : 't-bad']} aria-hidden="true">{#each [1, 2, 3, 4] as bar (bar)}<b class={{ lit: bar <= bars }}></b>{/each}</i>{wifi ?? '–'} dBm</span>{/if}
  {#each items as [name, value] (name)}<span>{name} <strong>{value}</strong></span>{/each}
</p></footer>

<style>
  /* Sits at the bottom of the card; the padding keeps the gap when there is no spare height. */
  footer { margin-top: auto; padding-top: .7rem; }
  p { display: grid; grid-template-columns: auto auto; justify-content: space-between; gap: .15rem 1rem; padding-top: .55rem; border-top: 1px solid #383838; font-size: .78rem; color: var(--muted); }
  span:nth-child(even) { text-align: right; }
  strong { font-weight: 500; color: #cfcfcf; }
  .bars { display: inline-flex; align-items: flex-end; gap: 2px; height: .75rem; margin-right: .4rem; }
  b { width: 3px; height: 25%; border-radius: 1px; background: #555; }
  b:nth-child(2) { height: 50%; }
  b:nth-child(3) { height: 75%; }
  b:nth-child(4) { height: 100%; }
  .lit { background: var(--ink); }
</style>
