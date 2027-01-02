<script lang="ts">
  import type { BatteryDay } from '../../src/types/Energy';
  import type { Status } from './bridge.svelte';
  import { power, type Energy } from './energy';
  import { fixed } from './format';
  import { t } from './i18n.svelte';
  import Icon, { type IconName } from './Icon.svelte';
  import PowerLine from './PowerLine.svelte';

  // The devices and how they are wired, after the user's Home Assistant card: the panels and the battery
  // are on the MaxSky, which feeds the Huawei inverter.
  let { energy, target, status, carSoc, today, batteryToday, ownToday, batteryTime }: {
    energy: Energy; target: Energy; status: Status; carSoc: number | null;
    today: { used: number; bought: number } | null; batteryToday: BatteryDay | null; ownToday: number | null; batteryTime: string;
  } = $props();

  const number = (values: Record<string, unknown> | undefined, key: string): number | null => (typeof values?.[key] === 'number' ? (values[key] as number) : null);
  const sky = $derived(target.batteryInPv ? status.maxSky?.values : undefined);
  const huawei = $derived(target.totalKw === null ? undefined : status.inverter?.state);
  const pack = $derived(target.batterySoc === null ? undefined : status.battery?.state);
  const watts = (kw: number | null) => power(kw).join(' ');
  const kwh = (value: number | null | undefined) => (value === null || value === undefined ? '–' : `${value.toFixed(1)} kWh`);
  const electric = (volts: number | null, amps: number | null) => `${fixed(volts)} V · ${fixed(amps)} A`;

  const exporting = $derived((target.exportKw ?? 0) > 0);
  const gridKw = $derived(exporting ? energy.exportKw : energy.importKw);
  const panels = $derived([{ key: 'pv1', name: `PV1 ${t('Front')}`, x: 8 }, { key: 'pv2', name: `PV2 ${t('Roof')}`, x: 98 }]
    .map((panel) => ({ ...panel, kw: number(sky, `${panel.key}_power`), text: electric(number(sky, `${panel.key}_voltage`), number(sky, `${panel.key}_current`)) })));
  const loads = $derived<{ id: string; x: number; icon: IconName; label: string; kw: number | null }[]>([
    { id: 'car', x: 250, icon: 'car', label: carSoc === null ? 'Tesla' : `Tesla ${carSoc}%`, kw: energy.carKw },
    { id: 'backup', x: 312, icon: 'backup', label: t('Backup'), kw: energy.backupKw },
    { id: 'grid', x: 374, icon: 'grid', label: 'Grid', kw: gridKw },
  ]);
  const level = $derived(Math.max(0, Math.min(100, energy.batterySoc ?? 0)));
</script>

