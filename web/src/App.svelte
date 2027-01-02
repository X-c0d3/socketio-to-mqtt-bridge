<script lang="ts">
  import { locale, setLanguage, t, type Language } from './i18n.svelte';
  import { onMount } from 'svelte';
  import { bridge, checkSession, logout } from './bridge.svelte';
  import AutoStatus from './AutoStatus.svelte';
  import BillPanel from './BillPanel.svelte';
  import BatteryPanel from './BatteryPanel.svelte';
  import CarPanel from './CarPanel.svelte';
  import ChargePanel from './ChargePanel.svelte';
  import { confirmation } from './confirm.svelte';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import EnergyFlow from './EnergyFlow.svelte';
  import { readEnergy, type Energy } from './energy';
  import { smooth } from './smooth.svelte';
  import { uptime } from './format';
  import Gauges from './Gauges.svelte';
  import HistoryChart from './HistoryChart.svelte';
  import Icon from './Icon.svelte';
  import InverterPanel from './InverterPanel.svelte';
  import MapPanel from './MapPanel.svelte';
  import MaxSkyPanel from './MaxSkyPanel.svelte';
  import LinkStatus from './LinkStatus.svelte';
  import Login from './Login.svelte';
  import Logs from './Logs.svelte';
  import SetupWizard from './SetupWizard.svelte';
  import SettingsDrawer from './SettingsDrawer.svelte';

  const LANGUAGES: [Language, string][] = [['en', 'EN'], ['th', 'ไทย']];
  let settingsOpen = $state(false);
  let wizardOpen = $state(false); // stays open for the optional steps
  $effect(() => {
    if (status?.setup.missing.length) wizardOpen = true;
  });
  let logsOpen = $state(false); // the bill and the open logs share one place
  let browserTime = $state(Date.now());
  const now = $derived(browserTime + bridge.clockOffset);
  const status = $derived(bridge.status);
  // Compared as text, so that the clock ticking does not restart the number animations.
  const energyText = $derived(status && JSON.stringify(readEnergy(status, now)));
  const target = $derived(energyText ? (JSON.parse(energyText) as Energy) : null);
  const shown = smooth(() => target ?? ({} as Energy));
  const energy = $derived(target && (Object.keys(shown.current).length ? shown.current : target));

  // Height of the first two rows of the dashboard, so that the bill ends level with the cards beside it.
  let columns = $state<HTMLElement>();
  let rowsHeight = $state<number | null>(null);
  $effect(() => {
    if (!columns) return;
    const top = columns;
    const cards = ['.second .rest > :first-child', '.third .rest > :first-child'].map((card) => top.querySelector<HTMLElement>(card)!);
    const measure = () => {
      const [battery, inverter] = cards.map((card) => card.offsetTop + card.offsetHeight);
      // Only with three columns do these cards share a row.
      rowsHeight = Math.abs(battery - inverter) <= 1 ? battery - top.offsetTop : null;
    };
    const observer = new ResizeObserver(measure);
    for (const element of [top, ...top.querySelectorAll('.column > :first-child'), ...cards]) observer.observe(element);
    return () => observer.disconnect();
  });

  onMount(() => {
    void checkSession();
    const timer = setInterval(() => (browserTime = Date.now()), 1000);
    return () => clearInterval(timer);
  });
</script>

