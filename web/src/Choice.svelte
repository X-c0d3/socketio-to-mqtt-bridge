<script lang="ts" generics="T extends string">
  import { t, type Phrase } from './i18n.svelte';

  // compact: for the corner of a card, with only the first word of each name.
  let { label, options, value = $bindable(), changed = false, compact = false }: { label: Phrase; options: readonly (readonly [T, Phrase])[]; value: T; changed?: boolean; compact?: boolean } = $props();
</script>

<div class={['choice', { compact }]}>
  {#if !compact}<span>{t(label)}</span>{/if}
  <div class={['options', { changed }]} role="group" aria-label={t(label)}>
    {#each options as [id, name] (id)}<button type="button" aria-pressed={value === id} title={compact ? t(name) : undefined} onclick={() => (value = id)}>{compact ? t(name).split(' ')[0] : t(name)}</button>{/each}
  </div>
</div>

<style>
  .choice { grid-column: 1 / -1; display: grid; gap: .35rem; font-size: .88rem; color: #cfcfcf; }
  .options { display: flex; padding: 3px; background: var(--bg); border: 1px solid var(--line); border-radius: 999px; }
  .changed { border-color: var(--g-orange); }
  button { flex: 1; padding: .35rem .6rem; border: 0; border-radius: 999px; background: none; color: var(--muted); font-size: .9rem; }
  .compact { flex: none; margin-left: auto; }
  .compact button { padding: .25rem .8rem; }
  button[aria-pressed='true'] { background: var(--raised); color: var(--text); font-weight: 600; }
</style>
