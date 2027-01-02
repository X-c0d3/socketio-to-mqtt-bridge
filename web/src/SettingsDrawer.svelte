<script lang="ts">
  import { t } from './i18n.svelte';
  import { onMount } from 'svelte';
  import type { Settings, Status } from './bridge.svelte';
  import Icon from './Icon.svelte';
  import SettingsForm from './SettingsForm.svelte';

  let { settings, places, car, onclose }: { settings: Settings; places: Status['places']; car: Status['car']; onclose: () => void } = $props();
  let dialog: HTMLDialogElement;

  onMount(() => dialog.showModal());
</script>

<dialog bind:this={dialog} {onclose} aria-labelledby="settings-title">
  <header>
    <!-- Takes the first focus, so that opening the drawer does not highlight a button. -->
    <!-- svelte-ignore a11y_autofocus, a11y_no_noninteractive_tabindex -->
    <h2 id="settings-title" tabindex="-1" autofocus>{t('Settings')}</h2>
    <button class="quiet" aria-label={t('Close settings')} onclick={() => dialog.close()}><Icon name="close" /></button>
  </header>
  <SettingsForm {settings} {places} {car} />
</dialog>

<style>
  dialog { position: fixed; inset: 0 0 0 auto; width: min(30rem, 100vw); height: 100dvh; max-width: none; max-height: none; margin: 0; padding: 0 1.25rem; overflow: auto; background: var(--panel); color: var(--text); border: 0; border-left: 1px solid var(--line); animation: slide .22s ease-out; }
  @media (min-width: 860px) { dialog { width: min(52rem, 100vw); } }
  dialog[open] { display: flex; flex-direction: column; }
  dialog::backdrop { background: rgb(0 0 0 / .6); }
  @keyframes slide { from { transform: translateX(100%); } }
  header { display: flex; justify-content: space-between; align-items: center; padding: 1.2rem 0 .6rem; }
  h2 { font-size: 1.25rem; outline: 0; }
  header button { padding: .5rem; }
</style>
