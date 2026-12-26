export type MaxSkyValues = Record<string, number | string>;

// The MaxSky solar charger is published by another device as {"pv1_power":{"value":"1.314","unit":"kW"},…}.
// Returns the plain values, with numbers as numbers, or null when the message is not usable.
export const parseMaxSky = (message: string): MaxSkyValues | null => {
  let raw: unknown;
  try {
    raw = JSON.parse(message);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const values: MaxSkyValues = {};
  for (const [key, item] of Object.entries(raw)) {
    const value = (item as { value?: unknown } | null)?.value;
    if (typeof value !== 'string' && typeof value !== 'number') continue;
    const text = String(value).trim();
    values[key] = text !== '' && Number.isFinite(Number(text)) ? Number(text) : text;
  }
  return Object.keys(values).length ? values : null;
};
