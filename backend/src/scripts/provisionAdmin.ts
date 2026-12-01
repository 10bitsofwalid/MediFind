// backend/src/scripts/provisionAdmin.ts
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

export interface ProvisionAdminInput {
  email: string;
  password: string;
  name?: string;
  phone?: string;
}

export interface ProvisionAdminResult {
  action: 'created' | 'rotated';
  email: string;
  role: 'ADMIN';
  status: 'active';
}

/**
 * Safely creates or rotates a restricted team administrator account.
 * Public HTTP registration cannot create administrators; only authorized
 * operators with database/secret-manager access may invoke this flow.
 * Never logs or returns password values.
 */
export async function provisionRestrictedAdmin(
  input: ProvisionAdminInput
): Promise<ProvisionAdminResult> {
  const cleanEmail = (input.email || '').trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('A valid ADMIN_EMAIL is required.');
  }

  if (/^demo[._-]/i.test(cleanEmail)) {
    throw new Error('Administrator accounts must use authorized team identities, not demo.* accounts.');
  }

  const validPassword = assertStrongProvisionedPassword(
    input.password,
    'ADMIN_PASSWORD',
    14
  );

  const hashedPassword = await bcrypt.hash(validPassword, 12);
  const now = new Date();
  const cleanName = (input.name || 'MediFind Platform Administrator').trim();

  const existing = await User.findOne({ email: cleanEmail });
  if (!existing) {
    await User.create({
      name: cleanName,
      email: cleanEmail,
      phone: input.phone ? input.phone.trim() : undefined,
      password: hashedPassword,
      passwordHash: hashedPassword,
      role: 'ADMIN',
      status: 'active',
      isSynthetic: false,
      isDemoData: false,
      demoSeedBatchId: null,
      demoExpiresAt: null,
      credentialsRotatedAt: now,
      tokenVersion: 0,
      createdAt: now,
      updatedAt: now,
    });
    return {
      action: 'created',
      email: cleanEmail,
      role: 'ADMIN',
      status: 'active',
    };
  }

  await User.updateOne(
    { _id: existing._id },
    {
      $set: {
        name: cleanName,
        role: 'ADMIN',
        status: 'active',
        password: hashedPassword,
        passwordHash: hashedPassword,
        isSynthetic: false,
        isDemoData: false,
        demoSeedBatchId: null,
        demoExpiresAt: null,
        disabledAt: null,
        disabledReason: null,
        credentialsRotatedAt: now,
        updatedAt: now,
      },
      $inc: { tokenVersion: 1 },
    }
  );

  return {
    action: 'rotated',
    email: cleanEmail,
    role: 'ADMIN',
    status: 'active',
  };
}

async function runCli(): Promise<void> {
  dotenv.config({ quiet: true } as any);
  const mongoUri = (process.env.MONGODB_URI || '').trim();
  if (!mongoUri) {
    throw new Error('MONGODB_URI is required.');
  }

  const nodeEnv = normalizeNodeEnv(process.env.NODE_ENV);
  const dbName = parseMongoDatabaseName(mongoUri) || 'unknown';

  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });
  try {
    const result = await provisionRestrictedAdmin({
      email: process.env.ADMIN_EMAIL || '',
      password: process.env.ADMIN_PASSWORD || '',
      name: process.env.ADMIN_NAME,
      phone: process.env.ADMIN_PHONE,
    });

    console.log(
      `[AdminProvision] ${result.action.toUpperCase()} restricted ADMIN account (${result.email}) in "${dbName}" (env: ${nodeEnv}).`
    );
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
      console.error(`[AdminProvision Error] ${sanitizeConnectionError(err)}`);
      process.exit(1);
    });
}
