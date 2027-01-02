<script lang="ts">
  import { t } from './i18n.svelte';
  import { askConfirm } from './confirm.svelte';
  import { saveSettings, type Settings, type Status } from './bridge.svelte';
  import { power } from './energy';
  import Gauge from './Gauge.svelte';
  import { bangkokHour, fixed, isBangkokWeekend } from './format';

  let { status, now }: { status: Status; now: number } = $props();

  const MAX_GAUGE = 32;
  let busy = $state(false);
  let message = $state<{ text: string; bad: boolean } | null>(null);
  // svelte-ignore state_referenced_locally
  let bypassAmps = $state(status.settings.bypassAmps ?? 32);

  const settings = $derived(status.settings);
  const bypass = $derived(settings.chargeMode === 'bypass');
  const charger = $derived(status.charger);
  const amps = $derived(charger?.charging ? (charger.amps ?? 0) : 0);
  const kw = $derived((amps * (charger?.volts ?? 230)) / 1000);
  const LOWEST_AMPS = 5;
  const dayMinimum = $derived(isBangkokWeekend(now) ? settings.minAmpsWeekend : settings.minAmpsWeekday);
  const minAmps = $derived(settings.minimizeGrid ? LOWEST_AMPS : dayMinimum);
  const maxAmps = $derived(charger?.isMobileCharger ? settings.maxAmpsMobile : settings.maxAmps);
  const inWindow = $derived(bangkokHour(now) >= settings.chargeHourStart && bangkokHour(now) < settings.chargeHourEnd);

  const commands = $derived(status.commands);
  const commandsLeft = $derived(Math.max(0, commands.limit - commands.used));
  const commandLevel = $derived(commandsLeft === 0 ? 'full' : commandsLeft <= commands.reserved ? 'near' : '');

  // Flash the card when a command is sent to the car.
  let flash = $state(false);
  let lastUsed: number | null = null;
  $effect(() => {
    const { used } = commands;
    const sent = lastUsed !== null && used === lastUsed + 1;
    lastUsed = used;
    if (!sent) return;
    flash = true;
    setTimeout(() => (flash = false), 1800);
  });

  const autoState = $derived(
    !status.commandsEnabled ? t('Charging commands are off on this machine (TESLA_COMMANDS)')
      : !status.car ? t('Paused: no data from TeslaMate')
      : !charger ? t('Paused: no data from Wall Connector')
        : !inWindow ? `${t('Outside adjustment hours')} (${settings.chargeHourStart}:00–${settings.chargeHourEnd}:00)`
          : !charger.charging ? t('Waiting for the car to charge')
            : t('Adjusts within the green range, {min}–{max}A, until {hour}:00', { min: minAmps, max: maxAmps, hour: settings.chargeHourEnd }),
  );

  const apply = async (patch: Partial<Settings>, done: string) => {
    busy = true;
    const error = await saveSettings(patch);
    busy = false;
    message = error ? { text: error, bad: true } : { text: done, bad: false };
  };
  // Every command counts toward the daily quota, so wait until the slider rests.
  const SLIDER_REST_MS = 800;
  // The car needs a moment to follow, and TeslaMate a moment to notice.
  const FOLLOW_MS = 30000;
  let sentAt = $state(0);
  let resting = $state(false);
  let restTimer: ReturnType<typeof setTimeout> | undefined;
  const target = $derived(charger?.isMobileCharger ? Math.min(bypassAmps, settings.maxAmpsMobile) : bypassAmps);

  const sendBypass = () => {
    clearTimeout(restTimer);
    resting = false;
    sentAt = now;
    void apply({ chargeMode: 'bypass', bypassAmps }, '');
  };
  const slide = () => {
    clearTimeout(restTimer);
    resting = true;
    restTimer = setTimeout(sendBypass, SLIDER_REST_MS);
  };
  const choose = async (mode: Settings['chargeMode']) => {
    if (mode === settings.chargeMode) return;
    const confirmed = await askConfirm(mode === 'bypass'
      ? {
          title: t('Switch to Bypass?'),
          text: [
            t('Sets the car to {amps}A and stops automatic adjustment.', { amps: target }),
            target > settings.maxAmps ? t('This is above your Auto maximum ({amps}A) and may use a lot of grid power.', { amps: settings.maxAmps }) : '',
          ].filter(Boolean).join(' '),
          action: t('Switch to Bypass'),
        }
      : {
          title: t('Switch to Auto?'),
          text: t('Adjusts the current to the solar power, between {min} and {max}A.', { min: minAmps, max: maxAmps }),
          action: t('Switch to Auto'),
        });
    if (!confirmed || mode === settings.chargeMode) return;
    clearTimeout(restTimer);
    resting = false;
    if (mode === 'bypass') sendBypass();
    else void apply({ chargeMode: 'solar' }, '');
  };

  const reached = $derived(Math.abs(amps - target) <= 1);
  const missed = $derived(settings.bypassAmps !== null && status.commandsEnabled && !!charger?.charging && !reached && !resting && !busy && now - sentAt >= FOLLOW_MS);
  const bypassState = $derived(
    !status.commandsEnabled ? t('Charging commands are off on this machine (TESLA_COMMANDS)')
      : settings.bypassAmps === null && !resting && !busy ? t('Move the slider to set the current')
      : !charger ? t('Paused: no data from Wall Connector')
        : !charger.charging ? t('Sends {amps}A when the car is charging', { amps: target })
          : reached ? t('Charging at {amps}A, no automatic adjustment', { amps: target })
            : commandsLeft === 0 ? t('Daily quota used up')
              : missed ? t('The car is at {now}A, not {amps}A', { now: fixed(amps, 0), amps: target })
                : t('Setting {amps}A…', { amps: target }),
  );
