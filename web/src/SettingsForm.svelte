<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { locale, t, type Phrase } from './i18n.svelte';
  import { loadFtRate, savePlaces, saveSettings, type Settings, type Status } from './bridge.svelte';
  import { askConfirm } from './confirm.svelte';
  import { bangkokDate, billingPeriod } from '../../src/services/ElectricityBill';
  import type { FtRate } from '../../src/types/FtRate';
  import ConnectionFields from './ConnectionFields.svelte';
  import { ConnectionEditor, SECTIONS, type SectionId } from './connections.svelte';
  import HolidayEditor from './HolidayEditor.svelte';
  import PasswordFields from './PasswordFields.svelte';
  import PlacesEditor from './PlacesEditor.svelte';
  import { fromRows, placeName, toRows } from './places';
  import Icon, { type IconName } from './Icon.svelte';

  let { settings, places, car }: { settings: Settings; places: Status['places']; car: Status['car'] } = $props();

  type NumberKey = 'minAmpsWeekday' | 'minAmpsWeekend' | 'maxAmps' | 'maxAmpsMobile' | 'chargeHourStart' | 'chargeHourEnd' | 'importThreshold' | 'zeroThreshold' | 'batteryChargeThreshold' | 'adjustDelay' | 'gridAvgSamples' | 'maxDailyCommands' | 'publishInterval' | 'lowBatteryAlert' | 'tierLimit1' | 'tierLimit2' | 'tierRate1' | 'tierRate2' | 'tierRate3' | 'touPeakRate' | 'touOffPeakRate' | 'ftRate' | 'serviceCharge' | 'vatPercent' | 'billingDay';

  const FREE_DAILY_COMMANDS = 330;
  interface Field { key: NumberKey; label: Phrase; unit: Phrase | ''; min: number; max: number; wide?: boolean; step?: number; tariff?: Settings['tariffMode']; arrow?: 'up' | 'down' }
  type Tab = 'charging' | 'places' | 'bill' | 'general' | 'connections';
  const TABS: [Tab, Phrase, IconName][] = [['charging', 'Auto charging', 'bolt'], ['places', 'Places', 'place'], ['bill', 'Electricity bill', 'bill'], ['general', 'General', 'settings'], ['connections', 'Connections', 'socket']];
  const GROUPS: { tab: Tab; title: Phrase; hint: Phrase; icon: IconName; fields: Field[] }[] = [
    { tab: 'charging', title: 'Current limits', hint: 'How low and high Auto may set the car', icon: 'bolt', fields: [
      { key: 'minAmpsWeekday', label: 'Minimum, Mon–Fri', unit: 'A', min: 5, max: 32 },
      { key: 'minAmpsWeekend', label: 'Minimum, Sat–Sun', unit: 'A', min: 5, max: 32 },
      { key: 'maxAmps', label: 'Maximum, Wall Connector', unit: 'A', min: 5, max: 32 },
      { key: 'maxAmpsMobile', label: 'Maximum, Mobile Charger', unit: 'A', min: 5, max: 32 },
    ] },
    { tab: 'charging', title: 'Active hours', hint: 'Auto adjusts only between these hours', icon: 'clock', fields: [
      { key: 'chargeHourStart', label: 'Start', unit: ':00', min: 0, max: 23 },
      { key: 'chargeHourEnd', label: 'Stop', unit: ':00', min: 1, max: 24 },
    ] },
    { tab: 'charging', title: 'When to adjust', hint: 'Compared with the average reading', icon: 'solar', fields: [
      { key: 'importThreshold', label: 'Lower when import is above', unit: 'W', min: 0, max: 20000, wide: true, arrow: 'down' },
      { key: 'zeroThreshold', label: 'Raise when import is below', unit: 'W', min: 0, max: 20000, wide: true, arrow: 'up' },
      { key: 'batteryChargeThreshold', label: 'Or battery charge minus import above', unit: 'W', min: 100, max: 20000, wide: true, arrow: 'up' },
    ] },
    { tab: 'charging', title: 'Pace and quota', hint: 'Slower changes use fewer Tesla Fleet API commands', icon: 'settings', fields: [
      { key: 'adjustDelay', label: 'Time between adjustments', unit: 'sec', min: 10, max: 3600 },
      { key: 'gridAvgSamples', label: 'Readings to average', unit: 'readings', min: 1, max: 1000 },
      { key: 'maxDailyCommands', label: 'Maximum commands', unit: '/ day', min: 10, max: 5000, wide: true },
    ] },
    { tab: 'general', title: 'Notifications', hint: 'One Telegram message per drop; 0 turns it off', icon: 'battery', fields: [
      { key: 'lowBatteryAlert', label: 'Alert when the home battery drops to', unit: '%', min: 0, max: 90, wide: true },
    ] },
    { tab: 'general', title: 'MQTT', hint: 'Shorter means fresher values in Home Assistant and faster sampling', icon: 'home', fields: [
      { key: 'publishInterval', label: 'Send each device at most every', unit: 'sec', min: 1, max: 30, wide: true },
    ] },
    { tab: 'bill', title: 'Electricity bill', hint: 'Rates before VAT, the same for PEA and MEA homes; changes count from the running bill', icon: 'bill', fields: [
      { key: 'touPeakRate', label: 'On-Peak', unit: 'THB', min: 0, max: 100, step: 0.0001, tariff: 'tou' },
      { key: 'touOffPeakRate', label: 'Off-Peak', unit: 'THB', min: 0, max: 100, step: 0.0001, tariff: 'tou' },
      { key: 'tierLimit1', label: 'Tier 1 up to', unit: 'units', min: 1, max: 100000, tariff: 'tiered' },
      { key: 'tierRate1', label: 'Tier 1 rate', unit: 'THB', min: 0, max: 100, step: 0.0001, tariff: 'tiered' },
      { key: 'tierLimit2', label: 'Tier 2 up to', unit: 'units', min: 1, max: 100000, tariff: 'tiered' },
      { key: 'tierRate2', label: 'Tier 2 rate', unit: 'THB', min: 0, max: 100, step: 0.0001, tariff: 'tiered' },
      { key: 'tierRate3', label: 'Tier 3 rate, above that', unit: 'THB', min: 0, max: 100, step: 0.0001, wide: true, tariff: 'tiered' },
      { key: 'ftRate', label: 'Ft per unit', unit: 'THB', min: -10, max: 10, step: 0.0001 },
      { key: 'serviceCharge', label: 'Service charge per month', unit: 'THB', min: 0, max: 10000, step: 0.01 },
      { key: 'vatPercent', label: 'VAT', unit: '%', min: 0, max: 100, step: 0.01 },
      { key: 'billingDay', label: 'New bill starts on day', unit: '', min: 1, max: 28 },
    ] },
  ];

  const TARIFFS: [Settings['tariffMode'], Phrase][] = [['tou', 'TOU (by time)'], ['tiered', 'Normal (tiered)']];

  const toForm = (value: Settings) => ({ ...value, adjustDelay: value.adjustDelay / 1000, publishInterval: value.publishInterval / 1000 });
  // The form keeps the user's edits while live status updates arrive.
  // svelte-ignore state_referenced_locally
  let form = $state(toForm(settings));
  // svelte-ignore state_referenced_locally
  let rows = $state(toRows(places));
  const placesChanged = $derived(JSON.stringify(fromRows(rows)) !== JSON.stringify(places));
  const editor = new ConnectionEditor();
  onMount(() => void editor.load());
  // Telegram belongs to the notifications, and OSRM measures the distance from the places.
  const SECTION_TABS: Partial<Record<SectionId, Tab>> = { telegram: 'general', osrm: 'places' };
  const sectionTab = (id: SectionId): Tab => SECTION_TABS[id] ?? 'connections';
  const connectionChanges = $derived(Object.keys(editor.changes).length);
  let busy = $state(false);
  let message = $state<{ text: string; bad: boolean } | null>(null);

  const changes = $derived.by(() => {
    const next: Settings = { ...form, adjustDelay: Math.round(form.adjustDelay * 1000), publishInterval: Math.round(form.publishInterval * 1000) };
    const patch: Record<string, unknown> = {};
    for (const key of GROUPS.flatMap((group) => group.fields.map(({ key }) => key))) {
      if (next[key] !== settings[key]) patch[key] = next[key];
    }
    if (next.tariffMode !== settings.tariffMode) patch.tariffMode = next.tariffMode;
    if (next.offPeakDays !== settings.offPeakDays) patch.offPeakDays = next.offPeakDays;
    return patch as Partial<Settings>;
  });
  // Without a saved place, Auto waits for one.
  // svelte-ignore state_referenced_locally
  let tab = $state<Tab>(places.list.length ? 'charging' : 'places');
  let formElement: HTMLFormElement;
  const changedTabs = $derived(new Set<Tab>([
    ...GROUPS.filter((group) => group.fields.some(({ key }) => key in changes)).map((group) => group.tab),
    ...('tariffMode' in changes || 'offPeakDays' in changes ? ['bill' as const] : []),
    ...(placesChanged ? ['places' as const] : []),
    ...SECTIONS.filter(({ fields }) => fields.some(({ key }) => key in editor.changes)).map(({ id }) => sectionTab(id)),
  ]));
  const openTab = (next: Tab) => {
    tab = next;
    formElement.closest('dialog')?.scrollTo(0, 0);
  };
  const onTabKey = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (TABS.findIndex(([id]) => id === tab) + step + TABS.length) % TABS.length;
    openTab(TABS[next][0]);
    formElement.querySelectorAll<HTMLElement>('[role=tab]')[next].focus();
  };
  // The browser cannot point at a wrong value in a hidden tab, and would refuse to save without a word.
  let showingError = false;
  const onInvalid = async (event: Event) => {
    const panel = (event.target as HTMLElement).closest<HTMLElement>('[role=tabpanel]');
    if (showingError || !panel?.hidden) return;
    event.preventDefault();
    showingError = true;
    openTab(panel.dataset.tab as Tab);
    await tick();
    (event.target as HTMLInputElement).reportValidity();
    showingError = false;
  };
  const changeCount = $derived(Object.keys(changes).length + (placesChanged ? 1 : 0) + connectionChanges);

  let fetchedFt: FtRate | null = null;
  // Fills in the Ft that PEA publishes; the user still has to save it.
  let ft = $state<{ loading: boolean; text: string; bad: boolean }>({ loading: false, text: '', bad: false });
  const updateFt = async () => {
    ft = { loading: true, text: '', bad: false };
    const answer = await loadFtRate();
    if ('error' in answer) {
      ft = { loading: false, text: answer.error, bad: true };
      return;
    }
    const { rate, from, to } = answer;
    const month = (value: string, year = false) => new Date(`${value}-01T00:00:00Z`).toLocaleDateString(locale.language === 'th' ? 'th-TH' : 'en-GB', { timeZone: 'UTC', month: 'short', ...(year && { year: 'numeric' }) });
    const found = `${rate} THB · ${month(from)} – ${month(to, true)}`;
    // PEA publishes the next Ft before it starts. A bill is named after the month in which it ends.
    const bill = billingPeriod(bangkokDate(Date.now()), settings.billingDay).to.slice(0, 7);
    if (bill < from || bill > to) {
      ft = { loading: false, text: `${found}: ${t('not for the running bill, so it was not filled in')}`, bad: true };
      return;
    }
    form.ftRate = rate;
    fetchedFt = answer;
    ft = { loading: false, text: `${found}: ${rate === settings.ftRate ? t('already in use') : t('filled in; press Save to use it')}`, bad: false };
  };

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if ((changes.maxDailyCommands ?? 0) > FREE_DAILY_COMMANDS
      && !(await askConfirm({
        title: t('Allow {count} commands a day?', { count: changes.maxDailyCommands ?? 0 }),
        text: t('More than {count} a day may exceed the free quota and cost money.', { count: FREE_DAILY_COMMANDS }),
        action: t('Save'),
      }))) return;
    const nextPlaces = fromRows(rows);
    const home = places.list[places.solar];
    const nextHome = nextPlaces.list[nextPlaces.solar];
    if (placesChanged && home && nextHome && (home.lat !== nextHome.lat || home.lng !== nextHome.lng)
      && !(await askConfirm({
        title: t('Move the solar home to {place}?', { place: placeName(nextHome.name) }),
        text: t('Auto adjusts charging only there. Choose the home with the solar panels and the Wall Connector.'),
        action: t('Save'),
      }))) return;
    busy = true;
    let error = placesChanged ? await savePlaces(nextPlaces) : null;
    if (!error) {
      rows = toRows(places);
      if (Object.keys(changes).length) error = await saveSettings(fetchedFt && changes.ftRate === fetchedFt.rate ? { ...changes, ftFrom: fetchedFt.from } : changes);
    }
    if (!error && connectionChanges) error = await editor.save();
    busy = false;
    message = error ? { text: `${t('Could not save')}: ${error}`, bad: true } : { text: t('Saved and in effect'), bad: false };
  };
