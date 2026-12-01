// backend/tests/securityCredentialsAndAccess.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

import server from '../dist/server.js';
import { app as customerApp } from '../dist/app.js';
import { createTestClient } from './testClient.mjs';
import { ENV, getJwtSecret, validateEnvironment } from '../dist/config/env.js';
import { connectAndVerifyDatabase, resetDatabaseReadiness } from '../dist/config/database.js';
import { User } from '../dist/models/User.js';
import { runSeed } from '../dist/scripts/seed.js';
import {
  disableDemoAccounts,
  expireDemoAccounts,
  listDemoAccountStatus,
  rotateDemoAccountCredential,
} from '../dist/scripts/demoAccounts.js';
import { provisionRestrictedAdmin } from '../dist/scripts/provisionAdmin.js';

const app = server.default || server;
const serverReq = createTestClient(app);
const customerReq = createTestClient(customerApp);

const genPass = (prefix) => `${prefix}_${crypto.randomBytes(12).toString('base64url')}!9aZ`;
const STRONG_STAGING_SECRET = `Stg_${crypto.randomBytes(24).toString('base64url')}`;
const STRONG_PROD_SECRET = `Prd_${crypto.randomBytes(24).toString('base64url')}`;

test('Security: JWT_SECRET getter and validateEnvironment refuse missing/weak/reused secrets in staging and production', () => {
  const originalEnv = { ...process.env };
  try {
    for (const targetEnv of ['staging', 'production']) {
      process.env.NODE_ENV = targetEnv;
      process.env.JWT_SECRET = '';
      assert.throws(() => getJwtSecret(), /JWT_SECRET is required/i);
      assert.throws(() => ENV.JWT_SECRET, /JWT_SECRET is required/i);

      process.env.JWT_SECRET = 'short_key';
      assert.throws(() => getJwtSecret(), /at least 32 characters/i);

      process.env.JWT_SECRET = 'changeme_placeholder_secret_value_12345';
      assert.throws(() => getJwtSecret(), /Insecure or placeholder/i);
    }

    // Staging must reject production JWT secret reuse
    assert.throws(
      () =>
        validateEnvironment({
          NODE_ENV: 'staging',
          MONGODB_URI: 'mongodb+srv://stg_u:StgPass99@stg-host.example.net/medifind_staging',
          JWT_SECRET: STRONG_PROD_SECRET,
          PRODUCTION_JWT_SECRET: STRONG_PROD_SECRET,
        }),
      /must not reuse/i
    );

    // Development/test without JWT_SECRET uses a non-empty ephemeral per-process random secret (never hardcoded)
    process.env.NODE_ENV = 'development';
    delete process.env.JWT_SECRET;
    const devSecret = getJwtSecret();
    assert.ok(devSecret.length >= 32);
  } finally {
    process.env = { ...originalEnv };
  }
});

test('Security: Forged JWTs, mock local_session_* tokens, and x-test-role overrides are rejected', async () => {
  const realCustomerToken = jwt.sign(
    { userId: 'cust_001', id: 'cust_001', role: 'CUSTOMER', email: 'cust@medifind.example' },
    getJwtSecret(),
    { expiresIn: '1h' }
  );

  // Unsigned / wrong-secret token rejected even in development
  const forgedToken = jwt.sign(
    { userId: 'attacker', role: 'ADMIN' },
    'wrong_attacker_secret_0000000000000000000000'
  );
  const forgedRes = await serverReq
    .get('/api/admin/pharmacy-applications')
    .set('Authorization', `Bearer ${forgedToken}`);
  assert.equal(forgedRes.status, 401);

  // local_session_* mock token rejected
  const mockRes = await serverReq
    .get('/api/owner/pharmacy')
    .set('Authorization', 'Bearer local_session_owner_01')
    .set('x-test-role', 'PHARMACY');
  assert.equal(mockRes.status, 401);

  // x-test-role header cannot escalate CUSTOMER JWT to ADMIN or PHARMACY
  const escalatedAdmin = await serverReq
    .get('/api/admin/pharmacy-applications')
    .set('Authorization', `Bearer ${realCustomerToken}`)
    .set('x-test-role', 'ADMIN');
  assert.equal(escalatedAdmin.status, 403);

  const escalatedOwner = await serverReq
    .get('/api/owner/pharmacy')
    .set('Authorization', `Bearer ${realCustomerToken}`)
    .set('x-test-role', 'PHARMACY');
  assert.equal(escalatedOwner.status, 403);
});

