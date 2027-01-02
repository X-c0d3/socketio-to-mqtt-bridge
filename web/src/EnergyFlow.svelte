<script lang="ts">
  import { onMount } from 'svelte';
  import { bangkokDate } from '../../src/services/ElectricityBill';
  import type { EnergyReport } from '../../src/types/Energy';
  import { loadEnergy, type Status } from './bridge.svelte';
  import { t } from './i18n.svelte';
  import { batteryHours, energyToday, power, type Energy } from './energy';
  import EnergySystem from './EnergySystem.svelte';
  import { fixed } from './format';
  import Icon, { type IconName } from './Icon.svelte';
  import PowerLine, { ON_KW } from './PowerLine.svelte';

  // energy glides between readings; target is the latest reading and drives the animations.
  let { energy, target, carSoc, status, now }: { energy: Energy; target: Energy; carSoc: number | null; status: Status; now: number } = $props();

  // The chosen view is kept in the browser, as for the car card; private browsing may refuse that.
  const VIEWS = { flow: 'Flow', system: 'System' } as const;
  type View = keyof typeof VIEWS;
  const VIEW_KEY = 'energy-card-view';
  const readView = (): View => {
    try { return localStorage.getItem(VIEW_KEY) === 'system' ? 'system' : 'flow'; } catch { return 'flow'; }
  };
  let view = $state(readView());
  const show = (next: View) => {
    view = next;
    try { localStorage.setItem(VIEW_KEY, next); } catch { /* only for this visit */ }
  };

  let report = $state.raw<EnergyReport | null>(null);
  onMount(() => {
    const load = async () => { report = (await loadEnergy()) ?? report; };
    void load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  });
  const today = $derived(energyToday(report, target, now));
  const batteryToday = $derived(report?.battery?.date === bangkokDate(now) ? report.battery : null);
  const kwh = (value: number | null | undefined) => (value === null || value === undefined ? '–' : `${value.toFixed(1)} kWh`);
  const ownToday = $derived(today && today.used > 0.1 ? Math.floor(Math.max(0, Math.min(1, 1 - today.bought / today.used)) * 100) : null);
  // Roughly, because it is an estimate from the present power; short, to fit beside the backup.
  const batteryTime = $derived.by(() => {
    const hours = batteryHours(target);
    if (hours === null) return '';
    if (hours >= 24) return t(target.discharging ? 'Over a day left' : 'Full in > 1 day');
    const time = hours < 0.95 ? t('{minutes}m', { minutes: Math.max(5, Math.round(hours * 12) * 5) }) : t('{hours} h', { hours: hours.toFixed(hours < 10 ? 1 : 0) });
    return t(target.discharging ? '~{time} left' : 'Full in ~{time}', { time });
  });
  // Text in the free places around the circles; one without a value is left out.
  type Fact = { x: number; y: number; anchor: 'start' | 'middle' | 'end'; value: string; label: string };
  const facts = $derived<Fact[]>([
    { x: 138, y: 62, anchor: 'end', value: kwh(target.solarToday), label: t('Produced today') },
    { x: 50, y: 254, anchor: 'middle', value: kwh(today?.bought), label: t('Imported today') },
    { x: 310, y: 210, anchor: 'end', value: kwh(today?.used), label: t('Home used today') },
    { x: 50, y: 22, anchor: 'middle', value: ownToday === null ? '–' : `${ownToday}%`, label: t('Own power today') },
    { x: 242, y: batteryTime ? 292 : 282, anchor: 'start', value: kwh(target.storedKwh), label: t('In the battery') },
    { x: 142, y: 286, anchor: 'end', value: kwh(batteryToday?.charged), label: t('Charged today') },
    { x: 142, y: 322, anchor: 'end', value: kwh(batteryToday?.discharged), label: t('Discharged today') },
  ].filter(({ value }) => value !== '–') as Fact[]);

  const importing = $derived((target.importKw ?? 0) > ON_KW);
  const exporting = $derived((target.exportKw ?? 0) > ON_KW);
  const gridKw = $derived(exporting ? energy.exportKw : energy.importKw);

  type Node = { id: string; x: number; y: number; icon: IconName; label: string; labelY?: number; value: string; note?: string };
  // The house icon speaks for itself; its label would be in the way of the line to the backup.
  const nodes = $derived<Node[]>([
    { id: 'solar', x: 190, y: 66, icon: 'solar', label: t('Solar'), labelY: 18, value: power(energy.pvKw).join(' ') },
    { id: 'car', x: 354, y: 66, icon: 'car', label: carSoc === null ? 'Tesla' : `Tesla · ${carSoc}%`, labelY: 18, value: power(energy.carKw).join(' ') },
    { id: 'grid', x: 50, y: 176, icon: 'grid', label: exporting ? t('Grid (export)') : importing ? t('Grid (import)') : 'Grid', labelY: 234, value: power(gridKw).join(' ') },
    { id: 'home', x: 354, y: 176, icon: 'home', label: t('Home'), value: power(energy.totalKw).join(' ') },
    ...(target.backupKw === null ? [] : [{ id: 'backup', x: 354, y: 286, icon: 'backup' as const, label: t('Backup'), labelY: 344, value: power(energy.backupKw).join(' ') }]),
    { id: 'battery', x: 190, y: 286, icon: 'battery', label: t('Battery'), labelY: 344, value: `${fixed(energy.batterySoc, 0)} %`, note: energy.batteryKw === null ? undefined : `${energy.discharging ? '↑' : '↓'} ${power(energy.batteryKw).join(' ')}` },
  ]);
  const lines = $derived([
    { id: 'solar', d: 'M196 104V132Q196 164 228 164H317', kw: target.pvKw, back: false },
    { id: 'grid', d: 'M89 176H315', kw: exporting ? target.exportKw : target.importKw, back: exporting },
    { id: 'battery', d: 'M196 248V220Q196 188 228 188H317', kw: target.batteryKw, back: !target.discharging },
    { id: 'car', d: 'M354 137V105', kw: target.carKw, back: false },
    ...(target.backupKw === null ? [] : [{ id: 'backup', d: 'M354 215V247', kw: target.backupKw, back: false }]),
  ]);
  const ownShare = $derived(energy.totalKw ? Math.max(0, Math.min(1, 1 - (energy.importKw ?? 0) / energy.totalKw)) : null);
  // What does not come from the grid is split between the panels and the discharging battery.
  const batteryPart = $derived.by(() => {
    const [solar, battery] = [energy.pvKw ?? 0, energy.batteryKw ?? 0];
    return energy.batteryInPv && energy.discharging && battery > 0 ? battery / (solar + battery) : 0;
  });
  const batteryShare = $derived((ownShare ?? 0) * batteryPart);
  const solarShare = $derived(ownShare === null ? null : ownShare - batteryShare);
  // Rings show a level (batteries) or where the home's power comes from.
  const arcs = $derived<Record<string, { from: number; size: number; color: string }[]>>({
    battery: energy.batterySoc === null ? [] : [{ from: 0, size: energy.batterySoc, color: 'var(--battery)' }],
    car: carSoc === null ? [] : [{ from: 0, size: carSoc, color: 'var(--car)' }],
    home: solarShare === null ? [] : [
      { from: 0, size: solarShare * 100, color: 'var(--solar)' },
      { from: solarShare * 100, size: batteryShare * 100, color: 'var(--battery)' },
      { from: (solarShare + batteryShare) * 100, size: (1 - solarShare - batteryShare) * 100, color: 'var(--grid)' },
    ],
  });
