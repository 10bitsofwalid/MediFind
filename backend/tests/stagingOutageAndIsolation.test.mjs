// backend/tests/stagingOutageAndIsolation.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

import server from '../dist/server.js';
import { createTestClient } from './testClient.mjs';
import {
  connectAndVerifyDatabase,
  resetDatabaseReadiness,
  verifyDatabaseReadiness,
} from '../dist/config/database.js';
import { Medicine } from '../dist/models/Medicine.js';
import { Pharmacy } from '../dist/models/Pharmacy.js';
import { User } from '../dist/models/User.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendDir = path.resolve(__dirname, '..');
const serverScriptPath = path.join(backendDir, 'dist', 'server.js');
const seedScriptPath = path.join(backendDir, 'dist', 'scripts', 'seed.js');

const app = server.default || server;
const request = createTestClient(app);

const STRONG_STAGING_SECRET = 'Stg_9xK2mP7qR4vW8zB3nL6cF1jH5tY0dA2e';

function runServerSubprocess(envOverrides) {
  return spawnSync(process.execPath, [serverScriptPath], {
    cwd: backendDir,
    encoding: 'utf8',
    timeout: 8000,
    env: {
      ...process.env,
      ...envOverrides,
    },
  });
}

function runSeedSubprocess(args, envOverrides) {
  return spawnSync(process.execPath, [seedScriptPath, ...args], {
    cwd: backendDir,
    encoding: 'utf8',
    timeout: 8000,
    env: {
      ...process.env,
      ...envOverrides,
    },
  });
}

test('Staging server startup fails closed on missing, insecure, or production-reused config without leaking secrets', () => {
  const cases = [
    {
      name: 'missing MONGODB_URI',
      env: {
        NODE_ENV: 'staging',
        MONGODB_URI: '',
        JWT_SECRET: STRONG_STAGING_SECRET,
      },
      expectedPattern: /Explicit MONGODB_URI is required/i,
    },
    {
      name: 'default local medifind DB',
      env: {
        NODE_ENV: 'staging',
        MONGODB_URI: 'mongodb://stg_user:TopSecretPass99@127.0.0.1:27017/medifind',
        JWT_SECRET: STRONG_STAGING_SECRET,
      },
      expectedPattern: /not isolated/i,
    },
    {
      name: 'production DB name',
      env: {
        NODE_ENV: 'staging',
        MONGODB_URI: 'mongodb+srv://stg_user:TopSecretPass99@stg-cluster.example.net/medifind_prod',
        JWT_SECRET: STRONG_STAGING_SECRET,
      },
      expectedPattern: /production/i,
    },
    {
      name: 'production URI reuse',
      env: {
        NODE_ENV: 'staging',
        MONGODB_URI: 'mongodb+srv://stg_user:TopSecretPass99@stg-cluster.example.net/medifind_staging',
        PRODUCTION_MONGODB_URI:
          'mongodb+srv://stg_user:TopSecretPass99@stg-cluster.example.net/medifind_staging',
        JWT_SECRET: STRONG_STAGING_SECRET,
      },
      expectedPattern: /cannot match the production/i,
    },
    {
      name: 'weak JWT_SECRET',
      env: {
        NODE_ENV: 'staging',
        MONGODB_URI: 'mongodb+srv://stg_user:TopSecretPass99@stg-cluster.example.net/medifind_staging',
        JWT_SECRET: 'replace_with_secure_random_jwt_secret_in_staging',
      },
      expectedPattern: /JWT_SECRET/i,
    },
    {
      name: 'ALLOW_SYNTHETIC_FALLBACK=true',
      env: {
        NODE_ENV: 'staging',
        MONGODB_URI: 'mongodb+srv://stg_user:TopSecretPass99@stg-cluster.example.net/medifind_staging',
        JWT_SECRET: STRONG_STAGING_SECRET,
        ALLOW_SYNTHETIC_FALLBACK: 'true',
      },
      expectedPattern: /prohibited in staging/i,
    },
  ];

  for (const tc of cases) {
    const res = runServerSubprocess(tc.env);
    assert.notEqual(res.status, 0, `Expected non-zero exit for ${tc.name}`);
    const combined = `${res.stdout}\n${res.stderr}`;
    assert.match(combined, tc.expectedPattern, `Expected error message for ${tc.name}`);
    assert.equal(combined.includes('TopSecretPass99'), false, `Password leaked in ${tc.name}`);
    assert.equal(combined.includes('stg_user'), false, `Username leaked in ${tc.name}`);
    assert.equal(combined.includes('mongodb://'), false, `URI leaked in ${tc.name}`);
    assert.equal(combined.includes('mongodb+srv://'), false, `SRV URI leaked in ${tc.name}`);
    assert.equal(combined.includes(STRONG_STAGING_SECRET), false, `JWT secret leaked in ${tc.name}`);
  }
});

