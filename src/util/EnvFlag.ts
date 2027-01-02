// An on/off environment variable. Anything else, such as a typing error, gives the default.
export const readFlag = (value: string | undefined, fallback: boolean): boolean => {
  const text = (value ?? '').trim().toLowerCase();
  if (['true', '1', 'on', 'yes'].includes(text)) return true;
  if (['false', '0', 'off', 'no'].includes(text)) return false;
  return fallback;
};