</script>

<section class={['panel', { flash }]} aria-labelledby="charge-title">
  <div class="top">
    <h2 id="charge-title">{t('Charging current')}</h2>
    <div class="quota num">
      <p><span class="muted">{t('Fleet API today')}</span> <strong>{commands.used}</strong><small> / {commands.limit}</small></p>
      <div class="track" aria-hidden="true"><i class={commandLevel} style:width={`${Math.min(100, (commands.used / commands.limit) * 100)}%`}></i></div>
      {#if commandLevel}<p class="muted">{commandsLeft === 0 ? t('Daily quota used up') : t('{count} commands left', { count: commandsLeft })}</p>{/if}
    </div>
  </div>
  <div class="gauge">
    <Gauge label={t('Charging current')} value={charger ? amps : null} max={MAX_GAUGE} text={charger ? fixed(amps, 0) : '–'} unit="A"
      segments={[{ to: minAmps, color: 'var(--g-blue)' }, { to: maxAmps, color: 'var(--g-green)' }, { to: MAX_GAUGE, color: 'var(--g-orange)' }]} />
    <p class="muted num">{#if charger?.charging}{power(kw).join(' ')}{:else if charger}{t('Not charging')}{:else}{t('No data')}{/if}{#if charger?.volts}{' · '}{fixed(charger.volts)} V{/if}{#if charger?.hz}{' · '}{fixed(charger.hz, 2)} Hz{/if}</p>
  </div>

  <div class="modes" role="group" aria-label={t('Tesla charging control')}>
    <button aria-pressed={!bypass} disabled={busy} onclick={() => void choose('solar')}>Auto</button>
    <button aria-pressed={bypass} disabled={busy} onclick={() => void choose('bypass')}>Bypass</button>
  </div>

  {#if bypass}
    <div class="send">
      <input type="range" min="5" max={MAX_GAUGE} aria-label={t('Amps to send')} bind:value={bypassAmps} onchange={slide} />
      <output class="num">{bypassAmps}<small>A</small></output>
    </div>
    <p class={['state', message?.bad ? 'error' : 'muted']} role="status">{message?.bad ? message.text : bypassState}</p>
    {#if missed && commandsLeft > 0}<button class="again" onclick={sendBypass}>{t('Send again')}</button>{/if}
  {:else}
    <p class={['state', message?.bad ? 'error' : 'muted']} role="status">{message?.bad ? message.text : autoState}</p>
    {#if dayMinimum > LOWEST_AMPS}
      <button class="switch" role="switch" aria-checked={settings.minimizeGrid} disabled={busy} onclick={() => apply({ minimizeGrid: !settings.minimizeGrid }, '')}>
        <span><strong>{t('Allow down to {amps}A', { amps: LOWEST_AMPS })}</strong><small>{settings.minimizeGrid ? t('Least grid import, slower charging in low sun') : t('Now stops at {amps}A, even in low sun', { amps: dayMinimum })}</small></span>
        <i aria-hidden="true"></i>
      </button>
    {/if}
  {/if}
</section>

<style>
  section { padding: 1rem 1.1rem; display: grid; gap: .8rem; }
  /* The entrance animation stays listed; otherwise it would play again after the flash. */
  .flash { animation: rise .5s ease-out backwards, flash 1.8s ease-out; }
  @keyframes -global-flash { 0%, 40% { border-color: var(--g-green); box-shadow: 0 0 1.6rem rgb(67 160 71 / .45); } }
  .gauge { width: min(100%, 17rem); margin: auto; text-align: center; }
  .modes { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 4px; background: var(--bg); border: 1px solid var(--line); border-radius: 999px; }
  .modes button { border: 0; background: transparent; border-radius: 999px; padding: .65rem; font-weight: 650; color: var(--muted); }
  .modes button[aria-pressed='true'] { background: var(--text); color: var(--bg); }
  .send { display: flex; align-items: center; gap: 1rem; }
  .send input { flex: 1; min-width: 0; accent-color: var(--g-orange); }
  .send output { flex: none; min-width: 3.6rem; text-align: right; font-size: 1.5rem; font-weight: 700; line-height: 1.1; }
  .send small { font-size: .6em; font-weight: 500; color: var(--muted); margin-left: .15em; }
  .again { justify-self: center; }
  .switch { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: .5rem .8rem; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); text-align: left; }
  .switch strong { display: block; font-weight: 600; font-size: .95rem; }
  .switch small { color: var(--muted); font-size: .84rem; }
  .switch i { flex: none; width: 2.6rem; height: 1.5rem; border-radius: 999px; background: var(--raised); border: 1px solid var(--muted); position: relative; transition: background .18s; }
  .switch i::after { content: ''; position: absolute; top: 50%; left: .2rem; width: 1rem; height: 1rem; border-radius: 50%; background: var(--text); transform: translateY(-50%); transition: left .18s; }
  .switch[aria-checked='true'] i { background: var(--g-green); border-color: var(--g-green); }
  .switch[aria-checked='true'] i::after { left: 1.3rem; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; }
  .quota { display: grid; gap: .3rem; font-size: .88rem; text-align: right; }
  .quota p { margin: 0; }
  .quota strong { font-size: 1.1rem; line-height: 1.1; }
  .quota small { color: var(--muted); }
  .track { height: 5px; border-radius: 3px; background: var(--raised); overflow: hidden; }
  .track i { display: block; height: 100%; background: var(--g-green); }
  .track i.near { background: var(--g-orange); }
  .track i.full { background: var(--g-red); }
  .state { text-align: center; min-height: 1.5em; font-size: .92rem; }
</style>