test('Seed tooling enforces staging isolation while preserving separate demo reset guards', () => {
  const prodSeed = runSeedSubprocess([], {
    NODE_ENV: 'staging',
    MONGODB_URI: 'mongodb://stg_user:SeedSecret99@127.0.0.1:29999/medifind_prod',
  });
  assert.notEqual(prodSeed.status, 0);
  assert.equal(prodSeed.stderr.includes('SeedSecret99'), false);

  const stagingResetRefused = runSeedSubprocess(['--reset'], {
    NODE_ENV: 'staging',
    MONGODB_URI: 'mongodb://stg_user:SeedSecret99@127.0.0.1:29999/medifind_staging',
    ALLOW_DEMO_RESET: 'true',
  });
  assert.notEqual(stagingResetRefused.status, 0);
  assert.match(stagingResetRefused.stderr, /unapproved database/i);
  assert.equal(stagingResetRefused.stderr.includes('SeedSecret99'), false);
});

test('Compiled server staging outage test: readiness fails, reads/writes blocked, no synthetic fallback, and recovery restores readiness', async () => {
  const originalEnv = { ...process.env };
  const mongod = await MongoMemoryServer.create({
    instance: { dbName: 'medifind_staging_outage_test' },
  });
  const stagingUri = mongod.getUri('medifind_staging_outage_test');

  try {
    process.env.NODE_ENV = 'staging';
    process.env.MONGODB_URI = stagingUri;
    process.env.JWT_SECRET = STRONG_STAGING_SECRET;
    resetDatabaseReadiness();

    await connectAndVerifyDatabase(stagingUri);

    const readyConnected = await request.get('/api/ready');
    assert.equal(readyConnected.status, 200);
    assert.equal(readyConnected.body.ready, true);
    assert.equal(readyConnected.body.env, 'staging');
    assert.equal(readyConnected.body.database, 'connected');

    // Register & submit application while connected
    const regRes = await request.post('/api/auth/register').send({
      name: 'Outage Test Owner',
      email: 'outage.owner@medifind.example',
      password: 'OutageOwnerPass2026!',
      role: 'PHARMACY',
    });
    assert.equal(regRes.status, 201);
    const token = regRes.body.token;
    assert.ok(token);

    await Medicine.create({
      id: 'med_outage_check_1',
      name: 'Outage Check Med',
      brandName: 'Outage Check Med',
      genericName: 'Acetaminophen',
      form: 'Tablet',
      dosageForm: 'Tablet',
      strength: '500mg',
      active: true,
    });

    // Empty search must not fall back to synthetic medicines
    const emptyRes = await request.get('/api/medicines?q=Napa');
    assert.equal(emptyRes.status, 200);
    assert.equal(emptyRes.body.data.length, 0);

    // Mock session token must be rejected in staging
    const mockTokenRes = await request
      .get('/api/owner/pharmacy')
      .set({ Authorization: 'Bearer local_session_673e1a0b1234567890111111' });
    assert.equal(mockTokenRes.status, 401);

    // Deliberately disconnect MongoDB
    await mongoose.disconnect();

    const livenessOutage = await request.get('/api/health');
    assert.equal(livenessOutage.status, 200);
    assert.equal(livenessOutage.body.env, 'staging');
    assert.equal(livenessOutage.body.mode, 'unavailable');
    assert.equal(livenessOutage.body.database, 'disconnected');
    assert.equal(livenessOutage.body.ready, false);

    const readinessOutage = await request.get('/api/ready');
    assert.equal(readinessOutage.status, 503);
    assert.equal(readinessOutage.body.ready, false);
    assert.equal(readinessOutage.body.code, 'DATABASE_UNAVAILABLE');

    const readOutage = await request.get('/api/medicines?q=Outage');
    assert.equal(readOutage.status, 503);
    assert.equal(readOutage.body.error.code, 'DATABASE_UNAVAILABLE');

    const availOutage = await request.get('/api/availability/search?query=Outage');
    assert.equal(availOutage.status, 503);
    assert.equal(availOutage.body.error.code, 'DATABASE_UNAVAILABLE');

    const writeRegOutage = await request.post('/api/auth/register').send({
      name: 'Blocked User',
      email: 'blocked.outage@medifind.example',
      password: 'OutagePassword2026!',
    });
    assert.equal(writeRegOutage.status, 503);
    assert.equal(writeRegOutage.body.error.code, 'DATABASE_UNAVAILABLE');

    const writeOutage = await request
      .post('/api/owner/pharmacy-applications')
      .set({ Authorization: `Bearer ${token}` })
      .send({ name: 'Blocked Outage Pharmacy' });
    assert.equal(writeOutage.status, 503);
    assert.equal(writeOutage.body.error.code, 'DATABASE_UNAVAILABLE');

    const writeInvOutage = await request
      .post('/api/owner/inventory')
      .set({ Authorization: `Bearer ${token}` })
      .send({ medicineId: 'med_outage_check_1', status: 'available', quantity: 5 });
    assert.equal(writeInvOutage.status, 503);
    assert.equal(writeInvOutage.body.error.code, 'DATABASE_UNAVAILABLE');

    const writeSettingsOutage = await request
      .patch('/api/admin/settings/quality-thresholds')
      .send({ staleThresholdHours: 12 });
    assert.equal(writeSettingsOutage.status, 503);
    assert.equal(writeSettingsOutage.body.error.code, 'DATABASE_UNAVAILABLE');

    // Reconnect without running startup checks yet -> readiness still 503
    await mongoose.connect(stagingUri);
    const unverifiedRecovery = await request.get('/api/ready');
    assert.equal(unverifiedRecovery.status, 503);
    assert.equal(unverifiedRecovery.body.ready, false);
    assert.equal(unverifiedRecovery.body.checks.indexes, 'pending');
    assert.equal(unverifiedRecovery.body.checks.startup, 'incomplete');

    // Run verification checks -> readiness restored
    await verifyDatabaseReadiness();
    const verifiedRecovery = await request.get('/api/ready');
    assert.equal(verifiedRecovery.status, 200);
    assert.equal(verifiedRecovery.body.ready, true);
    assert.equal(verifiedRecovery.body.checks.indexes, 'ready');

    // Confirm no write was accepted during outage
    assert.equal(await Pharmacy.countDocuments({}), 0);
    assert.equal(await User.countDocuments({}), 1);

    const recoveredMed = await request.get('/api/medicines?q=Outage');
    assert.equal(recoveredMed.status, 200);
    assert.equal(recoveredMed.body.data.length, 1);
    assert.equal(recoveredMed.body.data[0].name, 'Outage Check Med');

    // Ensure response payloads never expose credentials or secrets
    const serialized = JSON.stringify([
      livenessOutage.body,
      readinessOutage.body,
      readOutage.body,
      writeOutage.body,
      verifiedRecovery.body,
    ]);
    assert.equal(serialized.includes('mongodb://'), false);
    assert.equal(serialized.includes(STRONG_STAGING_SECRET), false);
  } finally {
    process.env = { ...originalEnv };
    resetDatabaseReadiness();
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    await mongod.stop();
  }
});
