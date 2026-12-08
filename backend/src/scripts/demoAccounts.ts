// backend/src/scripts/demoAccounts.ts
import bcrypt from 'bcrypt';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { User } from '../models/User';
import {
  normalizeNodeEnv,
  parseMongoDatabaseName,
  sanitizeConnectionError,
} from '../config/env';
import { assertStrongProvisionedPassword } from '../utils/accountSecurity';
import { SeedSafetyError } from './seedSafety';
import { invalidateUserAuthCache } from '../utils/authCache';

export interface DemoAccountStatusItem {
  email: string;
  role: string;
  status: string;
  demoSeedBatchId: string | null;
  demoExpiresAt: string | null;
  isExpired: boolean;
  credentialsRotatedAt: string | null;
}

export interface DemoLifecycleFilter {
  email?: string;
  batchId?: string;
}

function buildDemoUserQuery(filter: DemoLifecycleFilter = {}): Record<string, unknown> {
  const query: Record<string, unknown> = { isDemoData: true };
  if (filter.email && filter.email.trim()) {
    query.email = filter.email.trim().toLowerCase();
  }
  if (filter.batchId && filter.batchId.trim()) {
    query.demoSeedBatchId = filter.batchId.trim();
  }
  return query;
}

/**
 * Lists non-sensitive lifecycle metadata for seeded demo accounts.
 * Never returns passwords or password hashes.
 */
export async function listDemoAccountStatus(
  filter: DemoLifecycleFilter = {}
): Promise<DemoAccountStatusItem[]> {
  const nowMs = Date.now();
  const docs = await User.find(buildDemoUserQuery(filter))
    .select('email role status demoSeedBatchId demoExpiresAt credentialsRotatedAt')
    .sort({ email: 1 })
    .lean();

  return docs.map((u) => {
    const expiresDate = u.demoExpiresAt ? new Date(u.demoExpiresAt) : null;
    const isExpired = expiresDate ? expiresDate.getTime() <= nowMs : false;
    return {
      email: u.email,
      role: String(u.role),
      status: String(u.status),
      demoSeedBatchId: u.demoSeedBatchId ?? null,
      demoExpiresAt: expiresDate ? expiresDate.toISOString() : null,
      isExpired,
      credentialsRotatedAt: u.credentialsRotatedAt
        ? new Date(u.credentialsRotatedAt).toISOString()
        : null,
    };
  });
}

/**
 * Disables matching demo accounts and increments tokenVersion to revoke active JWTs.
 */
export async function disableDemoAccounts(
  filter: DemoLifecycleFilter = {},
  reason: string = 'Disabled by staging operator before sharing or after demo window.'
): Promise<{ matchedCount: number; modifiedCount: number }> {
  const now = new Date();
  const res = await User.updateMany(buildDemoUserQuery(filter), {
    $set: {
      status: 'disabled',
      disabledAt: now,
      disabledReason: reason.trim(),
      updatedAt: now,
    },
    $inc: { tokenVersion: 1 },
  });

  invalidateUserAuthCache();

  return {
    matchedCount: res.matchedCount ?? 0,
    modifiedCount: res.modifiedCount ?? 0,
  };
}

/**
 * Expires matching demo accounts immediately and revokes active JWTs.
 */
export async function expireDemoAccounts(
  filter: DemoLifecycleFilter = {},
  expiredAt: Date = new Date(Date.now() - 1000)
): Promise<{ matchedCount: number; modifiedCount: number }> {
  const now = new Date();
  const res = await User.updateMany(buildDemoUserQuery(filter), {
    $set: {
      demoExpiresAt: expiredAt,
      updatedAt: now,
    },
    $inc: { tokenVersion: 1 },
  });

  invalidateUserAuthCache();

  return {
    matchedCount: res.matchedCount ?? 0,
    modifiedCount: res.modifiedCount ?? 0,
  };
}

/**
 * Rotates a single demo account's password using a strong caller-supplied credential,
 * revoking all prior JWT sessions. Never prints or logs the password.
 */
