// backend/src/scripts/seedSafety.ts
import mongoose, { Model, Types } from 'mongoose';
import { User } from '../models/User';
import { Pharmacy } from '../models/Pharmacy';
import { PharmacyApplication } from '../models/PharmacyApplication';
import { Medicine } from '../models/Medicine';
import { Stock } from '../models/Stock';
import { StockHistory } from '../models/StockHistory';
import { SystemSetting } from '../models/SystemSetting';
import { Reservation } from '../models/Reservation';
import { AlertSubscription } from '../models/AlertSubscription';
import {
  assertStagingDatabaseIsolation,
  EnvironmentValidationError,
  parseMongoConnectionInfo,
  parseMongoDatabaseName,
  sanitizeConnectionError,
} from '../config/env';

export { parseMongoDatabaseName, sanitizeConnectionError };

export const DEFAULT_DEMO_SEED_BATCH_ID = 'medifind-staging-demo-v1';

export const APPROVED_DEMO_DB_PATTERN =
  /^(?:medifind[_-](?:[a-z0-9]+[_-])*(?:demo|test)(?:[_-][a-z0-9]+)*|(?:demo|test)[_-]medifind(?:[_-][a-z0-9]+)*)$/i;

const DISALLOWED_DB_SEGMENTS =
  /(^|[_-])(prod|production|live|release|primary|main|master)([_-]|$)/i;

const DISALLOWED_PROD_HOST_SEGMENTS =
  /(^|[._-])(prod|production)([._-]|$)/i;

const VALID_BATCH_ID_PATTERN = /^[a-zA-Z0-9._-]+$/;

export const APPROVED_DEMO_DB_HELP =
  'Approved names must follow the demo/test convention (e.g. medifind_demo, medifind_test, medifind_demo_test, medifind_staging_demo, demo_medifind) and must not contain prod/production/live/main segments.';

export interface SeedRuntimeInput {
  argv?: string[];
  env?: NodeJS.ProcessEnv;
}

export interface ValidatedSeedConfig {
  nodeEnv: string;
  mongoUri: string;
  databaseName: string;
  isReset: boolean;
  isDryRun: boolean;
  allowDemoReset: boolean;
  demoSeedBatchId: string;
}

export class SeedSafetyError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'SeedSafetyError';
    this.code = code;
  }
}

export interface CollectionResetPlan {
  collection: string;
  matchedCount: number;
  deletableCount: number;
  skippedReferencedCount: number;
  deletableIds: Types.ObjectId[];
}

export interface DemoResetPlan {
  batchId: string;
  collections: CollectionResetPlan[];
  totalMatched: number;
  totalDeletable: number;
  totalSkippedReferenced: number;
}

export interface CollectionResetOutcome {
  collection: string;
  matchedCount: number;
  deletedCount: number;
  skippedReferencedCount: number;
}

export interface DemoResetOutcome {
  batchId: string;
  collections: CollectionResetOutcome[];
  totalMatched: number;
  totalDeleted: number;
  totalSkippedReferenced: number;
}

/**
 * Returns true only when the target database name follows the approved dedicated demo/test convention.
 */
export function isApprovedDemoDatabaseName(dbName: string): boolean {
  const trimmed = (dbName || '').trim();
  if (!trimmed || !/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
    return false;
  }
  if (DISALLOWED_DB_SEGMENTS.test(trimmed)) {
    return false;
  }
  return APPROVED_DEMO_DB_PATTERN.test(trimmed);
}

function parseBatchIdArg(argv: string[]): string | undefined {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--batch-id=')) {
      return arg.slice('--batch-id='.length);
    }
    if (arg === '--batch-id' && i + 1 < argv.length) {
      return argv[i + 1];
    }
  }
  return undefined;
}

/**
 * Validates CLI options and environment safeguards prior to opening a database connection.
 * Enforces:
 * - NODE_ENV !== production (and not prod)
 * - Valid MongoDB URI with an explicit database name
 * - Approved dedicated demo/test database name for reset and dry-run inspection
 * - Explicit ALLOW_DEMO_RESET=true confirmation for destructive reset
 */