test('Staging Access Check: Public admin registration blocked, admin endpoints restricted, demo lifecycle & prod block enforced', async () => {
  const originalEnv = { ...process.env };
  const mongod = await MongoMemoryServer.create({
    instance: { dbName: 'medifind_staging_sec_check' },
  });
  const stagingUri = mongod.getUri('medifind_staging_sec_check');

  try {
    process.env.NODE_ENV = 'staging';
    process.env.MONGODB_URI = stagingUri;
    process.env.JWT_SECRET = STRONG_STAGING_SECRET;
    resetDatabaseReadiness();
    await connectAndVerifyDatabase(stagingUri);

    // 1. Public registration must block ADMIN across all variants and both API surfaces
    for (const adminVariant of ['admin', 'ADMIN', 'Administrator', 'SUPER_ADMIN']) {
      const resMain = await serverReq.post('/api/auth/register').send({
        name: 'Blocked Applicant',
        email: `blocked.${adminVariant.toLowerCase()}@medifind.example`,
        password: genPass('Blocked'),
        role: adminVariant,
      });
      assert.equal(resMain.status, 403, `Expected 403 on /api/auth/register for role=${adminVariant}`);

      const resV1 = await customerReq.post('/api/v1/auth/register').send({
        name: 'Blocked Applicant V1',
        email: `blocked.v1.${adminVariant.toLowerCase()}@medifind.example`,
        password: genPass('BlockedV1'),
        role: adminVariant,
      });
      assert.equal(resV1.status, 403, `Expected 403 on /api/v1/auth/register for role=${adminVariant}`);
    }

    // 2. Seed must reject missing or shared demo passwords in staging
    await mongoose.disconnect();
    await assert.rejects(
      () => runSeed({ argv: [], env: { NODE_ENV: 'staging', MONGODB_URI: stagingUri } }),
      /MISSING_DEMO_CREDENTIALS|must be configured/i
    );

    const sharedPw = genPass('SharedBad');
    await assert.rejects(
      () =>
        runSeed({
          argv: [],
          env: {
            NODE_ENV: 'staging',
            MONGODB_URI: stagingUri,
            DEMO_CUSTOMER_PASSWORD: sharedPw,
            DEMO_OWNER_PASSWORD: sharedPw,
            DEMO_PENDING_OWNER_PASSWORD: sharedPw,
          },
        }),
      /must not share the same password/i
    );

    // 3. Seed with distinct per-account passwords succeeds with minimum roles (no ADMIN seeded)
    const customerPw = genPass('DemoCust');
    const ownerPw = genPass('DemoOwn');
    const pendingOwnerPw = genPass('DemoPend');
    const seedReport = await runSeed({
      argv: [],
      env: {
        NODE_ENV: 'staging',
        MONGODB_URI: stagingUri,
        DEMO_CUSTOMER_PASSWORD: customerPw,
        DEMO_OWNER_PASSWORD: ownerPw,
        DEMO_PENDING_OWNER_PASSWORD: pendingOwnerPw,
        DEMO_ACCOUNT_TTL_HOURS: '24',
      },
    });
    assert.equal(seedReport.mode, 'seed');
    assert.equal(seedReport.seedSummary?.usersCreated, 3);

    await connectAndVerifyDatabase(stagingUri);

    const demoAdminCheck = await User.findOne({ email: 'demo.admin@medifind.example' });
    assert.equal(demoAdminCheck, null, 'Default demo seed must not create an ADMIN account');

    const demoStatuses = await listDemoAccountStatus();
    assert.equal(demoStatuses.length, 3);
    assert.ok(demoStatuses.every((d) => d.role !== 'ADMIN' && d.demoExpiresAt && !d.isExpired));

    // 4. Provision a restricted team ADMIN via provisionAdmin flow
    const adminEmail = 'ops.lead@medifind.example';
    const adminPw = genPass('TeamAdmin');
    const adminProv = await provisionRestrictedAdmin({
      email: adminEmail,
      password: adminPw,
      name: 'Authorized Staging Admin',
    });
    assert.equal(adminProv.action, 'created');
    assert.equal(adminProv.role, 'ADMIN');

    // 5. Staging login & role checks
    const ownerLogin = await serverReq.post('/api/auth/login').send({
      email: 'demo.owner@medifind.example',
      password: ownerPw,
    });
    assert.equal(ownerLogin.status, 200);
    const ownerToken = ownerLogin.body.token;
    assert.equal(ownerLogin.body.user.role, 'PHARMACY');

    const custLogin = await customerReq.post('/api/v1/auth/login').send({
      email: 'demo.customer@medifind.example',
      password: customerPw,
    });
    assert.equal(custLogin.status, 200);
    const custToken = custLogin.body.data.token;
    assert.equal(custLogin.body.data.user.role, 'CUSTOMER');

    const adminLogin = await serverReq.post('/api/auth/login').send({
      email: adminEmail,
      password: adminPw,
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.body.token;
    assert.equal(adminLogin.body.user.role, 'ADMIN');

    // Unauthenticated & non-admin requests to admin endpoints are rejected (401 / 403)
    const unauthAdmin = await serverReq.get('/api/admin/pharmacy-applications');
    assert.equal(unauthAdmin.status, 401);

    const unauthAdminPatch = await serverReq
      .patch('/api/admin/settings/quality-thresholds')
      .send({ staleThresholdHours: 12 });
    assert.equal(unauthAdminPatch.status, 401);

    const ownerAdminAttempt = await serverReq
      .get('/api/admin/pharmacy-applications')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(ownerAdminAttempt.status, 403);

    const custAdminAttempt = await serverReq
      .patch('/api/admin/settings/quality-thresholds')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ staleThresholdHours: 12 });
    assert.equal(custAdminAttempt.status, 403);

    // Authorized team ADMIN succeeds
    const validAdminGet = await serverReq
      .get('/api/admin/pharmacy-applications')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(validAdminGet.status, 200);

    // 6. Demo credentials cannot authenticate to production (login AND existing JWT)
    process.env.NODE_ENV = 'production';
    const prodDemoLogin = await serverReq.post('/api/auth/login').send({
      email: 'demo.owner@medifind.example',
      password: ownerPw,
    });
    assert.equal(prodDemoLogin.status, 403);
    assert.equal(prodDemoLogin.body.error.code, 'DEMO_ACCOUNT_FORBIDDEN');

    const prodDemoV1Login = await customerReq.post('/api/v1/auth/login').send({
      email: 'demo.customer@medifind.example',
      password: customerPw,
    });
    assert.equal(prodDemoV1Login.status, 403);
    assert.equal(prodDemoV1Login.body.error.code, 'DEMO_ACCOUNT_FORBIDDEN');

    const prodDemoSession = await serverReq
      .get('/api/owner/pharmacy')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(prodDemoSession.status, 403);
    assert.equal(prodDemoSession.body.error.code, 'DEMO_ACCOUNT_FORBIDDEN');

    process.env.NODE_ENV = 'staging';

    // 7. Rotating a demo credential revokes prior JWT and invalidates old password
    const rotatedOwnerPw = genPass('DemoOwnRot');
    await rotateDemoAccountCredential({
      email: 'demo.owner@medifind.example',
      newPassword: rotatedOwnerPw,
      extendTtlHours: 12,
    });

    const staleTokenCheck = await serverReq
      .get('/api/owner/pharmacy')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(staleTokenCheck.status, 401);
    assert.equal(staleTokenCheck.body.error.code, 'SESSION_REVOKED');

    const oldPwLogin = await serverReq.post('/api/auth/login').send({
      email: 'demo.owner@medifind.example',
      password: ownerPw,
    });
    assert.equal(oldPwLogin.status, 401);

    const newPwLogin = await serverReq.post('/api/auth/login').send({
      email: 'demo.owner@medifind.example',
      password: rotatedOwnerPw,
    });
    assert.equal(newPwLogin.status, 200);

    // 8. Expiring a demo account blocks login and active session
    await expireDemoAccounts({ email: 'demo.owner@medifind.example' });
    const expiredLogin = await serverReq.post('/api/auth/login').send({
      email: 'demo.owner@medifind.example',
      password: rotatedOwnerPw,
    });
    assert.equal(expiredLogin.status, 403);
    assert.equal(expiredLogin.body.error.code, 'DEMO_ACCOUNT_EXPIRED');

    // 9. Disabling a demo account blocks login and revokes active session
    await disableDemoAccounts({ email: 'demo.customer@medifind.example' });
    const disabledLogin = await customerReq.post('/api/v1/auth/login').send({
      email: 'demo.customer@medifind.example',
      password: customerPw,
    });
    assert.equal(disabledLogin.status, 403);
    assert.equal(disabledLogin.body.error.code, 'ACCOUNT_DISABLED');

    const disabledTokenUse = await customerReq
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${custToken}`);
    assert.equal(disabledTokenUse.status, 403);
    assert.equal(disabledTokenUse.body.error.code, 'ACCOUNT_DISABLED');
  } finally {
    process.env = { ...originalEnv };
    resetDatabaseReadiness();
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    await mongod.stop();
  }
});
