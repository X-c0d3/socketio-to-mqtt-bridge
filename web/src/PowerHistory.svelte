<script lang="ts">
  import { onMount } from 'svelte';
  import { loadHistory, type HistoryPoint } from './bridge.svelte';
  import { power, totalKw } from './energy';
  import { t, type Phrase } from './i18n.svelte';

  let { now }: { now: number } = $props();

  const HOURS = [6, 12, 24];
  const HOUR_MS = 3600000;
  const GAP_MS = 5 * 60000; // a longer pause means the bridge had no data
  const PAD = { left: 44, right: 6, top: 6, bottom: 18 };
  const SCALES = [0.25, 0.5, 1, 2, 3, 4, 6, 8, 10, 15, 20, 30];
  const SERIES: { name: Phrase; color: string; get: (point: HistoryPoint) => number | null }[] = [
    { name: 'From grid', color: 'var(--grid)', get: (point) => (point.gridKw === null ? null : Math.max(0, -point.gridKw)) },
    { name: 'Whole home', color: 'var(--battery)', get: (point) => totalKw(point.pvKw, point.gridKw) },
  ];

  let hours = $state(HOURS[0]);
  let all = $state.raw<HistoryPoint[]>([]);
  let width = $state(360);
  let height = $state(90);
  let hover = $state<number | null>(null);

  onMount(() => {
    const load = async () => (all = (await loadHistory()) ?? all);
    void load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  });

  // Moves once a minute, as the points do, not with every tick of the clock.
  const end = $derived(Math.max(all.at(-1)?.at ?? 0, Math.floor(now / 60000) * 60000));
  const start = $derived(end - hours * HOUR_MS);
  const points = $derived(all.filter(({ at }) => at >= start));
  const highest = $derived(Math.max(0, ...points.flatMap((point) => SERIES.map(({ get }) => get(point) ?? 0))));
  const top = $derived(SCALES.find((scale) => scale >= highest) ?? Math.ceil(highest));
  const x = (at: number) => PAD.left + ((at - start) / (end - start)) * (width - PAD.left - PAD.right);
  const y = (kw: number) => PAD.top + (1 - kw / top) * (height - PAD.top - PAD.bottom);
  const time = (at: number) => new Date(at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
  const lines = $derived(SERIES.map(({ name, color, get }) => {
    let d = '';
    let previous: number | null = null;
    for (const point of points) {
      const value = get(point);
      if (value === null) {
        previous = null;
        continue;
      }
      d += `${previous !== null && point.at - previous < GAP_MS ? 'L' : 'M'}${x(point.at).toFixed(1)} ${y(value).toFixed(1)}`;
      previous = point.at;
    }
    return { name, color, d };
  }));
  const active = $derived(hover === null || !points.length ? null
    : points.reduce((best, point) => (Math.abs(point.at - hover!) < Math.abs(best.at - hover!) ? point : best)));
  const move = (event: PointerEvent) => {
    hover = start + ((event.offsetX - PAD.left) / (width - PAD.left - PAD.right)) * (end - start);
  };
</script>

<div class="history num">
  <div class="title">
    <span>{t('Power history')}{#if active}<small>{time(active.at)}</small>{/if}</span>
    <div class="hours" role="group" aria-label={t('Period')}>
      {#each HOURS as count (count)}<button aria-pressed={hours === count} onclick={() => (hours = count)}>{t('{count} h', { count })}</button>{/each}
    </div>
  </div>
  <div class="plot" bind:clientWidth={width} bind:clientHeight={height}>
    {#if points.length < 2}
      <p class="muted">{t('Collecting data. The chart starts in about 1 minute.')}</p>
    {:else}
      <svg {width} {height} role="img" aria-label={t('Power history')} onpointermove={move} onpointerleave={() => (hover = null)}>
        {#each [0, 0.5, 1] as part (part)}
          <line x1={PAD.left} x2={width - PAD.right} y1={y(top * part)} y2={y(top * part)} />
          <text x={PAD.left - 6} y={y(top * part) + 4} text-anchor="end">{part ? power(top * part).join(' ').replace('.00', '') : 0}</text>
        {/each}
        {#each [0, 1 / 3, 2 / 3, 1] as part, index (part)}
          <text x={x(start + (end - start) * part)} y={height - 4} text-anchor={index === 0 ? 'start' : index === 3 ? 'end' : 'middle'}>{time(start + (end - start) * part)}</text>
        {/each}
        {#each lines as { name, color, d } (name)}<path {d} stroke={color} />{/each}
        {#if active}<line class="cross" x1={x(active.at)} x2={x(active.at)} y1={PAD.top} y2={height - PAD.bottom} />{/if}
      </svg>
    {/if}
  </div>
  <p class="legend muted">
    {#each SERIES as { name, color, get } (name)}<span><i style:background={color}></i>{t(name)}{#if active}<strong>{power(get(active)).join(' ')}</strong>{/if}</span>{/each}
  </p>
</div>

<style>
  .history { padding-bottom: .7rem; border-bottom: 1px solid var(--line); }
  .title { display: flex; align-items: center; justify-content: space-between; gap: .8rem; font-size: .9rem; }
  .title small { margin-left: .5rem; color: var(--muted); }
  .hours { display: flex; gap: .1rem; }
  .hours button { border: 0; border-radius: 999px; padding: .1rem .55rem; background: none; color: var(--muted); font-size: .8rem; }
  .hours button[aria-pressed='true'] { background: var(--raised); color: var(--text); }
  .plot { position: relative; height: 6.6rem; margin-top: .3rem; display: grid; }
  .plot p { place-self: center; font-size: .82rem; text-align: center; }
  svg { position: absolute; inset: 0; display: block; touch-action: pan-y; }
  svg > * { pointer-events: none; }
  path { fill: none; stroke-width: 1.6; stroke-linejoin: round; }
  line { stroke: var(--line); }
  .cross { stroke: var(--muted); }
  text { fill: var(--muted); font-size: 10px; }
  .legend { display: flex; gap: 1.2rem; margin-top: .2rem; font-size: .8rem; }
  .legend span { display: flex; align-items: center; gap: .4rem; }
  .legend strong { color: var(--text); font-weight: 600; }
  i { width: 8px; height: 8px; border-radius: 50%; }
</style>
