// backend/src/utils/accountSecurity.ts
import { AuthorizationError } from '../auth/ownership';
import { normalizeNodeEnv } from '../config/env';

export interface AccountAuthState {
  email?: string;
  status?: string;
  isSynthetic?: boolean;
  isDemoData?: boolean;
  demoSeedBatchId?: string | null;
  demoExpiresAt?: Date | string | null;
  tokenVersion?: number;
}

const DISALLOWED_DEMO_PASSWORDS = new Set([
  'medifind2026!demo',
  'safedemopassword2026!',
  'safedemoadminpassword2026!',
  'password123!',
  'password123',
  'admin123456',
  'changeme1234',
]);

/**
 * Returns true if the account represents synthetic/demo credentials.
 */
export function isDemoAccount(user: AccountAuthState | null | undefined): boolean {
  if (!user) return false;
  if (user.isSynthetic === true || user.isDemoData === true) return true;
  if (typeof user.demoSeedBatchId === 'string' && user.demoSeedBatchId.trim().length > 0) {
    return true;
  }
  const email = (user.email || '').trim().toLowerCase();
  return /^demo[._-]/i.test(email);
}

/**
 * Returns true if a demo account's expiration timestamp has passed.
 */
export function isDemoAccountExpired(
  user: AccountAuthState | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!user || !user.demoExpiresAt) return false;
  const expiresMs = new Date(user.demoExpiresAt).getTime();
  if (!Number.isFinite(expiresMs)) return true;
  return expiresMs <= nowMs;
}

/**
 * Enforces environment, account status, and demo expiration checks for authentication and active sessions.
 */
export function assertUserCanAuthenticate(
  user: AccountAuthState,
  rawNodeEnv: string | undefined = process.env.NODE_ENV
): void {
  const nodeEnv = normalizeNodeEnv(rawNodeEnv);

  if (nodeEnv === 'production' && isDemoAccount(user)) {
    throw new AuthorizationError(
      'Demo accounts cannot authenticate in production.',
      'DEMO_ACCOUNT_FORBIDDEN',
      403
    );
  }

  const status = (user.status || 'active').trim().toLowerCase();
  if (status === 'disabled') {
    throw new AuthorizationError(
      'This account has been disabled.',
      'ACCOUNT_DISABLED',
      403
    );
  }
  if (status === 'suspended') {
    throw new AuthorizationError(
      'This account has been suspended. Please contact MediFind Compliance.',
      'ACCOUNT_SUSPENDED',
      403
    );
  }
  if (status === 'blocked') {
    throw new AuthorizationError(
      'Your account has been suspended. Please contact support.',
      'ACCOUNT_BLOCKED',
      403
    );
  }
  if (status === 'pending') {
    throw new AuthorizationError(
      'This account is pending activation.',
      'ACCOUNT_PENDING',
      403
    );
  }

  if (isDemoAccountExpired(user)) {
    throw new AuthorizationError(
      'This demo account has expired and can no longer authenticate.',
      'DEMO_ACCOUNT_EXPIRED',
      403
    );
  }
}

/**
 * Validates that a provisioned demo or admin credential meets strength requirements
 * and does not reuse known hardcoded or weak passwords.
 */
export function assertStrongProvisionedPassword(
  password: string | undefined,
  label: string,
  minLength: number = 12
): string {
  const value = (password || '').trim();
  if (!value) {
    throw new Error(`${label} is required.`);
  }
  if (value.length < minLength) {
    throw new Error(`${label} must be at least ${minLength} characters.`);
  }
  if (DISALLOWED_DEMO_PASSWORDS.has(value.toLowerCase())) {
    throw new Error(`${label} must not use a known exposed or default demo password.`);
  }

  let classes = 0;
  if (/[a-z]/.test(value)) classes += 1;
  if (/[A-Z]/.test(value)) classes += 1;
  if (/[0-9]/.test(value)) classes += 1;
  if (/[^a-zA-Z0-9]/.test(value)) classes += 1;
  if (classes < 3) {
    throw new Error(
      `${label} must include at least 3 character classes (uppercase, lowercase, digits, symbols).`
    );
  }

  return value;
}
