<script lang="ts">
  import { t } from './i18n.svelte';
  import { tick } from 'svelte';
  import { clearLogs, logStore, type LogEntry } from './bridge.svelte';
  import Icon from './Icon.svelte';

  let { open = $bindable(true) }: { open?: boolean } = $props();

  const LEVELS = [['all', 'All'], ['warn', 'Warn + error'], ['error', 'Error']] as const;
  let level = $state<string>('all');
  let query = $state('');
  let frozen = $state<LogEntry[] | null>(null);
  let box = $state<HTMLElement>();
  let follow = $state(true);
  let lastTop = 0;
  let resumeTimer: ReturnType<typeof setTimeout> | undefined;

  const RESUME_MS = 20000; // follow new entries again this long after the last manual scroll

  const source = $derived(frozen ?? logStore.entries);
  const latest = $derived(logStore.entries.at(-1));
  const shown = $derived.by(() => {
    const text = query.trim().toLowerCase();
    return source.filter((entry) =>
      (level === 'all' || entry.level === 'error' || (level === 'warn' && entry.level === 'warn'))
      && (!text || entry.text.toLowerCase().includes(text)));
  });
  // Commands to the car stand out from the routine readings.
  const kind = (text: string): string => {
    const change = /Set charging ([\d.]+)A to (\d+)A/.exec(text);
    if (change) return Number(change[2]) > Number(change[1]) ? 'raised' : 'lowered';
    return /^PV [\d,]+ W Grid AVG/.test(text) ? 'routine' : '';
  };
  const time = (value: number) => new Date(value).toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok' });
  const toBottom = () => box?.scrollTo({ top: box.scrollHeight });
  const followLatest = () => {
    clearTimeout(resumeTimer);
    follow = true;
    toBottom();
  };
  const resumeLater = () => {
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(() => {
      const selection = getSelection();
      const selecting = !!selection && !selection.isCollapsed && !!box?.contains(selection.anchorNode);
      // Paused logs and selected text stay where they are.
      if (frozen || selecting) resumeLater();
      else followLatest();
    }, RESUME_MS);
  };
  const onscroll = () => {
    if (!box) return;
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    // Only moving up is the user leaving the end; new entries also increase the distance.
    if (atEnd) follow = true;
    else if (box.scrollTop < lastTop) follow = false;
    lastTop = box.scrollTop;
    if (follow) clearTimeout(resumeTimer);
    else resumeLater();
  };
  const togglePause = () => {
    frozen = frozen ? null : logStore.entries;
    if (!frozen) follow = true;
  };
  const toggle = () => {
    open = !open;
    follow = true;
  };

  const clear = async () => {
    if (!(await clearLogs())) return;
    frozen = null;
    follow = true;
  };

  $effect(() => {
    void shown;
    if (box && follow) void tick().then(toBottom);
  });
  $effect(() => {
    if (!box) return;
    // Wrapping changes with the panel size, which would leave the end out of view.
    const observer = new ResizeObserver(() => { if (follow) toBottom(); });
    observer.observe(box);
    return () => {
      observer.disconnect();
      clearTimeout(resumeTimer);
    };
  });
</script>

