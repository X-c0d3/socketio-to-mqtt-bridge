<script lang="ts">
  import { onMount } from 'svelte';
  import { loadHistory, type HistoryPoint } from './bridge.svelte';
  import { power } from './energy';
  import { fixed } from './format';
  import { t } from './i18n.svelte';

  // `readout` is the text for the point under the pointer; the card shows it in its header to save height.
  let { readout = $bindable('') }: { readout?: string } = $props();

  type Point = HistoryPoint & { batterySoc: number };
  const GAP_MS = 5 * 60000; // a longer pause means the battery sent no data
  const PAD = { left: 0, right: 0, top: 4, bottom: 0 };

  let points = $state.raw<Point[]>([]);
  let width = $state(360);
  let height = $state(50);
  let hover = $state<number | null>(null);

  onMount(() => {
    const load = async () => {
      const all = await loadHistory();
      if (all) points = all.filter((point): point is Point => typeof point.batterySoc === 'number');
    };
    void load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  });

  const start = $derived(points[0]?.at ?? 0);
  const end = $derived(points.at(-1)?.at ?? 1);
  const bottom = $derived(height - PAD.bottom);
  const x = (at: number) => PAD.left + ((at - start) / Math.max(1, end - start)) * (width - PAD.left - PAD.right);
  const y = (soc: number) => PAD.top + (1 - soc / 100) * (bottom - PAD.top);
  const time = (at: number) => new Date(at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
  const runs = $derived.by(() => {
    const found: Point[][] = [];
    for (const point of points) {
      const run = found.at(-1);
      if (run && point.at - run[run.length - 1].at < GAP_MS) run.push(point);
      else found.push([point]);
    }
    return found.map((run) => {
      const line = run.map((point) => `${x(point.at).toFixed(1)} ${y(point.batterySoc).toFixed(1)}`).join('L');
      return { at: run[0].at, line: `M${line}`, area: `M${x(run[0].at).toFixed(1)} ${bottom}L${line}L${x(run[run.length - 1].at).toFixed(1)} ${bottom}Z` };
    });
  });
  const low = $derived(points.reduce<Point | null>((best, point) => (!best || point.batterySoc < best.batterySoc ? point : best), null));
  const high = $derived(Math.max(...points.map((point) => point.batterySoc)));
  // In the first minutes the times between would repeat.
  const ticks = $derived(end - start < 30 * 60000 ? [0, 1] : [0, 1 / 3, 2 / 3, 1]);
  const active = $derived(hover === null || !points.length ? null
    : points.reduce((best, point) => (Math.abs(point.at - hover!) < Math.abs(best.at - hover!) ? point : best)));
  const flow = $derived.by(() => {
    const kw = active?.batteryKw;
    if (kw === null || kw === undefined) return '';
    return kw === 0 ? t('Idle') : `${kw > 0 ? t('Charging') : t('Discharging')} ${power(Math.abs(kw)).join(' ')}`;
  });
  $effect(() => {
    readout = active ? [time(active.at), `${fixed(active.batterySoc, 0)}%`, flow].filter(Boolean).join(' · ') : '';
  });
  const move = (event: PointerEvent) => {
    hover = start + ((event.offsetX - PAD.left) / (width - PAD.left - PAD.right)) * (end - start);
  };
</script>

<div class="plot num" bind:clientWidth={width} bind:clientHeight={height}>
  {#if points.length < 2}
    <p class="muted">{t('Collecting data. The chart starts in about 1 minute.')}</p>
  {:else}
    <svg {width} {height} role="img" aria-label={`${t('Battery level')}, ${t('Last 24 h')}`} onpointermove={move} onpointerleave={() => (hover = null)}>
      <!-- Tied to the scale, not to the area, so that a colour always means the same level. -->
      <defs><linearGradient id="soc-fill" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={y(100)} y2={y(0)}>
        <stop offset="0" stop-color="#43a047" stop-opacity=".65" /><stop offset=".5" stop-color="#c9b037" stop-opacity=".5" /><stop offset="1" stop-color="#c0392b" stop-opacity=".55" />
      </linearGradient></defs>
      {#each runs as { at, area } (at)}<path class="area" d={area} />{/each}
      {#each [25, 50, 75] as level (level)}<line x1="0" x2={width} y1={y(level)} y2={y(level)} />{/each}
      <text x="6" y={y(50) - 3}>50%</text>
      {#each ticks as part (part)}
        <text x={part === 0 ? 6 : part === 1 ? width - 6 : width * part} y={height - 5} text-anchor={part === 0 ? 'start' : part === 1 ? 'end' : 'middle'}>{time(start + (end - start) * part)}</text>
      {/each}
      {#each runs as { at, line } (at)}<path class="line" d={line} />{/each}
      {#if low && high - low.batterySoc >= 3 && !active}
        <text class="low" x={Math.min(width - 32, Math.max(32, x(low.at)))} y={low.batterySoc > 75 ? y(low.batterySoc) + 12 : y(low.batterySoc) - 5} text-anchor="middle">{t('Low {low}%', { low: fixed(low.batterySoc, 0) })}</text>
      {/if}
      {#if active}
        <line class="cross" x1={x(active.at)} x2={x(active.at)} y1={PAD.top} y2={bottom} />
        <circle cx={x(active.at)} cy={y(active.batterySoc)} r="4" />
      {/if}
    </svg>
  {/if}
</div>

<style>
  /* Takes the height that the card has left when a card beside it is higher. */
  .plot { position: relative; flex: 1 0 5.1rem; margin: .5rem 0; display: grid; overflow: hidden; border-radius: 8px; background: var(--raised); }
  .plot p { place-self: center; font-size: .78rem; text-align: center; }
  svg { position: absolute; inset: 0; display: block; touch-action: pan-y; }
  svg > * { pointer-events: none; }
  .area { fill: url(#soc-fill); }
  .line { fill: none; stroke: #6fd694; stroke-width: 1.8; stroke-linejoin: round; }
  line { stroke: rgb(255 255 255 / .12); }
  .cross { stroke: var(--text); }
  circle { fill: #6fd694; stroke: var(--panel); stroke-width: 2; }
  text { fill: #f0f0f0; font-size: 10px; paint-order: stroke; stroke: rgb(0 0 0 / .45); stroke-width: 2px; }
  .low { font-weight: 600; }
</style>
