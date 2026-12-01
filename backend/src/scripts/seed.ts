// backend/src/scripts/seed.ts
import crypto from 'crypto';
import mongoose, { Types } from 'mongoose';
import bcrypt from 'bcrypt';
import dotenv from 'dotenv';
import { User } from '../models/User';
import { Pharmacy } from '../models/Pharmacy';
import { PharmacyApplication } from '../models/PharmacyApplication';
import { Medicine } from '../models/Medicine';
import { Stock } from '../models/Stock';
import { StockHistory } from '../models/StockHistory';
import { SystemSetting } from '../models/SystemSetting';
import {
  syntheticMedicines,
  syntheticStockItems,
  syntheticStockHistory,
  syntheticDhakaLocation,
  syntheticWeeklyHours,
} from '../fixtures/syntheticFixtures';
import { formatWeeklyHours } from '../validation/commonValidators';
import { assertStrongProvisionedPassword } from '../utils/accountSecurity';
import {
  assertDatabaseConnected,
  DemoResetOutcome,
  DemoResetPlan,
  executeDemoBatchReset,
  planDemoBatchReset,
  sanitizeConnectionError,
  SeedRuntimeInput,
  SeedSafetyError,
  ValidatedSeedConfig,
  validateSeedConfig,
} from './seedSafety';

const DEFAULT_DEMO_TTL_HOURS = 72;

export interface ResolvedDemoPasswords {
  customerPassword: string;
  ownerPassword: string;
  pendingOwnerPassword: string;
  adminPassword?: string;
  explicitFromEnv: boolean;
}

function resolveDemoTtlHours(env: NodeJS.ProcessEnv): number {
  const raw = (env.DEMO_ACCOUNT_TTL_HOURS || '').trim();
  if (!raw) return DEFAULT_DEMO_TTL_HOURS;
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 720) {
    throw new SeedSafetyError(
      'INVALID_DEMO_TTL',
      'DEMO_ACCOUNT_TTL_HOURS must be between 1 and 720 hours.'
    );
  }
  return parsed;
}

/**
 * Resolves per-account demo credentials without any hardcoded shared passwords.
 * In staging/development, distinct per-account secrets must be supplied via env
 * unless running in isolated NODE_ENV=test or explicit --ephemeral-random-passwords.
 */
export function resolveDemoSeedCredentials(
  env: NodeJS.ProcessEnv,
  argv: string[],
  nodeEnv: string
): ResolvedDemoPasswords {
  const allowEphemeral =
    nodeEnv.toLowerCase() === 'test' || argv.includes('--ephemeral-random-passwords');
  const includeAdmin = (env.SEED_INCLUDE_DEMO_ADMIN || '').trim().toLowerCase() === 'true';

  const rawCustomer = (env.DEMO_CUSTOMER_PASSWORD || '').trim();
  const rawOwner = (env.DEMO_OWNER_PASSWORD || '').trim();
  const rawPendingOwner = (env.DEMO_PENDING_OWNER_PASSWORD || '').trim();
  const rawAdmin = (env.DEMO_ADMIN_PASSWORD || '').trim();

  const hasAllCoreFromEnv = Boolean(rawCustomer && rawOwner && rawPendingOwner);

  if (!hasAllCoreFromEnv) {
    if (!allowEphemeral || nodeEnv.toLowerCase() === 'staging') {
      throw new SeedSafetyError(
        'MISSING_DEMO_CREDENTIALS',
        'Per-account demo passwords (DEMO_CUSTOMER_PASSWORD, DEMO_OWNER_PASSWORD, DEMO_PENDING_OWNER_PASSWORD) must be configured via environment variables or secret manager.'
      );
    }

    const gen = () => `${crypto.randomBytes(18).toString('base64url')}!9aZ`;
    return {
      customerPassword: rawCustomer || gen(),
      ownerPassword: rawOwner || gen(),
      pendingOwnerPassword: rawPendingOwner || gen(),
      adminPassword: includeAdmin ? rawAdmin || gen() : undefined,
      explicitFromEnv: false,
    };
  }

  try {
    const customerPassword = assertStrongProvisionedPassword(rawCustomer, 'DEMO_CUSTOMER_PASSWORD', 12);
    const ownerPassword = assertStrongProvisionedPassword(rawOwner, 'DEMO_OWNER_PASSWORD', 12);
    const pendingOwnerPassword = assertStrongProvisionedPassword(
      rawPendingOwner,
      'DEMO_PENDING_OWNER_PASSWORD',
      12
    );

    const passwords = [customerPassword, ownerPassword, pendingOwnerPassword];
    let adminPassword: string | undefined;

    if (includeAdmin) {
      adminPassword = assertStrongProvisionedPassword(rawAdmin, 'DEMO_ADMIN_PASSWORD', 14);
      passwords.push(adminPassword);
    }

    if (new Set(passwords).size !== passwords.length) {
      throw new SeedSafetyError(
        'SHARED_DEMO_PASSWORD_FORBIDDEN',
        'Demo accounts must not share the same password. Provide a distinct password per account.'
      );
    }

    return {
      customerPassword,
      ownerPassword,
      pendingOwnerPassword,
      adminPassword,
      explicitFromEnv: true,
    };
  } catch (err) {
    if (err instanceof SeedSafetyError) throw err;
    throw new SeedSafetyError(
      'WEAK_DEMO_CREDENTIALS',
      err instanceof Error ? err.message : 'Invalid demo credentials configuration.'
    );
  }
}

