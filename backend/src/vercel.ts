// backend/src/vercel.ts
import type { Request, Response } from 'express';
import app from './server';
import {
  connectAndVerifyDatabase,
  isDatabaseConnected,
  isDatabaseOperational,
} from './config/database';
import {
  hasMongoUriPlaceholder,
  isFailClosedEnvironment,
  sanitizeConnectionError,
  validateEnvironment,
} from './config/env';
import { ensureDefaultDevAdmin } from './controllers/authController';

let connectionPromise: Promise<void> | null = null;

async function ensureServerlessDatabaseReady(): Promise<void> {
  if (isDatabaseOperational()) {
    return;
  }

  const envConfig = validateEnvironment();
  if (hasMongoUriPlaceholder(envConfig.mongoUri)) {
    if (envConfig.isFailClosed) {
      throw new Error('MONGODB_URI contains an unreplaced placeholder.');
    }
    await ensureDefaultDevAdmin().catch(() => undefined);
    return;
  }

  if (!connectionPromise || !isDatabaseConnected()) {
    connectionPromise = (async () => {
      try {
        await connectAndVerifyDatabase(envConfig.mongoUri, {
          serverSelectionTimeoutMS: 8000,
          maxPoolSize: 10,
          minPoolSize: 0,
        });
        await ensureDefaultDevAdmin().catch(() => undefined);
      } catch (err) {
        connectionPromise = null;
        throw err;
      }
    })();
  }

  await connectionPromise;
}

export default async function handler(req: Request, res: Response): Promise<void> {
  try {
    await ensureServerlessDatabaseReady();
  } catch (err) {
    const safeMsg = sanitizeConnectionError(err);
    if (isFailClosedEnvironment()) {
      console.error(`[Vercel Serverless] Database connection error: ${safeMsg}`);
    } else {
      console.warn(`[Vercel Serverless] Running without MongoDB: ${safeMsg}`);
    }
    // Let /health, /ready, and requireDatabaseReady handle fail-closed 503 responses gracefully
  }

  app(req, res);
}
