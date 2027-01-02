<script lang="ts">
  import { savePlaces, saveSettings, type Status } from './bridge.svelte';
  import Choice from './Choice.svelte';
  import ConnectionFields from './ConnectionFields.svelte';
  import { ConnectionEditor, SECTIONS, type SectionId } from './connections.svelte';
  import { locale, setLanguage, t, type Phrase } from './i18n.svelte';
  import PasswordFields from './PasswordFields.svelte';
  import PlacesEditor from './PlacesEditor.svelte';
  import { fromRows, toRows } from './places';
  import { TARIFFS, UTILITIES } from './tariff';

  let { status, onclose }: { status: Status; onclose: () => void } = $props();

  const STEPS: { title: Phrase; sections?: SectionId[]; required?: boolean }[] = [
    { title: 'Password' },
    { title: 'Socket.IO server', sections: ['socket'], required: true },
    { title: 'MQTT broker', sections: ['mqtt'], required: true },
    { title: 'Car and charger', sections: ['car', 'charger'] },
    { title: 'Tesla Fleet API', sections: ['fleet'] },
    { title: 'Home' },
    { title: 'Electricity bill' },
    { title: 'Telegram', sections: ['telegram'] },
  ];
  const HOME = 5;
  const BILL = 6;
  const editor = new ConnectionEditor();
  const firstOpen = () => (status.setup.missing.some((key) => key.startsWith('socket')) ? 1 : 2);
  // svelte-ignore state_referenced_locally
  let step = $state(status.setup.passwordSet ? firstOpen() : 0);
  // svelte-ignore state_referenced_locally
  let rows = $state(toRows(status.places));
  // svelte-ignore state_referenced_locally
  let bill = $state({ utility: status.settings.utility, tariffMode: status.settings.tariffMode });
  let busy = $state(false);
  let error = $state<string | null>(null);
  const placesChanged = $derived(JSON.stringify(fromRows(rows)) !== JSON.stringify(status.places));
  const billChanged = $derived(bill.utility !== status.settings.utility || bill.tariffMode !== status.settings.tariffMode);
  const changed = $derived(step === HOME ? placesChanged : step === BILL ? billChanged : Object.keys(editor.changes).length > 0);
  const sections = $derived(SECTIONS.filter(({ id }) => STEPS[step].sections?.includes(id)));
  const last = $derived(step === STEPS.length - 1);

  void editor.load();

  const go = (next: number) => {
    error = null;
    step = next;
    scrollTo(0, 0);
  };
  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (changed) {
      busy = true;
      error = step === HOME ? await savePlaces(fromRows(rows)) : step === BILL ? await saveSettings(bill) : await editor.save();
      busy = false;
      if (error) return;
    }
    if (last) onclose();
    else go(step + 1);
  };
</script>

<div class="wizard">
  <header>
    <h1><img src="/icon.svg" alt="" width="34" height="34" />{t('Set up SolarFlow')}</h1>
    <div class="language" role="group" aria-label={t('Language')}>
      {#each [['en', 'EN'], ['th', 'ไทย']] as const as [id, name] (id)}<button type="button" lang={id} aria-pressed={locale.language === id} onclick={() => setLanguage(id)}>{name}</button>{/each}
    </div>
  </header>
  <div class="progress">
    <p><strong>{t('Step {step} of {count}', { step: step + 1, count: STEPS.length })}</strong> · {t(STEPS[step].title)} <span class="muted">({STEPS[step].required ? t('Required') : t('Optional')})</span></p>
    <div class="bars" aria-hidden="true">{#each STEPS as { title }, index (title)}<i class={{ done: index <= step }}></i>{/each}</div>
  </div>

  {#if step === 0}
    <PasswordFields onsaved={() => go(firstOpen())} />
    <div class="actions"><button type="button" class="primary" onclick={() => go(firstOpen())}>{status.setup.passwordSet ? t('Next') : t('Skip')}</button></div>
  {:else}
    <form onsubmit={submit}>
      {#if step === HOME}
        <p class="muted">{t('Add the home with the solar panels. Auto adjusts charging only when the car is there, and the distance is measured from it.')}</p>
        <PlacesEditor bind:rows car={status.car} changed={placesChanged} />
      {:else if step === BILL}
        <p class="muted">{t('Choose who sends your electricity bill. The rates, Ft, and holidays are under Settings > Electricity bill.')}</p>
        <Choice label="Electricity utility" options={UTILITIES} bind:value={bill.utility} />
        <Choice label="Tariff" options={TARIFFS} bind:value={bill.tariffMode} />
      {:else if editor.view}
        {#each sections as section (section.id)}<ConnectionFields {editor} {section} />{/each}
      {:else}
        <p class={editor.error ? 'error' : 'muted'} role="status">{editor.error || t('Checking…')}</p>
      {/if}
      {#if error}<p class="error" role="alert">{t('Could not save')}: {error}</p>{/if}
      <div class="actions">
        {#if step > 0}<button type="button" class="quiet" disabled={busy} onclick={() => { editor.reset(); rows = toRows(status.places); bill = { utility: status.settings.utility, tariffMode: status.settings.tariffMode }; go(step - 1); }}>{t('Back')}</button>{/if}
        <button class="primary" disabled={busy || (step !== HOME && step !== BILL && !editor.view)}>{changed ? (last ? t('Save and finish') : t('Save and continue')) : last ? t('Finish') : STEPS[step].required || step === BILL ? t('Next') : t('Skip')}</button>
      </div>
    </form>
  {/if}
  <p class="muted note">{t('Everything can be changed later under Settings, without a restart.')}</p>
</div>

<style>
  .wizard { display: grid; gap: 1rem; width: min(36rem, calc(100% - 2rem)); margin: 2rem auto; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
  h1 { display: flex; align-items: center; gap: .6rem; font-size: 1.3rem; }
  .language { flex: none; display: flex; padding: 3px; border: 1px solid var(--line); border-radius: 999px; }
  .language button { border: 0; border-radius: 999px; padding: .2rem .7rem; background: none; color: var(--muted); font-size: .88rem; }
  .language button[aria-pressed='true'] { background: var(--raised); color: var(--text); }
  .progress { display: grid; gap: .5rem; }
  .bars { display: flex; gap: .3rem; }
  .bars i { flex: 1; height: 4px; border-radius: 2px; background: var(--raised); }
  .bars .done { background: var(--g-orange); }
  form { display: grid; gap: 1rem; }
  .actions { display: flex; justify-content: flex-end; gap: .6rem; }
  .note { font-size: .85rem; }
</style>
