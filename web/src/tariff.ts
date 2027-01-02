import type { Settings } from './bridge.svelte';
import type { Phrase } from './i18n.svelte';

export const UTILITIES: [Settings['utility'], Phrase][] = [['pea', 'PEA (provinces)'], ['mea', 'MEA (Bangkok area)']];
export const TARIFFS: [Settings['tariffMode'], Phrase][] = [['tou', 'TOU (by time)'], ['tiered', 'Normal (tiered)']];