</script>

<section class="panel">
  <div class="title"><h2>{t('Energy now')}</h2><div class="views" role="group" aria-label={t('Energy view')}>{#each Object.entries(VIEWS) as [id, label] (id)}<button aria-pressed={view === id} onclick={() => show(id as View)}>{t(label)}</button>{/each}</div>{#if solarShare !== null}<p class="share num">{t('Solar share')} <strong>{Math.floor(solarShare * 100)}%</strong></p>{/if}</div>
  <div class="drawing">
  {#if view === 'system'}
  <EnergySystem {energy} {target} {status} {carSoc} {today} {batteryToday} {ownToday} {batteryTime} />
  {:else}
  <svg viewBox="0 0 404 352" role="img" aria-label={[...nodes, ...facts].map(({ label, value }) => `${label} ${value}`).join(', ')}>
    {#each lines as line (line.id)}
      <g class={line.id}><PowerLine d={line.d} kw={line.kw} back={line.back} short={line.id === 'car' || line.id === 'backup'} /></g>
    {/each}
    {#each nodes as node (node.id)}
      <g class={[node.id, { live: (lines.find((line) => line.id === node.id)?.kw ?? 0) > ON_KW }]}>
        <circle class="halo" cx={node.x} cy={node.y} r="38" />
        <circle class={['ring', { track: arcs[node.id]?.length }]} cx={node.x} cy={node.y} r="38" />
        {#each arcs[node.id] ?? [] as arc}
          {#if arc.size > 0.5}<circle class="arc" cx={node.x} cy={node.y} r="38" pathLength="100" stroke={arc.color} stroke-dasharray={`${arc.size} 100`} stroke-dashoffset={-arc.from} transform={`rotate(-90 ${node.x} ${node.y})`} />{/if}
        {/each}
        <g class="icon" transform={`translate(${node.x - 12} ${node.y - (node.note ? 31 : 25)})`}><Icon name={node.icon} size={24} /></g>
        <text class="value" x={node.x} y={node.y + (node.note ? 9 : 17)}>{node.value}</text>
        {#if node.note}<text class="note" x={node.x} y={node.y + 24}>{node.note}</text>{/if}
        {#if node.labelY}<text class="label" x={node.x} y={node.labelY}>{node.label}</text>{/if}
      </g>
    {/each}
    {#each facts as { x, y, anchor, value, label } (label)}
      <text class="fact" {x} {y} style:text-anchor={anchor}>{value}<tspan class="small" {x} dy="15">{label}</tspan></text>
    {/each}
    {#if batteryTime}<text class="small" x="242" y="325" style:text-anchor="start">{batteryTime}</text>{/if}
  </svg>
  {/if}
  </div>
</section>

<style>
  section { padding: 1rem 1.1rem; }
  .drawing { max-width: 34rem; margin: .4rem auto 0; }
  .drawing :global(> svg) { display: block; width: 100%; }
  @container (min-width: 1020px) { .drawing { max-width: 27rem; } }
  .solar { --c: var(--solar); } .grid { --c: var(--grid); } .battery { --c: var(--battery); } .car { --c: var(--car); } .home { --c: var(--g-orange); }
  .backup { --c: #9b7bea; }
  .ring { fill: var(--panel); stroke: var(--c); stroke-width: 2.5; }
  .ring.track { stroke: var(--line); }
  .arc { fill: none; stroke-width: 4; }
  .halo { fill: var(--c); opacity: 0; transform-box: fill-box; transform-origin: center; }
  .live .halo { animation: halo 3s ease-out infinite; }
  @keyframes halo { from { opacity: .28; transform: scale(1); } to { opacity: 0; transform: scale(1.32); } }
  .solar.live .icon :global(path) { transform-origin: 12px 12px; animation: turn 24s linear infinite; }
  @keyframes turn { to { transform: rotate(360deg); } }
  .title { display: flex; justify-content: space-between; align-items: center; gap: .4rem; }
  .title h2, .share { white-space: nowrap; }
  .views { display: flex; margin: -.3rem auto -.3rem 0; padding: 2px; border: 1px solid var(--line); border-radius: 999px; }
  .views button { border: 0; border-radius: 999px; padding: .1rem .5rem; background: none; color: var(--muted); font-size: .8rem; }
  .views button[aria-pressed='true'] { background: var(--raised); color: var(--text); }
  .share { font-size: .88rem; color: var(--muted); }
  .share strong { color: var(--text); font-size: 1.15rem; }
  .icon { color: var(--c); }
  .home .icon, .solar .icon { color: var(--g-orange); }
  text { fill: var(--text); text-anchor: middle; font-variant-numeric: tabular-nums; }
  .value { font-size: 14px; font-weight: 600; }
  .note { font-size: 12px; }
  .fact { font-size: 13px; font-weight: 600; }
  .small { font-size: 11px; font-weight: 400; fill: var(--muted); }
  .label { font-size: 13px; fill: var(--muted); }
</style>