<section class={['panel', { open }]} aria-label="Console logs">
  <div class="head">
    <button class="toggle" aria-expanded={open} onclick={toggle}>
      <Icon name="terminal" /><span>Console logs</span>
      <span class={['chevron', { open }]}><Icon name="chevron" /></span>
    </button>
    {#if open}
      <div class="tools">
        <div class="levels" role="group" aria-label={t('Level')}>
          {#each LEVELS as [id, label]}
            <button aria-pressed={level === id} onclick={() => (level = id)}>{label}</button>
          {/each}
        </div>
        <input class="field" type="search" placeholder={t('Search')} aria-label={t('Search the log')} bind:value={query} />
        <button class="quiet" aria-pressed={!!frozen} onclick={togglePause}>{frozen ? t('Resume') : t('Pause')}</button>
        <button class="quiet" disabled={!source.length} onclick={clear}>{t('Clear logs')}</button>
      </div>
    {:else if latest}
      <p class={['peek', latest.level]}>{latest.text}</p>
    {/if}
  </div>
  {#if open}
    <div class="wrap">
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="lines" tabindex="0" role="region" aria-label={t('Log entries')} bind:this={box} {onscroll}>
        {#each shown as entry (entry.id)}
          <p class={[entry.level, kind(entry.text)]}><time class="num">{time(entry.time)}</time><span>{entry.text}</span></p>
        {:else}
          <p class="muted">{source.length ? t('No log matches the filter') : t('No logs yet')}</p>
        {/each}
      </div>
      {#if !follow}<button class="quiet latest" onclick={followLatest}>{t('Latest')} <Icon name="chevron" size={16} /></button>{/if}
    </div>
  {/if}
</section>

<style>
  section { overflow: hidden; display: flex; flex-direction: column; min-width: 0; }
  .head { display: flex; flex-wrap: wrap; align-items: center; gap: .6rem 1rem; padding: .7rem 1rem .7rem 1.2rem; min-height: 3.9rem; }
  .toggle { display: flex; align-items: center; gap: .6rem; background: none; border: 0; padding: .4rem 0; font-weight: 650; border-radius: 8px; }
  .chevron { display: grid; color: var(--muted); transform: rotate(-90deg); transition: transform .18s; }
  .chevron.open { transform: none; }
  .tools { flex: 1; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: .6rem; font-size: .9rem; }
  .levels { display: flex; background: var(--bg); border: 1px solid var(--line); border-radius: 999px; padding: 3px; }
  .levels button { border: 0; background: none; border-radius: 999px; padding: .3rem .8rem; color: var(--muted); }
  .levels button[aria-pressed='true'] { background: var(--raised); color: var(--text); }
  .tools input { flex: 0 1 14rem; border-radius: 999px; }
  .quiet[aria-pressed='true'] { background: var(--warn); color: var(--bg); }
  .peek { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .wrap { position: relative; flex: 1; min-height: 0; }
  .lines { height: clamp(16rem, 42vh, 30rem); overflow: auto; background: var(--terminal); border-top: 1px solid var(--line); padding: .8rem 1.2rem; }
  .lines, .peek { font: .82rem/1.65 ui-monospace, 'SF Mono', Menlo, Consolas, monospace; color: var(--terminal-text); }
  .lines p { display: flex; gap: 1rem; }
  .lines span { white-space: pre-wrap; overflow-wrap: anywhere; min-width: 0; }
  time { color: #8f8f8f; flex: none; }
  .routine { color: #7fa892; }
  .raised, .lowered { margin: .3rem -.4rem; padding: .3rem .4rem; border-radius: 6px; color: var(--text); }
  .raised { background: rgb(67 160 71 / .24); }
  .lowered { background: rgb(255 140 20 / .24); }
  .warn { color: var(--warn); }
  .error { color: var(--bad); }
  .latest { position: absolute; right: 1.2rem; bottom: 1rem; font-size: .88rem; }
  @media (min-width: 1180px) {
    /* Beside the dashboard: stay in view while the dashboard scrolls. */
    section.open { position: sticky; top: .75rem; height: calc(100dvh - 5.2rem); }
    .open .lines { height: 100%; padding: .6rem .8rem; font-size: .77rem; line-height: 1.5; }
    .open .lines p { gap: .6rem; }
    .open .tools { flex-basis: 100%; justify-content: flex-start; }
    .open .tools input { flex: 1 1 7rem; }
  }
  @media (max-width: 640px) {
    .tools { flex-basis: 100%; justify-content: flex-start; }
    .tools input { flex: 1 1 8rem; }
    .lines p { gap: .7rem; }
    .lines { padding: .7rem .8rem; font-size: .76rem; }
  }
</style>
