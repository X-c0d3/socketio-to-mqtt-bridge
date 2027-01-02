<script lang="ts">
  import { bridge, type Status } from './bridge.svelte';
  import { carCommand, pressCarCommand, showMessage } from './commandState.svelte';
  import { t, type Phrase } from './i18n.svelte';

  let { car, stale }: { car: NonNullable<Status['car']>; stale: boolean } = $props();

  type Trunk = { command: 'trunk_front' | 'trunk_rear'; name: Phrase; open: boolean | null };
  const trunks = $derived<Trunk[]>([
    { command: 'trunk_front', name: 'Frunk', open: car.openings.frunk },
    { command: 'trunk_rear', name: 'Trunk', open: car.openings.trunk },
  ]);
  const enabled = $derived(!!bridge.status?.commandsEnabled);
  const parked = $derived(!((car.speedKmh ?? 0) > 0) && !/^driving/i.test(car.status));
  const stateOf = (command: Trunk['command']) => (command === 'trunk_rear' ? car.openings.trunk : car.openings.frunk);

  // The new state has arrived, so the button may be used again.
  const trunkOpen = $derived(car.openings.trunk);
  const frunkOpen = $derived(car.openings.frunk);
  $effect(() => { void trunkOpen; carCommand.sent.trunk_rear = false; });
  $effect(() => { void frunkOpen; carCommand.sent.trunk_front = false; });

  const press = ({ command, open }: Trunk) => {
    if (!car.online) return showMessage(t('Wake up the car first'), true);
    if (command === 'trunk_front' && open) return showMessage(t('Close it by hand, at the car'), true);
    // The trunk command toggles, so a state that changed meanwhile would turn the answer around.
    void pressCarCommand(command, () => car.online && parked && !stale && stateOf(command) === open, open);
  };
</script>

{#if parked}
  {#each trunks as trunk (trunk.command)}
    <button
      class={[trunk.command, { open: trunk.open }]}
      disabled={!enabled || stale || !!carCommand.sending || carCommand.sent[trunk.command]}
      title={enabled ? undefined : t('Charging commands are off on this machine (TESLA_COMMANDS)')}
      onclick={() => press(trunk)}
    >{#if carCommand.sending === trunk.command}{t('Sending…')}{:else}{t(trunk.name)}{#if trunk.open !== null}{' · '}{t(trunk.open ? 'Opened' : 'Closed')}{/if}{/if}</button>
  {/each}
{/if}

<style>
  /* Small buttons on the picture, by user decision: a link would look as if it opened a page. */
  button { position: absolute; left: 50%; translate: -50% -50%; padding: .25rem .7rem; border: 1px solid rgb(255 255 255 / .65); border-radius: 999px; font: inherit; line-height: 1.25; white-space: nowrap; color: #fff; background: rgb(0 0 0 / .55); }
  /* A larger area to tap than the button shows. */
  button::after { content: ''; position: absolute; inset: -.5rem; }
  button:hover:enabled { background: rgb(0 0 0 / .8); }
  button:disabled { opacity: .6; }
  /* Readable without commands too, because it is also the warning. */
  .open, .open:hover:enabled { font-weight: 700; color: #1a1206; background: #ff9f1c; border-color: #fff; }
  .open:disabled { opacity: 1; }
  .trunk_front { top: 14%; }
  .trunk_rear { top: 84%; }
</style>
