<script lang="ts">
  import { t } from './i18n.svelte';
  import { login } from './bridge.svelte';

  let password = $state('');
  let error = $state<string | null>(null);
  let busy = $state(false);

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    busy = true;
    error = await login(password);
    busy = false;
  };
</script>

<form class="panel" onsubmit={submit}>
  <h1><img src="/icon.svg" alt="" width="48" height="48" />SolarFlow</h1>
  <label for="password">{t('Password')}</label>
  <input id="password" class="field" type="password" autocomplete="current-password" required bind:value={password} />
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <button class="primary" disabled={busy}>{t('Log in')}</button>
</form>

<style>
  form { display: grid; gap: .75rem; width: min(22rem, calc(100% - 2rem)); margin: 18dvh auto 0; padding: 1.75rem; }
  h1 { display: flex; align-items: center; gap: .75rem; font-size: 1.4rem; margin-bottom: .5rem; }
</style>
