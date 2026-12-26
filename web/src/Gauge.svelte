<script lang="ts">
  type Segment = { to: number; color: string };
  let { value, max, segments, label, text, unit }: {
    value: number | null; max: number; segments: Segment[]; label: string; text: string; unit: string;
  } = $props();

  const GAP = 0.6; // degrees
  const ratio = (amount: number) => Math.max(0, Math.min(1, amount / max));
  const at = (degrees: number) => {
    const angle = ((180 + degrees) * Math.PI) / 180;
    return `${(100 + 80 * Math.cos(angle)).toFixed(2)} ${(100 + 80 * Math.sin(angle)).toFixed(2)}`;
  };
  const arcs = $derived(segments.map((segment, index) => {
    const from = index ? ratio(segments[index - 1].to) * 180 + GAP : 0;
    const to = ratio(segment.to) * 180 - (index < segments.length - 1 ? GAP : 0);
    return { color: segment.color, d: to > from ? `M${at(from)}A80 80 0 0 1 ${at(to)}` : '' };
  }));
</script>

<svg viewBox="0 0 200 112" role="img" aria-label={`${label} ${text} ${unit}`}>
  {#each arcs as arc}<path d={arc.d} stroke={arc.color} />{/each}
  {#if value !== null}
    <g class="needle" style:transform={`rotate(${ratio(value) * 180}deg)`}><path d="M12 100 34 93.500a6.500 6.500 0 0 1 0 13Z" /></g>
  {/if}
  <text x="100" y="98">{text}<tspan dx="3">{unit}</tspan></text>
</svg>

<style>
  svg { display: block; width: 100%; }
  path { fill: none; stroke-width: 24; }
  .needle { transform-origin: 100px 100px; transition: transform .6s ease-out; }
  .needle path { fill: var(--text); stroke: var(--panel); stroke-width: 2.5; }
  text { fill: var(--text); font-size: 29px; text-anchor: middle; font-variant-numeric: tabular-nums; }
  tspan { font-size: 17px; fill: var(--muted); }
</style>
