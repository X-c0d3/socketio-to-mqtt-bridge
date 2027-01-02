<script lang="ts">
  import { t } from './i18n.svelte';
  import type { Status } from './bridge.svelte';
  import { STALE_MS } from './format';

  let { status, now }: { status: Status; now: number } = $props();

  type View = { icon: 'ring' | 'check' | 'pause' | 'stop'; tone: 'good' | 'busy' | 'warn' | 'off'; text: string; hint: string };
  const auto = $derived(status.auto);
  const view = $derived.by((): View => {
    if (!status.commandsEnabled) return { icon: 'pause', tone: 'off', text: t('Commands off'), hint: t('Charging commands are off on this machine (TESLA_COMMANDS)') };
    if (status.settings.chargeMode === 'bypass') return { icon: 'pause', tone: 'off', text: 'Bypass', hint: t('No automatic adjustment') };
    if (!auto || now - auto.at >= STALE_MS) return { icon: 'stop', tone: 'warn', text: t('Auto paused'), hint: t('No recent inverter or Tesla data, or the car is charging away from home') };
    const minutes = Math.max(1, Math.ceil((auto.raisePausedUntil - now) / 60000));
    // At least 1, because the estimate can run out before the last sample arrives.
    const seconds = auto.readyAt === null ? null : Math.max(1, Math.ceil((auto.readyAt - now) / 1000));
    const left = seconds === null ? '' : ` · ${t('~{seconds}s left', { seconds })}`;
    const views: Record<typeof auto.phase, View> = {
      sampling: { icon: 'ring', tone: 'busy', text: `${t('Sampling')} ${auto.samples}/${auto.needed}${left}`, hint: t('Collects a full set of readings before adjusting. A heavy house load lowers the current sooner.') },
      delay: { icon: 'ring', tone: 'busy', text: `${t('Waiting')}${left}`, hint: t('Readings are complete; waiting for the set time since the last adjustment') },
      ready: { icon: 'check', tone: 'good', text: t('Ready'), hint: t('Readings are complete; adjusts as soon as the average crosses a threshold') },
      'at-min': { icon: 'pause', tone: 'warn', text: `${t('At minimum')} ${auto.limitAmps}A`, hint: t('Grid import is still above the threshold, but the current is at the set minimum') },
      'at-max': { icon: 'check', tone: 'good', text: `${t('At maximum')} ${auto.limitAmps}A`, hint: t('There is spare power, but the current is at the set maximum') },
      held: { icon: 'pause', tone: 'busy', text: auto.raisePausedUntil > now ? t('Raises paused {minutes} min', { minutes }) : t('Raises paused'), hint: t('Raising is paused to save Fleet API quota; lowering still works') },
      quota: { icon: 'stop', tone: 'warn', text: t('Daily quota used'), hint: t('All Fleet API commands for today are used') },
      outside: { icon: 'pause', tone: 'off', text: t('Outside hours'), hint: `${t('Adjusts only')} ${status.settings.chargeHourStart}:00–${status.settings.chargeHourEnd}:00` },
      idle: { icon: 'pause', tone: 'off', text: t('Waiting for car'), hint: t('The car is not charging') },
      low: { icon: 'pause', tone: 'off', text: t('Car draws no power'), hint: t('The car draws less than 1A, for example when full') },
      'no-sun': { icon: 'pause', tone: 'off', text: t('Waiting for sun'), hint: t('No solar output yet') },
    };
    return views[auto.phase];
  });
  const progress = $derived(auto && auto.phase === 'sampling' ? Math.min(1, auto.samples / auto.needed) : 1);
</script>

<p class={['auto num', view.tone]} title={view.hint}>
  <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
    <circle class="track" cx="10" cy="10" r="8" />
    <circle cx="10" cy="10" r="8" pathLength="100" stroke-dasharray={`${progress * 100} 100`} transform="rotate(-90 10 10)" />
    {#if view.icon === 'check'}<path d="m6.500 10.300 2.500 2.400 4.500-5" />
    {:else if view.icon === 'pause'}<path d="M8 7v6M12 7v6" />
    {:else if view.icon === 'stop'}<path d="M10 6v5M10 13.800v.1" />{/if}
  </svg>
  <span>{view.text}</span>
</p>

<style>
  .auto { display: flex; align-items: center; gap: .45rem; padding: .25rem .8rem .25rem .5rem; border: 1px solid var(--line); border-radius: 999px; background: var(--panel); font-size: .88rem; cursor: help; }
  svg { flex: none; fill: none; stroke: var(--tone); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  circle { transition: stroke-dasharray .4s; stroke-linecap: butt; }
  .track { stroke: var(--line); }
  .good { --tone: var(--good); } .busy { --tone: var(--grid); } .warn { --tone: var(--warn); } .off { --tone: var(--muted); }
</style>
