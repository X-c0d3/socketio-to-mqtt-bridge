<script lang="ts">
  import { tick } from 'svelte';
  import type { Status } from './bridge.svelte';
  import { t } from './i18n.svelte';
  import Icon from './Icon.svelte';
  import { newRow, placeName, readPosition, type PlaceRows } from './places';

  let { rows = $bindable(), car, changed = false }: { rows: PlaceRows; car: Status['car']; changed?: boolean } = $props();
  const MAX_PLACES = 20;
  let list: HTMLUListElement;

  const carPosition = $derived(car && car.lat && car.lng ? `${car.lat}, ${car.lng}` : '');
  const add = async (position: string) => {
    rows.rows.push(newRow(rows.rows.length ? '' : t('Home'), position));
    await tick();
    list.querySelector<HTMLInputElement>('li:last-child .title')?.focus();
  };
  const remove = (index: number) => {
    rows.rows.splice(index, 1);
    // The solar home cannot be removed, so only its position in the list moves.
    if (index < rows.solar) rows.solar--;
    if (index === rows.active) rows.active = rows.solar;
    else if (index < rows.active) rows.active--;
  };
  const nameOf = (name: string, index: number) => placeName(name) || `${index + 1}`;
  const check = (position: string) => (input: HTMLInputElement) =>
    input.setCustomValidity(readPosition(position) ? '' : t('Enter it as latitude, longitude, for example 13.7563, 100.5018'));
</script>

<div class="places">
  <ul bind:this={list} class={{ changed }}>
    {#each rows.rows as row, index (row.id)}
      <li class={{ active: index === rows.active }}>
        <input type="radio" name="active-place" checked={index === rows.active} aria-label={t('Measure the distance from {place}', { place: nameOf(row.name, index) })} title={t('Measure the distance from {place}', { place: nameOf(row.name, index) })} onchange={() => (rows.active = index)} />
        <div class="texts">
          <input class="title" required maxlength="40" aria-label={t('Name')} placeholder={t('Name')} bind:value={row.name} />
          <input class="position num" required aria-label={t('Latitude, longitude')} placeholder="13.7563, 100.5018" autocomplete="off" bind:value={row.position} {@attach check(row.position)} />
        </div>
        <button type="button" class={['solar', { on: index === rows.solar }]} aria-pressed={index === rows.solar}
          aria-label={t(index === rows.solar ? 'Solar home: Auto adjusts charging only here' : 'Make this the solar home')}
          title={t(index === rows.solar ? 'Solar home: Auto adjusts charging only here' : 'Make this the solar home')} onclick={() => (rows.solar = index)}><Icon name="solar" size={18} /></button>
        <button type="button" class="remove" disabled={index === rows.solar} aria-label={t('Remove {place}', { place: nameOf(row.name, index) })} title={t('Remove {place}', { place: nameOf(row.name, index) })} onclick={() => remove(index)}><Icon name="close" size={15} /></button>
      </li>
    {:else}
      <li class="none muted">{t('No place yet, so no distance is measured and Auto does not adjust charging.')}</li>
    {/each}
  </ul>
  <div class="add">
    <button type="button" disabled={rows.rows.length >= MAX_PLACES} onclick={() => add('')}>{t('Add a place')}</button>
    {#if carPosition}<button type="button" disabled={rows.rows.length >= MAX_PLACES} onclick={() => add(carPosition)}>{t("Add the car's position")}</button>{/if}
  </div>
  <label class="radius">
    <span>{t('The car is at a place within')}</span>
    <span class="entry num"><input type="number" required min="20" max="2000" step="1" bind:value={rows.radiusM} /><span class="muted">{t('m')}</span></span>
  </label>
  <button type="button" class="switch" role="switch" aria-checked={rows.whileParked} onclick={() => (rows.whileParked = !rows.whileParked)}>
    <span><strong>{t('Distance while parked')}</strong><small>{t(rows.whileParked ? 'Measured once after the car stops' : 'Shown only while driving')}</small></span>
    <i aria-hidden="true"></i>
  </button>
  <p class="muted">{t('The sun marks the solar home: Auto adjusts charging only there, whichever place is chosen.')} {t('In Google Maps, press and hold (or right-click) a spot to copy its position.')}</p>
</div>

<style>
  .places { display: grid; gap: .7rem; min-width: 0; }
  ul { max-height: 17rem; overflow: auto; margin: 0; padding: 0; list-style: none; background: var(--bg); border: 1px solid var(--line); border-radius: 10px; }
  ul.changed { border-color: var(--g-orange); }
  li { display: flex; align-items: center; gap: .5rem; padding: .45rem .45rem .45rem .75rem; }
  li + li { border-top: 1px solid var(--line); }
  li.none { padding: .7rem .75rem; font-size: .85rem; }
  input[type='radio'] { flex: none; width: 1.05rem; height: 1.05rem; margin: 0; accent-color: var(--g-orange); cursor: pointer; }
  .texts { flex: 1; min-width: 0; display: grid; }
  .texts input { width: 100%; min-width: 0; padding: .12rem .35rem; background: none; border: 1px solid transparent; border-radius: 6px; outline: 0; }
  .texts input:hover { border-color: var(--line); }
  .texts input:focus { border-color: var(--grid); }
  .title { font-weight: 600; font-size: .95rem; }
  .position { font-size: .82rem; color: var(--muted); }
  li button { flex: none; display: grid; padding: .4rem; border: 0; border-radius: 50%; background: none; color: #6a6a6a; }
  li button:hover:enabled { background: var(--raised); color: var(--text); }
  li .solar.on { color: var(--g-orange); background: rgb(255 159 28 / .14); }
  li .remove { color: var(--muted); }
  li .remove:disabled { visibility: hidden; }
  .add { display: flex; flex-wrap: wrap; gap: .5rem; }
  .add button { padding: .35rem .8rem; border: 1px solid var(--line); border-radius: 999px; background: var(--raised); font-size: .85rem; }
  .add button:hover:enabled { border-color: #5c5c5c; }
  .radius { display: flex; align-items: center; justify-content: space-between; gap: 1rem; font-size: .88rem; color: #cfcfcf; }
  .entry { flex: none; display: flex; align-items: center; width: 8.6rem; padding: 0 .75rem; background: var(--bg); border: 1px solid var(--line); border-radius: 10px; }
  .entry:hover { border-color: #5c5c5c; }
  .entry:focus-within { border-color: var(--grid); }
  .entry input { flex: 1; min-width: 0; width: 100%; padding: .5rem 0; background: none; border: 0; outline: 0; font-size: 1.1rem; font-weight: 600; color: var(--text); appearance: textfield; }
  .entry input::-webkit-inner-spin-button, .entry input::-webkit-outer-spin-button { appearance: none; margin: 0; }
  p { font-size: .8rem; line-height: 1.4; }
</style>