export interface SeedRunOptions extends SeedRuntimeInput {
  serverSelectionTimeoutMS?: number;
}

export interface SeedUpsertSummary {
  batchId: string;
  usersCreated: number;
  usersExisting: number;
  medicinesUpserted: number;
  pharmaciesCreated: number;
  applicationsCreated: number;
  stockUpserted: number;
  stockHistoryCreated: number;
  stockHistoryExisting: number;
  settingsUpserted: number;
}

export interface SeedExecutionReport {
  mode: 'dry-run' | 'reset' | 'seed';
  config: Omit<ValidatedSeedConfig, 'mongoUri'>;
  dryRunPlan?: DemoResetPlan;
  resetOutcome?: DemoResetOutcome;
  seedSummary?: SeedUpsertSummary;
}

async function seedDemoFixtures(
  batchId: string,
  credentials: ResolvedDemoPasswords,
  ttlHours: number
): Promise<SeedUpsertSummary> {
  console.log('[Seed] Synchronizing schema indexes safely...');
  await Promise.all([
    User.init(),
    Pharmacy.init(),
    PharmacyApplication.init(),
    Medicine.init(),
    Stock.init(),
    StockHistory.init(),
    SystemSetting.init(),
  ]);
  console.log('[Seed] Schema indexes synchronized.');

  const summary: SeedUpsertSummary = {
    batchId,
    usersCreated: 0,
    usersExisting: 0,
    medicinesUpserted: 0,
    pharmaciesCreated: 0,
    applicationsCreated: 0,
    stockUpserted: 0,
    stockHistoryCreated: 0,
    stockHistoryExisting: 0,
    settingsUpserted: 0,
  };

  const now = new Date();
  const demoExpiresAt = new Date(now.getTime() + ttlHours * 60 * 60 * 1000);

  const [customerHash, ownerHash, pendingOwnerHash, adminHash] = await Promise.all([
    bcrypt.hash(credentials.customerPassword, 10),
    bcrypt.hash(credentials.ownerPassword, 10),
    bcrypt.hash(credentials.pendingOwnerPassword, 10),
    credentials.adminPassword ? bcrypt.hash(credentials.adminPassword, 12) : Promise.resolve(null),
  ]);

  // 1. Seed Synthetic Customer Demo Account (minimum privilege: CUSTOMER)
  const customerEmail = 'demo.customer@medifind.example';
  let customerUser = await User.findOne({ email: customerEmail });
  if (!customerUser) {
    customerUser = await User.create({
      name: 'Ayesha Rahman (Synthetic Demo Customer)',
      email: customerEmail,
      phone: '+8801700000002',
      password: customerHash,
      passwordHash: customerHash,
      role: 'CUSTOMER',
      status: 'active',
      isDemoData: true,
      demoSeedBatchId: batchId,
      demoExpiresAt,
      credentialsRotatedAt: now,
      tokenVersion: 0,
      createdAt: now,
      updatedAt: now,
    });
    summary.usersCreated += 1;
  } else {
    if (customerUser.isDemoData === true) {
      const setUpdate: Record<string, unknown> = {
        demoSeedBatchId: batchId,
        demoExpiresAt,
      };
      if (credentials.explicitFromEnv) {
        setUpdate.password = customerHash;
        setUpdate.passwordHash = customerHash;
        setUpdate.credentialsRotatedAt = now;
      }
      await User.updateOne({ _id: customerUser._id }, { $set: setUpdate });
    }
    summary.usersExisting += 1;
  }

  // Optional demo admin ONLY if explicitly requested via SEED_INCLUDE_DEMO_ADMIN=true with distinct secret
  if (adminHash) {
    const adminEmail = 'demo.admin@medifind.example';
    const existingAdmin = await User.findOne({ email: adminEmail });
    if (!existingAdmin) {
      await User.create({
        name: 'Staging Demo Reviewer Admin',
        email: adminEmail,
        phone: '+8801700000001',
        password: adminHash,
        passwordHash: adminHash,
        role: 'ADMIN',
        status: 'active',
        isDemoData: true,
        demoSeedBatchId: batchId,
        demoExpiresAt,
        credentialsRotatedAt: now,
        tokenVersion: 0,
        createdAt: now,
        updatedAt: now,
      });
    } else if (existingAdmin.isDemoData === true && credentials.explicitFromEnv) {
      await User.updateOne(
        { _id: existingAdmin._id },
        {
          $set: {
            password: adminHash,
            passwordHash: adminHash,
            demoSeedBatchId: batchId,
            demoExpiresAt,
            credentialsRotatedAt: now,
          },
        }
      );
    }
  }

  // 2. Seed Synthetic Verified Pharmacy Owner Account (minimum privilege: PHARMACY)
  const ownerEmail = 'demo.owner@medifind.example';
  let ownerUser = await User.findOne({ email: ownerEmail });
  if (!ownerUser) {
    ownerUser = await User.create({
      name: 'Dr. Rafiqul Islam (Synthetic Demo Owner)',
      email: ownerEmail,
      phone: '+8801712345678',
      password: ownerHash,
      passwordHash: ownerHash,
      role: 'PHARMACY',
      status: 'active',
      isDemoData: true,
      demoSeedBatchId: batchId,
      demoExpiresAt,
      credentialsRotatedAt: now,
      tokenVersion: 0,
      createdAt: now,
      updatedAt: now,
    });
    summary.usersCreated += 1;
  } else {
    if (ownerUser.isDemoData === true) {
      const setUpdate: Record<string, unknown> = {
        demoSeedBatchId: batchId,
        demoExpiresAt,
      };
      if (credentials.explicitFromEnv) {
        setUpdate.password = ownerHash;
        setUpdate.passwordHash = ownerHash;
        setUpdate.credentialsRotatedAt = now;
      }
      await User.updateOne({ _id: ownerUser._id }, { $set: setUpdate });
    }
    summary.usersExisting += 1;
  }

  // 3. Seed Synthetic Pending Pharmacy Owner Account (minimum privilege: PHARMACY)
  const pendingOwnerEmail = 'demo.pending.owner@medifind.example';
  let pendingOwnerUser = await User.findOne({ email: pendingOwnerEmail });
  if (!pendingOwnerUser) {
    pendingOwnerUser = await User.create({
      name: 'Kamal Hossain (Pending Applicant Demo)',
      email: pendingOwnerEmail,
      phone: '+8801819876543',
      password: pendingOwnerHash,
      passwordHash: pendingOwnerHash,
      role: 'PHARMACY',
      status: 'active',
      isDemoData: true,
      demoSeedBatchId: batchId,
      demoExpiresAt,
      credentialsRotatedAt: now,
      tokenVersion: 0,
      createdAt: now,
      updatedAt: now,
    });
    summary.usersCreated += 1;
  } else {
    if (pendingOwnerUser.isDemoData === true) {
      const setUpdate: Record<string, unknown> = {
        demoSeedBatchId: batchId,
        demoExpiresAt,
      };
      if (credentials.explicitFromEnv) {
        setUpdate.password = pendingOwnerHash;
        setUpdate.passwordHash = pendingOwnerHash;
        setUpdate.credentialsRotatedAt = now;
      }
      await User.updateOne({ _id: pendingOwnerUser._id }, { $set: setUpdate });
    }
    summary.usersExisting += 1;
  }

  // 4. Seed Curated Medicine Catalogue
  for (const med of syntheticMedicines) {
    const existingMed = await Medicine.findOne({ id: med.id });
    if (!existingMed) {
      await Medicine.create({
        id: med.id,
        brandName: med.name,
        name: med.name,
        genericName: med.genericName,
        dosageForm: med.form,
        form: med.form,
        strength: med.strength,
        manufacturer: med.manufacturer,
        description: med.description,
        prescriptionRequired: med.prescriptionRequired,
        active: med.active,
        source: 'DGDA_Curated',
        isDemoData: true,
        demoSeedBatchId: batchId,
      });
      summary.medicinesUpserted += 1;
    } else if (existingMed.isDemoData === true) {
      await Medicine.updateOne(
        { _id: existingMed._id },
        {
          $set: {
            brandName: med.name,
            name: med.name,
            genericName: med.genericName,
            dosageForm: med.form,
            form: med.form,
            strength: med.strength,
            manufacturer: med.manufacturer,
            description: med.description,
            prescriptionRequired: med.prescriptionRequired,
            active: med.active,
            source: 'DGDA_Curated',
            demoSeedBatchId: batchId,
          },
        }
      );
      summary.medicinesUpserted += 1;
    }
  }

  // 5. Seed Verified Demo Pharmacy
  const verifiedLicenseNo = 'DGDA/DA-2024-8901';
  let verifiedPharmacy = await Pharmacy.findOne({ normalizedLicenseNo: verifiedLicenseNo });
  if (!verifiedPharmacy && ownerUser) {
    verifiedPharmacy = await Pharmacy.create({
      ownerId: ownerUser._id,
      name: 'Green Life Model Pharmacy [DEMO STAGING]',
      ownerName: 'Dr. Rafiqul Islam',
      phone: '+8801712345678',
      email: ownerEmail,
      address: 'House 42, Road 9A, Dhanmondi, Dhaka - 1209',
      streetAddress: 'House 42, Road 9A, Dhanmondi',
      city: 'Dhaka',
      area: 'Dhanmondi',
      postalCode: '1209',
      formattedAddress: 'House 42, Road 9A, Dhanmondi, Dhaka - 1209',
      licenseNo: verifiedLicenseNo,
      normalizedLicenseNo: verifiedLicenseNo,
      issuingAuthority: 'Directorate General of Drug Administration (DGDA)',
      licenseExpiryDate: '2028-12-31',
      licenseType: 'Retail Drug Licence (Form 24)',
      location: syntheticDhakaLocation,
      latitude: 23.7465,
      longitude: 90.376,
      openingHours: formatWeeklyHours(syntheticWeeklyHours),
      structuredHours: syntheticWeeklyHours,
      status: 'verified',
      verificationReason: 'Licence and premises verified by DGDA Regional Inspector [Demo].',
      decisionReason: 'Licence and premises verified by DGDA Regional Inspector [Demo].',
      isDemoData: true,
      demoSeedBatchId: batchId,
      createdAt: now,
      updatedAt: now,
    });
    summary.pharmaciesCreated += 1;
  } else if (verifiedPharmacy && verifiedPharmacy.isDemoData === true && verifiedPharmacy.demoSeedBatchId !== batchId) {
    await Pharmacy.updateOne({ _id: verifiedPharmacy._id }, { $set: { demoSeedBatchId: batchId } });
  }

  // 6. Seed Pending Application for Admin Queue Walkthrough
  const pendingLicenseNo = 'DGDA/DH-2024-5544';
  const existingPendingApp = await PharmacyApplication.findOne({
    normalizedLicenseNo: pendingLicenseNo,
  });
  if (!existingPendingApp && pendingOwnerUser) {
    await PharmacyApplication.create({
      ownerId: pendingOwnerUser._id,
      status: 'pending',
      submittedAt: now,
      message: 'Pharmacy application submitted successfully and is pending administrator review.',
      normalizedLicenseNo: pendingLicenseNo,
      isDemoData: true,
      demoSeedBatchId: batchId,
      data: {
        name: 'Care & Cure Chemist [DEMO PENDING REVIEW]',
        ownerName: 'Kamal Hossain',
        phone: '+8801819876543',
        email: pendingOwnerEmail,
        streetAddress: '12 Mirpur Road, Mirpur-10',
        city: 'Dhaka',
        area: 'Mirpur',
        postalCode: '1216',
        formattedAddress: '12 Mirpur Road, Mirpur-10, Dhaka - 1216',
        licenseNo: pendingLicenseNo,
        issuingAuthority: 'Directorate General of Drug Administration (DGDA)',
        licenseExpiryDate: '2027-06-30',
        licenseType: 'Retail Drug Licence (Form 24)',
        latitude: 23.8069,
        longitude: 90.3687,
        location: { type: 'Point', coordinates: [90.3687, 23.8069] },
        openingHours: 'Mon-Sun: 09:00 - 23:00',
        structuredHours: syntheticWeeklyHours,
        notes: 'Synthetic pending application for administrator verification demo.',
      },
    });
    summary.applicationsCreated += 1;
  } else if (
    existingPendingApp &&
    existingPendingApp.isDemoData === true &&
    existingPendingApp.demoSeedBatchId !== batchId
  ) {
    await PharmacyApplication.updateOne(
      { _id: existingPendingApp._id },
      { $set: { demoSeedBatchId: batchId } }
    );
  }

  // 7. Seed Synthetic Stock Items & History for Verified Pharmacy
  if (verifiedPharmacy) {
    const stockIdByMedicine = new Map<string, Types.ObjectId | string>();

    for (const item of syntheticStockItems) {
      const existingStock = await Stock.findOne({
        pharmacyId: verifiedPharmacy._id,
        medicineId: item.medicineId,
      });

      if (!existingStock) {
        const createdStock = await Stock.create({
          stockId: item.stockId,
          pharmacyId: verifiedPharmacy._id,
          medicineId: item.medicineId,
          status: item.status,
          stockStatus: item.status,
          quantity: item.quantity,
          price: item.price,
          notes: item.notes,
          updatedBy: ownerUser?._id ?? null,
          updatedByName: 'Dr. Rafiqul Islam (Synthetic Demo Owner)',
          updatedAt: new Date(item.updatedAt),
          isDemoData: true,
          demoSeedBatchId: batchId,
        });
        stockIdByMedicine.set(String(item.medicineId), createdStock._id as Types.ObjectId);
        summary.stockUpserted += 1;
      } else {
        stockIdByMedicine.set(String(item.medicineId), existingStock._id as Types.ObjectId);
        if (existingStock.isDemoData === true) {
          await Stock.updateOne(
            { _id: existingStock._id },
            {
              $set: {
                stockId: item.stockId,
                status: item.status,
                stockStatus: item.status,
                quantity: item.quantity,
                price: item.price,
                notes: item.notes,
                updatedAt: new Date(item.updatedAt),
                demoSeedBatchId: batchId,
              },
            }
          );
          summary.stockUpserted += 1;
        }
      }
    }

    for (const hist of syntheticStockHistory) {
      const existingHist = await StockHistory.findOne({
        pharmacyId: verifiedPharmacy._id,
        historyId: hist.historyId,
      });

      if (!existingHist) {
        await StockHistory.create({
          historyId: hist.historyId,
          stockId: stockIdByMedicine.get(String(hist.medicineId)) ?? hist.stockId,
          pharmacyId: verifiedPharmacy._id,
          medicineId: hist.medicineId,
          oldStatus: hist.oldStatus,
          newStatus: hist.newStatus,
          oldQuantity: hist.oldQuantity,
          newQuantity: hist.newQuantity,
          changedBy: ownerUser?._id ?? null,
          changedByName: 'Dr. Rafiqul Islam (Synthetic Demo Owner)',
          changedAt: new Date(hist.changedAt),
          isDemoData: true,
          demoSeedBatchId: batchId,
        });
        summary.stockHistoryCreated += 1;
      } else {
        summary.stockHistoryExisting += 1;
      }
    }
  }

  // 8. Seed Default System Quality Thresholds
  const existingSetting = await SystemSetting.findOne({ key: 'quality_thresholds' });
  if (!existingSetting) {
    await SystemSetting.create({
      key: 'quality_thresholds',
      value: {
        staleThresholdHours: 24,
        unverifiedReportThreshold: 3,
      },
      description: 'Default synthetic demo quality thresholds.',
      isDemoData: true,
      demoSeedBatchId: batchId,
      updatedAt: now,
    });
    summary.settingsUpserted += 1;
  } else if (existingSetting.isDemoData === true) {
    await SystemSetting.updateOne(
      { _id: existingSetting._id },
      {
        $set: {
          value: {
            staleThresholdHours: 24,
            unverifiedReportThreshold: 3,
          },
          demoSeedBatchId: batchId,
          updatedAt: now,
        },
      }
    );
    summary.settingsUpserted += 1;
  }

  return summary;
}