export function validateSeedConfig(input: SeedRuntimeInput = {}): ValidatedSeedConfig {
  const argv = input.argv ?? process.argv.slice(2);
  const env = input.env ?? process.env;

  const nodeEnv = (env.NODE_ENV || 'development').trim() || 'development';
  const isReset = argv.includes('--reset');
  const isDryRun = argv.includes('--dry-run');
  const allowDemoReset = (env.ALLOW_DEMO_RESET || '').trim() === 'true';

  const argBatchId = parseBatchIdArg(argv);
  const rawBatchId =
    argBatchId !== undefined
      ? argBatchId.trim()
      : env.DEMO_SEED_BATCH_ID !== undefined
      ? env.DEMO_SEED_BATCH_ID.trim()
      : DEFAULT_DEMO_SEED_BATCH_ID;

  if (!rawBatchId || !VALID_BATCH_ID_PATTERN.test(rawBatchId)) {
    throw new SeedSafetyError(
      'INVALID_BATCH_ID',
      'Invalid DEMO_SEED_BATCH_ID. Use a non-empty alphanumeric/hyphen/underscore/dot identifier.'
    );
  }

  if (nodeEnv.toLowerCase() === 'production' || nodeEnv.toLowerCase() === 'prod') {
    throw new SeedSafetyError(
      'PRODUCTION_FORBIDDEN',
      `Database seeding and demo reset are strictly forbidden when NODE_ENV=${nodeEnv}.`
    );
  }

  const mongoUri = (env.MONGODB_URI || '').trim();
  if (!mongoUri) {
    throw new SeedSafetyError(
      'MISSING_MONGODB_URI',
      'MONGODB_URI is not configured. Provide a valid MongoDB URI targeting an approved local or test database.'
    );
  }

  const connInfo = parseMongoConnectionInfo(mongoUri);
  const databaseName = connInfo?.databaseName ?? null;
  if (!connInfo || !databaseName) {
    throw new SeedSafetyError(
      'INVALID_MONGODB_URI',
      'Could not parse a valid database name from MONGODB_URI. Include an explicit database name in the connection URI.'
    );
  }

  for (const host of connInfo.hosts) {
    const hostname = host.replace(/^\[|\]$/g, '').split(':')[0];
    if (DISALLOWED_PROD_HOST_SEGMENTS.test(hostname)) {
      throw new SeedSafetyError(
        'PRODUCTION_FORBIDDEN',
        'Refusing seed/reset operation against a production database host.'
      );
    }
  }

  const prodUriRaw = (env.PRODUCTION_MONGODB_URI || env.PROD_MONGODB_URI || '').trim();
  if (prodUriRaw) {
    const prodInfo = parseMongoConnectionInfo(prodUriRaw);
    if (
      prodUriRaw === mongoUri ||
      (prodInfo && prodInfo.databaseName.toLowerCase() === databaseName.toLowerCase())
    ) {
      throw new SeedSafetyError(
        'PRODUCTION_FORBIDDEN',
        `Refusing seed/reset operation matching configured production database "${databaseName}".`
      );
    }
  }

  const prodDbExplicit = (
    env.PRODUCTION_DATABASE_NAME ||
    env.PROD_DATABASE_NAME ||
    env.PROD_DB_NAME ||
    ''
  ).trim();
  if (prodDbExplicit && prodDbExplicit.toLowerCase() === databaseName.toLowerCase()) {
    throw new SeedSafetyError(
      'PRODUCTION_FORBIDDEN',
      `Refusing seed/reset operation matching configured production database "${databaseName}".`
    );
  }

  if ((isReset || isDryRun) && !isApprovedDemoDatabaseName(databaseName)) {
    throw new SeedSafetyError(
      'UNAPPROVED_DATABASE',
      `Refusing demo reset/dry-run against unapproved database "${databaseName}". ${APPROVED_DEMO_DB_HELP}`
    );
  }

  if (DISALLOWED_DB_SEGMENTS.test(databaseName)) {
    throw new SeedSafetyError(
      'PRODUCTION_FORBIDDEN',
      `Refusing seed operation against unapproved production-like database "${databaseName}".`
    );
  }

  if (nodeEnv.toLowerCase() === 'staging') {
    try {
      assertStagingDatabaseIsolation(mongoUri, env);
    } catch (err) {
      if (err instanceof EnvironmentValidationError) {
        throw new SeedSafetyError(err.code, err.message);
      }
      throw err;
    }
  }

  if (isReset && !isDryRun && !allowDemoReset) {
    throw new SeedSafetyError(
      'CONFIRMATION_REQUIRED',
      'Refusing destructive demo reset: ALLOW_DEMO_RESET=true must be explicitly set alongside --reset. Run with --dry-run to preview matching counts without deleting.'
    );
  }

  return {
    nodeEnv,
    mongoUri,
    databaseName,
    isReset,
    isDryRun,
    allowDemoReset,
    demoSeedBatchId: rawBatchId,
  };
}