{#snippet box(x: number, y: number, width: number, height: number, lines: string[])}
  <rect class="box" {x} {y} {width} {height} rx="6" />
  {#each lines as line, index}<text class={index ? 'sub' : 'value'} x={x + width / 2} y={y + height / 2 + 4.5 + (index - (lines.length - 1) / 2) * 15}>{line}</text>{/each}
{/snippet}
{#snippet fact(x: number, y: number, value: string, label: string, anchor = 'middle')}
  {#if value !== '–'}<text class="value" {x} {y} style:text-anchor={anchor}>{value}<tspan class="sub" {x} dy="13">{label}</tspan></text>{/if}
{/snippet}

<svg viewBox="0 0 404 352" role="img" aria-label={`${t('Solar')} ${watts(energy.pvKw)}, Grid ${watts(gridKw)}, ${t('Home')} ${watts(energy.totalKw)}, ${t('Battery')} ${fixed(energy.batterySoc, 0)} %`}>
  <g class="solar">
    <g class="icon" transform="translate(8 2)"><Icon name="solar" size={22} /></g>
    <text class="value" x="36" y="18" style:text-anchor="start">{watts(energy.pvKw)}{#if target.solarToday !== null}<tspan class="sub" dx="6">{kwh(target.solarToday)} {t('today')}</tspan>{/if}</text>
    <PowerLine d="M78 47H88V118" kw={panels[0].kw} />
    <PowerLine d="M98 47H88V118" kw={panels[1].kw} />
    {#each panels as { key, name, x, kw, text } (key)}
      {@render box(x, 32, 70, 30, [watts(kw)])}
      <text class="sub" x={x + 35} y="75">{name}</text><text class="sub" x={x + 35} y="88">{text}</text>
    {/each}
    <PowerLine d="M128 133H158" kw={number(sky, 'load_power')} short />
    {@render box(48, 118, 80, 30, [watts(number(sky, 'load_power'))])}
    <text class="sub" x="96" y="162" style:text-anchor="start">MaxSky</text>
  </g>

  <g class="battery">
    <PowerLine d="M88 246V148" kw={target.batteryKw} back={!target.discharging} />
    <rect class="cap" x="80" y="246" width="16" height="6" rx="2" />
    <rect class="box" x="70" y="251" width="36" height="56" rx="5" />
    <rect class={['charge', { low: level < 25 }]} x="74" y={255 + 48 * (1 - level / 100)} width="28" height={48 * (level / 100)} rx="2" />
    <text class="big" x="114" y="270">{fixed(energy.batterySoc, 0)}%</text>
    <text class="value" x="114" y="288" style:text-anchor="start">{target.discharging ? '↑' : '↓'} {watts(energy.batteryKw)}</text>
    <text class="sub" x="114" y="303" style:text-anchor="start">{electric(number(pack, 'packVoltage'), number(pack, 'current'))}</text>
    <text class="label" x="88" y="324">{t('Battery')}</text>
    {@render fact(80, 190, kwh(target.storedKwh), t('In the battery'), 'end')}
    {@render fact(93, 188, kwh(batteryToday?.charged), t('Charged today'), 'start')}
    {@render fact(93, 219, kwh(batteryToday?.discharged), t('Discharged today'), 'start')}
    {#if batteryTime}<text class="sub" x="80" y="220" style:text-anchor="end">{batteryTime}</text>{/if}
  </g>

  <g class="home">
    <PowerLine d="M194 112V68Q194 60 202 60H236" kw={target.totalKw} />
    <PowerLine d="M300 60H326" kw={target.totalKw} short />
    {@render box(236, 45, 64, 30, [watts(energy.totalKw)])}
    <g class="icon" transform="translate(328 36)"><Icon name="home" size={44} /></g>
    <text class="label" x="350" y="95">{t('Home')}</text>
    {@render fact(350, 14, kwh(today?.used), t('Home used today'))}
    {@render fact(226, 14, ownToday === null ? '–' : `${ownToday}%`, t('Own power today'))}
  </g>

  <g class="grid">
    <PowerLine d="M246 133H230" kw={exporting ? target.exportKw : target.importKw} back={exporting} short />
    <PowerLine d="M374 236V141Q374 133 366 133H318" kw={exporting ? target.exportKw : target.importKw} back={exporting} />
    {@render fact(367, 172, kwh(today?.bought), t('Imported today'), 'end')}
  </g>
  <g class="car"><PowerLine d="M274 160V200Q274 208 266 208H258Q250 208 250 216V236" kw={target.carKw} /></g>
  <g class="backup"><PowerLine d="M290 160V200Q290 208 298 208H304Q312 208 312 216V236" kw={target.backupKw} /></g>
  <g class="grid">{@render box(246, 106, 72, 54, [watts(gridKw), `${fixed(number(huawei, 'gridVolt'))} V`, `${fixed(number(huawei, 'gridFrequency'), 2)} Hz`])}</g>
  {#each loads as { id, x, icon, label, kw } (id)}
    <g class={id}>
      {@render box(x - 28, 236, 56, 26, [watts(kw)])}
      <g class="icon" transform={`translate(${x - 17} 270)`}><Icon name={icon} size={34} /></g>
      <text class="label" {x} y="324">{label}</text>
    </g>
  {/each}

  <g class="inverter">
    <path class="wire" d="M194 150V170" />
    {@render box(158, 114, 72, 38, [watts(number(huawei, 'activePower')), `${fixed(number(huawei, 'temperature'))} °C`])}
    <rect class="case" x="175" y="170" width="38" height="58" rx="6" /><rect class="screen" x="187" y="195" width="14" height="7" rx="2" />
    <text class="label" x="194" y="243">Huawei</text>
  </g>
</svg>

<style>
  .solar { --c: var(--solar); } .grid { --c: var(--grid); } .battery { --c: var(--battery); } .car { --c: var(--car); } .backup { --c: #9b7bea; } .home { --c: var(--g-orange); } .inverter { --c: var(--muted); }
  .box { fill: var(--panel); stroke: var(--c); stroke-width: 1.3; }
  .cap, .charge { fill: var(--c); }
  .charge.low { fill: var(--g-red); }
  .wire { stroke: var(--muted); stroke-width: 1.5; }
  .case { fill: #e9e9e9; } .screen { fill: #222; }
  .icon { color: var(--c); }
  text { fill: var(--text); text-anchor: middle; font-variant-numeric: tabular-nums; }
  .value { font-size: 13px; font-weight: 600; }
  .big { font-size: 20px; font-weight: 600; text-anchor: start; }
  .sub { font-size: 10px; font-weight: 400; fill: var(--muted); }
  .label { font-size: 11px; fill: var(--muted); }
</style>
