<script module lang="ts">
  const PATHS = {
    solar: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
    grid: 'M8 22 12 2l4 20M6 8h12M5 13h14M9.6 14l5.6 8M14.4 14l-5.6 8',
    battery: 'M5 7h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2ZM22 11v2M11.5 9 9 12h3.5L10 15',
    home: 'M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-5h4v5',
    car: 'M4 16v-3.5l2-5A2.5 2.5 0 0 1 8.300 6h7.400A2.500 2.500 0 0 1 18 7.500l2 5V16M4 12.500h16M3.500 16h17M6 16v2.500M18 16v2.500M7.500 14.300h.01M16.500 14.300h.01',
    settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
    bolt: 'M13 2.500 5 13.500h6L10 21.500l8-11h-6z',
    clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7.500V12l3 2',
    warning: 'M12 4 2.800 19.500h18.400L12 4ZM12 10v4.500M12 17v.1',
    close: 'M6 6l12 12M18 6 6 18',
    chevron: 'm6 9 6 6 6-6',
    terminal: 'm5 7 5 5-5 5M12 17h7',
    key: 'M8 11.500a4.500 4.500 0 1 0 0 9 4.500 4.500 0 0 0 0-9ZM11.200 12.800 20 4M16 8l3 3M18.500 5.500 21 8',
    broker: 'M12 11a1.5 1.5 0 1 0 0 3 1.500 1.500 0 0 0 0-3ZM12 14v6.500M8.500 16a5 5 0 0 1 0-7M15.500 9a5 5 0 0 1 0 7M5.600 18.900a9 9 0 0 1 0-12.800M18.400 6.100a9 9 0 0 1 0 12.800',
    socket: 'M9 3v5M15 3v5M6 8h12v3.500a6 6 0 0 1-12 0ZM12 17.500V21',
    charger: 'M5 21V5a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v16M3 21h13M10 7l-2 4h3l-2 4M14 12h1.500a1.500 1.500 0 0 1 1.500 1.500V16a1.800 1.800 0 0 0 3.600 0V9L18 6.400',
    inverter: 'M6 3h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 19v2.500M16 19v2.500M7.500 11c1.500-4 3-4 4.500 0s3 4 4.500 0',
    panel: 'M6.500 5h11L21 18H3ZM4.900 11.500h14.200M12 5v13M12 18v3M9 21h6',
    backup: 'M12 2.800 4.500 5.500V11c0 5 3.200 8.300 7.500 10.200 4.300-1.900 7.500-5.200 7.500-10.200V5.500ZM12.800 7.500 9.500 12.500h5L11.200 17',
  };
  export type IconName = keyof typeof PATHS;
</script>

<script lang="ts">
  let { name, size = 20 }: { name: IconName; size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
