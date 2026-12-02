// backend/tests/syntheticFixturesAndWalkthrough.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

import server from '../dist/server.js';
import { app as customerApp } from '../dist/app.js';
import { createTestClient } from './testClient.mjs';
import { User } from '../dist/models/User.js';
import { Pharmacy } from '../dist/models/Pharmacy.js';
import { PharmacyApplication } from '../dist/models/PharmacyApplication.js';
import { Medicine } from '../dist/models/Medicine.js';
import { Stock } from '../dist/models/Stock.js';
import { StockHistory } from '../dist/models/StockHistory.js';
import { SystemSetting } from '../dist/models/SystemSetting.js';
import { runSeed } from '../dist/scripts/seed.js';
import { validateSeedConfig } from '../dist/scripts/seedSafety.js';
import { provisionRestrictedAdmin } from '../dist/scripts/provisionAdmin.js';
import {
  SYNTHETIC_AVAILABILITY_LABEL,
  SYNTHETIC_DATASET_MANIFEST,
} from '../dist/fixtures/syntheticFixtures.js';

const app = server.default || server;
const serverReq = createTestClient(app);
const customerReq = createTestClient(customerApp);

const genPass = (prefix) => `${prefix}_${crypto.randomBytes(12).toString('base64url')}!9aZ`;

async function getCollectionCounts() {
  const [
    users,
    pharmacies,
    pharmacyapplications,
    medicines,
    stocks,
    stockhistories,
    systemsettings,
  ] = await Promise.all([
    User.countDocuments({}),
    Pharmacy.countDocuments({}),
    PharmacyApplication.countDocuments({}),
    Medicine.countDocuments({}),
    Stock.countDocuments({}),
    StockHistory.countDocuments({}),
    SystemSetting.countDocuments({}),
  ]);
  return {
    users,
    pharmacies,
    pharmacyapplications,
    medicines,
    stocks,
    stockhistories,
    systemsettings,
  };
}

async function seedNonSyntheticSentinels() {
  const ownerId = new mongoose.Types.ObjectId();
  const pharmacyId = new mongoose.Types.ObjectId();
  const medicineId = new mongoose.Types.ObjectId();
  const stockId = new mongoose.Types.ObjectId();

  await User.create({
    _id: ownerId,
    name: 'Sentinel Non-Synthetic Owner',
    email: 'sentinel.live@clinic.example',
    phone: '+8801900000901',
    passwordHash: 'sentinel_hash_unused',
    role: 'PHARMACY',
    status: 'active',
    isSynthetic: false,
    isDemoData: false,
    demoSeedBatchId: null,
  });

  await Pharmacy.create({
    _id: pharmacyId,
    ownerId,
    name: 'Sentinel Live Verification Pharmacy',
    phone: '+8801900000901',
    email: 'sentinel.live@clinic.example',
    address: '900 Sentinel Avenue, Dhaka',
    area: 'Dhanmondi',
    licenseNo: 'SENTINEL-REG-9001',
    normalizedLicenseNo: 'SENTINEL-REG-9001',
    location: { type: 'Point', coordinates: [90.376, 23.7465] },
    openingHours: 'Mon-Sun: 08:00 - 22:00',
    status: 'verified',
    verificationStatus: 'Verified',
    isSynthetic: false,
    isDemoData: false,
    demoSeedBatchId: null,
  });

  await PharmacyApplication.create({
    ownerId: new mongoose.Types.ObjectId(),
    status: 'pending',
    normalizedLicenseNo: 'SENTINEL-APP-9002',
    isSynthetic: false,
    isDemoData: false,
    demoSeedBatchId: null,
    data: {
      name: 'Sentinel Pending Pharmacy',
      ownerName: 'Sentinel Applicant',
      phone: '+8801900000902',
      email: 'sentinel.pending@clinic.example',
      streetAddress: '902 Sentinel Avenue',
      city: 'Dhaka',
      area: 'Dhanmondi',
      formattedAddress: '902 Sentinel Avenue, Dhaka',
      licenseNo: 'SENTINEL-APP-9002',
      issuingAuthority: 'Sentinel Authority',
      latitude: 23.7465,
      longitude: 90.376,
      location: { type: 'Point', coordinates: [90.376, 23.7465] },
      openingHours: 'Mon-Sun: 09:00 - 21:00',
    },
  });

  await Medicine.create({
    _id: medicineId,
    id: 'med_sentinel_paracetamol',
    brandName: 'Sentinel Paracetamol',
    name: 'Sentinel Paracetamol',
    genericName: 'Paracetamol',
    dosageForm: 'Tablet',
    form: 'Tablet',
    strength: '500 mg',
    active: true,
    source: 'Sentinel_Live',
    isSynthetic: false,
    isDemoData: false,
    demoSeedBatchId: null,
  });

  await Stock.create({
    _id: stockId,
    stockId: 'stk_sentinel_live_1',
    pharmacyId,
    medicineId,
    status: 'available',
    stockStatus: 'available',
    quantity: 50,
    price: 2.0,
    isSynthetic: false,
    isDemoData: false,
    demoSeedBatchId: null,
  });

  await StockHistory.create({
    historyId: 'hist_sentinel_live_1',
    stockId,
    pharmacyId,
    medicineId,
    oldStatus: null,
    newStatus: 'available',
    oldQuantity: null,
    newQuantity: 50,
    changedBy: ownerId,
    changedByName: 'Sentinel Non-Synthetic Owner',
    changedAt: new Date(),
    isSynthetic: false,
    isDemoData: false,
    demoSeedBatchId: null,
  });

  await SystemSetting.create({
    key: 'sentinel_system_config',
    value: { preserveMe: true },
    description: 'Non-synthetic sentinel setting',
    isSynthetic: false,
    isDemoData: false,
    demoSeedBatchId: null,
  });

  return { pharmacyId: String(pharmacyId), medicineId: String(medicineId) };
}

