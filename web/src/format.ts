import { locale, t } from './i18n.svelte';
export const STALE_MS = 60000;
export const SLOW_MS = 20000; // several missed readings; not yet offline

export const fixed = (value: number | null | undefined, digits = 1): string =>
  value === null || value === undefined || !Number.isFinite(value) ? '–' : value.toFixed(digits);

// Colour class for a temperature: good, then warm, then hot.
export const heat = (celsius: number | null, warm: number, hot: number): string =>
  celsius === null || !Number.isFinite(celsius) ? 't-idle' : celsius >= hot ? 't-bad' : celsius >= warm ? 't-warn' : 't-good';

export const uptime = (seconds: number): string => {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days) return t('{days}d {hours}h', { days, hours });
  return hours ? t('{hours}h {minutes}m', { hours, minutes }) : t('{minutes}m', { minutes });
};

const inBangkok = (options: Intl.DateTimeFormatOptions, time: number) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Bangkok', ...options }).format(time);

export const dayTime = (time: number): string =>
  new Intl.DateTimeFormat(locale.language === 'th' ? 'th-TH' : 'en-GB', {
    timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(time);

// Same form as the times that the devices send themselves.
export const fullTime = (time: number): string =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).format(time).replace(',', '');

export const bangkokHour = (time: number): number => Number(inBangkok({ hour: 'numeric', hourCycle: 'h23' }, time));
export const isBangkokWeekend = (time: number): boolean => ['Sat', 'Sun'].includes(inBangkok({ weekday: 'short' }, time));
