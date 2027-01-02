<script module lang="ts">
  export const ON_KW = 0.01;
</script>

<script lang="ts">
  // A line of an energy drawing; dots move along it while power flows. `kw` should be the latest reading, not a gliding one.
  let { d, kw, back = false, short = false }: { d: string; kw: number | null; back?: boolean; short?: boolean } = $props();

  const on = $derived((kw ?? 0) > ON_KW);
  // Rounded so that small power changes do not restart the animation.
  const seconds = $derived(Math.max(1, Math.min(6, Math.round(6 / Math.max(kw ?? 0, 0.5)))) * (short ? 0.5 : 1));
  // More power sends more dots, each with a fading tail.
  const count = $derived(short ? 1 : Math.max(1, Math.min(3, Math.round((kw ?? 0) / 1.5))));
  const dots = $derived(Array.from({ length: count }, (_, index) => [0, 1, 2].map((tail) => ({
    tail, begin: `${(-(index * seconds) / count - seconds + tail * 0.07 * Math.min(seconds, 2)).toFixed(2)}s`,
  }))).flat());
</script>

<path class={{ on }} {d} />
{#if on}
  {#key `${seconds} ${count} ${back}`}
    {#each dots as { tail, begin }}
      <circle r={5 - tail * 1.2} opacity={1 - tail * 0.35}>
        <animateMotion dur={`${seconds}s`} {begin} repeatCount="indefinite" path={d} calcMode="linear" keyTimes="0;1" keyPoints={back ? '1;0' : '0;1'} />
      </circle>
    {/each}
  {/key}
{/if}

<style>
  /* --c comes from the group around it. */
  path { fill: none; stroke: var(--line); stroke-width: 1.5; }
  path.on { stroke: var(--c); }
  circle { fill: var(--c); }
  @media (prefers-reduced-motion: reduce) { circle { display: none; } }
</style>
