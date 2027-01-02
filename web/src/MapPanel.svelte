<script lang="ts">
  import L from 'leaflet';
  import 'leaflet/dist/leaflet.css';
  import { untrack } from 'svelte';
  import { linear } from 'svelte/easing';
  import { prefersReducedMotion, Tween } from 'svelte/motion';
  import { t } from './i18n.svelte';
  import type { Status } from './bridge.svelte';
  import CarView from './CarView.svelte';
  import { fixed, STALE_MS } from './format';
  import Icon from './Icon.svelte';
  import { distanceText, placeName } from './places';
  import { satelliteLayer } from './satellite';

  let { car, charger, now, whileParked }: { whileParked: boolean; car: Status['car']; charger: Status['charger']; now: number } = $props();

  const PIN = '<svg viewBox="0 0 34 44" aria-hidden="true"><path d="M17 43C17 43 32 27 32 16A15 15 0 0 0 2 16C2 27 17 43 17 43Z"/><circle cx="17" cy="16" r="5.500"/></svg>';
  type Place = { lat: number; lng: number };
  const JITTER_KM = 0.005; // GPS noise while parked
  const JUMP_KM = 2; // farther than this is a gap in the data, not driving
  // The tile servers need to see which site asks; the page itself sends no referrer.
  const referrerPolicy = 'strict-origin-when-cross-origin';
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';

  const VIEWS = { road: 'Road map', satellite: 'Satellite', car: 'Car' } as const;
  type View = keyof typeof VIEWS;
  const VIEW_KEY = 'car-card-view';
  const readView = (): View => {
    try {
      const saved = localStorage.getItem(VIEW_KEY);
      return saved && Object.hasOwn(VIEWS, saved) ? (saved as View) : 'road';
    } catch {
      return 'road'; // storage is blocked
    }
  };
  let view = $state(readView());
  const show = (next: View) => {
    view = next;
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // The choice then lasts until the page closes.
    }
  };
  let following = $state(true);
  let container = $state<HTMLElement>();
  let map = $state.raw<L.Map>();
  let marker: L.Marker | undefined;
  let zooming = false;
  // The last known place stays visible while TeslaMate is unavailable.
  let place = $state.raw<Place | null>(null);
  let placedAt = 0;
  const shown = new Tween<Place>({ lat: 0, lng: 0 }, { easing: linear });

  const movedKm = (a: Place, b: Place) =>
    Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180)) * 111.2;

  const centre = () => {
    if (!map || !marker || zooming) return;
    const offset = map.latLngToContainerPoint(marker.getLatLng()).subtract(map.getSize().divideBy(2)).round();
    if (offset.x || offset.y) map.panBy(offset, { animate: false });
  };

  $effect(() => {
    if (!car || car.lat === null || car.lng === null) return;
    const next = { lat: car.lat, lng: car.lng };
    const { at, speedKmh } = car;
    untrack(() => {
      const moved = place ? movedKm(place, next) : Infinity;
      if (moved === 0 || (!speedKmh && moved < JITTER_KM)) return;
      // Glide for as long as the last update took to arrive, so that the car never stops between two.
      const glide = moved < JUMP_KM && !prefersReducedMotion.current;
      void shown.set(next, { duration: glide ? Math.min(8000, Math.max(1000, at - placedAt)) : 0 });
      place = next;
      placedAt = at;
    });
  });

  const ready = $derived(place !== null);
  $effect(() => {
    if (!container || !ready) return;
    const element = container;
    const created = untrack(() => {
      const start = shown.current;
      // Level 16 shows the names of roads and nearby places; closer in, a housing estate has none.
      // The wheel and a single finger scroll the page, not the map.
      const instance = L.map(element, { center: start, zoom: 16, maxZoom: 19, scrollWheelZoom: false, dragging: !L.Browser.mobile, touchZoom: 'center', doubleClickZoom: 'center' });
      instance.attributionControl.setPrefix(false);
      marker = L.marker(start, { icon: L.divIcon({ className: 'car-pin', html: PIN, iconSize: [34, 44], iconAnchor: [17, 43] }), keyboard: false, interactive: false }).addTo(instance);
      instance.on('dragstart', () => (following = false));
      instance.on('zoomstart', () => (zooming = true));
      instance.on('zoomend', () => {
        zooming = false;
        if (following) centre();
      });
      return instance;
    });
    map = created;
    const resize = new ResizeObserver(() => {
      created.invalidateSize({ animate: false });
      if (following) centre();
    });
    resize.observe(element);
    return () => {
      resize.disconnect();
      created.remove();
      map = marker = undefined;
    };
  });
  $effect(() => {
    if (!map || view === 'car') return;
    const layers = view === 'road'
      ? [L.tileLayer(`${ESRI}/World_Street_Map/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19, referrerPolicy, attribution: 'Esri, HERE, Garmin, &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>' })]
      : [
          satelliteLayer(),
          // Names of roads and of places. Close in, the country has hardly any; those tiles are transparent.
          ...['World_Transportation', 'World_Boundaries_and_Places'].map((names) =>
            L.tileLayer(`${ESRI}/Reference/${names}/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19, referrerPolicy })),
        ];
    for (const layer of layers) layer.addTo(map);
    return () => layers.forEach((layer) => layer.remove());
  });
  $effect(() => {
    const { lat, lng } = shown.current;
    if (!map || !marker) return;
    marker.setLatLng([lat, lng]);
    if (following) centre();
  });

  const stale = $derived(!car || now - car.at >= STALE_MS);
  const moving = $derived((car?.speedKmh ?? 0) > 0);
  const label = $derived(
    stale ? t('Last known position')
      : moving ? `${t('Driving')} ${fixed(car?.speedKmh, 0)} km/h`
        : car?.atPlace ? t('Parked at {place}', { place: placeName(car.atPlace) }) : t('Parked'),
  );
  const distance = $derived(stale ? '' : distanceText(car, whileParked));
  // While driving, the road from our own OSRM is newer than the looked-up one.
  const road = $derived((moving && car?.road) || car?.place?.road || '');
  const near = $derived(car?.place?.near ?? '');
  const area = $derived(car?.place?.area ?? '');
  const link = $derived(place && `https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lng}`);
