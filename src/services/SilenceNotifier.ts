export interface Source {
  name: string;
  seen: number | null; // time of the last data; null if there is none
  expected?: boolean; // report it even if it never delivered data since the start
  paused?: boolean; // silence is normal now, or already explained by another source
}

export const SILENT_MS = 5 * 60 * 1000;
const RETRY_AFTER_MS = 60000;
// A longer gap between two checks means that this computer slept, not that the devices were silent.
const MAX_CHECK_GAP_MS = 2 * 60 * 1000;

interface State { lastSeen: number | null; silentSince: number | null }

// Sends one message when sources stop delivering data and one when they are back.
// Sources that change together share a message.
export const createSilenceNotifier = (notify: (message: string) => Promise<boolean>) => {
  const states = new Map<string, State>();
  let sending = false;
  let retryAt = 0;
  let lastCheck: number | null = null;

  return async (sources: Source[], now: number): Promise<void> => {
    const slept = lastCheck !== null && now - lastCheck > MAX_CHECK_GAP_MS;
    lastCheck = now;

    const silent: { state: State; name: string }[] = [];
    const back: { state: State; name: string; minutes: number }[] = [];
    for (const { name, seen, expected, paused } of sources) {
      const state = states.get(name) ?? { lastSeen: expected ? now : null, silentSince: null };
      states.set(name, state);
      if (seen !== null) state.lastSeen = Math.max(seen, state.lastSeen ?? 0);
      if (state.silentSince !== null) {
        if (state.lastSeen !== null && state.lastSeen > state.silentSince) {
          back.push({ state, name, minutes: Math.round((state.lastSeen - state.silentSince) / 60000) });
        }
        continue;
      }
      if (state.lastSeen === null) continue;
      if (paused || slept) state.lastSeen = now;
      else if (now - state.lastSeen >= SILENT_MS) silent.push({ state, name });
    }
    if ((!silent.length && !back.length) || sending || now < retryAt) return;

    sending = true;
    const lines = [
      ...(silent.length ? [`⚠️ No data for ${SILENT_MS / 60000} minutes: ${silent.map(({ name }) => name).join(', ')}`] : []),
      ...(back.length ? [`✅ Data is back: ${back.map(({ name, minutes }) => `${name} (after ${minutes} min)`).join(', ')}`] : []),
    ];
    const sent = await notify(lines.join('\n')).catch(() => false);
    sending = false;
    if (!sent) {
      retryAt = now + RETRY_AFTER_MS;
      return;
    }
    for (const { state } of silent) state.silentSince = state.lastSeen;
    for (const { state } of back) state.silentSince = null;
  };
};
