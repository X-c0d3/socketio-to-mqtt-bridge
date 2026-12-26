<script lang="ts">
  import { t } from './i18n.svelte';
  import { onMount } from 'svelte';
  import { answer, type Question } from './confirm.svelte';
  import Icon from './Icon.svelte';

  let { question }: { question: Question } = $props();
  let dialog: HTMLDialogElement;

  onMount(() => dialog.showModal());
</script>

<!-- Escape is handled here, because the browser may close the settings drawer underneath as well. -->
<!-- The padding is on the inner box, so a click on the dialog itself is a click outside it. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={dialog}
  role="alertdialog"
  aria-labelledby="confirm-title"
  aria-describedby="confirm-text"
  onclose={() => answer(false)}
  onclick={(event) => { if (event.target === dialog) answer(false); }}
  onkeydown={(event) => { if (event.key === 'Escape') { event.preventDefault(); answer(false); } }}
>
  <div class="box">
    <span class="icon"><Icon name="warning" size={26} /></span>
    <h2 id="confirm-title" class="num">{question.title}</h2>
    <p id="confirm-text" class="muted">{question.text}</p>
    <div class="actions">
      <!-- svelte-ignore a11y_autofocus -->
      <button class="quiet" autofocus onclick={() => answer(false)}>{t('Cancel')}</button>
      <button class="go num" onclick={() => answer(true)}>{question.action}</button>
    </div>
  </div>
</dialog>

<style>
  dialog { width: min(24rem, calc(100vw - 2rem)); margin: auto; padding: 0; background: var(--panel); color: var(--text); border: 1px solid #565656; border-radius: 20px; box-shadow: 0 24px 64px rgb(0 0 0 / .6); animation: pop .2s cubic-bezier(.2, .9, .3, 1.2); }
  dialog::backdrop { background: rgb(0 0 0 / .55); backdrop-filter: blur(6px); animation: fade .2s ease-out; }
  @keyframes pop { from { opacity: 0; transform: translateY(12px) scale(.95); } }
  @keyframes fade { from { opacity: 0; } }
  .box { display: grid; justify-items: center; gap: .5rem; padding: 1.6rem 1.5rem 1.4rem; text-align: center; }
  .icon { display: grid; place-items: center; width: 3.4rem; height: 3.4rem; margin-bottom: .3rem; border-radius: 50%; color: var(--g-orange); background: rgb(255 159 28 / .15); }
  h2 { font-size: 1.25rem; }
  .actions { display: grid; grid-template-columns: 1fr 1fr; gap: .7rem; width: 100%; margin-top: 1rem; }
  .actions button { justify-content: center; padding: .7rem 1rem; border-radius: 999px; font-weight: 650; }
  .go { border: 0; background: var(--g-orange); color: #1a1206; }
  .go:hover { filter: brightness(1.1); }
</style>
