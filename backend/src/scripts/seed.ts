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
  SYNTHETIC_DATASET_MANIFEST,
  syntheticAdditionalStockItems,
  syntheticAdditionalVerifiedPharmacies,
  syntheticDemoAccountProfiles,
  syntheticMedicines,
  syntheticPendingPharmacyApplicationPayload,
  syntheticPharmacyApplicationPayload,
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
  const seedVersion = SYNTHETIC_DATASET_MANIFEST.version;

  const [customerHash, ownerHash, pendingOwnerHash, adminHash] = await Promise.all([
    bcrypt.hash(credentials.customerPassword, 10),
    bcrypt.hash(credentials.ownerPassword, 10),
    bcrypt.hash(credentials.pendingOwnerPassword, 10),
    credentials.adminPassword ? bcrypt.hash(credentials.adminPassword, 12) : Promise.resolve(null),
  ]);

  // 1. Seed Synthetic Customer Demo Account (minimum privilege: CUSTOMER)
  const customerProfile = syntheticDemoAccountProfiles.customer;
  const customerEmail = customerProfile.email;
  let customerUser = await User.findOne({ email: customerEmail });
  if (!customerUser) {
    customerUser = await User.create({
      name: customerProfile.name,
      email: customerEmail,
      phone: customerProfile.phone,
      password: customerHash,
      passwordHash: customerHash,
      role: 'CUSTOMER',
      status: 'active',
      isSynthetic: true,
      isDemoData: true,
      demoSeedBatchId: batchId,
      seedVersion,
      demoExpiresAt,
      credentialsRotatedAt: now,
      tokenVersion: 0,
      createdAt: now,
      updatedAt: now,
    });
    summary.usersCreated += 1;
  } else {
    if (customerUser.isDemoData === true || customerUser.isSynthetic === true) {
      const setUpdate: Record<string, unknown> = {
        isSynthetic: true,
        isDemoData: true,
        demoSeedBatchId: batchId,
        seedVersion,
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
    const adminProfile = syntheticDemoAccountProfiles.optionalAdmin;
    const adminEmail = adminProfile.email;
    const existingAdmin = await User.findOne({ email: adminEmail });
    if (!existingAdmin) {
      await User.create({
        name: adminProfile.name,
        email: adminEmail,
        phone: adminProfile.phone,
        password: adminHash,
        passwordHash: adminHash,
        role: 'ADMIN',
        status: 'active',
        isSynthetic: true,
        isDemoData: true,
        demoSeedBatchId: batchId,
        seedVersion,
        demoExpiresAt,
        credentialsRotatedAt: now,
        tokenVersion: 0,
        createdAt: now,
        updatedAt: now,
      });
    } else if ((existingAdmin.isDemoData === true || existingAdmin.isSynthetic === true) && credentials.explicitFromEnv) {
      await User.updateOne(
        { _id: existingAdmin._id },
        {
          $set: {
            password: adminHash,
            passwordHash: adminHash,
            isSynthetic: true,
            isDemoData: true,
            demoSeedBatchId: batchId,
            seedVersion,
            demoExpiresAt,
            credentialsRotatedAt: now,
          },
        }
      );
    }
  }

  // 2. Seed Synthetic Verified Pharmacy Owner Account (minimum privilege: PHARMACY)
  const ownerProfile = syntheticDemoAccountProfiles.verifiedOwner;
  const ownerEmail = ownerProfile.email;
  let ownerUser = await User.findOne({ email: ownerEmail });
  if (!ownerUser) {
    ownerUser = await User.create({
      name: ownerProfile.name,
      email: ownerEmail,
      phone: ownerProfile.phone,
      password: ownerHash,
      passwordHash: ownerHash,
      role: 'PHARMACY',
      status: 'active',
      isSynthetic: true,
      isDemoData: true,
      demoSeedBatchId: batchId,
      seedVersion,
      demoExpiresAt,
      credentialsRotatedAt: now,
      tokenVersion: 0,
      createdAt: now,
      updatedAt: now,
    });
    summary.usersCreated += 1;
  } else {
    if (ownerUser.isDemoData === true || ownerUser.isSynthetic === true) {
      const setUpdate: Record<string, unknown> = {
        isSynthetic: true,
        isDemoData: true,
        demoSeedBatchId: batchId,
        seedVersion,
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
  const pendingOwnerProfile = syntheticDemoAccountProfiles.pendingOwner;
  const pendingOwnerEmail = pendingOwnerProfile.email;
  let pendingOwnerUser = await User.findOne({ email: pendingOwnerEmail });
  if (!pendingOwnerUser) {
    pendingOwnerUser = await User.create({
      name: pendingOwnerProfile.name,
      email: pendingOwnerEmail,
      phone: pendingOwnerProfile.phone,
      password: pendingOwnerHash,
      passwordHash: pendingOwnerHash,
      role: 'PHARMACY',
      status: 'active',
      isSynthetic: true,
      isDemoData: true,
      demoSeedBatchId: batchId,
      seedVersion,
      demoExpiresAt,
      credentialsRotatedAt: now,
      tokenVersion: 0,
      createdAt: now,
      updatedAt: now,
    });
    summary.usersCreated += 1;
  } else {
    if (pendingOwnerUser.isDemoData === true || pendingOwnerUser.isSynthetic === true) {
      const setUpdate: Record<string, unknown> = {
        isSynthetic: true,
        isDemoData: true,
        demoSeedBatchId: batchId,
        seedVersion,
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
        source: 'Synthetic_Demo_Catalogue',
        isSynthetic: true,
        isDemoData: true,
        demoSeedBatchId: batchId,
        seedVersion,
      });
      summary.medicinesUpserted += 1;
    } else if (existingMed.isDemoData === true || existingMed.isSynthetic === true) {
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
            source: 'Synthetic_Demo_Catalogue',
            isSynthetic: true,
            isDemoData: true,
            demoSeedBatchId: batchId,
            seedVersion,
          },
        }
      );
      summary.medicinesUpserted += 1;
    }
  }

  // 5. Seed Verified Demo Pharmacy
  const verifiedPayload = syntheticPharmacyApplicationPayload;
  const verifiedLicenseNo = verifiedPayload.licenseNo.toUpperCase();
  let verifiedPharmacy = await Pharmacy.findOne({ normalizedLicenseNo: verifiedLicenseNo });
  if (!verifiedPharmacy && ownerUser) {
    verifiedPharmacy = await Pharmacy.create({
      ownerId: ownerUser._id,
      name: verifiedPayload.name,
      ownerName: verifiedPayload.ownerName,
      phone: verifiedPayload.phone,
      email: ownerEmail,
      address: verifiedPayload.formattedAddress,
      streetAddress: verifiedPayload.streetAddress,
      city: verifiedPayload.city,
      area: verifiedPayload.area,
      postalCode: verifiedPayload.postalCode,
      formattedAddress: verifiedPayload.formattedAddress,
      licenseNo: verifiedPayload.licenseNo,
      normalizedLicenseNo: verifiedLicenseNo,
      issuingAuthority: verifiedPayload.issuingAuthority,
      licenseExpiryDate: verifiedPayload.licenseExpiryDate,
      licenseType: verifiedPayload.licenseType,
      location: verifiedPayload.location || syntheticDhakaLocation,
      latitude: verifiedPayload.latitude,
      longitude: verifiedPayload.longitude,
      openingHours: verifiedPayload.openingHours || formatWeeklyHours(syntheticWeeklyHours),
      structuredHours: verifiedPayload.structuredHours || syntheticWeeklyHours,
      status: 'verified',
      verificationReason: 'Synthetic fixture verified for staging walkthrough.',
      decisionReason: 'Synthetic fixture verified for staging walkthrough.',
      isSynthetic: true,
      isDemoData: true,
      demoSeedBatchId: batchId,
      seedVersion,
      createdAt: now,
      updatedAt: now,
    });
    summary.pharmaciesCreated += 1;
  } else if (
    verifiedPharmacy &&
    (verifiedPharmacy.isDemoData === true || verifiedPharmacy.isSynthetic === true)
  ) {
    await Pharmacy.updateOne(
      { _id: verifiedPharmacy._id },
      { $set: { isSynthetic: true, isDemoData: true, demoSeedBatchId: batchId, seedVersion } }
    );
  }

  // 6. Seed Pending Application for Admin Queue Walkthrough
  const pendingPayload = syntheticPendingPharmacyApplicationPayload;
  const pendingLicenseNo = pendingPayload.licenseNo.toUpperCase();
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
      isSynthetic: true,
      isDemoData: true,
      demoSeedBatchId: batchId,
      seedVersion,
      data: {
        ...pendingPayload,
        email: pendingOwnerEmail,
      },
    });
    summary.applicationsCreated += 1;
  } else if (
    existingPendingApp &&
    (existingPendingApp.isDemoData === true || existingPendingApp.isSynthetic === true)
  ) {
    await PharmacyApplication.updateOne(
      { _id: existingPendingApp._id },
      { $set: { isSynthetic: true, isDemoData: true, demoSeedBatchId: batchId, seedVersion } }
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
          updatedByName: ownerProfile.name,
          updatedAt: new Date(item.updatedAt),
          isSynthetic: true,
          isDemoData: true,
          demoSeedBatchId: batchId,
          seedVersion,
        });
        stockIdByMedicine.set(String(item.medicineId), createdStock._id as Types.ObjectId);
        summary.stockUpserted += 1;
      } else {
        stockIdByMedicine.set(String(item.medicineId), existingStock._id as Types.ObjectId);
        if (existingStock.isDemoData === true || existingStock.isSynthetic === true) {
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
                isSynthetic: true,
                isDemoData: true,
                demoSeedBatchId: batchId,
                seedVersion,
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
          changedByName: ownerProfile.name,
          changedAt: new Date(hist.changedAt),
          isSynthetic: true,
          isDemoData: true,
          demoSeedBatchId: batchId,
          seedVersion,
        });
        summary.stockHistoryCreated += 1;
      } else {
        summary.stockHistoryExisting += 1;
      }
    }
  }

  // 7b. Seed Additional Verified Dhaka Demo Pharmacies & their Stock Items
  const extraPharmacyIdMap = new Map<string, Types.ObjectId | string>();
  for (const extra of syntheticAdditionalVerifiedPharmacies) {
    const extraLic = (extra.licenseNo || '').toUpperCase();
    let extraDoc = await Pharmacy.findOne({ normalizedLicenseNo: extraLic });
    if (!extraDoc) {
      extraDoc = await Pharmacy.create({
        ownerId: Types.ObjectId.isValid(String(extra.ownerId))
          ? new Types.ObjectId(String(extra.ownerId))
          : ownerUser?._id,
        name: extra.name,
        ownerName: extra.ownerName,
        phone: extra.phone,
        email: extra.email,
        address: extra.address,
        streetAddress: extra.streetAddress,
        city: extra.city,
        area: extra.area,
        postalCode: extra.postalCode,
        formattedAddress: extra.formattedAddress,
        licenseNo: extra.licenseNo,
        normalizedLicenseNo: extraLic,
        issuingAuthority: extra.issuingAuthority,
        licenseExpiryDate: extra.licenseExpiryDate,
        licenseType: extra.licenseType,
        location: extra.location,
        latitude: extra.latitude,
        longitude: extra.longitude,
        openingHours: extra.openingHours,
        structuredHours: extra.structuredHours,
        status: 'verified',
        verificationReason: extra.verificationReason,
        decisionReason: extra.decisionReason,
        isSynthetic: true,
        isDemoData: true,
        demoSeedBatchId: batchId,
        seedVersion,
        createdAt: now,
        updatedAt: now,
      });
      summary.pharmaciesCreated += 1;
    } else if (extraDoc.isDemoData === true || extraDoc.isSynthetic === true) {
      await Pharmacy.updateOne(
        { _id: extraDoc._id },
        { $set: { isSynthetic: true, isDemoData: true, demoSeedBatchId: batchId, seedVersion } }
      );
    }
    extraPharmacyIdMap.set(String(extra._id), extraDoc._id);
  }

  for (const item of syntheticAdditionalStockItems) {
    const targetPharmacyId = extraPharmacyIdMap.get(String(item.pharmacyId));
    if (!targetPharmacyId) continue;
    const existingExtraStock = await Stock.findOne({
      pharmacyId: targetPharmacyId,
      medicineId: item.medicineId,
    });
    if (!existingExtraStock) {
      await Stock.create({
        stockId: item.stockId,
        pharmacyId: targetPharmacyId,
        medicineId: item.medicineId,
        status: item.status,
        stockStatus: item.status,
        quantity: item.quantity,
        price: item.price,
        notes: item.notes,
        updatedBy: ownerUser?._id ?? null,
        updatedByName: ownerProfile.name,
        updatedAt: new Date(item.updatedAt),
        isSynthetic: true,
        isDemoData: true,
        demoSeedBatchId: batchId,
        seedVersion,
      });
      summary.stockUpserted += 1;
    } else if (existingExtraStock.isDemoData === true || existingExtraStock.isSynthetic === true) {
      await Stock.updateOne(
        { _id: existingExtraStock._id },
        {
          $set: {
            status: item.status,
            stockStatus: item.status,
            quantity: item.quantity,
            price: item.price,
            notes: item.notes,
            updatedAt: new Date(item.updatedAt),
            isSynthetic: true,
            isDemoData: true,
            demoSeedBatchId: batchId,
            seedVersion,
          },
        }
      );
      summary.stockUpserted += 1;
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
      isSynthetic: true,
      isDemoData: true,
      demoSeedBatchId: batchId,
      seedVersion,
      updatedAt: now,
    });
    summary.settingsUpserted += 1;
  } else if (existingSetting.isDemoData === true || existingSetting.isSynthetic === true) {
    await SystemSetting.updateOne(
      { _id: existingSetting._id },
      {
        $set: {
          value: {
            staleThresholdHours: 24,
            unverifiedReportThreshold: 3,
          },
          isSynthetic: true,
          isDemoData: true,
          demoSeedBatchId: batchId,
          seedVersion,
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
