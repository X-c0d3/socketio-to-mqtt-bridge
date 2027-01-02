<script lang="ts">
  import { onMount } from 'svelte';
  import { addBills, bangkokDate, billPeriods, currentBill, type Bill } from '../../src/services/ElectricityBill';
  import type { EnergyReport } from '../../src/types/Energy';
  import { loadEnergy, type Settings } from './bridge.svelte';
  import { power, type Energy } from './energy';
  import { dayTime, fixed } from './format';
  import { locale, t, type Phrase } from './i18n.svelte';
  import Icon from './Icon.svelte';
  import PowerHistory from './PowerHistory.svelte';

  let { settings, now, energy }: { settings: Settings; now: number; energy: Energy } = $props();

  const UNITS: ['day' | 'month', Phrase][] = [['day', 'Daily'], ['month', 'Monthly']];
  let unit = $state<'day' | 'month'>('day');
  let report = $state.raw<EnergyReport | null>(null);
  let failed = $state(false);
  let selected = $state<string | null>(null); // first day of the chosen bar

  onMount(() => {
    const load = async () => {
      const next = await loadEnergy();
      failed = !next;
      if (next) report = next;
    };
    void load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  });

  const exporting = $derived((energy.exportKw ?? 0) > 0);
  const live = $derived([
    { label: (exporting ? 'Grid export' : 'Grid import') as Phrase, icon: 'grid' as const, tone: 't-power', kw: exporting ? energy.exportKw : energy.importKw },
    { label: 'Whole home' as Phrase, icon: 'home' as const, tone: 't-good', kw: energy.totalKw },
  ]);
  const solarShare = $derived(energy.totalKw && energy.importKw !== null ? Math.max(0, Math.min(1, 1 - energy.importKw / energy.totalKw)) * 100 : null);
  // From power and voltage, because the inverter reports no current for the whole home.
  const amps = (kw: number | null) => (kw === null || !energy.gridVolts ? null : (kw * 1000) / energy.gridVolts);

  const today = $derived(bangkokDate(now));
  const periods = $derived(billPeriods(report?.days ?? [], unit, unit === 'day' ? 7 : 6, today, settings));
  const current = $derived(report?.since ? currentBill(report.days, report.since, today, settings) : null);
  const chosen = $derived(periods.find(({ from }) => from === selected));
  const shown = $derived(chosen ? [chosen] : periods);
  const grid = $derived(addBills(shown.map((period) => period.grid)));
  const load = $derived(addBills(shown.map((period) => period.load)));
  const saved = $derived(load.total - grid.total);
  const top = $derived(Math.max(1, ...periods.flatMap((period) => [period.grid.total, period.load.total])));

  const amount = (value: number, digits = 2) => value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const kwh = (bill: Bill) => amount(bill.peakKwh + bill.offPeakKwh, 1);
  const date = (day: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) =>
    new Intl.DateTimeFormat(locale.language === 'th' ? 'th-TH' : 'en-GB', { timeZone: 'UTC', ...options }).format(Date.parse(day));
  const range = (from: string, to: string) => (from === to ? date(from) : `${date(from)} – ${date(to)}`);
  // A bill is named after the month in which it ends.
  const name = (period: { to: string }) => (unit === 'day' ? date(period.to) : date(period.to, { month: 'short' }));
  const rows = (bill: Bill): [Phrase, string, Phrase][] => [
    ...(settings.tariffMode === 'tiered'
      ? [['Tier 1', amount(bill.tier1Kwh, 1), 'units'], ['Tier 2', amount(bill.tier2Kwh, 1), 'units'], ['Tier 3', amount(bill.tier3Kwh, 1), 'units']] as [Phrase, string, Phrase][]
      : [['On-Peak', amount(bill.peakKwh, 1), 'units'], ['Off-Peak', amount(bill.offPeakKwh, 1), 'units']] as [Phrase, string, Phrase][]),
    ['Energy charge', amount(bill.energy), 'THB'],
    ['Ft', amount(bill.ft), 'THB'],
    ['Service charge', amount(bill.service), 'THB'],
    ['VAT', amount(bill.vat), 'THB'],
  ];
  const details = $derived([
    { label: 'From grid' as Phrase, icon: 'grid' as const, tone: 't-power', bill: grid },
    { label: 'Whole home' as Phrase, icon: 'home' as const, tone: 't-good', bill: load },
  ]);
</script>

