// backend/tests/seedResetSafety.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

import { User } from '../dist/models/User.js';
import { Pharmacy } from '../dist/models/Pharmacy.js';
import { PharmacyApplication } from '../dist/models/PharmacyApplication.js';
import { Medicine } from '../dist/models/Medicine.js';
import { Stock } from '../dist/models/Stock.js';
import { StockHistory } from '../dist/models/StockHistory.js';
import { SystemSetting } from '../dist/models/SystemSetting.js';
import { runSeed } from '../dist/scripts/seed.js';
import {
  DEFAULT_DEMO_SEED_BATCH_ID,
  isApprovedDemoDatabaseName,
  parseMongoDatabaseName,
} from '../dist/scripts/seedSafety.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendDir = path.resolve(__dirname, '..');
const seedScriptPath = path.join(backendDir, 'dist', 'scripts', 'seed.js');

const DISPOSABLE_DB_NAME = 'medifind_demo_test';

function runSeedCli(args, envOverrides = {}) {
  return spawnSync(process.execPath, [seedScriptPath, ...args], {
    cwd: backendDir,
    encoding: 'utf8',
    env: {
      ...process.env,
      ...envOverrides,
    },
  });
}

async function getSnapshotCounts() {
  const [
    users,
    pharmacies,
    applications,
    medicines,
    stocks,
    stockHistories,
    systemSettings,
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
    applications,
    medicines,
    stocks,
    stockHistories,
    systemSettings,
  };
}