</script>

<section class="panel" aria-label={t('Car location')}>
  <div class={['top', { car: view === 'car' }]}>
    <h2>{t(view === 'car' ? 'Car status' : 'Car location')}</h2>
    {#if place}<p class="muted num">{view === 'car' && moving && !stale ? t('Driving') : label}</p>{/if}
    {#if distance && view !== 'car'}<strong class="num"><span class="muted">{t('From {place}', { place: placeName(car?.distanceFrom ?? '') })}</span> {distance}</strong>{/if}
    {#if link && view !== 'car'}<a href={link} target="_blank" rel="noreferrer">{t('Open map')}</a>{/if}
  </div>
  <div class={['map', { car: view === 'car' }]}>
    {#if view === 'car'}
      <CarView {car} {charger} {stale} />
    {:else if place}
      <div class="canvas" role="group" aria-label={t('Map of the car')} bind:this={container}></div>
      {#if !following}<button class="follow" onclick={() => (following = true)}>{t('Follow the car')}</button>{/if}
    {:else}
      <p class="muted">{t('No position from TeslaMate yet')}</p>
    {/if}
    <div class="views" role="group" aria-label={t('Map view')}>
      {#each Object.entries(VIEWS) as [id, label] (id)}<button aria-pressed={view === id} onclick={() => show(id as View)}>{t(label)}</button>{/each}
    </div>
  </div>
  {#if car?.atPlace || road || near || area}
    <div class={['where', car?.atPlace ? 't-good' : 't-power']}>
      <span class="mark"><Icon name={car?.atPlace ? 'home' : 'place'} size={18} /></span>
      <div>
        {#if car?.atPlace}
          <strong>{t('At {place}', { place: placeName(car.atPlace) })}</strong>
        {:else}
          {#if road}<strong>{road}</strong>{/if}
          {#if near}<p><span class="muted">{t('Near')}</span> {near}</p>{/if}
          {#if area}<p class="muted">{area}</p>{/if}
          {#if view === 'satellite' && car?.place}<small class="muted">© OpenStreetMap</small>{/if}
        {/if}
      </div>
    </div>
  {/if}
</section>

<style>
  section { overflow: hidden; display: flex; flex-direction: column; }
  .top { display: flex; align-items: baseline; gap: .8rem; padding: .7rem 1.1rem; }
  .top h2 { flex: none; }
  .top p { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: .88rem; }
  strong { flex: none; font-weight: 600; }
  strong span { font-size: .88rem; font-weight: 400; }
  /* A long name of a place is cut, not the distance. */
  .top strong { flex: 0 1 auto; display: flex; align-items: baseline; gap: .35rem; min-width: 0; white-space: nowrap; }
  .top strong span { overflow: hidden; text-overflow: ellipsis; }
  a { flex: none; margin-left: auto; color: var(--text); font-size: .88rem; }
  .map { position: relative; flex: 1; min-height: 18rem; display: grid; background: var(--raised); }
  .where { display: flex; align-items: center; gap: .7rem; padding: .55rem 1.1rem; line-height: 1.35; }
  .where div { min-width: 0; overflow-wrap: anywhere; }
  .where strong { display: block; color: var(--ink); }
  .where p { font-size: .88rem; }
  .where small { font-size: .68rem; }
  .where .mark { flex: none; display: grid; place-items: center; width: 2rem; height: 2rem; border-radius: 50%; color: var(--ink); background: color-mix(in srgb, var(--ink) 18%, transparent); }
  .map > p { place-self: center; font-size: .9rem; }
  /* Keeps Leaflet's high layers below the header's cards. */
  .map { isolation: isolate; }
  .canvas { position: absolute; inset: 0; background: var(--raised); font: inherit; }
  .canvas :global(.car-pin path) { fill: var(--g-red); stroke: #fff; stroke-width: 2; }
  .canvas :global(.car-pin circle) { fill: #fff; }
  .canvas :global(.car-pin svg) { display: block; filter: drop-shadow(0 2px 3px rgb(0 0 0 / .5)); }
  .canvas :global(.leaflet-bar a) { background: var(--panel); color: var(--text); border-color: var(--line); }
  .canvas :global(.leaflet-control-attribution) { background: rgb(0 0 0 / .55); color: #ddd; font-size: .68rem; }
  .canvas :global(.leaflet-control-attribution a) { color: #fff; }
  .follow { position: absolute; bottom: 1.6rem; left: 50%; translate: -50%; z-index: 1000; padding: .3rem .9rem; border-radius: 999px; background: var(--panel); font-size: .84rem; }
  .views { position: absolute; top: .6rem; right: .6rem; z-index: 1000; display: flex; padding: 3px; border: 1px solid var(--line); border-radius: 999px; background: var(--panel); }
  .views button { border: 0; border-radius: 999px; padding: .2rem .7rem; background: none; color: var(--muted); font-size: .84rem; }
  .views button[aria-pressed='true'] { background: var(--raised); color: var(--text); }
  /* In the card's header, because the car view uses the whole area. */
  .top.car { padding-right: 13.2rem; }
  .map.car .views { top: -2.35rem; background: none; }
  /* Room for the longest list, while charging. */
  .map.car { min-height: 23rem; }
  @container (min-width: 1020px) { .map, .map.car { min-height: 9rem; } }
</style>