</script>

{#snippet connections(id: Tab)}
  {#if editor.view}
    {#each SECTIONS.filter((section) => sectionTab(section.id) === id) as section (section.id)}<ConnectionFields {editor} {section} />{/each}
  {:else}
    <p class={editor.error ? 'error' : 'muted'} role="status">{editor.error || t('Checking…')}</p>
  {/if}
{/snippet}

{#snippet panel(id: Tab)}
  <div class={['groups', { columns: id === 'charging' || id === 'general' || id === 'connections' }]} role="tabpanel" id="panel-{id}" aria-labelledby="tab-{id}" data-tab={id} hidden={tab !== id}>
    {#if id === 'places'}
      <fieldset>
        <legend><span class="badge"><Icon name="place" size={18} /></span><span>{t('Places')}<small>{t('The distance of the car is measured from the chosen one')}</small></span></legend>
        <PlacesEditor bind:rows {car} changed={placesChanged} />
      </fieldset>
      {@render connections(id)}
    {/if}
    {#if id === 'connections'}{@render connections(id)}{/if}
    {#each GROUPS.filter((group) => group.tab === id) as group (group.title)}
      <fieldset>
        <legend><span class="badge"><Icon name={group.icon} size={18} /></span><span>{t(group.title)}<small>{t(group.hint)}</small></span></legend>
        <div class="fields">
          {#if group.icon === 'bill'}
            <div class={['tariffs', { changed: 'tariffMode' in changes }]} role="group" aria-label={t('Tariff')}>
              {#each TARIFFS as [id, label] (id)}<button type="button" aria-pressed={form.tariffMode === id} onclick={() => (form.tariffMode = id)}>{t(label)}</button>{/each}
            </div>
          {/if}
          {#each group.fields.filter(({ tariff }) => !tariff || tariff === form.tariffMode) as { key, label, unit, min, max, wide, step, arrow } (key)}
            <label class={{ wide, changed: key in changes }}>
              <span class="name">{#if arrow}<i class={arrow} aria-hidden="true">{arrow === 'up' ? '↑' : '↓'}</i>{/if}{t(label)}</span>
              <span class="entry num"><input type="number" required {min} {max} step={step ?? 1} bind:value={form[key]} />{#if unit}<span class="unit">{t(unit)}</span>{/if}</span>
            </label>
          {/each}
          {#if group.icon === 'bill'}
            <div class="ft">
              <p class={ft.bad ? 'error' : 'muted'} role="status">{ft.text || t('Ft changes every four months')}</p>
              <button type="button" disabled={ft.loading} onclick={updateFt}>{ft.loading ? t('Checking…') : t('Get Ft from PEA')}</button>
            </div>
          {/if}
          {#if group.icon === 'bill' && form.tariffMode === 'tou'}
            <HolidayEditor bind:value={form.offPeakDays} changed={'offPeakDays' in changes} />
          {/if}
        </div>
      </fieldset>
      <!-- Telegram below the notifications, which also gives two columns of about the same height. -->
      {#if group.title === 'Notifications'}{@render connections(id)}{/if}
    {/each}
    {#if id === 'general'}<PasswordFields />{/if}
  </div>
{/snippet}

<form bind:this={formElement} onsubmit={submit} oninvalidcapture={onInvalid}>
  <div class="tabs" role="tablist" tabindex="-1" aria-label={t('Settings')} onkeydown={onTabKey}>
    {#each TABS as [id, label, icon] (id)}
      <button type="button" role="tab" id="tab-{id}" aria-selected={tab === id} aria-controls="panel-{id}" tabindex={tab === id ? 0 : -1} onclick={() => openTab(id)}>
        <Icon name={icon} size={17} /><span>{t(label)}</span>{#if changedTabs.has(id)}<i title={t('Unsaved changes')}></i>{/if}
      </button>
    {/each}
  </div>
  <!-- All tabs stay in the page, so that one Save covers and checks them all. -->
  {#each TABS as [id] (id)}
    {@render panel(id)}
  {/each}
  <div class="actions">
    <p class={message?.bad ? 'error' : 'muted'} role="status">{changeCount ? t('Unsaved changes: {count}', { count: changeCount }) : ''} {message && (message.bad || !changeCount) ? message.text : ''}</p>
    <button type="button" class="quiet" disabled={busy || !changeCount} onclick={() => { form = toForm(settings); rows = toRows(places); editor.reset(); message = null; }}>{t('Cancel')}</button>
    <button class="primary" disabled={busy || !changeCount}>{t('Save')}</button>
  </div>
</form>

<style>
  form { flex: 1; display: flex; flex-direction: column; gap: .9rem; }
  .groups:not([hidden]) { display: grid; gap: .9rem; }
  .tabs { position: sticky; top: 0; z-index: 1; display: flex; gap: .25rem; margin: 0 -1.25rem; padding: 0 1.25rem; background: var(--panel); border-bottom: 1px solid var(--line); }
  .tabs button { position: relative; display: flex; align-items: center; gap: .45rem; margin-bottom: -1px; padding: .6rem .9rem; border: 0; border-bottom: 2px solid transparent; background: none; color: var(--muted); font-size: .95rem; white-space: nowrap; }
  .tabs button:hover { color: var(--text); }
  .tabs button:focus-visible { outline-offset: -3px; border-radius: 8px; }
  .tabs [aria-selected='true'] { border-bottom-color: var(--g-orange); color: var(--text); font-weight: 600; }
  .tabs i { width: 7px; height: 7px; border-radius: 50%; background: var(--g-orange); }
  @media (max-width: 480px) {
    .tabs { gap: 0; }
    .tabs button { flex: 1; flex-direction: column; gap: .1rem; padding: .45rem .2rem; font-size: .8rem; }
    .tabs i { position: absolute; top: .4rem; left: calc(50% + .9rem); }
  }
  fieldset { display: grid; gap: .9rem; margin: 0; padding: 1rem; min-width: 0; background: #262626; border: 1px solid var(--line); border-radius: 16px; }
  /* Floated so that the browser lays the legend out inside the card instead of on its border. */
  legend { float: left; display: flex; align-items: center; gap: .7rem; width: 100%; padding: 0; font-weight: 650; line-height: 1.3; }
  legend small { display: block; font-size: .82rem; font-weight: 400; color: var(--muted); }
  .badge { flex: none; display: grid; place-items: center; width: 2.3rem; height: 2.3rem; border-radius: 10px; color: var(--g-orange); background: rgb(255 159 28 / .14); }
  .fields { display: grid; grid-template-columns: 1fr 1fr; gap: .7rem; }
  label { display: grid; align-content: space-between; gap: .35rem; min-width: 0; }
  .tariffs { grid-column: 1 / -1; display: flex; padding: 3px; background: var(--bg); border: 1px solid var(--line); border-radius: 999px; }
  .tariffs.changed { border-color: var(--g-orange); }
  .tariffs button { flex: 1; padding: .35rem .6rem; border: 0; border-radius: 999px; background: none; color: var(--muted); font-size: .9rem; }
  .tariffs button[aria-pressed='true'] { background: var(--raised); color: var(--text); font-weight: 600; }
  .ft { grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; gap: .8rem; font-size: .85rem; line-height: 1.35; }
  .ft button { flex: none; padding: .35rem .8rem; border: 1px solid var(--line); border-radius: 999px; background: var(--raised); font-size: .85rem; }
  .ft button:hover:enabled { border-color: #5c5c5c; }
  .wide { grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
  .name { display: flex; align-items: center; gap: .5rem; font-size: .88rem; line-height: 1.35; color: #cfcfcf; }
  .name i { flex: none; display: grid; place-items: center; width: 1.4rem; height: 1.4rem; border-radius: 50%; font-style: normal; font-weight: 700; font-size: .85rem; }
  /* The same colours as in the logs: green raises, orange lowers. */
  .up { color: #7ed184; background: rgb(67 160 71 / .28); }
  .down { color: #ffb45e; background: rgb(255 140 20 / .26); }
  .entry { display: flex; align-items: center; background: var(--bg); border: 1px solid var(--line); border-radius: 10px; padding: 0 .75rem; transition: border-color .15s; }
  .entry:hover { border-color: #5c5c5c; }
  .entry:focus-within { border-color: var(--grid); }
  .changed .entry { border-color: var(--g-orange); }
  .wide .entry { flex: none; width: 8.6rem; }
  input { flex: 1; min-width: 0; width: 100%; padding: .5rem 0; background: none; border: 0; outline: 0; font-size: 1.1rem; font-weight: 600; appearance: textfield; }
  input::-webkit-inner-spin-button, input::-webkit-outer-spin-button { appearance: none; margin: 0; }
  .unit { flex: none; padding-left: .4rem; font-size: .85rem; color: var(--muted); }
  .actions { position: sticky; bottom: 0; margin-top: auto; display: flex; align-items: center; gap: .6rem; margin-inline: -1.25rem; padding: .8rem 1.25rem; background: var(--panel); border-top: 1px solid var(--line); }
  .actions p { flex: 1; font-size: .88rem; }
  /* Two columns, filled top to bottom. */
  @media (min-width: 860px) {
    .columns:not([hidden]) { display: block; columns: 2; column-gap: .9rem; }
    .columns :global(fieldset) { break-inside: avoid; margin-bottom: .9rem; }
  }
</style>
