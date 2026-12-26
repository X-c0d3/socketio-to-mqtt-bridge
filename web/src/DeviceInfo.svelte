<script lang="ts">
  import { t } from './i18n.svelte';
  let { device, detailed = false }: { device: Record<string, unknown> | undefined; detailed?: boolean } = $props();

  const items = $derived<[string, unknown][]>([
    [t('Last update'), device?.lastUpdated],
    ['IP', device?.ipAddress],
    [t('Wi-Fi signal'), device?.wifiSignal === undefined ? undefined : `${device.wifiSignal} dBm`],
    ...(detailed ? [
      ['Device ID', device?.deviceId],
      ['Firmware', device?.firmware_version],
      [t('Firmware date'), device?.firmware_lastupdate],
    ] as [string, unknown][] : []),
  ]);
</script>

<h3>{t('Device')}</h3>
<dl class="num">
  {#each items as [name, value]}<div><dt>{name}</dt><dd>{value ?? '–'}</dd></div>{/each}
</dl>

<style>
  h3 { margin: .8rem 0 .4rem; font-size: .9rem; font-weight: 600; }
  dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(6.4rem, 1fr)); gap: .55rem .8rem; margin: 0; }
  dt { font-size: .84rem; color: var(--muted); }
  dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
</style>
