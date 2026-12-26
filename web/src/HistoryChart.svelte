<script lang="ts">
  import { t, type Phrase } from './i18n.svelte';
  import { onMount } from 'svelte';
  import { loadHistory, type HistoryPoint } from './bridge.svelte';
  import { power, totalKw, type Energy } from './energy';

  let { energy }: { energy: Energy } = $props();

  const MIN_HEIGHT = 150;
  const PAD = { left: 46, right: 10, top: 10, bottom: 24 };
  const GAP_MS = 5 * 60000; // a longer pause means the bridge had no data
  const SERIES = [
    { id: 'total', name: 'Total use' as Phrase, color: 'var(--total)', get: (p: HistoryPoint) => totalKw(p.pvKw, p.gridKw) },
    { id: 'pv', name: 'Solar' as Phrase, color: 'var(--solar)', get: (p: HistoryPoint) => p.panelKw ?? p.pvKw },
    { id: 'car', name: 'Tesla' as Phrase, color: 'var(--car)', get: (p: HistoryPoint) => p.carKw },
  ];

  let points = $state.raw<HistoryPoint[]>([]);
  let width = $state(400);
  let plotHeight = $state(MIN_HEIGHT);
  const height = $derived(Math.max(MIN_HEIGHT, plotHeight));
  let hover = $state<number | null>(null);

  onMount(() => {
    const load = async () => (points = (await loadHistory()) ?? points);
    void load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  });

  const start = $derived(points[0]?.at ?? 0);
  const end = $derived(points.at(-1)?.at ?? 1);
  const top = $derived(Math.max(2, Math.ceil(Math.max(0, ...points.flatMap((p) => SERIES.map((s) => s.get(p) ?? 0))) / 2) * 2));
  const x = (at: number) => PAD.left + ((at - start) / Math.max(1, end - start)) * (width - PAD.left - PAD.right);
  const y = (kw: number) => PAD.top + (1 - kw / top) * (height - PAD.top - PAD.bottom);
  const time = (at: number) => new Date(at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });

  const paths = $derived(SERIES.map((series) => {
    let d = '';
    let previous: number | null = null;
    for (const point of points) {
      const value = series.get(point);
      if (value === null) {
        previous = null;
        continue;
      }
      d += `${previous !== null && point.at - previous < GAP_MS ? 'L' : 'M'}${x(point.at).toFixed(1)} ${y(value).toFixed(1)}`;
      previous = point.at;
    }
    return { ...series, d };
  }));
  // The filled area shows what the sun produced.
  const solarArea = $derived.by(() => {
    const runs: HistoryPoint[][] = [];
    for (const point of points) {
      if (point.pvKw === null) continue;
      const run = runs[runs.length - 1];
      const last = run?.[run.length - 1];
      if (last && point.at - last.at < GAP_MS) run.push(point);
      else runs.push([point]);
    }
    return runs.filter((run) => run.length > 1).map((run) =>
      `M${x(run[0].at).toFixed(1)} ${y(0)}${run.map((p) => `L${x(p.at).toFixed(1)} ${y(p.pvKw!).toFixed(1)}`).join('')}L${x(run[run.length - 1].at).toFixed(1)} ${y(0)}Z`).join('');
  });
  const active = $derived(hover === null ? null : points[hover]);
  // Live values, or those under the pointer.
  const shown = $derived(SERIES.map((series) => power(active ? series.get(active) : { total: energy.totalKw, pv: energy.pvKw, car: energy.carKw }[series.id] ?? null)));

  const move = (event: PointerEvent) => {
    const at = start + ((event.offsetX - PAD.left) / (width - PAD.left - PAD.right)) * (end - start);
    let best = 0;
    points.forEach((point, index) => {
      if (Math.abs(point.at - at) < Math.abs(points[best].at - at)) best = index;
    });
    hover = best;
  };
</script>

<section class="panel">
  <div class="title"><h2>{t('Energy history')}</h2><span class="muted num">{active ? time(active.at) : t('Last 24 h')}</span></div>
  <ul>
    {#each SERIES as series, index}
      <li><strong class="num">{shown[index][0]}<small>{shown[index][1]}</small></strong><span class="muted"><i style:background={series.color}></i>{t(series.name)}</span></li>
    {/each}
  </ul>
  <div class="plot" bind:clientWidth={width} bind:clientHeight={plotHeight}>
    {#if points.length < 2}
      <p class="muted">{t('Collecting data. The chart starts in about 1 minute.')}</p>
    {:else}
      <svg {width} {height} role="img" aria-label={t('Chart of total use, solar and Tesla')} onpointermove={move} onpointerleave={() => (hover = null)}>
        {#each [0, 0.25, 0.5, 0.75, 1] as part}
          <line x1={PAD.left} x2={width - PAD.right} y1={y(top * part)} y2={y(top * part)} />
          <text x={PAD.left - 8} y={y(top * part) + 4} text-anchor="end">{top * part}{part === 1 ? ' kW' : ''}</text>
        {/each}
        {#each [0, 1 / 3, 2 / 3, 1] as part, index}
          <text x={x(start + (end - start) * part)} y={height - 5} text-anchor={index === 0 ? 'start' : index === 3 ? 'end' : 'middle'}>{time(start + (end - start) * part)}</text>
        {/each}
        <defs><linearGradient id="solar-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--solar)" stop-opacity=".4" /><stop offset="1" stop-color="var(--solar)" stop-opacity=".03" /></linearGradient></defs>
        <path class="area" d={solarArea} fill="url(#solar-fill)" />
        {#each paths as path (path.id)}<path d={path.d} stroke={path.color} />{/each}
        {#if active}
          <line class="cross" x1={x(active.at)} x2={x(active.at)} y1={PAD.top} y2={height - PAD.bottom} />
          {#each SERIES as series}
            {#if series.get(active) !== null}<circle cx={x(active.at)} cy={y(series.get(active)!)} r="4.5" fill={series.color} />{/if}
          {/each}
        {/if}
      </svg>
    {/if}
  </div>
</section>

<style>
  section { padding: 1rem 1.1rem; flex: 1; display: flex; flex-direction: column; }
  .title { display: flex; justify-content: space-between; gap: 1rem; }
  .title span { font-size: .85rem; }
  ul { display: flex; flex-wrap: wrap; gap: .3rem 1.8rem; list-style: none; padding: 0; margin: .5rem 0 .6rem; }
  li strong { display: block; font-size: 1.35rem; font-weight: 500; line-height: 1.25; }
  small { font-size: .6em; color: var(--muted); margin-left: .15em; }
  li span { display: flex; align-items: center; gap: .4rem; font-size: .8rem; }
  i { width: 9px; height: 9px; border-radius: 50%; }
  .plot { position: relative; flex: 1; min-height: 230px; display: grid; }
  @container (min-width: 1020px) { .plot { min-height: 150px; } }
  .plot p { place-self: center; font-size: .9rem; text-align: center; }
  svg { position: absolute; inset: 0; display: block; touch-action: pan-y; }
  svg > * { pointer-events: none; }
  path { fill: none; stroke-width: 2; stroke-linejoin: round; }
  .area { fill: url(#solar-fill); stroke: none; }
  line { stroke: var(--line); }
  .cross { stroke: var(--muted); }
  circle { stroke: var(--panel); stroke-width: 2; }
  text { fill: var(--muted); font-size: 11px; }
</style>