/**
 * Builds the strict synthetic marker filter used for dry-run counting and reset deletion.
 * Never returns an empty filter.
 */
export function buildSyntheticBatchFilter(batchId: string): {
  isDemoData: true;
  demoSeedBatchId: string;
} {
  if (!batchId || !VALID_BATCH_ID_PATTERN.test(batchId)) {
    throw new SeedSafetyError('INVALID_BATCH_ID', 'A valid seed batch ID is required.');
  }
  return {
    isDemoData: true,
    demoSeedBatchId: batchId,
  };
}

function toIdStringSet(ids: Iterable<unknown>): Set<string> {
  const set = new Set<string>();
  for (const val of ids) {
    if (val !== null && val !== undefined) {
      set.add(String(val));
    }
  }
  return set;
}

function addRefsFromDocs(
  targetSet: Set<string>,
  docs: Array<Record<string, unknown>>,
  fields: string[]
): void {
  for (const doc of docs) {
    for (const field of fields) {
      const value = doc[field];
      if (value !== null && value !== undefined && value !== '') {
        targetSet.add(String(value));
      }
    }
  }
}

/**
 * Plans a synthetic demo reset across all 7 seeded collections while preserving:
 * - all non-synthetic sentinel records
 * - all unmarked legacy records
 * - any marked synthetic parent records referenced by remaining non-deleted records
 */