{#if bridge.session === 'checking'}
  <p class="wait muted" role="status">{t('Connecting to the bridge…')}</p>
{:else if bridge.session === 'out'}
  <Login />
{:else if status && (wizardOpen || status.setup.missing.length)}
  <SetupWizard {status} onclose={() => (wizardOpen = false)} />
{:else if status && energy && target}
  <div class="sun" aria-hidden="true" style:opacity={Math.min(1, (target.pvKw ?? 0) / 5)}></div>
  <div class="page">
    <header>
      <h1><img src="/icon.svg" alt="" width="30" height="30" />SolarFlow</h1>
      <LinkStatus {status} {now} />
      <AutoStatus {status} {now} />
      <p class="muted num">{t('Up')} {uptime(status.uptimeS)}</p>
      <div class="actions">
        <div class="language" role="group" aria-label={t('Language')}>
          {#each LANGUAGES as [id, name]}<button lang={id} aria-pressed={locale.language === id} onclick={() => setLanguage(id)}>{name}</button>{/each}
        </div>
        <button class="quiet" onclick={() => (settingsOpen = true)}><Icon name="settings" /> {t('Settings')}</button>
        {#if status.loginRequired}<button class="quiet" onclick={logout}>{t('Log out')}</button>{/if}
      </div>
    </header>
    {#if !bridge.connected}
      <p class="banner" role="status">{t('Connection to the bridge lost. Reconnecting… Values may be out of date.')}</p>
    {/if}
    {#if status.settingsError}
      <p class="banner" role="alert">{t('settings.json is invalid')}: {status.settingsError}</p>
    {/if}
    {#if !status.places.list.length}
      <p class="banner" role="status">{t('Add your home in the settings: until then Auto does not adjust charging, and no distance is measured.')} <button class="quiet" onclick={() => (settingsOpen = true)}>{t('Settings')}</button></p>
    {/if}
    <main>
      <div class="dashboard">
        <div class="columns" bind:this={columns}>
          <div class="column first"><EnergyFlow {energy} {target} carSoc={status.car?.soc ?? null} {status} {now} /><div class="rest"><MapPanel car={status.car} charger={status.charger} {now} whileParked={status.places.whileParked} /><CarPanel car={status.car} /></div></div>
          <div class="column second"><ChargePanel {status} {now} /><div class="rest"><BatteryPanel battery={status.battery} {now} /><MaxSkyPanel device={status.maxSky} {now} /></div></div>
          <div class="column third"><Gauges {energy} /><div class="rest"><InverterPanel inverter={status.inverter} {now} /><HistoryChart {energy} /></div></div>
        </div>
      </div>
      <div class={['side', { aligned: rowsHeight !== null }]} style:--rows={`${rowsHeight ?? 0}px`}>
        {#if !logsOpen}<BillPanel settings={status.settings} pastRates={status.pastRates} {now} {energy} />{/if}
        <Logs bind:open={logsOpen} />
      </div>
    </main>
  </div>
  {#if settingsOpen}<SettingsDrawer settings={status.settings} places={status.places} car={status.car} onclose={() => (settingsOpen = false)} />{/if}
{/if}
{#if confirmation.question}<ConfirmDialog question={confirmation.question} />{/if}

<style>
  .wait { display: grid; place-items: center; min-height: 100dvh; }
  /* A warm glow that follows the solar output. */
  .sun { position: fixed; inset: 0; pointer-events: none; background: radial-gradient(60rem 34rem at 12% -8%, rgb(201 133 0 / .22), transparent 70%); transition: opacity 2s; }
  .page { position: relative; max-width: 2100px; margin: auto; padding: 0 1rem .75rem; }
  /* Above the cards, so that a device's details can cover them. */
  header { position: relative; z-index: 5; display: flex; flex-wrap: wrap; align-items: center; gap: .6rem 1.1rem; padding: .7rem 0; }
  h1 { display: flex; align-items: center; gap: .5rem; font-size: 1.25rem; letter-spacing: -.01em; }
  header p { font-size: .88rem; margin-left: auto; }
  .actions { display: flex; gap: .5rem; }
  .language { display: flex; padding: 3px; border: 1px solid var(--line); border-radius: 999px; background: var(--bg); }
  .language button { border: 0; border-radius: 999px; padding: .2rem .7rem; background: none; color: var(--muted); font-size: .88rem; }
  .language button[aria-pressed='true'] { background: var(--raised); color: var(--text); }
  .banner { border: 1px solid var(--bad); color: var(--bad); border-radius: 12px; padding: .6rem 1rem; margin-bottom: 1rem; }
  main { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap); }
  .side { display: flex; flex-direction: column; gap: var(--gap); min-width: 0; }
  .dashboard { container-type: inline-size; display: grid; }
  .columns { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap); }
  /* One column: energy, charging control, car, battery, gauges, inverter, chart, map. */
  .column, .rest { display: contents; }
  .first .rest > :global(:first-child) { order: 3; }
  .first .rest > :global(:last-child), .second .rest > :global(*) { order: 1; }
  .third > :global(*), .third .rest > :global(*) { order: 2; }
  @container (min-width: 640px) {
    .column, .rest { display: flex; flex-direction: column; gap: var(--gap); min-width: 0; }
    .column > :global(:nth-child(n)), .column .rest > :global(:nth-child(n)) { order: 0; }
    .rest { flex: 1; }
    .columns { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .third { grid-column: 1 / -1; }
  }
  @container (min-width: 1020px) {
    .columns { grid-template-columns: repeat(3, minmax(0, 1fr)); grid-template-rows: auto auto 1fr; }
    .third { grid-column: auto; }
    /* Three shared rows, so that the cards beside each other are equally high. */
    .column { display: grid; grid-row: span 3; grid-template-rows: subgrid; }
    .rest { display: contents; }
    .column > :global(:first-child) { align-content: space-between; }
  }
  @media (min-width: 1180px) {
    main { grid-template-columns: minmax(0, 1fr) clamp(22rem, 24.5vw, 38rem); }
    /* Beside the dashboard: stay in view while the dashboard scrolls. */
    .side { position: sticky; top: .75rem; height: calc(100dvh - 5.2rem); }
    /* The two rows, and the closed logs below them. On a low screen it scrolls until its end is in view. */
    .side.aligned { --side: calc(var(--rows) + var(--gap) + 3.9rem + 2px); height: var(--side); top: min(.75rem, calc(100dvh - var(--side) - .75rem)); }
  }
  @media (max-width: 860px) {
    .page { padding: 0 .75rem 1rem; }
    .actions { order: 1; margin-left: auto; }
    header > :global(ul) { order: 2; flex-basis: 100%; }
    header p { order: 3; margin: 0; }
  }
</style>
