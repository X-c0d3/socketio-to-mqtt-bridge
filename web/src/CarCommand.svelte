<script lang="ts">
  import type { CarCommand } from '../../src/types/CarCommand';
  import { bridge, sendCarCommand, type Status } from './bridge.svelte';
  import { askConfirm } from './confirm.svelte';
  import { t, type Phrase } from './i18n.svelte';

  let { car, charger, stale, message = $bindable(null) }: {
    car: NonNullable<Status['car']>; charger: Status['charger']; stale: boolean; message?: { text: string; bad: boolean } | null;
  } = $props();

  const LABELS: Record<CarCommand, { button: Phrase; label: Phrase; question: Phrase }> = {
    wake_up: { button: 'WAKE UP', label: 'Wake up', question: 'Wake up the car?' },
    charge_start: { button: 'START', label: 'Start charging', question: 'Start charging?' },
    charge_stop: { button: 'STOP', label: 'Stop charging', question: 'Stop charging?' },
  };
  // TeslaMate needs a while to notice the change; until then a second press would only cost another command.
  const FOLLOW_MS = 30000;
  const MESSAGE_MS = 8000;

  // The same conditions as on the Home Assistant card; a car that is full cannot start.
  const command = $derived.by((): CarCommand | null => {
    if (/^charging/i.test(car.status)) return 'charge_stop';
    if (!car.online) return 'wake_up';
    return (car.pluggedIn || charger?.connected) && car.soc < (car.chargeLimit || 100) ? 'charge_start' : null;
  });
  let sending = $state(false);
  let sent = $state<CarCommand | null>(null);
  let messageTimer: ReturnType<typeof setTimeout> | undefined;
  let sentTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => {
    clearTimeout(messageTimer);
    clearTimeout(sentTimer);
    message = null;
  });

  const commands = $derived(bridge.status?.commands);
  const enabled = $derived(!!bridge.status?.commandsEnabled);

  const press = async (pressed: CarCommand) => {
    const confirmed = await askConfirm({
      title: t(LABELS[pressed].question),
      text: t('Sends a command to the real car. It counts toward the daily limit ({used} of {limit} used).', { used: commands?.used ?? 0, limit: commands?.limit ?? 0 }),
      action: t(LABELS[pressed].label),
    });
    // The car may have changed while the question was open.
    if (!confirmed || command !== pressed) return;
    sending = true;
    const error = await sendCarCommand(pressed);
    sending = false;
    message = error ? { text: error, bad: true } : { text: t('Sent. Waiting for the car…'), bad: false };
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => (message = null), MESSAGE_MS);
    if (error) return;
    sent = pressed;
    clearTimeout(sentTimer);
    sentTimer = setTimeout(() => (sent = null), FOLLOW_MS);
  };
</script>

{#if command}
  <button
    class={command}
    disabled={!enabled || stale || sending || sent === command}
    title={enabled ? undefined : t('Charging commands are off on this machine (TESLA_COMMANDS)')}
    onclick={() => press(command)}
  >{sending ? t('Sending…') : t(LABELS[command].button)}</button>
{/if}

<style>
  button { padding: .45rem .7rem; border: 0; border-radius: 8px; font: inherit; font-size: 1.35em; font-weight: 700; line-height: 1.2; color: #fff; background: #f03020; box-shadow: 2px 2px 3px rgb(0 0 0 / .5); }
  button:hover:enabled { filter: brightness(1.1); }
  .charge_stop { background: #f57c00; }
</style>