export async function planDemoBatchReset(batchId: string): Promise<DemoResetPlan> {
  const markerFilter = buildSyntheticBatchFilter(batchId);

  const [
    candidateHistories,
    candidateStocks,
    candidateApps,
    candidatePharmacies,
    candidateMedicines,
    candidateUsers,
    candidateSettings,
  ] = await Promise.all([
    StockHistory.find(markerFilter, { _id: 1 }).lean(),
    Stock.find(markerFilter, { _id: 1, stockId: 1 }).lean(),
    PharmacyApplication.find(markerFilter, { _id: 1 }).lean(),
    Pharmacy.find(markerFilter, { _id: 1 }).lean(),
    Medicine.find(markerFilter, { _id: 1, id: 1 }).lean(),
    User.find(markerFilter, { _id: 1 }).lean(),
    SystemSetting.find(markerFilter, { _id: 1 }).lean(),
  ]);

  const deletableHistoryIds = candidateHistories.map((d) => d._id as Types.ObjectId);
  const deletableHistoryIdSet = toIdStringSet(deletableHistoryIds);

  const deletableAppIds = candidateApps.map((d) => d._id as Types.ObjectId);
  const deletableAppIdSet = toIdStringSet(deletableAppIds);

  const deletableSettingIds = candidateSettings.map((d) => d._id as Types.ObjectId);

  // Remaining StockHistory records (outside the deletable batch)
  const remainingHistories = (await StockHistory.find(
    { _id: { $nin: deletableHistoryIds } },
    { stockId: 1, pharmacyId: 1, medicineId: 1, changedBy: 1 }
  ).lean()) as Array<Record<string, unknown>>;

  const historyReferencedStockIds = new Set<string>();
  addRefsFromDocs(historyReferencedStockIds, remainingHistories, ['stockId']);

  const deletableStocks = candidateStocks.filter((s) => {
    const idMatch = historyReferencedStockIds.has(String(s._id));
    const stockIdMatch = s.stockId ? historyReferencedStockIds.has(String(s.stockId)) : false;
    return !idMatch && !stockIdMatch;
  });
  const deletableStockIds = deletableStocks.map((d) => d._id as Types.ObjectId);

  // Remaining Stock, Reservation, AlertSubscription, and non-batch User references
  const [
    remainingStocks,
    remainingApps,
    remainingReservations,
    remainingAlerts,
    allUsers,
  ] = await Promise.all([
    Stock.find(
      { _id: { $nin: deletableStockIds } },
      { pharmacyId: 1, medicineId: 1, updatedBy: 1 }
    ).lean() as Promise<Array<Record<string, unknown>>>,
    PharmacyApplication.find(
      { _id: { $nin: deletableAppIds } },
      { ownerId: 1, pharmacyId: 1, reviewedBy: 1 }
    ).lean() as Promise<Array<Record<string, unknown>>>,
    Reservation.find({}, { customerId: 1, pharmacyId: 1, medicineId: 1 }).lean() as Promise<
      Array<Record<string, unknown>>
    >,
    AlertSubscription.find({}, { customerId: 1, medicineId: 1 }).lean() as Promise<
      Array<Record<string, unknown>>
    >,
    User.find({}, { _id: 1, pharmacyId: 1, isDemoData: 1, demoSeedBatchId: 1 }).lean() as Promise<
      Array<Record<string, unknown>>
    >,
  ]);

  const candidateUserIdSet = toIdStringSet(candidateUsers.map((u) => u._id));

  // Protect Pharmacies referenced by remaining Stock, StockHistory, PharmacyApplication, Reservation, or non-candidate Users
  const referencedPharmacyIds = new Set<string>();
  addRefsFromDocs(referencedPharmacyIds, remainingHistories, ['pharmacyId']);
  addRefsFromDocs(referencedPharmacyIds, remainingStocks, ['pharmacyId']);
  addRefsFromDocs(referencedPharmacyIds, remainingApps, ['pharmacyId']);
  addRefsFromDocs(referencedPharmacyIds, remainingReservations, ['pharmacyId']);
  for (const u of allUsers) {
    if (!candidateUserIdSet.has(String(u._id)) && u.pharmacyId) {
      referencedPharmacyIds.add(String(u.pharmacyId));
    }
  }

  const deletablePharmacies = candidatePharmacies.filter(
    (p) => !referencedPharmacyIds.has(String(p._id))
  );
  const deletablePharmacyIds = deletablePharmacies.map((d) => d._id as Types.ObjectId);

  // Protect Medicines referenced by remaining Stock, StockHistory, Reservation, or AlertSubscription
  const referencedMedicineIds = new Set<string>();
  addRefsFromDocs(referencedMedicineIds, remainingHistories, ['medicineId']);
  addRefsFromDocs(referencedMedicineIds, remainingStocks, ['medicineId']);
  addRefsFromDocs(referencedMedicineIds, remainingReservations, ['medicineId']);
  addRefsFromDocs(referencedMedicineIds, remainingAlerts, ['medicineId']);

  const deletableMedicines = candidateMedicines.filter((m) => {
    const objectIdMatch = referencedMedicineIds.has(String(m._id));
    const slugIdMatch = m.id ? referencedMedicineIds.has(String(m.id)) : false;
    return !objectIdMatch && !slugIdMatch;
  });
  const deletableMedicineIds = deletableMedicines.map((d) => d._id as Types.ObjectId);

  // Protect Users referenced by remaining Pharmacy, PharmacyApplication, Stock, StockHistory, Reservation, or AlertSubscription
  const remainingPharmacies = (await Pharmacy.find(
    { _id: { $nin: deletablePharmacyIds } },
    { ownerId: 1, verifiedBy: 1 }
  ).lean()) as Array<Record<string, unknown>>;

  const referencedUserIds = new Set<string>();
  addRefsFromDocs(referencedUserIds, remainingPharmacies, ['ownerId', 'verifiedBy']);
  addRefsFromDocs(referencedUserIds, remainingApps, ['ownerId', 'reviewedBy']);
  addRefsFromDocs(referencedUserIds, remainingStocks, ['updatedBy']);
  addRefsFromDocs(referencedUserIds, remainingHistories, ['changedBy']);
  addRefsFromDocs(referencedUserIds, remainingReservations, ['customerId']);
  addRefsFromDocs(referencedUserIds, remainingAlerts, ['customerId']);

  const deletableUsers = candidateUsers.filter((u) => !referencedUserIds.has(String(u._id)));
  const deletableUserIds = deletableUsers.map((d) => d._id as Types.ObjectId);

  // Keep lint happy if deletableHistoryIdSet / deletableAppIdSet not reused further
  void deletableHistoryIdSet;
  void deletableAppIdSet;

  const collections: CollectionResetPlan[] = [
    {
      collection: StockHistory.collection.collectionName,
      matchedCount: candidateHistories.length,
      deletableCount: deletableHistoryIds.length,
      skippedReferencedCount: candidateHistories.length - deletableHistoryIds.length,
      deletableIds: deletableHistoryIds,
    },
    {
      collection: Stock.collection.collectionName,
      matchedCount: candidateStocks.length,
      deletableCount: deletableStockIds.length,
      skippedReferencedCount: candidateStocks.length - deletableStockIds.length,
      deletableIds: deletableStockIds,
    },
    {
      collection: PharmacyApplication.collection.collectionName,
      matchedCount: candidateApps.length,
      deletableCount: deletableAppIds.length,
      skippedReferencedCount: candidateApps.length - deletableAppIds.length,
      deletableIds: deletableAppIds,
    },
    {
      collection: Pharmacy.collection.collectionName,
      matchedCount: candidatePharmacies.length,
      deletableCount: deletablePharmacyIds.length,
      skippedReferencedCount: candidatePharmacies.length - deletablePharmacyIds.length,
      deletableIds: deletablePharmacyIds,
    },
    {
      collection: Medicine.collection.collectionName,
      matchedCount: candidateMedicines.length,
      deletableCount: deletableMedicineIds.length,
      skippedReferencedCount: candidateMedicines.length - deletableMedicineIds.length,
      deletableIds: deletableMedicineIds,
    },
    {
      collection: User.collection.collectionName,
      matchedCount: candidateUsers.length,
      deletableCount: deletableUserIds.length,
      skippedReferencedCount: candidateUsers.length - deletableUserIds.length,
      deletableIds: deletableUserIds,
    },
    {
      collection: SystemSetting.collection.collectionName,
      matchedCount: candidateSettings.length,
      deletableCount: deletableSettingIds.length,
      skippedReferencedCount: candidateSettings.length - deletableSettingIds.length,
      deletableIds: deletableSettingIds,
    },
  ];

  return {
    batchId,
    collections,
    totalMatched: collections.reduce((acc, c) => acc + c.matchedCount, 0),
    totalDeletable: collections.reduce((acc, c) => acc + c.deletableCount, 0),
    totalSkippedReferenced: collections.reduce((acc, c) => acc + c.skippedReferencedCount, 0),
  };
}