async function insertSentinelsAndLegacyRecords() {
  const sentinelOwnerId = new mongoose.Types.ObjectId();
  const sentinelPharmacyId = new mongoose.Types.ObjectId();
  const sentinelMedicineId = new mongoose.Types.ObjectId();
  const sentinelStockId = new mongoose.Types.ObjectId();

  // Non-synthetic sentinel records (explicitly isDemoData: false)
  await User.create({
    _id: sentinelOwnerId,
    name: 'Sentinel Real Owner',
    email: 'sentinel.owner@realclinic.org',
    phone: '+8801799000001',
    passwordHash: 'hashed_sentinel_password',
    role: 'PHARMACY',
    status: 'active',
    isDemoData: false,
    demoSeedBatchId: null,
  });

  await Pharmacy.create({
    _id: sentinelPharmacyId,
    ownerId: sentinelOwnerId,
    name: 'Sentinel Community Pharmacy',
    phone: '+8801799000001',
    email: 'sentinel.owner@realclinic.org',
    address: '100 Gulshan Avenue, Dhaka',
    licenseNo: 'REAL-LIC-1001',
    normalizedLicenseNo: 'REAL-LIC-1001',
    location: { type: 'Point', coordinates: [90.4125, 23.7925] },
    openingHours: 'Mon-Sun: 08:00 - 22:00',
    status: 'verified',
    isDemoData: false,
    demoSeedBatchId: null,
  });

  await PharmacyApplication.create({
    ownerId: new mongoose.Types.ObjectId(),
    status: 'pending',
    normalizedLicenseNo: 'REAL-APP-2001',
    isDemoData: false,
    demoSeedBatchId: null,
    data: {
      name: 'Sentinel Pending Pharmacy',
      ownerName: 'Sentinel Applicant',
      phone: '+8801799000002',
      email: 'sentinel.app@realclinic.org',
      streetAddress: '22 Banani Road',
      city: 'Dhaka',
      area: 'Banani',
      formattedAddress: '22 Banani Road, Dhaka',
      licenseNo: 'REAL-APP-2001',
      issuingAuthority: 'DGDA',
      latitude: 23.7937,
      longitude: 90.4066,
      location: { type: 'Point', coordinates: [90.4066, 23.7937] },
      openingHours: 'Mon-Sun: 09:00 - 21:00',
    },
  });

  await Medicine.create({
    _id: sentinelMedicineId,
    id: 'med_sentinel_insulin',
    brandName: 'Sentinel Insulin',
    name: 'Sentinel Insulin',
    genericName: 'Human Insulin',
    dosageForm: 'Injection',
    form: 'Injection',
    strength: '100 IU/ml',
    active: true,
    source: 'Manual_Admin',
    isDemoData: false,
    demoSeedBatchId: null,
  });

  await Stock.create({
    _id: sentinelStockId,
    stockId: 'stk_sentinel_001',
    pharmacyId: sentinelPharmacyId,
    medicineId: sentinelMedicineId,
    status: 'available',
    quantity: 45,
    price: 450,
    isDemoData: false,
    demoSeedBatchId: null,
  });

  await StockHistory.create({
    historyId: 'hist_sentinel_001',
    stockId: sentinelStockId,
    pharmacyId: sentinelPharmacyId,
    medicineId: sentinelMedicineId,
    oldStatus: null,
    newStatus: 'available',
    oldQuantity: null,
    newQuantity: 45,
    changedBy: sentinelOwnerId,
    changedByName: 'Sentinel Real Owner',
    changedAt: new Date(),
    isDemoData: false,
    demoSeedBatchId: null,
  });

  await SystemSetting.create({
    key: 'sentinel_maintenance_mode',
    value: { enabled: false },
    description: 'Real operational setting',
    isDemoData: false,
    demoSeedBatchId: null,
  });

  // Unmarked legacy records (no isDemoData / demoSeedBatchId; intentionally mimic old weak regexes!)
  const legacyOwnerId = new mongoose.Types.ObjectId();
  const legacyPharmacyId = new mongoose.Types.ObjectId();
  const legacyMedId = new mongoose.Types.ObjectId();
  const legacyStockId = new mongoose.Types.ObjectId();

  await User.collection.insertOne({
    _id: legacyOwnerId,
    name: 'Legacy Unmarked User',
    email: 'legacy.unmarked@old.example',
    passwordHash: 'legacy_hash',
    role: 'PHARMACY',
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  await Pharmacy.collection.insertOne({
    _id: legacyPharmacyId,
    ownerId: legacyOwnerId,
    name: 'Legacy DGDA Unmarked Pharmacy',
    phone: '+8801700000099',
    address: 'Legacy Road, Dhaka',
    licenseNo: 'DGDA/LEGACY-0001',
    normalizedLicenseNo: 'DGDA/LEGACY-0001',
    location: { type: 'Point', coordinates: [90.38, 23.75] },
    openingHours: 'Mon-Sun: 09:00 - 22:00',
    status: 'verified',
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  await PharmacyApplication.collection.insertOne({
    ownerId: new mongoose.Types.ObjectId(),
    status: 'pending',
    submittedAt: new Date(),
    message: 'Legacy app',
    normalizedLicenseNo: 'DGDA/LEGACY-APP-1',
    data: {
      name: 'Legacy Pending Chemist',
      ownerName: 'Legacy Owner',
      phone: '+8801700000088',
      email: 'legacy.app@old.example',
      streetAddress: 'Legacy Street',
      city: 'Dhaka',
      area: 'Uttara',
      formattedAddress: 'Legacy Street, Dhaka',
      licenseNo: 'DGDA/LEGACY-APP-1',
      issuingAuthority: 'DGDA',
      latitude: 23.8759,
      longitude: 90.3795,
      location: { type: 'Point', coordinates: [90.3795, 23.8759] },
      openingHours: 'Mon-Sun: 09:00 - 22:00',
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  await Medicine.collection.insertOne({
    _id: legacyMedId,
    id: 'med_legacy_unmarked',
    name: 'Legacy Curated Med',
    genericName: 'Legacy Compound',
    form: 'Tablet',
    strength: '250 mg',
    active: true,
    source: 'DGDA_Curated',
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  await Stock.collection.insertOne({
    _id: legacyStockId,
    stockId: 'stk_legacy_001',
    pharmacyId: legacyPharmacyId,
    medicineId: legacyMedId,
    status: 'low',
    quantity: 4,
    price: 12,
    updatedAt: new Date(),
    createdAt: new Date(),
  });

  await StockHistory.collection.insertOne({
    historyId: 'hist_legacy_001',
    stockId: legacyStockId,
    pharmacyId: legacyPharmacyId,
    medicineId: legacyMedId,
    oldStatus: null,
    newStatus: 'low',
    oldQuantity: null,
    newQuantity: 4,
    changedBy: legacyOwnerId,
    changedByName: 'Legacy Unmarked User',
    changedAt: new Date(),
  });

  await SystemSetting.collection.insertOne({
    key: 'legacy_unmarked_setting',
    value: { note: 'unmarked legacy record' },
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  return {
    sentinelOwnerId,
    sentinelPharmacyId,
    sentinelMedicineId,
    sentinelStockId,
    legacyOwnerId,
    legacyPharmacyId,
    legacyMedId,
    legacyStockId,
  };
}

test('Disposable MongoDB integration: seed idempotency, dry-run, all reset guards, sentinel/legacy preservation, and connection failure', async () => {
  const mongod = await MongoMemoryServer.create({
    instance: { dbName: DISPOSABLE_DB_NAME },
  });
  const disposableUri = mongod.getUri(DISPOSABLE_DB_NAME);
  assert.equal(parseMongoDatabaseName(disposableUri), DISPOSABLE_DB_NAME);
  assert.equal(isApprovedDemoDatabaseName(DISPOSABLE_DB_NAME), true);

  try {
    await mongoose.connect(disposableUri);
    await insertSentinelsAndLegacyRecords();
    await mongoose.disconnect();

    // ------------------------------------------------------------------------
    // 9. Normal seed run is idempotent and does not duplicate records
    // ------------------------------------------------------------------------
    const firstSeed = await runSeed({
      argv: [],
      env: { NODE_ENV: 'test', MONGODB_URI: disposableUri },
    });
    assert.equal(firstSeed.mode, 'seed');

    await mongoose.connect(disposableUri);
    const afterFirstSeed = await getSnapshotCounts();
    await mongoose.disconnect();

    // Expected: 1 sentinel + 1 legacy + synthetic batch (3 users, 10 pharm, 1 app, 21 meds, 54 stocks, 3 hist, 1 setting)
    assert.deepEqual(afterFirstSeed, {
      users: 5,
      pharmacies: 12,
      applications: 3,
      medicines: 23,
      stocks: 56,
      stockHistories: 5,
      systemSettings: 3,
    });

    // Second normal seed run must not duplicate any records (including StockHistory & Medicine)
    const secondSeed = await runSeed({
      argv: [],
      env: { NODE_ENV: 'test', MONGODB_URI: disposableUri },
    });
    assert.equal(secondSeed.mode, 'seed');

    await mongoose.connect(disposableUri);
    const afterSecondSeed = await getSnapshotCounts();
    await mongoose.disconnect();
    assert.deepEqual(afterSecondSeed, afterFirstSeed);

    // ------------------------------------------------------------------------
    // 1. Dry-run reports only marked synthetic records and changes nothing
    // ------------------------------------------------------------------------
    const dryRunCli = runSeedCli(['--reset', '--dry-run'], {
      NODE_ENV: 'development',
      MONGODB_URI: disposableUri,
      ALLOW_DEMO_RESET: 'false',
    });
    assert.equal(dryRunCli.status, 0, `Dry-run failed: ${dryRunCli.stderr}`);
    assert.match(dryRunCli.stdout, /Resolved Environment: development/);
    assert.match(dryRunCli.stdout, /Resolved Database: medifind_demo_test/);
    assert.match(dryRunCli.stdout, /users: matched=3, wouldDelete=3/);
    assert.match(dryRunCli.stdout, /pharmacies: matched=10, wouldDelete=10/);
    assert.match(dryRunCli.stdout, /pharmacyapplications: matched=1, wouldDelete=1/);
    assert.match(dryRunCli.stdout, /medicines: matched=21, wouldDelete=21/);
    assert.match(dryRunCli.stdout, /stocks: matched=54, wouldDelete=54/);
    assert.match(dryRunCli.stdout, /stockhistories: matched=3, wouldDelete=3/);
    assert.match(dryRunCli.stdout, /systemsettings: matched=1, wouldDelete=1/);
    // Must never print secrets, connection strings, or demo PII
    assert.equal(dryRunCli.stdout.includes('mongodb://'), false);
    assert.equal(dryRunCli.stdout.includes('MediFind2026!Demo'), false);
    assert.equal(dryRunCli.stdout.includes('demo.admin@medifind.example'), false);

    await mongoose.connect(disposableUri);
    assert.deepEqual(await getSnapshotCounts(), afterFirstSeed);
    await mongoose.disconnect();

    // ------------------------------------------------------------------------
    // 2. Reset without ALLOW_DEMO_RESET=true is refused
    // ------------------------------------------------------------------------
    const noConfirmCli = runSeedCli(['--reset'], {
      NODE_ENV: 'test',
      MONGODB_URI: disposableUri,
      ALLOW_DEMO_RESET: 'false',
    });
    assert.notEqual(noConfirmCli.status, 0);
    assert.match(noConfirmCli.stderr, /ALLOW_DEMO_RESET=true/);

    // ------------------------------------------------------------------------
    // 3. Reset against an unapproved database name is refused
    // ------------------------------------------------------------------------
    for (const badDb of ['medifind', 'medifind_staging', 'medifind_prod', 'test']) {
      const badDbUri = mongod.getUri(badDb);
      const badDbCli = runSeedCli(['--reset'], {
        NODE_ENV: 'development',
        MONGODB_URI: badDbUri,
        ALLOW_DEMO_RESET: 'true',
      });
      assert.notEqual(badDbCli.status, 0, `Expected refusal for DB ${badDb}`);
      assert.match(badDbCli.stderr, /unapproved database/i);
    }

    // ------------------------------------------------------------------------
    // 4. Reset in production mode is refused (even with ALLOW_DEMO_RESET=true + demo DB)
    // ------------------------------------------------------------------------
    const prodCli = runSeedCli(['--reset'], {
      NODE_ENV: 'production',
      MONGODB_URI: disposableUri,
      ALLOW_DEMO_RESET: 'true',
    });
    assert.notEqual(prodCli.status, 0);
    assert.match(prodCli.stderr, /strictly forbidden when NODE_ENV=production/i);

    // ------------------------------------------------------------------------
    // 8. Failed database connection exits non-zero and does not claim success
    // ------------------------------------------------------------------------
    const offlineCli = runSeedCli(['--reset'], {
      NODE_ENV: 'test',
      MONGODB_URI: 'mongodb://testuser:SecretPass123@127.0.0.1:29999/medifind_demo_test',
      ALLOW_DEMO_RESET: 'true',
      SEED_CONNECT_TIMEOUT_MS: '500',
    });
    assert.notEqual(offlineCli.status, 0);
    assert.equal(offlineCli.stdout.includes('Completed Successfully'), false);
    assert.equal(offlineCli.stderr.includes('SecretPass123'), false);

    // Verify DB still intact after all refused resets
    await mongoose.connect(disposableUri);
    assert.deepEqual(await getSnapshotCounts(), afterFirstSeed);
    await mongoose.disconnect();

    // ------------------------------------------------------------------------
    // 5, 6, 7. Confirmed reset deletes ONLY marked synthetic records;
    //          sentinels and unmarked legacy records remain unchanged
    // ------------------------------------------------------------------------
    const confirmedResetCli = runSeedCli(['--reset'], {
      NODE_ENV: 'test',
      MONGODB_URI: disposableUri,
      ALLOW_DEMO_RESET: 'true',
    });
    assert.equal(confirmedResetCli.status, 0, `Confirmed reset failed: ${confirmedResetCli.stderr}`);
    assert.match(confirmedResetCli.stdout, /Resolved Environment: test/);
    assert.match(confirmedResetCli.stdout, /Resolved Database: medifind_demo_test/);
    assert.match(confirmedResetCli.stdout, /Total: matched=93, deleted=93, preservedReferenced=0/);

    await mongoose.connect(disposableUri);
    const afterResetCounts = await getSnapshotCounts();
    assert.deepEqual(afterResetCounts, {
      users: 2,
      pharmacies: 2,
      applications: 2,
      medicines: 2,
      stocks: 2,
      stockHistories: 2,
      systemSettings: 2,
    });

    // Verify 0 records from the synthetic batch remain
    const remainingBatchFilter = {
      isDemoData: true,
      demoSeedBatchId: DEFAULT_DEMO_SEED_BATCH_ID,
    };
    const remainingSynthetic = await Promise.all([
      User.countDocuments(remainingBatchFilter),
      Pharmacy.countDocuments(remainingBatchFilter),
      PharmacyApplication.countDocuments(remainingBatchFilter),
      Medicine.countDocuments(remainingBatchFilter),
      Stock.countDocuments(remainingBatchFilter),
      StockHistory.countDocuments(remainingBatchFilter),
      SystemSetting.countDocuments(remainingBatchFilter),
    ]);
    assert.deepEqual(remainingSynthetic, [0, 0, 0, 0, 0, 0, 0]);

    // Verify sentinels + legacy records still exist intact
    assert.ok(await User.findOne({ email: 'sentinel.owner@realclinic.org', isDemoData: false }));
    assert.ok(await User.findOne({ email: 'legacy.unmarked@old.example' }));
    assert.ok(await Pharmacy.findOne({ normalizedLicenseNo: 'REAL-LIC-1001', isDemoData: false }));
    assert.ok(await Pharmacy.findOne({ normalizedLicenseNo: 'DGDA/LEGACY-0001' }));
    assert.ok(await PharmacyApplication.findOne({ normalizedLicenseNo: 'REAL-APP-2001', isDemoData: false }));
    assert.ok(await PharmacyApplication.findOne({ normalizedLicenseNo: 'DGDA/LEGACY-APP-1' }));
    assert.ok(await Medicine.findOne({ id: 'med_sentinel_insulin', isDemoData: false }));
    assert.ok(await Medicine.findOne({ id: 'med_legacy_unmarked' }));
    assert.ok(await Stock.findOne({ stockId: 'stk_sentinel_001', isDemoData: false }));
    assert.ok(await Stock.findOne({ stockId: 'stk_legacy_001' }));
    assert.ok(await StockHistory.findOne({ historyId: 'hist_sentinel_001', isDemoData: false }));
    assert.ok(await StockHistory.findOne({ historyId: 'hist_legacy_001' }));
    assert.ok(await SystemSetting.findOne({ key: 'sentinel_maintenance_mode', isDemoData: false }));
    assert.ok(await SystemSetting.findOne({ key: 'legacy_unmarked_setting' }));

    // ------------------------------------------------------------------------
    // Extra: Batch scoping & relationship preservation when a non-demo Stock
    //        references a synthetic Medicine
    // ------------------------------------------------------------------------
    await mongoose.disconnect();
    await runSeed({
      argv: [],
      env: { NODE_ENV: 'test', MONGODB_URI: disposableUri, DEMO_SEED_BATCH_ID: 'batch-alpha' },
    });

    await mongoose.connect(disposableUri);
    // Add a second batch record and a sentinel Stock referencing batch-alpha's med_paracetamol_500
    await SystemSetting.create({
      key: 'batch_beta_setting',
      value: { ok: true },
      isDemoData: true,
      demoSeedBatchId: 'batch-beta',
    });
    const sentinelPharmacy = await Pharmacy.findOne({ normalizedLicenseNo: 'REAL-LIC-1001' });
    await Stock.create({
      stockId: 'stk_sentinel_cross_ref',
      pharmacyId: sentinelPharmacy._id,
      medicineId: 'med_paracetamol_500',
      status: 'available',
      quantity: 10,
      price: 5,
      isDemoData: false,
    });
    await mongoose.disconnect();

    // Reset only batch-alpha: med_paracetamol_500 must be preserved (referenced by sentinel Stock),
    // and batch-beta must be untouched!
    const alphaReset = await runSeed({
      argv: ['--reset'],
      env: {
        NODE_ENV: 'test',
        MONGODB_URI: disposableUri,
        ALLOW_DEMO_RESET: 'true',
        DEMO_SEED_BATCH_ID: 'batch-alpha',
      },
    });
    assert.equal(alphaReset.mode, 'reset');
    assert.equal(alphaReset.resetOutcome.totalSkippedReferenced, 1);

    await mongoose.connect(disposableUri);
    assert.ok(await Medicine.findOne({ id: 'med_paracetamol_500', demoSeedBatchId: 'batch-alpha' }));
    assert.equal(await Medicine.countDocuments({ demoSeedBatchId: 'batch-alpha' }), 1);
    assert.ok(await SystemSetting.findOne({ key: 'batch_beta_setting', demoSeedBatchId: 'batch-beta' }));
    await mongoose.disconnect();
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    await mongod.stop();
  }
});