test('Seed safety refuses production hostnames and explicit production DB overrides even in development', () => {
  assert.throws(
    () =>
      validateSeedConfig({
        argv: ['--reset'],
        env: {
          NODE_ENV: 'development',
          MONGODB_URI: 'mongodb://127.0.0.1:27017/medifind_demo',
          PRODUCTION_DATABASE_NAME: 'medifind_demo',
          ALLOW_DEMO_RESET: 'true',
        },
      }),
    /production/i
  );

  assert.throws(
    () =>
      validateSeedConfig({
        argv: [],
        env: {
          NODE_ENV: 'development',
          MONGODB_URI: 'mongodb+srv://user:Secret123@prod.cluster.example.net/medifind_demo',
        },
      }),
    /production/i
  );
});

test('Disposable DB: synthetic markers, visible API demo labeling, and repeatable walkthrough across reset & reseed', async () => {
  const originalEnv = { ...process.env };
  const mongod = await MongoMemoryServer.create({
    instance: { dbName: 'medifind_demo_walkthrough_test' },
  });
  const disposableUri = mongod.getUri('medifind_demo_walkthrough_test');

  const customerPw = genPass('DemoCust');
  const ownerPw = genPass('DemoOwn');
  const pendingOwnerPw = genPass('DemoPend');
  const adminEmail = 'walkthrough.ops@medifind.example';
  const adminPw = genPass('TeamAdmin');

  try {
    process.env.NODE_ENV = 'test';
    process.env.MONGODB_URI = disposableUri;

    // 1. Insert non-synthetic sentinel records
    await mongoose.connect(disposableUri);
    const sentinel = await seedNonSyntheticSentinels();
    const sentinelBaselineCounts = await getCollectionCounts();
    assert.deepEqual(sentinelBaselineCounts, {
      users: 1,
      pharmacies: 1,
      pharmacyapplications: 1,
      medicines: 1,
      stocks: 1,
      stockhistories: 1,
      systemsettings: 1,
    });
    await mongoose.disconnect();

    const seedEnv = {
      NODE_ENV: 'test',
      MONGODB_URI: disposableUri,
      DEMO_CUSTOMER_PASSWORD: customerPw,
      DEMO_OWNER_PASSWORD: ownerPw,
      DEMO_PENDING_OWNER_PASSWORD: pendingOwnerPw,
    };

    // 2. Seed synthetic dataset and verify markers + expected manifest counts
    const firstSeed = await runSeed({ argv: [], env: seedEnv });
    assert.equal(firstSeed.mode, 'seed');

    await mongoose.connect(disposableUri);
    const seededCounts = await getCollectionCounts();
    assert.deepEqual(seededCounts, {
      users: 1 + SYNTHETIC_DATASET_MANIFEST.expectedCounts.users,
      pharmacies: 1 + SYNTHETIC_DATASET_MANIFEST.expectedCounts.pharmacies,
      pharmacyapplications: 1 + SYNTHETIC_DATASET_MANIFEST.expectedCounts.pharmacyapplications,
      medicines: 1 + SYNTHETIC_DATASET_MANIFEST.expectedCounts.medicines,
      stocks: 1 + SYNTHETIC_DATASET_MANIFEST.expectedCounts.stocks,
      stockhistories: 1 + SYNTHETIC_DATASET_MANIFEST.expectedCounts.stockhistories,
      systemsettings: 1 + SYNTHETIC_DATASET_MANIFEST.expectedCounts.systemsettings,
    });

    // Verify every synthetic record carries isSynthetic=true, isDemoData=true, batchId, seedVersion, and fictional values
    const synthPharm = await Pharmacy.findOne({ isSynthetic: true }).lean();
    assert.ok(synthPharm);
    assert.equal(synthPharm.isDemoData, true);
    assert.equal(synthPharm.demoSeedBatchId, SYNTHETIC_DATASET_MANIFEST.defaultBatchId);
    assert.equal(synthPharm.seedVersion, SYNTHETIC_DATASET_MANIFEST.version);
    assert.match(synthPharm.licenseNo, /^SYNTH-DEMO-LIC-/);
    assert.match(synthPharm.email || '', /@medifind\.example$/);

    const synthStocks = await Stock.find({ isSynthetic: true }).lean();
    assert.equal(synthStocks.length, SYNTHETIC_DATASET_MANIFEST.expectedCounts.stocks);
    assert.ok(synthStocks.every((s) => s.isDemoData === true && s.demoSeedBatchId === SYNTHETIC_DATASET_MANIFEST.defaultBatchId));

    // Provision non-synthetic restricted team admin (sentinel/operator)
    await provisionRestrictedAdmin({
      email: adminEmail,
      password: adminPw,
      name: 'Walkthrough Team Admin',
    });

    // 3. Execute full repeatable walkthrough against the live seeded database
    async function executeWalkthroughRound() {
      // A. Pending owner cannot write inventory (403 trust boundary)
      const pendingLogin = await serverReq.post('/api/auth/login').send({
        email: 'demo.pending.owner@medifind.example',
        password: pendingOwnerPw,
      });
      assert.equal(pendingLogin.status, 200);
      const pendingToken = pendingLogin.body.token;

      const pendingAppRes = await serverReq
        .get('/api/owner/pharmacy-application')
        .set('Authorization', `Bearer ${pendingToken}`);
      assert.equal(pendingAppRes.status, 200);
      assert.equal(pendingAppRes.body.data.status, 'pending');
      assert.equal(pendingAppRes.body.data.isSynthetic, true);
      assert.equal(pendingAppRes.body.data.availabilityLabel, SYNTHETIC_AVAILABILITY_LABEL);
      const pendingAppId = pendingAppRes.body.data.applicationId;

      const blockedInv = await serverReq
        .post('/api/owner/inventory')
        .set('Authorization', `Bearer ${pendingToken}`)
        .send({ medicineId: 'med_paracetamol_500', status: 'available', quantity: 10 });
      assert.equal(blockedInv.status, 403);

      // B. Admin inspects queue and approves pending synthetic application
      const adminLogin = await serverReq.post('/api/auth/login').send({
        email: adminEmail,
        password: adminPw,
      });
      assert.equal(adminLogin.status, 200);
      const adminToken = adminLogin.body.token;

      const approveRes = await serverReq
        .post(`/api/admin/pharmacy-applications/${pendingAppId}/approve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Synthetic walkthrough approval check.' });
      assert.equal(approveRes.status, 200);
      assert.equal(approveRes.body.data.status, 'verified');
      assert.equal(approveRes.body.data.isSynthetic, true);

      // C. Verified owner reads profile, updates stock, and reads history
      const ownerLogin = await serverReq.post('/api/auth/login').send({
        email: 'demo.owner@medifind.example',
        password: ownerPw,
      });
      assert.equal(ownerLogin.status, 200);
      const ownerToken = ownerLogin.body.token;

      const profileRes = await serverReq
        .get('/api/owner/pharmacy')
        .set('Authorization', `Bearer ${ownerToken}`);
      assert.equal(profileRes.status, 200);
      assert.equal(profileRes.body.data.isSynthetic, true);
      assert.equal(profileRes.body.data.isDemoData, true);
      assert.equal(profileRes.body.data.isLiveStock, false);

      const invRes = await serverReq
        .get('/api/owner/inventory')
        .set('Authorization', `Bearer ${ownerToken}`);
      assert.equal(invRes.status, 200);
      assert.equal(invRes.body.data.length, 5);
      const napaRow = invRes.body.data.find((i) => i.medicineId === 'med_paracetamol_500');
      assert.ok(napaRow);
      assert.equal(napaRow.isSynthetic, true);
      assert.equal(napaRow.availabilityLabel, SYNTHETIC_AVAILABILITY_LABEL);

      const patchRes = await serverReq
        .patch(`/api/owner/inventory/${napaRow.stockId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('If-Match', napaRow.updatedAt)
        .send({ status: 'low', quantity: 5, notes: 'Walkthrough one-tap low stock update.' });
      assert.equal(patchRes.status, 200, `PATCH failed: ${JSON.stringify(patchRes.body)}`);
      assert.equal(patchRes.body.data.status, 'low');
      assert.equal(patchRes.body.data.isSynthetic, true);
      assert.equal(patchRes.body.data.isLiveStock, false);

      const histRes = await serverReq
        .get(`/api/owner/inventory/${napaRow.stockId}/history`)
        .set('Authorization', `Bearer ${ownerToken}`);
      assert.equal(histRes.status, 200);
      assert.ok(histRes.body.data.length >= 3);
      assert.ok(histRes.body.data.every((h) => h.isSynthetic === true && h.isDemoData === true));

      // D. Customer availability APIs visibly label demo data vs live sentinel data
      const publicSearch = await serverReq.get('/api/availability/search?query=Napa');
      assert.equal(publicSearch.status, 200);
      const demoHit = publicSearch.body.results.find((r) =>
        r.pharmacyName.includes('Beacon Sandbox Apothecary')
      );
      assert.ok(demoHit);
      assert.equal(demoHit.isSynthetic, true);
      assert.equal(demoHit.isDemoData, true);
      assert.equal(demoHit.isLiveStock, false);
      assert.equal(demoHit.dataSource, 'synthetic_demo');
      assert.equal(demoHit.availabilityLabel, SYNTHETIC_AVAILABILITY_LABEL);

      // v1 availability endpoints also label demo records and keep sentinel records live
      const napaDoc = await Medicine.findOne({ id: 'med_paracetamol_500' }).lean();
      const v1DemoAvail = await customerReq.get(
        `/api/v1/availability?medicineId=${String(napaDoc._id)}&area=Dhanmondi`
      );
      assert.equal(v1DemoAvail.status, 200);
      assert.ok(v1DemoAvail.body.data.results.length >= 1);
      const v1DemoRow = v1DemoAvail.body.data.results.find((r) =>
        r.pharmacyName.includes('Beacon Sandbox Apothecary')
      );
      assert.ok(v1DemoRow);
      assert.equal(v1DemoRow.isSynthetic, true);
      assert.equal(v1DemoRow.isLiveStock, false);
      assert.equal(v1DemoRow.availabilityLabel, SYNTHETIC_AVAILABILITY_LABEL);

      const v1DetailDemo = await customerReq.get(
        `/api/v1/availability/pharmacies/${String(v1DemoRow.pharmacyId)}/medicines/${String(napaDoc._id)}/stock`
      );
      assert.equal(v1DetailDemo.status, 200);
      assert.equal(v1DetailDemo.body.data.isSynthetic, true);
      assert.equal(v1DetailDemo.body.data.isLiveStock, false);
      assert.equal(v1DetailDemo.body.data.availabilityLabel, SYNTHETIC_AVAILABILITY_LABEL);
      assert.equal(v1DetailDemo.body.data.stock.isSynthetic, true);

      const v1SentinelAvail = await customerReq.get(
        `/api/v1/availability?medicineId=${sentinel.medicineId}&area=Dhanmondi`
      );
      assert.equal(v1SentinelAvail.status, 200);
      const v1SentinelRow = v1SentinelAvail.body.data.results.find(
        (r) => r.pharmacyId === sentinel.pharmacyId
      );
      assert.ok(v1SentinelRow);
      assert.equal(v1SentinelRow.isSynthetic, false);
      assert.equal(v1SentinelRow.isDemoData, false);
      assert.equal(v1SentinelRow.isLiveStock, true);
      assert.equal(v1SentinelRow.dataSource, 'verified_live');
    }

    // Round 1 of walkthrough
    await executeWalkthroughRound();
    await mongoose.disconnect();

    // 4. Confirmed reset removes ALL synthetic records (including walkthrough mutations)
    //    while preserving ALL sentinel records + provisioned team admin!
    const resetReport = await runSeed({
      argv: ['--reset'],
      env: {
        NODE_ENV: 'test',
        MONGODB_URI: disposableUri,
        ALLOW_DEMO_RESET: 'true',
      },
    });
    assert.equal(resetReport.mode, 'reset');
    assert.equal(resetReport.resetOutcome.totalSkippedReferenced, 0);

    await mongoose.connect(disposableUri);
    const postResetCounts = await getCollectionCounts();
    // 1 sentinel user + 1 provisioned admin = 2 users; 1 sentinel in every other collection
    assert.deepEqual(postResetCounts, {
      users: 2,
      pharmacies: 1,
      pharmacyapplications: 1,
      medicines: 1,
      stocks: 1,
      stockhistories: 1,
      systemsettings: 1,
    });
    assert.equal(
      await Pharmacy.countDocuments({ demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId }),
      0
    );
    assert.equal(
      await StockHistory.countDocuments({ demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId }),
      0
    );
    await mongoose.disconnect();

    // 5. Reseed cleanly and repeat the entire walkthrough (Round 2)
    const reseedReport = await runSeed({ argv: [], env: seedEnv });
    assert.equal(reseedReport.mode, 'seed');

    await mongoose.connect(disposableUri);
    const reseededCounts = await getCollectionCounts();
    assert.deepEqual(reseededCounts, {
      users: 2 + SYNTHETIC_DATASET_MANIFEST.expectedCounts.users,
      pharmacies: 1 + SYNTHETIC_DATASET_MANIFEST.expectedCounts.pharmacies,
      pharmacyapplications: 1 + SYNTHETIC_DATASET_MANIFEST.expectedCounts.pharmacyapplications,
      medicines: 1 + SYNTHETIC_DATASET_MANIFEST.expectedCounts.medicines,
      stocks: 1 + SYNTHETIC_DATASET_MANIFEST.expectedCounts.stocks,
      stockhistories: 1 + SYNTHETIC_DATASET_MANIFEST.expectedCounts.stockhistories,
      systemsettings: 1 + SYNTHETIC_DATASET_MANIFEST.expectedCounts.systemsettings,
    });

    await executeWalkthroughRound();
  } finally {
    process.env = { ...originalEnv };
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    await mongod.stop();
  }
});
