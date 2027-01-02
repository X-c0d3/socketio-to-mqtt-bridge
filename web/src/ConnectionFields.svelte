<script lang="ts">
  import { bridge, testConnection } from './bridge.svelte';
  import type { ConnectionEditor, ConnectionSection } from './connections.svelte';
  import { t } from './i18n.svelte';
  import Icon from './Icon.svelte';
  import SecretInput from './SecretInput.svelte';

  let { editor, section }: { editor: ConnectionEditor; section: ConnectionSection } = $props();
  let testing = $state(false);
  let result = $state<{ ok: boolean; message: string } | null>(null);
  const changes = $derived(editor.changes);

  const test = async () => {
    if (!section.test) return;
    testing = true;
    result = null;
    const answer = await testConnection(section.test, changes);
    testing = false;
    if ('error' in answer) result = { ok: false, message: answer.error };
    else result = answer;
  };
</script>

<fieldset>
  <legend><span class="badge"><Icon name={section.icon} size={18} /></span><span>{t(section.title)}<small>{t(section.hint)}</small></span></legend>
  {#each section.fields as { key, label, help, example, required, secret, toggle } (key)}
    {#if toggle}
      <button type="button" class={['switch', { changed: key in changes }]} role="switch" aria-checked={editor.form[key] === 'on'} onclick={() => (editor.form[key] = editor.form[key] === 'on' ? 'off' : 'on')}>
        <span><strong>{t(label)}</strong><small>{t(help)}</small></span><i aria-hidden="true"></i>
      </button>
    {:else}
      <div class={['item', { changed: key in changes }]}>
        <label for="c-{key}">{t(label)}{#if required}<b title={t('Required')}>*</b>{/if}</label>
        <div class="entry">
          {#if secret}
            <SecretInput id="c-{key}" {required} aria-describedby="h-{key}" autocomplete="new-password" placeholder={editor.isSet(key) ? t('Saved; type to replace it') : example} bind:value={editor.form[key]} />
          {:else}
            <input id="c-{key}" type="text" {required} aria-describedby="h-{key}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder={example} bind:value={editor.form[key]} />
          {/if}
          {#if secret && editor.isSet(key) && !editor.form[key]}<button type="button" onclick={() => { editor.form[key] = ''; editor.removed.push(key); }}>{t('Remove')}</button>{/if}
        </div>
        <p id="h-{key}">{t(help)}</p>
      </div>
    {/if}
  {/each}
  {#if section.id === 'fleet'}
    <p class={['token', { ok: bridge.status?.setup.tokenFile }]}>{bridge.status?.setup.tokenFile ? t('data/token.json with the Tesla tokens is there.') : t('Also needed: the Tesla tokens in the file data/token.json on the server. Without it no charging command can be sent.')}</p>
  {/if}
  {#if section.test}
    <div class="test">
      <p class={result ? (result.ok ? 'ok' : 'error') : ''} role="status">{result?.message ?? ''}</p>
      <button type="button" disabled={testing} onclick={test}>{testing ? t('Checking…') : t(section.testLabel ?? 'Test connection')}</button>
    </div>
  {/if}
</fieldset>

<style>
  fieldset { display: grid; gap: .9rem; margin: 0; padding: 1rem; min-width: 0; background: #262626; border: 1px solid var(--line); border-radius: 16px; }
  legend { float: left; display: flex; align-items: center; gap: .7rem; width: 100%; padding: 0; font-weight: 650; line-height: 1.3; }
  legend small { display: block; font-size: .82rem; font-weight: 400; color: var(--muted); }
  .badge { flex: none; display: grid; place-items: center; width: 2.3rem; height: 2.3rem; border-radius: 10px; color: var(--g-orange); background: rgb(255 159 28 / .14); }
  .item { display: grid; gap: .25rem; min-width: 0; }
  label { font-size: .88rem; color: #cfcfcf; }
  label b { color: var(--g-orange); margin-left: .2rem; }
  .item p, .token { font-size: .8rem; line-height: 1.4; color: var(--muted); }
  .entry { display: flex; align-items: center; background: var(--bg); border: 1px solid var(--line); border-radius: 10px; padding: 0 .75rem; }
  .entry:hover { border-color: #5c5c5c; }
  .entry:focus-within { border-color: var(--grid); }
  .changed .entry { border-color: var(--g-orange); }
  .switch.changed { border-color: var(--g-orange); }
  .switch small { display: block; line-height: 1.4; }
  input { flex: 1; min-width: 0; padding: .5rem 0; background: none; border: 0; outline: 0; }
  input::placeholder { color: #777; }
  .entry button { padding: 0 0 0 .6rem; border: 0; background: none; color: var(--muted); font-size: .82rem; }
  .entry button:hover { color: var(--text); }
  .test { display: flex; align-items: center; justify-content: space-between; gap: .8rem; font-size: .85rem; line-height: 1.35; }
  .test p { min-width: 0; overflow-wrap: anywhere; }
  .test button { flex: none; padding: .35rem .8rem; border: 1px solid var(--line); border-radius: 999px; background: var(--raised); font-size: .85rem; }
  .ok { color: var(--good) !important; }
</style>
