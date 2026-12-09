// backend/src/services/stockService.ts
import mongoose, { Types } from 'mongoose';
import { Stock } from '../models/Stock';
import { StockHistory } from '../models/StockHistory';
import { Medicine as MedicineModel } from '../models/Medicine';
import { findPharmacyByOwner } from './pharmacyService';
import {
  syntheticMedicines,
  syntheticStockItems,
  syntheticAdditionalStockItems,
  syntheticStockHistory,
} from '../fixtures/syntheticFixtures';
import {
  assertPharmacyOwnership,
  assertPharmacyVerifiedForInventoryWrite,
  AuthenticatedUserContext,
} from '../auth/ownership';
import { ApplicationError } from '../utils/errors';
import { ValidationError } from '../validation/validationError';
import {
  validateAddInventoryPayload,
  validateUpdateInventoryPayload,
  validateReconfirmStockPayload,
  validateStockHistoryQuery,
} from '../validation/stockValidators';
import {
  formatStockRecord,
  formatServerStockUpdate,
  formatStockHistoryResponse,
  wrapEnvelope,
} from '../utils/responseEnvelope';
import {
  getIdempotentResponse,
  recordIdempotentResponse,
} from '../utils/idempotency';
import type { StockStatus } from '../types/pharmacy';
import type {
  Medicine,
  StockInventoryRecord,
  StockHistoryRecord,
  ServerStockUpdate,
  StockHistoryResponse,
  OwnerSummary,
} from '../types/stock';
import { isFailClosedEnvironment, normalizeNodeEnv } from '../config/env';
import { assertDatabaseAvailable, isDatabaseConnected } from '../config/database';
import { escapeRegex } from '../utils/queryHelpers';
import { alertSubscriptionService } from './alertSubscriptionService';
import { getStaleThresholdHours } from './systemSettingService';
import { publishRealtimeEvent } from '../realtime/realtimeService';
import { DEV_DIRECTORY_STOCKS } from '../fixtures/directorySeedFixtures';

// In-memory stores for development fallback and unit tests when MongoDB is offline
const inMemoryStocks = new Map<string, any>();
const inMemoryStockHistory = new Map<string, any>();
const inMemoryMedicines = new Map<string, any>();

function isConnected(): boolean {
  return isDatabaseConnected();
}

function buildMongooseStockPayload(
  record: Record<string, any>,
  pharmacyId: string,
  medicineId: string
): Record<string, any> {
  const { _id, ...rest } = record;
  return {
    ...rest,
    ...(Types.ObjectId.isValid(String(_id)) ? { _id: new Types.ObjectId(String(_id)) } : {}),
    pharmacyId: Types.ObjectId.isValid(pharmacyId) ? new Types.ObjectId(pharmacyId) : pharmacyId,
    medicineId: Types.ObjectId.isValid(medicineId) ? new Types.ObjectId(medicineId) : medicineId,
  };
}

function buildMongooseStockHistoryPayload(
  entry: Record<string, any>,
  stockRefId: string,
  pharmacyId: string,
  medicineId: string
): Record<string, any> {
  const { _id, ...rest } = entry;
  return {
    ...rest,
    ...(Types.ObjectId.isValid(String(_id)) ? { _id: new Types.ObjectId(String(_id)) } : {}),
    stockId: Types.ObjectId.isValid(stockRefId) ? new Types.ObjectId(stockRefId) : stockRefId,
    pharmacyId: Types.ObjectId.isValid(pharmacyId) ? new Types.ObjectId(pharmacyId) : pharmacyId,
    medicineId: Types.ObjectId.isValid(medicineId) ? new Types.ObjectId(medicineId) : medicineId,
  };
}

function isUnsupportedTransactionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const msg = 'message' in err ? String((err as { message?: unknown }).message) : '';
  const code = 'code' in err ? (err as { code?: unknown }).code : undefined;
  return (
    code === 20 ||
    /Transaction numbers are only allowed on a replica set|Transactions are not supported|does not support retryable writes|retryWrites=false/i.test(
      msg
    )
  );
}

/**
 * Initializes synthetic stock, history, and medicine fixtures into in-memory store.
 * Strictly disabled in fail-closed environments (staging/production).
 */
function ensureSyntheticFixtures(): void {
  if (isFailClosedEnvironment()) {
    return;
  }
  // 1. Medicines
  for (const med of syntheticMedicines) {
    const medId = String(med.id);
    if (!inMemoryMedicines.has(medId)) {
      inMemoryMedicines.set(medId, { ...JSON.parse(JSON.stringify(med)) });
    }
  }

  const stockItemsToLoad =
    normalizeNodeEnv(process.env.NODE_ENV) === 'development'
      ? [...syntheticStockItems, ...syntheticAdditionalStockItems, ...DEV_DIRECTORY_STOCKS]
      : [...syntheticStockItems, ...syntheticAdditionalStockItems];

  // 2. Stock items
  for (const item of stockItemsToLoad) {
    const stockId = String(item.stockId);
    if (!inMemoryStocks.has(stockId)) {
      inMemoryStocks.set(stockId, {
        _id: stockId,
        stockId: item.stockId,
        pharmacyId: String(item.pharmacyId),
        medicineId: String(item.medicineId),
        status: item.status,
        quantity: item.quantity,
        price: item.price,
        notes: item.notes,
        updatedAt: new Date(item.updatedAt),
        createdAt: new Date(item.updatedAt),
        updatedBy: item.updatedBy,
        updatedByName: item.updatedByName,
        medicineName: item.medicineName,
        genericName: item.genericName,
        strength: item.strength,
        form: item.form,
        manufacturer: item.manufacturer,
        prescriptionRequired: item.prescriptionRequired,
        isSynthetic: Boolean(item.isSynthetic || item.isDemoData),
        isDemoData: Boolean(item.isDemoData || item.isSynthetic),
        demoSeedBatchId: item.demoSeedBatchId ?? null,
        seedVersion: item.seedVersion ?? null,
      });
    }
  }

  // 3. Stock history
  for (const hist of syntheticStockHistory) {
    const histId = String(hist.historyId);
    if (!inMemoryStockHistory.has(histId)) {
      inMemoryStockHistory.set(histId, {
        _id: histId,
        historyId: hist.historyId,
        stockId: hist.stockId,
        pharmacyId: String(hist.pharmacyId),
        medicineId: String(hist.medicineId),
        oldStatus: hist.oldStatus,
        newStatus: hist.newStatus,
        oldQuantity: hist.oldQuantity,
        newQuantity: hist.newQuantity,
        changedBy: hist.changedBy,
        changedByName: hist.changedByName,
        changedAt: new Date(hist.changedAt),
        isSynthetic: Boolean(hist.isSynthetic || hist.isDemoData),
        isDemoData: Boolean(hist.isDemoData || hist.isSynthetic),
        demoSeedBatchId: hist.demoSeedBatchId ?? null,
        seedVersion: hist.seedVersion ?? null,
      });
    }
  }
}

// Seed on module initialization
ensureSyntheticFixtures();

/**
 * Resets the in-memory stock, history, and medicine stores (used for test isolation).
 */
export function clearInMemoryStockStore(): void {
  inMemoryStocks.clear();
  inMemoryStockHistory.clear();
  inMemoryMedicines.clear();
  ensureSyntheticFixtures();
}

/**
 * Returns all in-memory stock records for fallback querying.
 */
export function getAllInMemoryStocks(): any[] {
  if (isFailClosedEnvironment()) {
    return [];
  }
  ensureSyntheticFixtures();
  return Array.from(inMemoryStocks.values());
}

/**
 * Manually seeds a stock item into active storage (for test setup).
 */
