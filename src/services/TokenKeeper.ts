import { describeError } from '../util/SafeError';

export interface TokenKeeperDeps {
  now: () => number;
  expiresAt: () => number;
  reload: () => Promise<void>; // reads the stored token again; may update expiresAt
  canRefresh: () => boolean; // false: only read the stored token again, never renew it
  refresh: () => Promise<void>; // must update the value of expiresAt
  notify: (message: string) => Promise<void>;
  formatTime: (time: number) => string;
}

const REFRESH_BEFORE_MS = 30 * 60 * 1000;
const RELOAD_MS = 60 * 1000; // how often the stored token is read again when it may not be renewed here
const RETRY_AFTER_MS = [1, 5, 15].map((minutes) => minutes * 60 * 1000); // then every 15 minutes

const needsNewLogin = (error: any): boolean => ['login_required', 'invalid_grant'].includes(error?.response?.data?.error);

// Renews the access token shortly before it expires. After a failure it waits before trying again,
// and reports only the first failure and the recovery.
export const createTokenKeeper = (deps: TokenKeeperDeps) => {
  let refreshing: Promise<void> | null = null;
  let failures = 0;
  let retryAt = 0;
  let loginReported = false;

  const isFresh = (): boolean => deps.now() < deps.expiresAt() - REFRESH_BEFORE_MS;

  const reset = (): void => {
    failures = 0;
    retryAt = 0;
    loginReported = false;
  };

  const renew = async (): Promise<void> => {
    // The stored token may have been replaced, for example after a new login.
    try {
      await deps.reload();
    } catch (error: unknown) {
      console.error('Could not read the stored token:', describeError(error));
    }
    if (isFresh()) {
      if (failures) await deps.notify(`New token loaded. Expires at: ${deps.formatTime(deps.expiresAt())}`);
      reset();
      return;
    }

    if (!deps.canRefresh()) {
      retryAt = deps.now() + RELOAD_MS;
      return;
    }

    if (!failures) await deps.notify('Access token has expired → Refresh...');
    try {
      await deps.refresh();
    } catch (error: unknown) {
      const delay = RETRY_AFTER_MS[Math.min(failures, RETRY_AFTER_MS.length - 1)];
      failures++;
      retryAt = deps.now() + delay;
      const reason = `Token refresh failed: ${describeError(error)}`;
      console.error(`${reason} (attempt ${failures}, next in ${delay / 60000} min)`);
      if (failures === 1) await deps.notify(`${reason}\nTrying again after 1, 5, and then every 15 minutes.`);
      if (needsNewLogin(error) && !loginReported) {
        loginReported = true;
        await deps.notify('refresh_token is expired or invalid. Run the OAuth flow again (authorize in a browser) and put the new tokens in data/token.json; no restart is needed.');
      }
      return;
    }
    const attempts = failures + 1;
    reset();
    await deps.notify(`Refresh success!${attempts > 1 ? ` (attempt ${attempts})` : ''} Expires at: ${deps.formatTime(deps.expiresAt())}`);
  };

  // Rejects only when there is no usable token.
  const ensure = async (): Promise<void> => {
    if (isFresh()) return;
    if (deps.now() >= retryAt) {
      refreshing = refreshing ?? renew().finally(() => (refreshing = null));
      await refreshing;
    }
    // Until it really expires, the old token still works.
    if (deps.now() >= deps.expiresAt()) {
      if (!deps.canRefresh()) throw new Error('Access token expired, and token renewal is off; copy a valid access token into data/token.json');
      throw new Error(`Access token expired; next refresh attempt at ${deps.formatTime(retryAt)}`);
    }
  };
  return Object.assign(ensure, { getFailure: () => (failures ? { attempts: failures, retryAt } : null) });
};
