<script lang="ts">
  import { bangkokDate } from '../../src/services/ElectricityBill';
  import { locale, t, type Phrase } from './i18n.svelte';
  import Icon from './Icon.svelte';

  // The setting as stored: MM-DD (every year) or YYYY-MM-DD, separated by commas.
  let { value = $bindable(), changed = false }: { value: string; changed?: boolean } = $props();

  const NAMES: Record<string, Phrase> = {
    '01-01': "New Year's Day", '04-06': 'Chakri Day', '04-13': 'Songkran', '04-14': 'Songkran', '04-15': 'Songkran',
    '05-01': 'Labour Day', '05-04': 'Coronation Day', '06-03': "Queen's Birthday", '07-28': "King's Birthday",
    '08-12': "Mother's Day", '10-13': 'King Rama IX Memorial Day', '10-23': 'Chulalongkorn Day', '12-05': "Father's Day",
    '12-10': 'Constitution Day', '12-31': "New Year's Eve", '2027-05-20': 'Visakha Bucha', '2027-07-19': 'Khao Phansa',
  };

  let date = $state('');
  let yearly = $state(false);

  const stored = $derived(value.split(',').map((day) => day.trim()).filter(Boolean));
  const today = bangkokDate(Date.now());
  const show = (day: string, year: boolean) =>
    new Intl.DateTimeFormat(locale.language === 'th' ? 'th-TH' : 'en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) })
      .format(Date.parse(day.length === 5 ? `2024-${day}` : day)); // a leap year, for 29 February
  const days = $derived(stored
    .map((day) => ({ day, dated: day.length > 5, name: NAMES[day] ? t(NAMES[day]) : '' }))
    .sort((a, b) => a.day.slice(-5).localeCompare(b.day.slice(-5)) || a.day.localeCompare(b.day)));
  const next = $derived.by(() => {
    const year = Number(today.slice(0, 4));
    return days
      .flatMap((item) => (item.dated ? [{ ...item, on: item.day }] : [year, year + 1].map((y) => ({ ...item, on: `${y}-${item.day}` }))))
      .filter(({ on }) => on >= today)
      .sort((a, b) => a.on.localeCompare(b.on))[0];
  });
  const entry = $derived(yearly ? date.slice(5) : date);
  const known = $derived(!!date && (stored.includes(date) || stored.includes(date.slice(5))));

  const add = () => {
    if (!date || known) return;
    // A day for every year replaces the same day of single years.
    const kept = yearly ? stored.filter((day) => day.slice(-5) !== entry) : stored;
    value = [...kept, entry].sort().join(', ');
    date = '';
  };
  const remove = (day: string) => (value = stored.filter((other) => other !== day).join(', '));
</script>

<details class={{ changed }}>
  <summary>
    <span class="text"><strong>{t('Off-Peak holidays')}</strong><small>{next ? t('Next: {day}', { day: `${show(next.day, false)} ${next.name}`.trim() }) : t('None')}</small></span>
    <span class="count num">{t('{count} days', { count: days.length })}</span>
    <span class="chevron"><Icon name="chevron" size={18} /></span>
  </summary>
  <p class="muted">{t('Charged at the Off-Peak rate all day. Saturdays and Sundays already are.')}</p>
  <div class="add">
    <input type="date" min="2020-01-01" max="2099-12-31" aria-label={t('Date')} bind:value={date}
      onkeydown={(event) => { if (event.key === 'Enter') { event.preventDefault(); add(); } }} />
    <label><input type="checkbox" bind:checked={yearly} />{t('Every year')}</label>
    <button type="button" class="quiet" disabled={!date || known} onclick={add}>{known ? t('Already listed') : t('Add')}</button>
  </div>
  <ul>
    {#each days as { day, dated, name } (day)}
      <li>
        <span class="date num">{show(day, dated)}</span>
        <span class="name">{name || (dated ? '' : t('Every year'))}</span>
        <button type="button" aria-label={t('Remove {day}', { day: `${show(day, dated)} ${name}`.trim() })} onclick={() => remove(day)}><Icon name="close" size={15} /></button>
      </li>
    {/each}
  </ul>
</details>

<style>
  details { grid-column: 1 / -1; background: var(--bg); border: 1px solid var(--line); border-radius: 10px; transition: border-color .15s; }
  details:hover { border-color: #5c5c5c; }
  details.changed { border-color: var(--g-orange); }
  summary { display: flex; align-items: center; gap: .7rem; padding: .55rem .75rem; border-radius: 10px; list-style: none; cursor: pointer; }
  summary::-webkit-details-marker { display: none; }
  .text { flex: 1; min-width: 0; line-height: 1.35; }
  .text strong { display: block; font-size: .92rem; font-weight: 600; }
  .text small { font-size: .8rem; color: var(--muted); }
  .count { font-size: .85rem; color: var(--muted); }
  .chevron { display: grid; color: var(--muted); transition: transform .18s; }
  details[open] .chevron { transform: rotate(180deg); }
  p { padding: 0 .75rem .6rem; font-size: .8rem; }
  .add { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem .8rem; padding: 0 .75rem .7rem; font-size: .88rem; }
  .add input[type='date'] { flex: 1 1 8.5rem; min-width: 0; padding: .4rem .6rem; background: var(--raised); border: 1px solid var(--line); border-radius: 8px; }
  .add label { display: flex; align-items: center; gap: .4rem; cursor: pointer; }
  .add label input { accent-color: var(--g-orange); }
  ul { max-height: 15rem; overflow: auto; margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--line); }
  li { display: flex; align-items: center; gap: .7rem; padding: .2rem .45rem .2rem .75rem; font-size: .88rem; }
  li:nth-child(even) { background: #1b1b1b; }
  .date { flex: none; width: 6.2rem; font-weight: 600; }
  .name { flex: 1; min-width: 0; color: #cfcfcf; }
  li button { display: grid; padding: .4rem; border: 0; border-radius: 50%; background: none; color: var(--muted); }
  li button:hover { background: var(--raised); color: var(--bad); }
</style>