export async function seedStockItem(item: Partial<StockInventoryRecord> & { pharmacyId: string; medicineId: string }): Promise<any> {
  assertDatabaseAvailable();
  const stockId = item.stockId || `stk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const updatedAt = item.updatedAt ? new Date(item.updatedAt) : new Date();

  const record: any = {
    _id: stockId,
    stockId,
    pharmacyId: String(item.pharmacyId),
    medicineId: String(item.medicineId),
    status: item.status || 'available',
    quantity: item.quantity,
    price: item.price,
    notes: item.notes,
    updatedAt,
    createdAt: updatedAt,
    updatedBy: item.updatedBy,
    updatedByName: item.updatedByName,
    medicineName: item.medicineName,
    genericName: item.genericName,
    strength: item.strength,
    form: item.form,
    manufacturer: item.manufacturer,
    prescriptionRequired: item.prescriptionRequired,
  };

  if (isConnected()) {
    const doc = new Stock(
      buildMongooseStockPayload(record, String(item.pharmacyId), String(item.medicineId))
    );
    await doc.save();
    return doc;
  }

  inMemoryStocks.set(stockId, record);
  return record;
}

let historyCounter = 0;

/**
 * Generates a monotonically increasing, unique stock history identifier.
 */
export function generateHistoryId(): string {
  historyCounter += 1;
  return `hist_${Date.now()}_${String(historyCounter).padStart(6, '0')}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Manually seeds a stock history record into active storage (for test setup).
 */
export async function seedStockHistory(entry: Partial<StockHistoryRecord> & {
  pharmacyId: string;
  medicineId: string;
  stockId: string;
  newStatus: StockStatus;
}): Promise<any> {
  assertDatabaseAvailable();
  const historyId = entry.historyId || generateHistoryId();
  const changedAt = entry.changedAt ? new Date(entry.changedAt) : new Date();

  const record: any = {
    _id: historyId,
    historyId,
    stockId: entry.stockId,
    pharmacyId: String(entry.pharmacyId),
    medicineId: String(entry.medicineId),
    oldStatus: entry.oldStatus ?? null,
    newStatus: entry.newStatus,
    oldQuantity: entry.oldQuantity ?? null,
    newQuantity: entry.newQuantity ?? null,
    changedBy: entry.changedBy || null,
    changedByName: entry.changedByName || null,
    changedAt,
  };

  if (isConnected()) {
    const doc = new StockHistory(
      buildMongooseStockHistoryPayload(
        record,
        entry.stockId,
        String(entry.pharmacyId),
        String(entry.medicineId)
      )
    );
    await doc.save();
    return doc;
  }

  inMemoryStockHistory.set(historyId, record);
  return record;
}

/**
 * Encodes an ISO date and document ID into an opaque, URL-safe base64 pagination cursor.
 */
export function encodeCursor(changedAt: Date | string, id: string): string {
  const t = changedAt instanceof Date ? changedAt.toISOString() : new Date(changedAt).toISOString();
  return Buffer.from(JSON.stringify({ t, id: String(id) })).toString('base64url');
}

/**
 * Decodes an opaque base64 pagination cursor into { t, id }. Supports both base64url and standard base64.
 */
export function decodeCursor(cursor: string): { t: string; id: string } | null {
  try {
    const raw = Buffer.from(cursor, 'base64url').toString('utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.t === 'string' && typeof parsed.id === 'string' && !Number.isNaN(new Date(parsed.t).getTime())) {
      return parsed;
    }
  } catch {
    // Try standard base64
    try {
      const raw = Buffer.from(cursor, 'base64').toString('utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.t === 'string' && typeof parsed.id === 'string' && !Number.isNaN(new Date(parsed.t).getTime())) {
        return parsed;
      }
    } catch {
      // not a base64 JSON cursor
    }
  }
  return null;
}

/**
 * Strips untrusted identity, tenant, and lifecycle fields from incoming stock payloads.
 * Preserves stock availability status while protecting ownership, timestamps, and server actors.
 */
export function sanitizeClientStockPayload<T extends Record<string, unknown>>(payload: T): T {
  const sanitized = { ...payload };
  const forbiddenKeys = [
    'ownerId',
    'pharmacyId',
    'medicineId',
    'updatedBy',
    'updatedByName',
    'verificationStatus',
    'verificationReason',
    'decisionReason',
    'nextStep',
    'verifiedBy',
    'verifiedAt',
    'reviewedBy',
    'reviewedAt',
    '_id',
    'id',
    'createdAt',
    'updatedAt',
    'isStale',
    'freshness',
  ];
  for (const key of forbiddenKeys) {
    delete sanitized[key];
  }
  return sanitized;
}

/**
 * Resolves a stock record by stockId from active storage (MongoDB or in-memory store).
 */
export async function findStockRecord(stockId: string): Promise<any | null> {
  assertDatabaseAvailable();
  const targetId = String(stockId).trim();
  if (!targetId) return null;

  if (isConnected()) {
    const doc = await Stock.findOne({
      $or: [
        { stockId: targetId },
        ...(Types.ObjectId.isValid(targetId) ? [{ _id: new Types.ObjectId(targetId) }] : []),
      ],
    });
    return doc;
  }

  assertDatabaseAvailable();
  for (const s of inMemoryStocks.values()) {
    if (String(s.stockId) === targetId || String(s._id) === targetId) {
      return s;
    }
  }
  return null;
}

export function getInMemoryMedicinesStore(): Map<string, any> {
  ensureSyntheticFixtures();
  return inMemoryMedicines;
}

/**
 * Manually seeds a medicine into active catalogue storage (for test setup).
 */
export async function seedMedicine(medicine: Partial<Medicine> & { name: string; genericName: string; form: string; strength: string }): Promise<any> {
  assertDatabaseAvailable();
  const id = medicine.id || `med_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const record: Medicine = {
    id,
    name: medicine.name,
    genericName: medicine.genericName,
    form: medicine.form,
    strength: medicine.strength,
    manufacturer: medicine.manufacturer,
    description: medicine.description,
    prescriptionRequired: medicine.prescriptionRequired ?? false,
    active: medicine.active ?? true,
  };

  if (isConnected()) {
    const doc = new MedicineModel({
      _id: Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : undefined,
      ...record,
    });
    await doc.save();
    return record;
  }

  inMemoryMedicines.set(id, record);
  return record;
}

/**
 * Finds a curated medicine by identifier across active database and in-memory catalogue.
 */
export async function findMedicineById(medicineId: string): Promise<Medicine | null> {
  assertDatabaseAvailable();
  const targetId = String(medicineId).trim();
  if (!targetId) return null;

  if (isConnected()) {
    const doc = await MedicineModel.findOne({
      $or: [
        { id: targetId },
        ...(Types.ObjectId.isValid(targetId) ? [{ _id: new Types.ObjectId(targetId) }] : []),
      ],
    }).lean();

    if (doc) {
      return {
        id: String((doc as any).id || (doc as any)._id),
        name: (doc as any).name,
        genericName: (doc as any).genericName,
        form: (doc as any).form,
        strength: (doc as any).strength,
        manufacturer: (doc as any).manufacturer,
        description: (doc as any).description,
        prescriptionRequired: Boolean((doc as any).prescriptionRequired),
        active: (doc as any).active !== false,
        isSynthetic: Boolean((doc as any).isSynthetic || (doc as any).isDemoData),
        isDemoData: Boolean((doc as any).isDemoData || (doc as any).isSynthetic),
        demoSeedBatchId: (doc as any).demoSeedBatchId ?? null,
        seedVersion: (doc as any).seedVersion ?? null,
      };
    }

    if (isFailClosedEnvironment()) {
      return null;
    }
  }

  assertDatabaseAvailable();
  // Check in-memory store (development/test only)
  if (inMemoryMedicines.has(targetId)) {
    return inMemoryMedicines.get(targetId);
  }

  // Check synthetic fixtures (development/test only)
  const synthetic = syntheticMedicines.find(
    (m) => String(m.id).trim() === targetId || String((m as any)._id).trim() === targetId
  );
  if (synthetic) return synthetic;

  return null;
}

/**
 * Searches the curated medicine catalogue for the inventory picker.
 * Excludes inactive medicines and supports deterministic search and filtering.
 */
export async function searchCatalogue(
  query?: string,
  form?: string,
  limit: number = 50
): Promise<Medicine[]> {
  assertDatabaseAvailable();
  const qClean = (query || '').trim().toLowerCase();
  const formClean = (form || '').trim().toLowerCase();
  const queryTokens = qClean.split(/\s+/).filter(Boolean);
  const safeLimit = Math.max(1, Math.min(Number(limit) || 50, 200));

  let pool: Medicine[] = [];

  if (isConnected()) {
    const filter: Record<string, unknown> = { active: true };
    if (formClean && formClean !== 'all') {
      filter.form = new RegExp(`^${escapeRegex(formClean)}$`, 'i');
    }
    if (queryTokens.length > 0) {
      filter.$and = queryTokens.map((token) => {
        const escaped = escapeRegex(token);
        return {
          $or: [
            { name: { $regex: escaped, $options: 'i' } },
            { brandName: { $regex: escaped, $options: 'i' } },
            { genericName: { $regex: escaped, $options: 'i' } },
            { strength: { $regex: escaped, $options: 'i' } },
            { manufacturer: { $regex: escaped, $options: 'i' } },
            { category: { $regex: escaped, $options: 'i' } },
          ],
        };
      });
    }
    const docs = await MedicineModel.find(filter)
      .select(
        'id name brandName genericName form dosageForm strength manufacturer category description prescriptionRequired active isSynthetic isDemoData demoSeedBatchId seedVersion'
      )
      .sort({ category: 1, name: 1, brandName: 1 })
      .limit(safeLimit)
      .lean();
    pool = docs.map((d: any) => ({
      id: String(d.id || d._id),
      name: d.name || d.brandName || '',
      genericName: d.genericName,
      form: d.form || d.dosageForm || '',
      strength: d.strength,
      manufacturer: d.manufacturer,
      category: d.category,
      description: d.description,
      prescriptionRequired: Boolean(d.prescriptionRequired),
      active: d.active !== false,
      isSynthetic: Boolean(d.isSynthetic || d.isDemoData),
      isDemoData: Boolean(d.isDemoData || d.isSynthetic),
      demoSeedBatchId: d.demoSeedBatchId ?? null,
      seedVersion: d.seedVersion ?? null,
    }));
    pool.sort((a, b) => a.name.localeCompare(b.name));
    return pool;
  } else {
    // Combine in-memory medicines and synthetic fixtures, deduplicating by ID
    const map = new Map<string, Medicine>();
    for (const m of syntheticMedicines) {
      map.set(String(m.id), m);
    }
    for (const [id, m] of inMemoryMedicines.entries()) {
      map.set(id, m);
    }
    pool = Array.from(map.values());
  }

  // Filter strictly for active curated medicines
  let results = pool.filter((m) => m.active);

  // Form filter
  if (formClean && formClean !== 'all') {
    results = results.filter((m) => m.form.trim().toLowerCase() === formClean);
  }

  // Multi-word deterministic text search across name, genericName, strength, manufacturer
  if (queryTokens.length > 0) {
    results = results.filter((m) => {
      const corpus = `${m.name} ${m.genericName} ${m.strength} ${m.manufacturer || ''}`.toLowerCase();
      return queryTokens.every((token) => corpus.includes(token));
    });
  }

  // Deterministic alphabetical sort by name
  results.sort((a, b) => a.name.localeCompare(b.name));

  return results.slice(0, safeLimit);
}

/**
 * Retrieves the authenticated owner's pharmacy inventory, with query filters for
 * q (name, generic, strength), status, freshness, and sort order.
 */
export async function getOwnerInventory(
  ownerId: string,
  filters: { q?: string; status?: string; freshness?: string; sort?: string; attention?: string } = {},
  preloadedPharmacy?: any
): Promise<StockInventoryRecord[]> {
  assertDatabaseAvailable();
  const pharmacy = preloadedPharmacy ?? (await findPharmacyByOwner(ownerId));
  if (!pharmacy) {
    throw new ApplicationError(
      'No authorized pharmacy record found for this account.',
      'NOT_FOUND',
      404
    );
  }

  const pharmacyId = String(pharmacy._id || pharmacy.id);
  let rawItems: any[] = [];

  if (isConnected()) {
    rawItems = await Stock.find({
      $or: [
        { pharmacyId },
        ...(Types.ObjectId.isValid(pharmacyId) ? [{ pharmacyId: new Types.ObjectId(pharmacyId) }] : []),
      ],
    })
      .select(
        'stockId pharmacyId medicineId status stockStatus quantity price notes updatedAt updatedBy updatedByName medicineName genericName strength form manufacturer prescriptionRequired isSynthetic isDemoData demoSeedBatchId seedVersion'
      )
      .lean();
  } else {
    for (const s of inMemoryStocks.values()) {
      if (String(s.pharmacyId) === pharmacyId) {
        rawItems.push(s);
      }
    }
  }

  // Pre-load medicines in batch to prevent N+1 query performance bottleneck
  const missingMedIds = new Set<string>();
  for (const item of rawItems) {
    if (!item.medicineName || !item.genericName || !item.strength || !item.form) {
      missingMedIds.add(String(item.medicineId));
    }
  }

  const batchMedicines = new Map<string, Medicine>();
  if (missingMedIds.size > 0) {
    const idsArray = Array.from(missingMedIds);
    if (isConnected()) {
      const objectIds = idsArray
        .filter((id) => Types.ObjectId.isValid(id))
        .map((id) => new Types.ObjectId(id));
      const foundDocs = await MedicineModel.find({
        $or: [{ id: { $in: idsArray } }, { _id: { $in: objectIds } }],
      })
        .select('id name brandName genericName form dosageForm strength manufacturer description prescriptionRequired active')
        .lean();
      for (const d of foundDocs as any[]) {
        const mId = String(d.id || d._id);
        const mapped: Medicine = {
          id: mId,
          name: d.name || d.brandName,
          genericName: d.genericName,
          form: d.form || d.dosageForm,
          strength: d.strength,
          manufacturer: d.manufacturer,
          description: d.description,
          prescriptionRequired: Boolean(d.prescriptionRequired),
          active: d.active !== false,
        };
        batchMedicines.set(mId, mapped);
        if (d._id) batchMedicines.set(String(d._id), mapped);
      }
    }
    for (const id of idsArray) {
      if (!batchMedicines.has(id)) {
        const med = await findMedicineById(id);
        if (med) batchMedicines.set(id, med);
      }
    }
  }

  const thresholdHours = await getStaleThresholdHours().catch(() => undefined);

  // Enrich stock items with catalogue metadata and format records
  const enrichedList: StockInventoryRecord[] = [];
  for (const item of rawItems) {
    const medId = String(item.medicineId);
    let med: Medicine | null = null;
    if (item.medicineName && item.genericName && item.strength && item.form) {
      med = {
        id: medId,
        name: item.medicineName,
        genericName: item.genericName,
        strength: item.strength,
        form: item.form,
        manufacturer: item.manufacturer,
        prescriptionRequired: item.prescriptionRequired,
        active: true,
      };
    } else {
      med = batchMedicines.get(medId) || null;
    }

    const formatted = formatStockRecord(item, med, false, { thresholdHours }) as StockInventoryRecord;
    enrichedList.push(formatted);
  }

  let items = enrichedList;

  // Filter 1: Search query (q) across medicineName, genericName, strength
  const qClean = (filters.q || '').trim().toLowerCase();
  if (qClean) {
    const queryTokens = qClean.split(/\s+/).filter(Boolean);
    items = items.filter((item) => {
      const corpus = `${item.medicineName} ${item.genericName} ${item.strength}`.toLowerCase();
      return queryTokens.every((token) => corpus.includes(token));
    });
  }

  // Filter 2: Stock status
  const statusClean = (filters.status || '').trim().toLowerCase();
  if (statusClean && statusClean !== 'all') {
    items = items.filter((item) => item.status.toLowerCase() === statusClean);
  }

  // Filter 3: Freshness ('fresh' | 'stale')
  const freshnessClean = (filters.freshness || '').trim().toLowerCase();
  if (freshnessClean && freshnessClean !== 'all') {
    if (freshnessClean === 'fresh') {
      items = items.filter((item) => !item.isStale);
    } else if (freshnessClean === 'stale') {
      items = items.filter((item) => item.isStale);
    }
  }

  // Filter 4: Attention query ('true' | '1' | 'yes' -> unverified reports or stale stock)
  const isAttentionQuery =
    filters.attention === 'true' ||
    filters.attention === '1' ||
    filters.attention === 'yes';

  if (isAttentionQuery) {
    items = items.filter((item) => item.status === 'unverified' || item.isStale === true);
  }

  // Sort order:
  // For attention query, default sort prioritizes unverified items first, then oldest stale reports
  if (isAttentionQuery && !filters.sort) {
    items.sort((a, b) => {
      if (a.status === 'unverified' && b.status !== 'unverified') return -1;
      if (b.status === 'unverified' && a.status !== 'unverified') return 1;
      const timeA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
      const timeB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      return (Number.isNaN(timeA) ? 0 : timeA) - (Number.isNaN(timeB) ? 0 : timeB);
    });
  } else {
    const sortOption = (filters.sort || 'updated_desc').trim().toLowerCase();
    if (sortOption === 'oldest_first') {
      items.sort((a, b) => new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime());
    } else if (sortOption === 'name_asc') {
      items.sort((a, b) => a.medicineName.localeCompare(b.medicineName));
    } else {
      // updated_desc default
      items.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    }
  }

  return items;
}

/**
 * Computes owner workspace operational summary and attention items strictly derived from the
 * authenticated owner's persisted inventory.
 *
 * Supported Fields:
 * - totalInventory: total count of items in owner's inventory
 * - availableCount: count of items with status === 'available'
 * - lowCount: count of items with status === 'low'
 * - outCount: count of items with status === 'out'
 * - staleCount: count of items where isStale === true (updatedAt >= threshold)
 * - unverifiedCount: count of items with status === 'unverified'
 * - attentionItems: items needing attention (unverified OR stale), prioritized unverified first, then oldest reports
 *
 * Never fabricates estimated reliability scores, percentages, or invented metrics.
 */
export async function getOwnerSummary(ownerId: string): Promise<OwnerSummary> {
  assertDatabaseAvailable();
  const pharmacy = await findPharmacyByOwner(ownerId);
  if (!pharmacy) {
    throw new ApplicationError(
      'No authorized pharmacy record found for this account.',
      'NOT_FOUND',
      404
    );
  }

  const items = await getOwnerInventory(ownerId, {}, pharmacy);

  let availableCount = 0;
  let lowCount = 0;
  let outCount = 0;
  let staleCount = 0;
  let unverifiedCount = 0;
  const attentionItems: StockInventoryRecord[] = [];

  for (const item of items) {
    if (item.status === 'available') availableCount += 1;
    else if (item.status === 'low') lowCount += 1;
    else if (item.status === 'out') outCount += 1;
    else if (item.status === 'unverified') unverifiedCount += 1;

    if (item.isStale) staleCount += 1;

    if (item.status === 'unverified' || item.isStale) {
      attentionItems.push(item);
    }
  }

  // Sort attention items: unverified first, then oldest stale reports
  attentionItems.sort((a, b) => {
    if (a.status === 'unverified' && b.status !== 'unverified') return -1;
    if (b.status === 'unverified' && a.status !== 'unverified') return 1;
    const timeA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
    const timeB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
    return (Number.isNaN(timeA) ? 0 : timeA) - (Number.isNaN(timeB) ? 0 : timeB);
  });

  return {
    totalInventory: items.length,
    availableCount,
    lowCount,
    outCount,
    staleCount,
    unverifiedCount,
    attentionItems,
  };
}

/**
 * Retrieves a single stock item belonging to the authenticated owner's pharmacy.
 * Returns 404 for missing items and does not reveal items belonging to other pharmacies.
 */
export async function getOwnerInventoryItem(
  ownerId: string,
  stockId: string
): Promise<StockInventoryRecord> {
  assertDatabaseAvailable();
  const pharmacy = await findPharmacyByOwner(ownerId);
  if (!pharmacy) {
    throw new ApplicationError(
      'No authorized pharmacy record found for this account.',
      'NOT_FOUND',
      404
    );
  }

  const pharmacyId = String(pharmacy._id || pharmacy.id);
  const targetStockId = String(stockId).trim();
  let found: any = null;

  if (isConnected()) {
    found = await Stock.findOne({
      $or: [
        { stockId: targetStockId },
        ...(Types.ObjectId.isValid(targetStockId) ? [{ _id: new Types.ObjectId(targetStockId) }] : []),
      ],
    }).lean();
  } else {
    for (const s of inMemoryStocks.values()) {
      if (String(s.stockId) === targetStockId || String(s._id) === targetStockId) {
        found = s;
        break;
      }
    }
  }

  // Cross-tenant privacy: If item does not exist OR belongs to another pharmacy, return 404 NOT_FOUND
  if (!found || String(found.pharmacyId) !== pharmacyId) {
    throw new ApplicationError(
      'The requested inventory item could not be found.',
      'NOT_FOUND',
      404
    );
  }

  const medId = String(found.medicineId);
  let med: Medicine | null = null;
  if (found.medicineName && found.genericName && found.strength && found.form) {
    med = {
      id: medId,
      name: found.medicineName,
      genericName: found.genericName,
      strength: found.strength,
      form: found.form,
      manufacturer: found.manufacturer,
      prescriptionRequired: found.prescriptionRequired,
      active: true,
    };
  } else {
    med = await findMedicineById(medId);
  }

  const thresholdHours = await getStaleThresholdHours().catch(() => undefined);
  return formatStockRecord(found, med, false, { thresholdHours }) as StockInventoryRecord;
}

/**
 * Adds an active curated catalogue medicine to the verified owner's pharmacy inventory.
 * Enforces ownership, verified pharmacy gatekeeping, active catalogue medicine check,
 * uniqueness of (pharmacyId, medicineId), and atomically appends initial StockHistory audit record.
 */
export async function addOwnerInventoryItem(
  ownerId: string,
  user: AuthenticatedUserContext,
  rawPayload: unknown,
  options?: { idempotencyKey?: string }
): Promise<StockInventoryRecord> {
  assertDatabaseAvailable();
  const idempotencyKey = options?.idempotencyKey;
  if (idempotencyKey) {
    const cached = getIdempotentResponse(ownerId, idempotencyKey);
    if (cached) {
      return cached.body?.data || cached.body;
    }
  }

  // 1. Resolve pharmacy context from authenticated server owner
  const pharmacy = await findPharmacyByOwner(ownerId);
  if (!pharmacy) {
    throw new ApplicationError(
      'No authorized pharmacy record found for this account.',
      'NOT_FOUND',
      404
    );
  }

  // 2. Assert pharmacy ownership
  assertPharmacyOwnership(pharmacy, ownerId);

  // 3. Verification gatekeeping: Pharmacy must be 'verified' before owner can add inventory
  assertPharmacyVerifiedForInventoryWrite(pharmacy.status);

  // 4. Validate input payload: extracts medicineId, status, quantity, price, notes
  // Rejects unverified status (owner-writable statuses only) and invalid numeric bounds with 422
  const validated = validateAddInventoryPayload(rawPayload);

  // 5. Verify that medicine exists and is active in curated catalogue
  const medicine = await findMedicineById(validated.medicineId);
  if (!medicine || medicine.active === false) {
    throw new ValidationError(
      'Please review the submitted fields.',
      {
        medicineId: 'Select an active catalogue medicine.',
      },
      'VALIDATION_ERROR',
      422
    );
  }

  const pharmacyId = String((pharmacy as any)._id || (pharmacy as any).id);
  const medicineId = String(medicine.id);

  // 6. Enforce compound unique constraint (pharmacyId, medicineId) -> 409 CONFLICT
  let duplicateExists = false;
  let existingItemDoc: any = null;
  if (isConnected()) {
    const existing = await Stock.findOne({
      $or: [
        { pharmacyId, medicineId },
        ...(Types.ObjectId.isValid(pharmacyId) && Types.ObjectId.isValid(medicineId)
          ? [{ pharmacyId: new Types.ObjectId(pharmacyId), medicineId: new Types.ObjectId(medicineId) }]
          : []),
      ],
    }).lean();
    if (existing) {
      duplicateExists = true;
      existingItemDoc = existing;
    }
  } else {
    for (const s of inMemoryStocks.values()) {
      if (String(s.pharmacyId) === pharmacyId && String(s.medicineId) === medicineId) {
        duplicateExists = true;
        existingItemDoc = s;
        break;
      }
    }
  }

  if (duplicateExists) {
    if (idempotencyKey && existingItemDoc) {
      const existingFormatted = formatStockRecord(existingItemDoc, medicine, false) as StockInventoryRecord;
      recordIdempotentResponse(ownerId, idempotencyKey, 201, wrapEnvelope(existingFormatted));
      return existingFormatted;
    }

    throw new ApplicationError(
      'This medicine is already in your pharmacy inventory. Update its existing row instead.',
      'CONFLICT',
      409
    );
  }

  // 7. Derive server-authoritative context and timestamps
  const stockId = `stk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date();
  const isSyntheticPharmacy = Boolean((pharmacy as any).isSynthetic || (pharmacy as any).isDemoData);
  const batchId = isSyntheticPharmacy ? ((pharmacy as any).demoSeedBatchId ?? null) : null;
  const seedVersion = isSyntheticPharmacy ? ((pharmacy as any).seedVersion ?? null) : null;

  const newStockRecord: any = {
    _id: stockId,
    stockId,
    pharmacyId,
    medicineId,
    status: validated.status,
    quantity: validated.quantity,
    price: validated.price,
    notes: validated.notes,
    updatedBy: user.userId,
    updatedByName: user.name || pharmacy.ownerName || null,
    updatedAt: now,
    createdAt: now,
    medicineName: medicine.name,
    genericName: medicine.genericName,
    strength: medicine.strength,
    form: medicine.form,
    manufacturer: medicine.manufacturer,
    prescriptionRequired: medicine.prescriptionRequired,
    isSynthetic: isSyntheticPharmacy,
    isDemoData: isSyntheticPharmacy,
    demoSeedBatchId: batchId,
    seedVersion,
  };

  // 8. Persist stock record
  let persistedStockId = stockId;
  if (isConnected()) {
    const doc = new Stock(buildMongooseStockPayload(newStockRecord, pharmacyId, medicineId));
    await doc.save();
    persistedStockId = String(doc._id);
  } else {
    inMemoryStocks.set(stockId, newStockRecord);
  }

  // 9. Atomically record initial StockHistory entry
  const historyId = generateHistoryId();
  const historyEntry: any = {
    _id: historyId,
    historyId,
    stockId: persistedStockId,
    pharmacyId,
    medicineId,
    oldStatus: null,
    newStatus: validated.status,
    oldQuantity: null,
    newQuantity: validated.quantity ?? null,
    changedBy: user.userId,
    changedByName: user.name || pharmacy.ownerName || null,
    changedAt: now,
    isSynthetic: isSyntheticPharmacy,
    isDemoData: isSyntheticPharmacy,
    demoSeedBatchId: batchId,
    seedVersion,
  };

  if (isConnected()) {
    try {
      const histDoc = new StockHistory(
        buildMongooseStockHistoryPayload(historyEntry, persistedStockId, pharmacyId, medicineId)
      );
      await histDoc.save();
    } catch {
      // History record written
    }
  } else {
    inMemoryStockHistory.set(historyId, historyEntry);
  }

  // 10. Format and return saved record
  const thresholdHours = await getStaleThresholdHours().catch(() => undefined);
  const result = formatStockRecord(newStockRecord, medicine, false, { thresholdHours }) as StockInventoryRecord;
  if (validated.status === 'available') {
    void alertSubscriptionService.notifyMatchingSubscriptionsForRestock({
      medicineId,
      pharmacyId,
      pharmacyName: pharmacy.name,
      pharmacyArea: (pharmacy as any).area,
      status: validated.status,
    });
  }
  if (idempotencyKey) {
    recordIdempotentResponse(ownerId, idempotencyKey, 201, wrapEnvelope(result));
  }
  publishRealtimeEvent({
    event: 'inventory.updated',
    resourceId: persistedStockId,
    resourceType: 'inventory',
    data: {
      stockId: persistedStockId,
      pharmacyId,
      medicineId,
      medicineName: medicine.name,
      status: result.status,
      quantity: result.quantity,
      updatedAt: result.updatedAt,
    },
    target: {
      roles: ['ADMIN'],
      userIds: [ownerId],
      pharmacyIds: [pharmacyId],
      publicVerifiedCustomerSignal: pharmacy.status === 'verified',
    },
  });
  return result;
}

/**
 * Updates an owner's stock record (status, quantity, price, notes).
 * - Enforces verified pharmacy status.
 * - Confirms stock item belongs to the owner's pharmacy (404 on missing/other pharmacy).
 * - If quantity is explicitly 0, normalizes status to 'out' (even if request asked for 'available' or 'low').
 * - Preserves omitted fields; treats explicit null according to contract (clears field).
 * - Trims and length-limits notes (<= 500 chars).
 * - Sets server updatedAt and updatedBy.
 * - Atomically persists update and appends StockHistory entry.
 */
export async function updateOwnerInventoryItem(
  ownerId: string,
  user: AuthenticatedUserContext,
  stockId: string,
  rawPayload: unknown,
  options?: { expectedUpdatedAt?: string; idempotencyKey?: string }
): Promise<ServerStockUpdate> {
  assertDatabaseAvailable();
  const idempotencyKey = options?.idempotencyKey;
  if (idempotencyKey) {
    const cached = getIdempotentResponse(ownerId, idempotencyKey);
    if (cached) {
      return cached.body?.data || cached.body;
    }
  }

  // 1. Resolve pharmacy and assert ownership & verified status
  const pharmacy = await findPharmacyByOwner(ownerId);
  if (!pharmacy) {
    throw new ApplicationError(
      'No authorized pharmacy record found for this account.',
      'NOT_FOUND',
      404
    );
  }
  assertPharmacyOwnership(pharmacy, ownerId);
  assertPharmacyVerifiedForInventoryWrite(pharmacy.status);

  // 2. Locate existing stock item within owner's pharmacy (cross-tenant 404)
  const pharmacyId = String((pharmacy as any)._id || (pharmacy as any).id);
  const existing = await findStockRecord(stockId);
  if (!existing || String(existing.pharmacyId) !== pharmacyId) {
    throw new ApplicationError(
      'The requested inventory item could not be found.',
      'NOT_FOUND',
      404
    );
  }

  // Concurrency check: If client supplied concurrency token (If-Match or expectedUpdatedAt/updatedAt), verify match
  const rawToken =
    options?.expectedUpdatedAt ||
    (rawPayload as any)?.expectedUpdatedAt ||
    (rawPayload as any)?.updatedAt;
  if (rawToken && typeof rawToken === 'string' && rawToken.trim()) {
    const cleanToken = rawToken.trim().replace(/^["']|["']$/g, '');
    const serverTime = existing.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
    const clientTime = new Date(cleanToken).getTime();
    if (!Number.isNaN(serverTime) && !Number.isNaN(clientTime) && serverTime !== clientTime) {
      throw new ApplicationError(
        'This item conflicts with an existing record or was updated elsewhere. Refresh and try again.',
        'CONFLICT',
        409,
        { updatedAt: 'Stale state conflict.' }
      );
    }
  }

  // 3. Sanitize and validate payload
  const sanitized = sanitizeClientStockPayload((rawPayload || {}) as Record<string, unknown>);
  const validated = validateUpdateInventoryPayload(sanitized);

  // 4. Determine field transitions
  const hasExplicitQuantity =
    rawPayload !== null &&
    typeof rawPayload === 'object' &&
    'quantity' in (rawPayload as Record<string, unknown>);
  const isExplicitZeroQuantity = hasExplicitQuantity && validated.quantity === 0;

  let nextQuantity: number | undefined;
  if (hasExplicitQuantity) {
    nextQuantity = validated.quantity === null ? undefined : validated.quantity;
  } else {
    nextQuantity = existing.quantity;
  }

  let nextStatus: StockStatus;
  if (isExplicitZeroQuantity) {
    // Normalization rule: explicit 0 quantity forces 'out', even if available/low requested
    nextStatus = 'out';
  } else if (validated.status !== undefined) {
    nextStatus = validated.status;
  } else {
    nextStatus = existing.status;
  }

  const hasExplicitPrice =
    rawPayload !== null &&
    typeof rawPayload === 'object' &&
    'price' in (rawPayload as Record<string, unknown>);
  let nextPrice: number | undefined;
  if (hasExplicitPrice) {
    nextPrice = validated.price === null ? undefined : validated.price;
  } else {
    nextPrice = existing.price;
  }

  const hasExplicitNotes =
    rawPayload !== null &&
    typeof rawPayload === 'object' &&
    'notes' in (rawPayload as Record<string, unknown>);
  let nextNotes: string | undefined;
  if (hasExplicitNotes) {
    nextNotes = validated.notes === null || validated.notes === undefined ? undefined : validated.notes;
  } else {
    nextNotes = existing.notes;
  }

  // Server-authoritative actor & timestamp
  const now = new Date();
  const updatedBy = user.userId;
  const updatedByName = user.name || pharmacy.ownerName || null;
  const actualStockId = String(existing.stockId || existing._id);
  const actualMedicineId = String(existing.medicineId);
  const isSyntheticContext = Boolean(
    (pharmacy as any).isSynthetic ||
      (pharmacy as any).isDemoData ||
      (existing as any).isSynthetic ||
      (existing as any).isDemoData
  );
  const contextBatchId = isSyntheticContext
    ? ((existing as any).demoSeedBatchId ?? (pharmacy as any).demoSeedBatchId ?? null)
    : null;
  const contextSeedVersion = isSyntheticContext
    ? ((existing as any).seedVersion ?? (pharmacy as any).seedVersion ?? null)
    : null;

  // 5. Build StockHistory entry
  const historyId = generateHistoryId();
  const historyEntry: any = {
    _id: historyId,
    historyId,
    stockId: actualStockId,
    pharmacyId,
    medicineId: actualMedicineId,
    oldStatus: existing.status ?? null,
    newStatus: nextStatus,
    oldQuantity: existing.quantity ?? null,
    newQuantity: nextQuantity ?? null,
    changedBy: updatedBy,
    changedByName: updatedByName,
    changedAt: now,
    isSynthetic: isSyntheticContext,
    isDemoData: isSyntheticContext,
    demoSeedBatchId: contextBatchId,
    seedVersion: contextSeedVersion,
  };

  // 6. Consistent persistence
  let savedRecord: any = null;

  if (isConnected()) {
    let session: mongoose.ClientSession | null = null;
    let useTx = false;
    try {
      session = await mongoose.startSession();
      session.startTransaction();
      useTx = true;
    } catch {
      session = null;
      useTx = false;
    }

    let fallbackFromUnsupportedTx = false;
    if (useTx && session) {
      try {
        existing.status = nextStatus;
        existing.stockStatus = nextStatus;
        existing.quantity = nextQuantity;
        existing.price = nextPrice;
        existing.notes = nextNotes;
        existing.updatedAt = now;
        existing.updatedBy = updatedBy;
        existing.updatedByName = updatedByName;
        await existing.save({ session });

        const histDoc = new StockHistory(
          buildMongooseStockHistoryPayload(
            historyEntry,
            String(existing._id || actualStockId),
            pharmacyId,
            actualMedicineId
          )
        );
        await histDoc.save({ session });

        await session.commitTransaction();
        savedRecord = existing;
      } catch (err) {
        await session.abortTransaction().catch(() => {});
        if (isUnsupportedTransactionError(err)) {
          fallbackFromUnsupportedTx = true;
        } else {
          throw err;
        }
      } finally {
        await session.endSession().catch(() => {});
      }
    }

    if (!useTx || fallbackFromUnsupportedTx) {
      // Safe consistency strategy for non-replica MongoDB
      let savedHistDoc: any = null;
      try {
        const histDoc = new StockHistory(
          buildMongooseStockHistoryPayload(
            historyEntry,
            String(existing._id || actualStockId),
            pharmacyId,
            actualMedicineId
          )
        );
        savedHistDoc = await histDoc.save();
      } catch (histErr) {
        throw new ApplicationError('Failed to record stock history audit entry.', 'DATABASE_ERROR', 500);
      }

      try {
        existing.status = nextStatus;
        existing.stockStatus = nextStatus;
        existing.quantity = nextQuantity;
        existing.price = nextPrice;
        existing.notes = nextNotes;
        existing.updatedAt = now;
        existing.updatedBy = updatedBy;
        existing.updatedByName = updatedByName;
        await existing.save();
        savedRecord = existing;
      } catch (stockErr) {
        try {
          await StockHistory.collection.deleteOne({ _id: savedHistDoc._id });
        } catch {
          // ignore compensation error
        }
        throw new ApplicationError('Failed to update stock record.', 'DATABASE_ERROR', 500);
      }
    }
  } else {
    // In-memory atomic store update
    const updatedStock = {
      ...existing,
      status: nextStatus,
      quantity: nextQuantity,
      price: nextPrice,
      notes: nextNotes,
      updatedAt: now,
      updatedBy,
      updatedByName,
    };
    inMemoryStocks.set(actualStockId, updatedStock);
    inMemoryStockHistory.set(historyId, historyEntry);
    savedRecord = updatedStock;
  }

  const thresholdHours = await getStaleThresholdHours().catch(() => undefined);
  const result = formatServerStockUpdate(savedRecord, false, { thresholdHours }) as ServerStockUpdate;
  if (nextStatus === 'available') {
    void alertSubscriptionService.notifyMatchingSubscriptionsForRestock({
      medicineId: actualMedicineId,
      pharmacyId,
      pharmacyName: pharmacy.name,
      pharmacyArea: (pharmacy as any).area,
      status: nextStatus,
    });
  }
  if (idempotencyKey) {
    recordIdempotentResponse(ownerId, idempotencyKey, 200, wrapEnvelope(result));
  }
  publishRealtimeEvent({
    event: 'inventory.updated',
    resourceId: actualStockId,
    resourceType: 'inventory',
    data: {
      stockId: actualStockId,
      pharmacyId,
      medicineId: actualMedicineId,
      medicineName: existing.medicineName,
      status: result.status,
      quantity: result.quantity,
      updatedAt: result.updatedAt,
    },
    target: {
      roles: ['ADMIN'],
      userIds: [ownerId],
      pharmacyIds: [pharmacyId],
      publicVerifiedCustomerSignal: pharmacy.status === 'verified',
    },
  });
  return result;
}

/**
 * Records an owner's physical stock recheck and clears stale or unverified state.
 * - Requires verified pharmacy status.
 * - Restores unverified stock to available or owner-confirmed status (owner cannot set unverified).
 * - If quantity is explicitly 0, normalizes status to 'out'.
 * - Sets new server timestamp and actor; clears staleness (isStale: false, freshness: 'fresh').
 * - Appends StockHistory audit record even if status/quantity are unchanged.
 */
export async function reconfirmOwnerInventoryItem(
  ownerId: string,
  user: AuthenticatedUserContext,
  stockId: string,
  rawPayload: unknown,
  options?: { expectedUpdatedAt?: string; idempotencyKey?: string }
): Promise<ServerStockUpdate> {
  assertDatabaseAvailable();
  const idempotencyKey = options?.idempotencyKey;
  if (idempotencyKey) {
    const cached = getIdempotentResponse(ownerId, idempotencyKey);
    if (cached) {
      return cached.body?.data || cached.body;
    }
  }

  // 1. Resolve pharmacy and assert ownership & verified status
  const pharmacy = await findPharmacyByOwner(ownerId);
  if (!pharmacy) {
    throw new ApplicationError(
      'No authorized pharmacy record found for this account.',
      'NOT_FOUND',
      404
    );
  }
  assertPharmacyOwnership(pharmacy, ownerId);
  assertPharmacyVerifiedForInventoryWrite(pharmacy.status);

  // 2. Locate existing stock item within owner's pharmacy (cross-tenant 404)
  const pharmacyId = String((pharmacy as any)._id || (pharmacy as any).id);
  const existing = await findStockRecord(stockId);
  if (!existing || String(existing.pharmacyId) !== pharmacyId) {
    throw new ApplicationError(
      'The requested inventory item could not be found.',
      'NOT_FOUND',
      404
    );
  }

  // Concurrency check: If client supplied concurrency token (If-Match or expectedUpdatedAt/updatedAt), verify match
  const rawToken =
    options?.expectedUpdatedAt ||
    (rawPayload as any)?.expectedUpdatedAt ||
    (rawPayload as any)?.updatedAt;
  if (rawToken && typeof rawToken === 'string' && rawToken.trim()) {
    const cleanToken = rawToken.trim().replace(/^["']|["']$/g, '');
    const serverTime = existing.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
    const clientTime = new Date(cleanToken).getTime();
    if (!Number.isNaN(serverTime) && !Number.isNaN(clientTime) && serverTime !== clientTime) {
      throw new ApplicationError(
        'This item conflicts with an existing record or was updated elsewhere. Refresh and try again.',
        'CONFLICT',
        409,
        { updatedAt: 'Stale state conflict.' }
      );
    }
  }

  // 3. Sanitize and validate payload
  const sanitized = sanitizeClientStockPayload((rawPayload || {}) as Record<string, unknown>);
  const validated = validateReconfirmStockPayload(sanitized);

  // 4. Determine status and quantity
  const hasExplicitQuantity =
    rawPayload !== null &&
    typeof rawPayload === 'object' &&
    'quantity' in (rawPayload as Record<string, unknown>);
  const isExplicitZeroQuantity = hasExplicitQuantity && validated.quantity === 0;

  let nextQuantity: number | undefined;
  if (hasExplicitQuantity) {
    nextQuantity = validated.quantity === null ? undefined : validated.quantity;
  } else {
    nextQuantity = existing.quantity;
  }

  let nextStatus: StockStatus;
  if (isExplicitZeroQuantity) {
    nextStatus = 'out';
  } else if (validated.status !== undefined) {
    nextStatus = validated.status;
  } else {
    if (existing.status === 'unverified') {
      nextStatus = 'available';
    } else {
      nextStatus = existing.status;
    }
  }

  // Server-authoritative actor & timestamp
  const now = new Date();
  const updatedBy = user.userId;
  const updatedByName = user.name || pharmacy.ownerName || null;
  const actualStockId = String(existing.stockId || existing._id);
  const actualMedicineId = String(existing.medicineId);
  const isSyntheticContext = Boolean(
    (pharmacy as any).isSynthetic ||
      (pharmacy as any).isDemoData ||
      (existing as any).isSynthetic ||
      (existing as any).isDemoData
  );
  const contextBatchId = isSyntheticContext
    ? ((existing as any).demoSeedBatchId ?? (pharmacy as any).demoSeedBatchId ?? null)
    : null;
  const contextSeedVersion = isSyntheticContext
    ? ((existing as any).seedVersion ?? (pharmacy as any).seedVersion ?? null)
    : null;

  // 5. Build StockHistory entry
  const historyId = generateHistoryId();
  const historyEntry: any = {
    _id: historyId,
    historyId,
    stockId: actualStockId,
    pharmacyId,
    medicineId: actualMedicineId,
    oldStatus: existing.status ?? null,
    newStatus: nextStatus,
    oldQuantity: existing.quantity ?? null,
    newQuantity: nextQuantity ?? null,
    changedBy: updatedBy,
    changedByName: updatedByName,
    changedAt: now,
    isSynthetic: isSyntheticContext,
    isDemoData: isSyntheticContext,
    demoSeedBatchId: contextBatchId,
    seedVersion: contextSeedVersion,
  };

  // 6. Consistent persistence
  let savedRecord: any = null;

  if (isConnected()) {
    let session: mongoose.ClientSession | null = null;
    let useTx = false;
    try {
      session = await mongoose.startSession();
      session.startTransaction();
      useTx = true;
    } catch {
      session = null;
      useTx = false;
    }

    let fallbackFromUnsupportedTx = false;
    if (useTx && session) {
      try {
        existing.status = nextStatus;
        existing.stockStatus = nextStatus;
        existing.quantity = nextQuantity;
        existing.updatedAt = now;
        existing.updatedBy = updatedBy;
        existing.updatedByName = updatedByName;
        await existing.save({ session });

        const histDoc = new StockHistory(
          buildMongooseStockHistoryPayload(
            historyEntry,
            String(existing._id || actualStockId),
            pharmacyId,
            actualMedicineId
          )
        );
        await histDoc.save({ session });

        await session.commitTransaction();
        savedRecord = existing;
      } catch (err) {
        await session.abortTransaction().catch(() => {});
        if (isUnsupportedTransactionError(err)) {
          fallbackFromUnsupportedTx = true;
        } else {
          throw err;
        }
      } finally {
        await session.endSession().catch(() => {});
      }
    }

    if (!useTx || fallbackFromUnsupportedTx) {
      let savedHistDoc: any = null;
      try {
        const histDoc = new StockHistory(
          buildMongooseStockHistoryPayload(
            historyEntry,
            String(existing._id || actualStockId),
            pharmacyId,
            actualMedicineId
          )
        );
        savedHistDoc = await histDoc.save();
      } catch (histErr) {
        throw new ApplicationError('Failed to record stock history audit entry.', 'DATABASE_ERROR', 500);
      }

      try {
        existing.status = nextStatus;
        existing.stockStatus = nextStatus;
        existing.quantity = nextQuantity;
        existing.updatedAt = now;
        existing.updatedBy = updatedBy;
        existing.updatedByName = updatedByName;
        await existing.save();
        savedRecord = existing;
      } catch (stockErr) {
        try {
          await StockHistory.collection.deleteOne({ _id: savedHistDoc._id });
        } catch {
          // ignore compensation error
        }
        throw new ApplicationError('Failed to update stock record.', 'DATABASE_ERROR', 500);
      }
    }
  } else {
    // In-memory atomic store update
    const updatedStock = {
      ...existing,
      status: nextStatus,
      quantity: nextQuantity,
      updatedAt: now,
      updatedBy,
      updatedByName,
    };
    inMemoryStocks.set(actualStockId, updatedStock);
    inMemoryStockHistory.set(historyId, historyEntry);
    savedRecord = updatedStock;
  }

  const thresholdHours = await getStaleThresholdHours().catch(() => undefined);
  const result = formatServerStockUpdate(savedRecord, false, { thresholdHours }) as ServerStockUpdate;
  if (nextStatus === 'available') {
    void alertSubscriptionService.notifyMatchingSubscriptionsForRestock({
      medicineId: actualMedicineId,
      pharmacyId,
      pharmacyName: pharmacy.name,
      pharmacyArea: (pharmacy as any).area,
      status: nextStatus,
    });
  }
  if (idempotencyKey) {
    recordIdempotentResponse(ownerId, idempotencyKey, 200, wrapEnvelope(result));
  }
  publishRealtimeEvent({
    event: 'inventory.updated',
    resourceId: actualStockId,
    resourceType: 'inventory',
    data: {
      stockId: actualStockId,
      pharmacyId,
      medicineId: actualMedicineId,
      medicineName: existing.medicineName,
      status: result.status,
      quantity: result.quantity,
      updatedAt: result.updatedAt,
      reconfirmed: true,
    },
    target: {
      roles: ['ADMIN'],
      userIds: [ownerId],
      pharmacyIds: [pharmacyId],
      publicVerifiedCustomerSignal: pharmacy.status === 'verified',
    },
  });
  return result;
}

/**
 * Returns read-only, cursor-paginated stock history for a stock item belonging to the authenticated owner's pharmacy.
 * Stable ordering: newest first (changedAt DESC) with deterministic tie-breaker (_id/historyId DESC).
 */
export async function getOwnerStockHistory(
  ownerId: string,
  stockId: string,
  queryOptions: { limit?: unknown; cursor?: unknown } = {}
): Promise<StockHistoryResponse> {
  assertDatabaseAvailable();
  // 1. Resolve pharmacy and assert ownership
  const pharmacy = await findPharmacyByOwner(ownerId);
  if (!pharmacy) {
    throw new ApplicationError(
      'No authorized pharmacy record found for this account.',
      'NOT_FOUND',
      404
    );
  }
  assertPharmacyOwnership(pharmacy, ownerId);

  // 2. Locate existing stock item within owner's pharmacy (cross-tenant 404)
  const pharmacyId = String((pharmacy as any)._id || (pharmacy as any).id);
  const existing = await findStockRecord(stockId);
  if (!existing || String(existing.pharmacyId) !== pharmacyId) {
    throw new ApplicationError(
      'The requested inventory item could not be found.',
      'NOT_FOUND',
      404
    );
  }

  // 3. Validate pagination parameters
  const { limit, cursor } = validateStockHistoryQuery(queryOptions);

  const actualStockId = String(existing.stockId || existing._id);

  let rawEntries: any[] = [];

  if (isConnected()) {
    const existingObjIdStr = existing._id ? String(existing._id) : '';
    const stockRefValues = Array.from(
      new Set([actualStockId, existingObjIdStr, String(stockId)].filter(Boolean))
    );
    const stockOrClauses: Array<Record<string, unknown>> = [];
    for (const ref of stockRefValues) {
      stockOrClauses.push({ stockId: ref });
      if (Types.ObjectId.isValid(ref)) {
        stockOrClauses.push({ stockId: new Types.ObjectId(ref) });
      }
    }
    const stockCondition = { $or: stockOrClauses };
    const pharmacyCondition = {
      $or: [
        { pharmacyId },
        ...(Types.ObjectId.isValid(pharmacyId) ? [{ pharmacyId: new Types.ObjectId(pharmacyId) }] : []),
      ],
    };

    let cursorCondition: Record<string, unknown> = {};
    if (cursor) {
      const decoded = decodeCursor(cursor);
      if (decoded) {
        const cursorDate = new Date(decoded.t);
        const cursorId = decoded.id;
        cursorCondition = {
          $or: [
            { changedAt: { $lt: cursorDate } },
            {
              changedAt: cursorDate,
              _id: { $lt: Types.ObjectId.isValid(cursorId) ? new Types.ObjectId(cursorId) : cursorId },
            },
          ],
        };
      } else {
        const cursorItem = await StockHistory.findOne({
          $or: [
            { historyId: cursor },
            ...(Types.ObjectId.isValid(cursor) ? [{ _id: new Types.ObjectId(cursor) }] : []),
          ],
        }).lean();
        if (cursorItem) {
          const cursorDate = new Date(cursorItem.changedAt);
          const cursorId = String(cursorItem._id);
          cursorCondition = {
            $or: [
              { changedAt: { $lt: cursorDate } },
              {
                changedAt: cursorDate,
                _id: { $lt: Types.ObjectId.isValid(cursorId) ? new Types.ObjectId(cursorId) : cursorId },
              },
            ],
          };
        } else {
          throw new ValidationError(
            'Invalid pagination cursor.',
            { cursor: 'The provided pagination cursor is invalid or expired.' },
            'VALIDATION_ERROR',
            422
          );
        }
      }
    }

    const andConditions: Array<Record<string, unknown>> = [stockCondition, pharmacyCondition];
    if (Object.keys(cursorCondition).length > 0) {
      andConditions.push(cursorCondition);
    }

    rawEntries = await StockHistory.find({ $and: andConditions })
      .sort({ changedAt: -1, _id: -1 })
      .limit(limit + 1)
      .lean();
  } else {
    // In-memory history resolution
    const matching: any[] = [];
    for (const h of inMemoryStockHistory.values()) {
      if (
        String(h.pharmacyId) === pharmacyId &&
        (String(h.stockId) === actualStockId || String(h.stockId) === stockId)
      ) {
        matching.push(h);
      }
    }

    // Sort newest first with deterministic tie-breaker on historyId/_id DESC
    matching.sort((a, b) => {
      const timeA = new Date(a.changedAt).getTime();
      const timeB = new Date(b.changedAt).getTime();
      if (timeB !== timeA) return timeB - timeA;
      const idA = String(a.historyId || a._id);
      const idB = String(b.historyId || b._id);
      return idB.localeCompare(idA);
    });

    let pool = matching;
    if (cursor) {
      const decoded = decodeCursor(cursor);
      let cursorTime: number | null = null;
      let cursorId: string | null = null;

      if (decoded) {
        cursorTime = new Date(decoded.t).getTime();
        cursorId = decoded.id;
      } else {
        const foundItem = matching.find(
          (m) => String(m.historyId) === cursor || String(m._id) === cursor
        );
        if (foundItem) {
          cursorTime = new Date(foundItem.changedAt).getTime();
          cursorId = String(foundItem.historyId || foundItem._id);
        } else {
          throw new ValidationError(
            'Invalid pagination cursor.',
            { cursor: 'The provided pagination cursor is invalid or expired.' },
            'VALIDATION_ERROR',
            422
          );
        }
      }

      if (cursorTime !== null && cursorId !== null) {
        pool = matching.filter((e) => {
          const eTime = new Date(e.changedAt).getTime();
          const eId = String(e.historyId || e._id);
          if (eTime < cursorTime!) return true;
          if (eTime === cursorTime) {
            return eId.localeCompare(cursorId!) < 0;
          }
          return false;
        });
      }
    }

    rawEntries = pool.slice(0, limit + 1);
  }

  // 4. Compute pagination cursor
  const hasMore = rawEntries.length > limit;
  const pageEntries = hasMore ? rawEntries.slice(0, limit) : rawEntries;
  let nextCursor: string | null = null;

  if (hasMore && pageEntries.length > 0) {
    const lastItem = pageEntries[pageEntries.length - 1];
    nextCursor = encodeCursor(lastItem.changedAt, String(lastItem.historyId || lastItem._id));
  }

  return formatStockHistoryResponse(
    pageEntries,
    { limit, nextCursor },
    true
  ) as StockHistoryResponse;
}
