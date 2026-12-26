const RETRY_AFTER_MS = 60000;
const REARM_MARGIN = 5; // %; a charge that wavers around the level is still the same drop

// Notifies once when the charge drops to the given level, and again only after it has recovered well above it.
// The charge must first be seen above the level, so a restart, midnight, or a changed setting next to an
// already low battery stays silent. A message that could not be sent is tried again.
export const createLowBatteryNotifier = (notify: (message: string) => Promise<boolean>) => {
  let armed = false;
  let sending = false;
  let retryAt = 0;
  let lastLevel: number | null = null;

  // A level of 0 turns the alert off.
  return async (soc: unknown, level: number, now: number): Promise<void> => {
    if (typeof soc !== 'number' || !Number.isFinite(soc) || soc < 0 || soc > 100) return;
    if (level !== lastLevel) {
      lastLevel = level;
      armed = soc > level;
      retryAt = 0;
    }
    if (level <= 0) return;
    if (soc >= level + REARM_MARGIN) armed = true;
    if (soc > level || !armed || sending || now < retryAt) return;

    sending = true;
    const sent = await notify(`🪫 Home battery has dropped to ${soc}% (alert level ${level}%)`).catch(() => false);
    sending = false;
    if (sent) armed = false;
    else retryAt = now + RETRY_AFTER_MS;
  };
};