export async function rotateDemoAccountCredential(options: {
  email: string;
  newPassword: string;
  extendTtlHours?: number;
  reactivate?: boolean;
}): Promise<{ email: string; credentialsRotatedAt: string; demoExpiresAt: string | null }> {
  const cleanEmail = (options.email || '').trim().toLowerCase();
  if (!cleanEmail) {
    throw new SeedSafetyError('INVALID_EMAIL', 'A demo account --email is required for rotation.');
  }

  const validatedPassword = assertStrongProvisionedPassword(
    options.newPassword,
    'DEMO_NEW_PASSWORD',
    12
  );

  const user = await User.findOne({ email: cleanEmail, isDemoData: true });
  if (!user) {
    throw new SeedSafetyError(
      'DEMO_ACCOUNT_NOT_FOUND',
      `No demo account found for ${cleanEmail}.`
    );
  }

  const hashedPassword = await bcrypt.hash(validatedPassword, 10);
  const now = new Date();
  const updateSet: Record<string, unknown> = {
    password: hashedPassword,
    passwordHash: hashedPassword,
    credentialsRotatedAt: now,
    updatedAt: now,
  };

  let nextExpires: Date | null = user.demoExpiresAt ? new Date(user.demoExpiresAt) : null;
  if (typeof options.extendTtlHours === 'number' && Number.isFinite(options.extendTtlHours) && options.extendTtlHours > 0) {
    nextExpires = new Date(now.getTime() + options.extendTtlHours * 60 * 60 * 1000);
    updateSet.demoExpiresAt = nextExpires;
  }

  if (options.reactivate) {
    updateSet.status = 'active';
    updateSet.disabledAt = null;
    updateSet.disabledReason = null;
  }

  await User.updateOne(
    { _id: user._id },
    {
      $set: updateSet,
      $inc: { tokenVersion: 1 },
    }
  );

  invalidateUserAuthCache(String(user._id));

  return {
    email: cleanEmail,
    credentialsRotatedAt: now.toISOString(),
    demoExpiresAt: nextExpires ? nextExpires.toISOString() : null,
  };
}

function getArgValue(argv: string[], name: string): string | undefined {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith(`${name}=`)) {
      return arg.slice(name.length + 1);
    }
    if (arg === name && i + 1 < argv.length) {
      return argv[i + 1];
    }
  }
  return undefined;
}

async function runCli(): Promise<void> {
  dotenv.config({ quiet: true } as any);
  const argv = process.argv.slice(2);
  const nodeEnv = normalizeNodeEnv(process.env.NODE_ENV);
  if (nodeEnv === 'production') {
    throw new SeedSafetyError(
      'PRODUCTION_FORBIDDEN',
      'Demo account lifecycle operations are strictly forbidden in production.'
    );
  }

  const mongoUri = (process.env.MONGODB_URI || '').trim();
  if (!mongoUri) {
    throw new SeedSafetyError('MISSING_MONGODB_URI', 'MONGODB_URI is required.');
  }

  const email = getArgValue(argv, '--email');
  const batchId = getArgValue(argv, '--batch-id');
  const reason = getArgValue(argv, '--reason');
  const ttlRaw = getArgValue(argv, '--ttl-hours');
  const ttlHours = ttlRaw ? Number.parseFloat(ttlRaw) : undefined;
  const reactivate = argv.includes('--reactivate');

  const dbName = parseMongoDatabaseName(mongoUri) || 'unknown';
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });

  try {
    if (argv.includes('--disable')) {
      const res = await disableDemoAccounts({ email, batchId }, reason);
      console.log(
        `[DemoLifecycle] Disabled demo accounts in "${dbName}": matched=${res.matchedCount}, modified=${res.modifiedCount}`
      );
      return;
    }

    if (argv.includes('--expire')) {
      const res = await expireDemoAccounts({ email, batchId });
      console.log(
        `[DemoLifecycle] Expired demo accounts in "${dbName}": matched=${res.matchedCount}, modified=${res.modifiedCount}`
      );
      return;
    }

    if (argv.includes('--rotate')) {
      const res = await rotateDemoAccountCredential({
        email: email || '',
        newPassword: process.env.DEMO_NEW_PASSWORD || '',
        extendTtlHours: ttlHours,
        reactivate,
      });
      console.log(
        `[DemoLifecycle] Rotated credentials for ${res.email} at ${res.credentialsRotatedAt} (expires: ${res.demoExpiresAt || 'unchanged'}).`
      );
      return;
    }

    const items = await listDemoAccountStatus({ email, batchId });
    console.log(`[DemoLifecycle] Demo accounts in "${dbName}" (${items.length}):`);
    for (const item of items) {
      console.log(
        `  - ${item.email} | role=${item.role} | status=${item.status} | expired=${item.isExpired} | expiresAt=${item.demoExpiresAt || 'none'}`
      );
    }
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
}

if (require.main === module) {
  runCli()
    .then(() => process.exit(0))
    .catch((err: unknown) => {
      console.error(`[DemoLifecycle Error] ${sanitizeConnectionError(err)}`);
      process.exit(1);
    });
}
