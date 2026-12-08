// backend/src/config/serverlessDb.ts
import mongoose from 'mongoose';
import {
  connectAndVerifyDatabase,
  isDatabaseConnected,
  isDatabaseOperational,
} from './database';
import {
  hasMongoUriPlaceholder,
  validateEnvironment,
} from './env';
import { ensureDefaultDevAdmin } from '../controllers/authController';

mongoose.set('strictQuery', true);

let connectionPromise: Promise<void> | null = null;
let isConnecting = false;

export async function ensureServerlessDatabaseReady(): Promise<void> {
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

  if (!connectionPromise || (!isConnecting && !isDatabaseConnected())) {
    isConnecting = true;
    connectionPromise = (async () => {
      try {
        await connectAndVerifyDatabase(envConfig.mongoUri, {
          serverSelectionTimeoutMS: 5000,
          maxPoolSize: 5,
          minPoolSize: 0,
        });
        await ensureDefaultDevAdmin().catch(() => undefined);
      } catch (err) {
        connectionPromise = null;
        throw err;
      } finally {
        isConnecting = false;
      }
    })();
  }

  await connectionPromise;
}
