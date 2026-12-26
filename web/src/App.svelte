<script lang="ts">
  import { locale, setLanguage, t, type Language } from './i18n.svelte';
  import { onMount } from 'svelte';
  import { bridge, checkSession, logout } from './bridge.svelte';
  import AutoStatus from './AutoStatus.svelte';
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
  import SettingsDrawer from './SettingsDrawer.svelte';

  const LANGUAGES: [Language, string][] = [['en', 'EN'], ['th', 'ไทย']];
  let settingsOpen = $state(false);
  let logsOpen = $state(true);
  let browserTime = $state(Date.now());
  const now = $derived(browserTime + bridge.clockOffset);
  const status = $derived(bridge.status);
  // Compared as text, so that the clock ticking does not restart the number animations.
  const energyText = $derived(status && JSON.stringify(readEnergy(status, now)));
  const target = $derived(energyText ? (JSON.parse(energyText) as Energy) : null);
  const shown = smooth(() => target ?? ({} as Energy));
  const energy = $derived(target && (Object.keys(shown.current).length ? shown.current : target));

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
    <main class={{ split: logsOpen }}>
      <div class="dashboard">
        <div class="columns">
          <div class="column first"><EnergyFlow {energy} {target} carSoc={status.car?.soc ?? null} /><div class="rest"><HistoryChart {energy} /><CarPanel car={status.car} /></div></div>
          <div class="column second"><ChargePanel {status} {now} /><div class="rest"><BatteryPanel battery={status.battery} {now} />{#if status.maxSky}<MaxSkyPanel device={status.maxSky} {now} />{/if}</div></div>
          <div class="column third"><Gauges {energy} /><div class="rest"><InverterPanel inverter={status.inverter} {now} /><MapPanel car={status.car} {now} /></div></div>
        </div>
      </div>
      <Logs bind:open={logsOpen} />
    </main>
  </div>
  {#if settingsOpen}<SettingsDrawer settings={status.settings} onclose={() => (settingsOpen = false)} />{/if}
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
  .dashboard { container-type: inline-size; display: grid; }
  .columns { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap); }
  /* One column: energy, charging control, car, battery, gauges, inverter, chart. */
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
    .columns { grid-template-columns: repeat(3, minmax(0, 1fr)); grid-template-rows: auto 1fr; }
    .third { grid-column: auto; }
    /* The top cards share a row, so they are equally high; the cards below stack freely. */
    .column { display: grid; grid-row: span 2; grid-template-rows: subgrid; }
    .column > :global(:first-child) { align-content: space-between; }
    .second .rest > :global(:last-child), .third .rest > :global(:last-child) { flex: 1 0 auto; }
  }
  @media (min-width: 1180px) {
    .split { grid-template-columns: minmax(0, 1fr) clamp(22rem, 24.5vw, 38rem); }
  }
  @media (max-width: 860px) {
    .page { padding: 0 .75rem 1rem; }
    .actions { order: 1; margin-left: auto; }
    header > :global(ul) { order: 2; flex-basis: 100%; }
    header p { order: 3; margin: 0; }
  }
</style>
