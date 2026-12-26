import { prefersReducedMotion, Tween } from 'svelte/motion';

// Numbers glide to their new value; anything else, such as null or a flag, changes at once.
const between = <T extends object>(from: T, to: T) => (progress: number): T =>
  Object.fromEntries(Object.entries(to).map(([key, end]) => {
    const start = (from as Record<string, unknown>)[key];
    return [key, typeof start === 'number' && typeof end === 'number' ? start + (end - start) * progress : end];
  })) as T;

export const smooth = <T extends object>(read: () => T): Tween<T> =>
  Tween.of(read, { duration: () => (prefersReducedMotion.current ? 0 : 700), easing: (t) => 1 - (1 - t) ** 3, interpolate: between });