function printDryRunReport(plan: DemoResetPlan): void {
  console.log('\n[Seed Dry-Run] Matching synthetic records (no changes made):');
  for (const col of plan.collections) {
    console.log(
      `  - ${col.collection}: matched=${col.matchedCount}, wouldDelete=${col.deletableCount}, preservedReferenced=${col.skippedReferencedCount}`
    );
  }
  console.log(
    `[Seed Dry-Run] Total: matched=${plan.totalMatched}, wouldDelete=${plan.totalDeletable}, preservedReferenced=${plan.totalSkippedReferenced}\n`
  );
}

function printResetReport(outcome: DemoResetOutcome): void {
  console.log('\n[Seed Reset] Synthetic demo batch cleanup completed:');
  for (const col of outcome.collections) {
    console.log(
      `  - ${col.collection}: matched=${col.matchedCount}, deleted=${col.deletedCount}, preservedReferenced=${col.skippedReferencedCount}`
    );
  }
  console.log(
    `[Seed Reset] Total: matched=${outcome.totalMatched}, deleted=${outcome.totalDeleted}, preservedReferenced=${outcome.totalSkippedReferenced}\n`
  );
}

/**
 * Runs the guarded seed, dry-run, or confirmed demo reset workflow against MongoDB.
 * Throws SeedSafetyError or connection errors on failure (never falls back to in-memory).
 */
