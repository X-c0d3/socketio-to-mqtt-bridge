import { locale, t } from './i18n.svelte';
export const STALE_MS = 60000;

export const fixed = (value: number | null | undefined, digits = 1): string =>
  value === null || value === undefined || !Number.isFinite(value) ? '–' : value.toFixed(digits);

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

export const bangkokHour = (time: number): number => Number(inBangkok({ hour: 'numeric', hourCycle: 'h23' }, time));
export const isBangkokWeekend = (time: number): boolean => ['Sat', 'Sun'].includes(inBangkok({ weekday: 'short' }, time));
