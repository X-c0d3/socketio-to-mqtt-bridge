<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';
  import { t } from './i18n.svelte';
  import Icon from './Icon.svelte';

  // A password field with a button that shows what was typed. The box around it comes from the parent.
  let { value = $bindable(''), ...rest }: { value?: string } & Omit<HTMLInputAttributes, 'value' | 'type'> = $props();
  let shown = $state(false);
  // The next secret starts hidden.
  $effect(() => {
    if (!value) shown = false;
  });
</script>

<input {...rest} type={shown ? 'text' : 'password'} autocapitalize="off" spellcheck="false" bind:value />
{#if value}
  <button type="button" aria-label={shown ? t('Hide') : t('Show')} title={shown ? t('Hide') : t('Show')} onclick={() => (shown = !shown)}><Icon name={shown ? 'eyeOff' : 'eye'} size={19} /></button>
{/if}

<style>
  input { flex: 1; min-width: 0; width: 100%; padding: .5rem 0; background: none; border: 0; outline: 0; }
  input::placeholder { color: #777; }
  button { flex: none; display: grid; place-items: center; margin-right: -.35rem; padding: .35rem; border: 0; border-radius: 8px; background: none; color: var(--muted); }
  button:hover { color: var(--text); }
</style>
