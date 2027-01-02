<script lang="ts">
  import { bridge, savePassword } from './bridge.svelte';
  import { t } from './i18n.svelte';
  import Icon from './Icon.svelte';
  import SecretInput from './SecretInput.svelte';

  let { onsaved }: { onsaved?: () => void } = $props();
  let current = $state('');
  let password = $state('');
  let repeated = $state('');
  let busy = $state(false);
  let message = $state<{ text: string; bad: boolean } | null>(null);
  const change = $derived(!!bridge.status?.setup.passwordSet);

  const remove = async () => {
    busy = true;
    const error = await savePassword('', current);
    busy = false;
    message = error ? { text: error, bad: true } : { text: t('Password removed'), bad: false };
    if (!error) current = '';
  };
  const save = async () => {
    if (password.length < 8) return void (message = { text: t('Use at least 8 characters'), bad: true });
    if (password !== repeated) return void (message = { text: t('The two passwords differ'), bad: true });
    busy = true;
    const error = await savePassword(password, current);
    busy = false;
    message = error ? { text: error, bad: true } : { text: t('Password saved'), bad: false };
    if (error) return;
    current = password = repeated = '';
    onsaved?.();
  };
  // Inside the settings form, Enter would save the settings instead.
  const onkeydown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    void save();
  };
</script>

<fieldset>
  <legend><span class="badge"><Icon name="key" size={18} /></span><span>{t('Web password')}<small>{change ? t('Everybody has to log in again after a change') : t('Optional. Without one, anybody in your network can open this page, control charging and change the settings')}</small></span></legend>
  {#if change}
    <label>{t('Present password')}<span class="field"><SecretInput autocomplete="current-password" bind:value={current} {onkeydown} /></span></label>
  {/if}
  <label>{t('New password, at least 8 characters')}<span class="field"><SecretInput autocomplete="new-password" bind:value={password} {onkeydown} /></span></label>
  <label>{t('The same again')}<span class="field"><SecretInput autocomplete="new-password" bind:value={repeated} {onkeydown} /></span></label>
  <div>
    <p class={message?.bad ? 'error' : 'muted'} role="status">{message?.text ?? ''}</p>
    {#if change}<button type="button" class="quiet" disabled={busy || !current} onclick={remove}>{t('Remove password')}</button>{/if}
    <button type="button" class="quiet" disabled={busy || !password} onclick={save}>{change ? t('Change password') : t('Set password')}</button>
  </div>
</fieldset>

<style>
  fieldset { display: grid; gap: .8rem; margin: 0; padding: 1rem; min-width: 0; background: #262626; border: 1px solid var(--line); border-radius: 16px; }
  legend { float: left; display: flex; align-items: center; gap: .7rem; width: 100%; padding: 0; font-weight: 650; line-height: 1.3; }
  legend small { display: block; font-size: .82rem; font-weight: 400; color: var(--muted); }
  .badge { flex: none; display: grid; place-items: center; width: 2.3rem; height: 2.3rem; border-radius: 10px; color: var(--g-orange); background: rgb(255 159 28 / .14); }
  label { display: grid; gap: .25rem; font-size: .88rem; color: #cfcfcf; }
  .field { display: flex; align-items: center; padding: 0 .75rem; }
  .field:focus-within { border-color: var(--grid); }
  div { display: flex; align-items: center; justify-content: space-between; gap: .8rem; font-size: .88rem; }
  div p { flex: 1; }
  button { flex: none; }
</style>
