<script lang="ts">
  import { t } from './i18n.svelte';
  import { power, type Energy } from './energy';
  import { fixed } from './format';
  import Icon, { type IconName } from './Icon.svelte';

  // energy glides between readings; target is the latest reading and drives the animations.
  let { energy, target, carSoc }: { energy: Energy; target: Energy; carSoc: number | null } = $props();

  const ON_KW = 0.01;
  const importing = $derived((target.importKw ?? 0) > ON_KW);
  const exporting = $derived((target.exportKw ?? 0) > ON_KW);
  const gridKw = $derived(exporting ? energy.exportKw : energy.importKw);

  type Node = { id: string; x: number; y: number; icon: IconName; label: string; labelY: number; value: string; note?: string };
  const nodes = $derived<Node[]>([
    { id: 'solar', x: 190, y: 66, icon: 'solar', label: t('Solar'), labelY: 18, value: power(energy.pvKw).join(' ') },
    { id: 'car', x: 354, y: 66, icon: 'car', label: 'Tesla', labelY: 18, value: power(energy.carKw).join(' ') },
    { id: 'grid', x: 50, y: 176, icon: 'grid', label: exporting ? t('Grid (export)') : importing ? t('Grid (import)') : 'Grid', labelY: 234, value: power(gridKw).join(' ') },
    { id: 'home', x: 354, y: 176, icon: 'home', label: t('Home'), labelY: 234, value: power(energy.totalKw).join(' ') },
    { id: 'battery', x: 190, y: 286, icon: 'battery', label: t('Battery'), labelY: 344, value: `${fixed(energy.batterySoc, 0)} %`, note: energy.batteryKw === null ? undefined : `${energy.discharging ? '↑' : '↓'} ${power(energy.batteryKw).join(' ')}` },
  ]);
  const lines = $derived([
    { id: 'solar', d: 'M196 104V132Q196 164 228 164H317', kw: target.pvKw, back: false },
    { id: 'grid', d: 'M89 176H315', kw: exporting ? target.exportKw : target.importKw, back: exporting },
    { id: 'battery', d: 'M196 248V220Q196 188 228 188H317', kw: target.batteryKw, back: !target.discharging },
    { id: 'car', d: 'M354 137V105', kw: target.carKw, back: false },
  ]);
  // Rounded so that small power changes do not restart the animation.
  const duration = (kw: number, id: string) => Math.max(1, Math.min(6, Math.round(6 / Math.max(kw, 0.5)))) * (id === 'car' ? 0.5 : 1);
  // More power sends more dots, each with a fading tail.
  const dots = (kw: number, id: string) => {
    const seconds = duration(kw, id);
    const count = id === 'car' ? 1 : Math.max(1, Math.min(3, Math.round(kw / 1.5)));
    return Array.from({ length: count }, (_, index) => [0, 1, 2].map((tail) => ({ tail, begin: `${(-(index * seconds) / count - seconds + tail * 0.07 * Math.min(seconds, 2)).toFixed(2)}s` }))).flat();
  };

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
  <div class="title"><h2>{t('Energy now')}</h2>{#if solarShare !== null}<p class="share num">{t('Solar share')} <strong>{Math.floor(solarShare * 100)}%</strong></p>{/if}</div>
  <svg viewBox="0 0 404 352" role="img" aria-label={nodes.map((node) => `${node.label} ${node.value}`).join(', ')}>
    {#each lines as line (line.id)}
      {@render flow(line)}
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
        <text class="label" x={node.x} y={node.labelY}>{node.label}</text>
      </g>
    {/each}
  </svg>
</section>

{#snippet flow(line: (typeof lines)[number])}
  <g class={line.id}>
    <path class={['wire', { on: (line.kw ?? 0) > ON_KW }]} d={line.d} />
    {#if (line.kw ?? 0) > ON_KW}
      {#key `${duration(line.kw!, line.id)} ${dots(line.kw!, line.id).length} ${line.back}`}
        {#each dots(line.kw!, line.id) as dot}
        <circle class="dot" r={5 - dot.tail * 1.2} opacity={1 - dot.tail * 0.35}>
          <animateMotion dur={`${duration(line.kw!, line.id)}s`} begin={dot.begin} repeatCount="indefinite" path={line.d} calcMode="linear" keyTimes="0;1" keyPoints={line.back ? '1;0' : '0;1'} />
        </circle>
        {/each}
      {/key}
    {/if}
  </g>
{/snippet}

<style>
  section { padding: 1rem 1.1rem; }
  svg { display: block; width: 100%; max-width: 34rem; margin: .4rem auto 0; }
  @container (min-width: 1020px) { svg { max-width: 27rem; } }
  .solar { --c: var(--solar); } .grid { --c: var(--grid); } .battery { --c: var(--battery); } .car { --c: var(--car); } .home { --c: var(--g-orange); }
  .ring { fill: var(--panel); stroke: var(--c); stroke-width: 2.5; }
  .ring.track { stroke: var(--line); }
  .arc { fill: none; stroke-width: 4; }
  .halo { fill: var(--c); opacity: 0; transform-box: fill-box; transform-origin: center; }
  .live .halo { animation: halo 3s ease-out infinite; }
  @keyframes halo { from { opacity: .28; transform: scale(1); } to { opacity: 0; transform: scale(1.32); } }
  .solar.live .icon :global(path) { transform-origin: 12px 12px; animation: turn 24s linear infinite; }
  @keyframes turn { to { transform: rotate(360deg); } }
  .title { display: flex; justify-content: space-between; align-items: center; gap: 1rem; }
  .share { font-size: .88rem; color: var(--muted); }
  .share strong { color: var(--text); font-size: 1.15rem; }
  .icon { color: var(--c); }
  .home .icon, .solar .icon { color: var(--g-orange); }
  .wire { fill: none; stroke: var(--line); stroke-width: 1.5; }
  .wire.on { stroke: var(--c); }
  .dot { fill: var(--c); }
  text { fill: var(--text); text-anchor: middle; font-variant-numeric: tabular-nums; }
  .value { font-size: 14px; font-weight: 600; }
  .note { font-size: 12px; }
  .label { font-size: 13px; fill: var(--muted); }
  @media (prefers-reduced-motion: reduce) { .dot { display: none; } }
</style>
