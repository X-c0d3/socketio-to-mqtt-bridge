import { randomBytes } from 'crypto';
import { isPassword } from '../util/PasswordHash';

const SESSION_MS = 7 * 24 * 3600 * 1000;
const MAX_FAILURES = 5;
const LOCK_MS = 60000;
const MAX_TRACKED = 1000;

export type LoginResult = { token: string } | { error: 'locked' | 'wrong' };

export class Auth {
  private readonly sessions = new Map<string, number>();
  private readonly failures = new Map<string, { count: number; until: number }>();

  // The hash is read each time: '' means that no login is needed.
  constructor(private readonly getHash: () => string, private readonly now: () => number = Date.now) {}

  isEnabled(): boolean {
    return !!this.getHash();
  }

  // After a new password everybody has to log in again.
  clear(): void {
    this.sessions.clear();
  }

  login(password: string, ip: string): LoginResult {
    const now = this.now();
    let failure = this.failures.get(ip);
    if (failure && failure.until <= now) {
      this.failures.delete(ip);
      failure = undefined;
    }
    if (failure && failure.count >= MAX_FAILURES) return { error: 'locked' };

    if (!isPassword(password, this.getHash())) {
      if (this.failures.size >= MAX_TRACKED) this.failures.clear();
      this.failures.set(ip, { count: (failure?.count ?? 0) + 1, until: now + LOCK_MS });
      return { error: 'wrong' };
    }

    this.failures.delete(ip);
    for (const [token, expiresAt] of this.sessions) if (expiresAt <= now) this.sessions.delete(token);
    const token = randomBytes(32).toString('hex');
    this.sessions.set(token, now + SESSION_MS);
    return { token };
  }

  isValid(token: string | undefined): boolean {
    return !!token && (this.sessions.get(token) ?? 0) > this.now();
  }

  logout(token: string): void {
    this.sessions.delete(token);
  }
}