<section class="panel" aria-label={t('Electricity bill')}>
  <div class="head">
    <h2><Icon name="bill" />{t('Electricity bill')}</h2>
    <div class="units" role="group" aria-label={t('Period')}>
      {#each UNITS as [id, label] (id)}<button aria-pressed={unit === id} onclick={() => { unit = id; selected = null; }}>{t(label)}</button>{/each}
    </div>
  </div>
  <div class="body">
    <div class="live num">
      <p><span class="muted">{t('Solar share now')}</span><strong>{fixed(solarShare)}%</strong></p>
      <div class="track" aria-hidden="true"><i style:width={`${solarShare ?? 0}%`}></i></div>
      <ul class="sums two">
        {#each live as { label, icon, tone, kw } (icon)}
          <li class={tone}><span><Icon name={icon} size={16} />{t(label)}</span><strong>{power(kw)[0]}<small>{power(kw)[1]}</small></strong><span>{fixed(energy.gridVolts)} V · {fixed(amps(kw), 2)} A</span></li>
        {/each}
      </ul>
    </div>
    <PowerHistory {now} />
    {#if report?.since && current}
      <div class="current num">
        <p><span>{t('This bill')} <small>{range(current.from, current.to)}</small></span><span class="muted">{current.daysLeft ? t('{count} days left', { count: current.daysLeft }) : t('Last day')}</span></p>
        <div class="track" aria-hidden="true"><i style:width={`${current.elapsed * 100}%`}></i></div>
        <dl>
          <div><dt>{t('So far')}</dt><dd>{amount(current.soFar)} <small>{t('THB')}</small></dd></div>
          <div title={t('From the average use of the last 14 complete days')}><dt>{t('Estimated bill')}</dt><dd>{#if current.estimate === null}<small>{t('after one full day')}</small>{:else}~{amount(current.estimate, 0)} <small>{t('THB')}</small>{/if}</dd></div>
        </dl>
      </div>
      <div class="range muted num">
        <span>{chosen ? range(chosen.from, chosen.to) : t(unit === 'day' ? 'Last 7 days' : 'Last 6 bills')}</span>
        {#if chosen}<button onclick={() => (selected = null)}>{t('Show all')}</button>{/if}
      </div>
      <ul class="sums num">
        {#each details as { label, icon, tone, bill } (label)}
          <li class={tone}><span><Icon name={icon} size={16} />{t(label)}</span><strong>{amount(bill.total)}<small>{t('THB')}</small></strong><span>{kwh(bill)} kWh</span></li>
        {/each}
        <li class="t-solar"><span><Icon name="leaf" size={16} />{t('Saved')}</span><strong>{amount(saved)}<small>{t('THB')}</small></strong><span>{load.total > 0 ? t('{percent}% less', { percent: amount((saved / load.total) * 100, 1) }) : '–'}</span></li>
      </ul>
      <div class="bars num">
        {#each periods as period (period.from)}
          <button
            class={{ dim: chosen && chosen !== period }}
            aria-pressed={chosen === period}
            aria-label={`${range(period.from, period.to)}: ${t('From grid')} ${amount(period.grid.total)} ${t('THB')}, ${t('Whole home')} ${amount(period.load.total)} ${t('THB')}`}
            title={range(period.from, period.to)}
            onclick={() => (selected = selected === period.from ? null : period.from)}
          >
            <span class="pair">
              {#each [period.grid, period.load] as bill, index}
                <span class="bar"><small>{bill.total ? `${amount(bill.total, bill.total < 10 ? 1 : 0)}฿` : ''}</small><i class={index ? 'load' : 'grid'} style:--part={bill.total / top}></i></span>
              {/each}
            </span>
            <span class="muted">{name(period)}</span>
          </button>
        {/each}
      </div>
      <div class="details num">
        {#each details as { label, icon, tone, bill } (label)}
          <div class={tone}>
            <h3><Icon name={icon} size={16} />{t(label)}</h3>
            <dl>
              {#each rows(bill) as [row, value, suffix] (row)}<div><dt>{t(row)}</dt><dd>{value} <small>{t(suffix)}</small></dd></div>{/each}
              <div class="total"><dt>{t('Total')}</dt><dd>{amount(bill.total)} <small>{t('THB')}</small></dd></div>
            </dl>
          </div>
        {/each}
      </div>
      <p class="since muted num">{t('Counting since {date}', { date: dayTime(report.since) })}</p>
    {:else}
      <p class="empty muted">{t(failed ? 'Could not load the bill' : 'Waiting for the meter values of the inverter')}</p>
    {/if}
  </div>
</section>

<style>
  section { display: flex; flex-direction: column; min-width: 0; overflow: hidden; }
  .head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem 1rem; padding: .9rem 1.1rem .5rem; }
  h2, h3, .sums span { display: flex; align-items: center; gap: .45rem; }
  .units { display: flex; padding: 3px; border: 1px solid var(--line); border-radius: 999px; background: var(--bg); }
  .units button { border: 0; border-radius: 999px; padding: .2rem .8rem; background: none; color: var(--muted); font-size: .88rem; }
  .units button[aria-pressed='true'] { background: var(--raised); color: var(--text); }
  .body { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: .6rem; padding: 0 1.1rem .8rem; }
  .body > * { flex: none; }
  /* Takes the spare height, so that the details sit at the bottom of the card. */
  .body > .bars { flex: 1 0 auto; }
  .range { display: flex; justify-content: space-between; min-height: 1.5em; font-size: .88rem; }
  .range button { border: 0; padding: 0; background: none; color: var(--text); text-decoration: underline; }
  .sums { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .5rem; }
  .sums.two { grid-template-columns: 1fr 1fr; }
  .live, .current { padding-bottom: .6rem; border-bottom: 1px solid var(--line); }
  .current p { display: flex; justify-content: space-between; gap: .8rem; font-size: .9rem; }
  .current .track { height: 6px; margin: .4rem 0 .5rem; }
  .current .track i { background: var(--grid); }
  .current dl { display: grid; grid-template-columns: 1fr 1fr; gap: .8rem; }
  .current dl div { align-items: baseline; padding: 0; }
  .current dd { font-size: 1.1rem; font-weight: 650; }
  .live p { display: flex; align-items: baseline; justify-content: space-between; font-size: .88rem; }
  .live p strong { font-size: 1.5rem; font-weight: 650; line-height: 1.2; color: var(--good); }
  .track { height: 8px; margin: .3rem 0 .7rem; border-radius: 4px; background: var(--raised); overflow: hidden; }
  .track i { display: block; height: 100%; border-radius: 4px; background: var(--battery); transition: width .6s ease-out; }
  .sums li { display: grid; align-content: start; gap: .15rem; padding: .6rem .7rem; border-radius: 10px; background: linear-gradient(160deg, color-mix(in srgb, var(--ink) 15%, #262626), #262626); }
  .sums span { font-size: .8rem; color: var(--muted); }
  .sums span :global(svg), h3 :global(svg) { flex: none; color: var(--ink); }
  .sums strong { font-size: 1.15rem; font-weight: 650; line-height: 1.25; color: var(--ink); }
  small { font-size: .75em; font-weight: 400; color: var(--muted); }
  .sums small { display: inline-block; margin-left: .25em; white-space: nowrap; }
  .bars { display: flex; gap: .15rem; }
  .bars button { flex: 1; min-width: 0; display: grid; grid-template-rows: 1fr auto; gap: .3rem; padding: .3rem 0; border: 0; border-radius: 8px; background: none; font-size: .78rem; transition: opacity .15s; }
  .bars button:hover, .bars button[aria-pressed='true'] { background: #292929; }
  .bars .dim { opacity: .45; }
  .pair { display: flex; min-height: 7.5rem; justify-content: center; gap: 2px; border-bottom: 1px solid var(--line); }
  .bar { display: flex; flex-direction: column; align-items: center; justify-content: flex-end; width: 42%; max-width: 1.9rem; }
  .bar small { font-size: .72rem; white-space: nowrap; color: var(--text); }
  .bar i { display: block; flex: none; width: 100%; height: calc((100% - 1.4rem) * var(--part)); border-radius: 4px 4px 0 0; transition: height .4s ease-out; }
  .grid { background: var(--grid); }
  .load { background: var(--battery); }
  .details { display: grid; grid-template-columns: 1fr 1fr; gap: .5rem; }
  .details > div { padding: .7rem .8rem; border-radius: 10px; background: #262626; border: 1px solid color-mix(in srgb, var(--ink) 30%, transparent); }
  h3 { margin: 0 0 .4rem; font-size: .9rem; font-weight: 600; }
  dl { margin: 0; font-size: .85rem; }
  dl div { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 .5rem; padding: .2rem 0; }
  dt { color: var(--muted); }
  dd { margin: 0 0 0 auto; }
  .total { margin-top: .3rem; padding-top: .45rem; border-top: 1px solid var(--line); font-size: 1rem; font-weight: 650; }
  .total dd { color: var(--ink); }
  .since { font-size: .78rem; }
  .empty { padding: 1.5rem 1.1rem 2rem; text-align: center; font-size: .9rem; }
  @media (min-width: 1180px) { section { flex: 1; min-height: 0; } }
  /* Five digits must fit on one line in a third of a phone's width. */
  @media (max-width: 480px) {
    .sums li { padding: .6rem .5rem; }
    .sums:not(.two) strong { font-size: 1rem; }
  }
</style>