export async function runSeed(options: SeedRunOptions = {}): Promise<SeedExecutionReport> {
  const config = validateSeedConfig(options);
  const env = options.env ?? process.env;
  const argv = options.argv ?? process.argv.slice(2);
  const isSeedMode = !config.isDryRun && !config.isReset;
  const resolvedCredentials = isSeedMode
    ? resolveDemoSeedCredentials(env, argv, config.nodeEnv)
    : null;
  const ttlHours = isSeedMode ? resolveDemoTtlHours(env) : DEFAULT_DEMO_TTL_HOURS;
  const modeLabel = config.isDryRun
    ? 'DRY-RUN RESET (no mutations)'
    : config.isReset
    ? 'CONFIRMED RESET (synthetic batch deletion)'
    : 'SEED (idempotent upsert)';

  console.log(`[Seed] Resolved Environment: ${config.nodeEnv}`);
  console.log(`[Seed] Resolved Database: ${config.databaseName}`);
  console.log(`[Seed] Seed Batch ID: ${config.demoSeedBatchId}`);
  console.log(`[Seed] Mode: ${modeLabel}`);

  try {
    const envTimeout = Number(process.env.SEED_CONNECT_TIMEOUT_MS);
    const timeoutMs =
      options.serverSelectionTimeoutMS ??
      (Number.isFinite(envTimeout) && envTimeout > 0 ? envTimeout : 5000);
    await mongoose.connect(config.mongoUri, {
      serverSelectionTimeoutMS: timeoutMs,
    });
    assertDatabaseConnected();
    console.log(`[Seed] Connected to MongoDB database "${config.databaseName}".`);
  } catch (err: unknown) {
    const safeMsg = sanitizeConnectionError(err);
    throw new SeedSafetyError(
      'DATABASE_CONNECTION_FAILED',
      `Failed to connect to MongoDB database "${config.databaseName}" (${safeMsg}). In-memory fallback is disabled for seed/reset operations.`
    );
  }

  const publicConfig: Omit<ValidatedSeedConfig, 'mongoUri'> = {
    nodeEnv: config.nodeEnv,
    databaseName: config.databaseName,
    isReset: config.isReset,
    isDryRun: config.isDryRun,
    allowDemoReset: config.allowDemoReset,
    demoSeedBatchId: config.demoSeedBatchId,
  };

  try {
    if (config.isDryRun) {
      const dryRunPlan = await planDemoBatchReset(config.demoSeedBatchId);
      printDryRunReport(dryRunPlan);
      return {
        mode: 'dry-run',
        config: publicConfig,
        dryRunPlan,
      };
    }

    if (config.isReset) {
      const plan = await planDemoBatchReset(config.demoSeedBatchId);
      const resetOutcome = await executeDemoBatchReset(plan, config.demoSeedBatchId);
      printResetReport(resetOutcome);
      return {
        mode: 'reset',
        config: publicConfig,
        resetOutcome,
      };
    }

    const seedSummary = await seedDemoFixtures(
      config.demoSeedBatchId,
      resolvedCredentials!,
      ttlHours
    );
    console.log('\n======================================================');
    console.log('  MediFind Synthetic Demo Seed Completed Successfully');
    console.log('======================================================');
    console.log(`Database: ${config.databaseName} (Batch: ${config.demoSeedBatchId})`);
    console.log(
      `Users created/existing: ${seedSummary.usersCreated}/${seedSummary.usersExisting}`
    );
    console.log(`Medicines upserted: ${seedSummary.medicinesUpserted}`);
    console.log(`Pharmacies created: ${seedSummary.pharmaciesCreated}`);
    console.log(`Applications created: ${seedSummary.applicationsCreated}`);
    console.log(`Stock upserted: ${seedSummary.stockUpserted}`);
    console.log(
      `Stock history created/existing: ${seedSummary.stockHistoryCreated}/${seedSummary.stockHistoryExisting}`
    );
    console.log(`Settings upserted: ${seedSummary.settingsUpserted}`);
    console.log('======================================================\n');

    return {
      mode: 'seed',
      config: publicConfig,
      seedSummary,
    };
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log('[Seed] Disconnected from database.');
    }
  }
}

if (require.main === module) {
  dotenv.config();
  runSeed()
    .then(() => {
      process.exit(0);
    })
    .catch((err: unknown) => {
      const safeMsg = sanitizeConnectionError(err);
      console.error(`[Seed Fatal] ${safeMsg}`);
      process.exit(1);
    });
}
