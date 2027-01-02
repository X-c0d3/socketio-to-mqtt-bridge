<script lang="ts">
  import type { CarCommand } from '../../src/types/CarCommand';
  import { bridge, type Status } from './bridge.svelte';
  import { carCommand, pressCarCommand } from './commandState.svelte';
  import { t, type Phrase } from './i18n.svelte';

  let { car, charger, stale }: { car: NonNullable<Status['car']>; charger: Status['charger']; stale: boolean } = $props();

  const LABELS: Partial<Record<CarCommand, Phrase>> = { wake_up: 'WAKE UP', charge_start: 'START', charge_stop: 'STOP' };
  // The same conditions as on the Home Assistant card; a car that is full cannot start.
  const command = $derived.by((): CarCommand | null => {
    if (/^charging/i.test(car.status)) return 'charge_stop';
    if (!car.online) return 'wake_up';
    return (car.pluggedIn || charger?.connected) && car.soc < (car.chargeLimit || 100) ? 'charge_start' : null;
  });
  const enabled = $derived(!!bridge.status?.commandsEnabled);
  const press = (pressed: CarCommand) => void pressCarCommand(pressed, () => command === pressed);
</script>

{#if command}
  <button
    class={command}
    disabled={!enabled || stale || !!carCommand.sending || carCommand.sent[command]}
    title={enabled ? undefined : t('Charging commands are off on this machine (TESLA_COMMANDS)')}
    onclick={() => press(command)}
  >{carCommand.sending === command ? t('Sending…') : t(LABELS[command]!)}</button>
{/if}

<style>
  button { padding: .45rem .7rem; border: 0; border-radius: 8px; font: inherit; font-size: 1.35em; font-weight: 700; line-height: 1.2; color: #fff; background: #f03020; box-shadow: 2px 2px 3px rgb(0 0 0 / .5); }
  button:hover:enabled { filter: brightness(1.1); }
  .charge_stop { background: #f57c00; }
</style>