/**
 * Executes a planned synthetic batch reset in leaf-to-root order.
 * Every deletion filter explicitly requires both the synthetic batch marker and planned ObjectIds.
 */
export async function executeDemoBatchReset(
  plan: DemoResetPlan,
  batchId: string
): Promise<DemoResetOutcome> {
  const markerFilter = buildSyntheticBatchFilter(batchId);

  const modelSteps: Array<{
    collection: string;
    deleteByIds: (ids: Types.ObjectId[]) => Promise<number>;
  }> = [
    {
      collection: StockHistory.collection.collectionName,
      // Native collection delete preserves Mongoose model's append-only pre-delete guards for app code.
      deleteByIds: async (ids) => {
        const res = await StockHistory.collection.deleteMany({
          _id: { $in: ids },
          ...markerFilter,
        });
        return res.deletedCount ?? 0;
      },
    },
    createModelDeleteStep(Stock, markerFilter),
    createModelDeleteStep(PharmacyApplication, markerFilter),
    createModelDeleteStep(Pharmacy, markerFilter),
    createModelDeleteStep(Medicine, markerFilter),
    createModelDeleteStep(User, markerFilter),
    createModelDeleteStep(SystemSetting, markerFilter),
  ];

  const outcomes: CollectionResetOutcome[] = [];

  for (const step of modelSteps) {
    const colPlan = plan.collections.find((c) => c.collection === step.collection);
    if (!colPlan) continue;

    let deletedCount = 0;
    if (colPlan.deletableIds.length > 0) {
      deletedCount = await step.deleteByIds(colPlan.deletableIds);
    }

    outcomes.push({
      collection: colPlan.collection,
      matchedCount: colPlan.matchedCount,
      deletedCount,
      skippedReferencedCount: colPlan.skippedReferencedCount,
    });
  }

  return {
    batchId,
    collections: outcomes,
    totalMatched: outcomes.reduce((acc, c) => acc + c.matchedCount, 0),
    totalDeleted: outcomes.reduce((acc, c) => acc + c.deletedCount, 0),
    totalSkippedReferenced: outcomes.reduce((acc, c) => acc + c.skippedReferencedCount, 0),
  };
}

function createModelDeleteStep<T>(
  model: Model<T>,
  markerFilter: { isDemoData: true; demoSeedBatchId: string }
): {
  collection: string;
  deleteByIds: (ids: Types.ObjectId[]) => Promise<number>;
} {
  return {
    collection: model.collection.collectionName,
    deleteByIds: async (ids) => {
      const res = await model.deleteMany({
        _id: { $in: ids },
        ...markerFilter,
      });
      return res.deletedCount ?? 0;
    },
  };
}

/**
 * Verifies MongoDB connection state explicitly; rejects disconnected or fallback states.
 */
export function assertDatabaseConnected(): void {
  if (mongoose.connection.readyState !== 1) {
    throw new SeedSafetyError(
      'DATABASE_DISCONNECTED',
      'MongoDB connection is not active. In-memory fallback is not permitted for database seed or reset.'
    );
  }
}
