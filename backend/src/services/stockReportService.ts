// backend/src/services/stockReportService.ts
import { Types } from 'mongoose';
import { Pharmacy } from '../models/Pharmacy';
import { StockReport, type StockReportIssueType, type StockReportStatus } from '../models/StockReport';
import { Stock } from '../models/Stock';
import { StockHistory } from '../models/StockHistory';
import { assertDatabaseAvailable, isDatabaseConnected } from '../config/database';
import { getQualityThresholds } from './systemSettingService';
import { findPharmacyByOwner } from './pharmacyService';
import { assertPharmacyOwnership } from '../auth/ownership';
import { ApplicationError } from '../utils/errors';
import { generateHistoryId, getAllInMemoryStocks } from './stockService';
import { getAllInMemoryPharmacies } from './pharmacyService';
import { publishRealtimeEvent } from '../realtime/realtimeService';

async function resolveOwnerIdForReport(pharmacyId: string): Promise<string | null> {
  if (!pharmacyId) return null;
  if (isDatabaseConnected() && Types.ObjectId.isValid(pharmacyId)) {
    const ph = await Pharmacy.findById(pharmacyId).select('ownerId').lean().catch(() => null);
    if (ph && (ph as any).ownerId) return String((ph as any).ownerId);
  }
  const mem = getAllInMemoryPharmacies().find(
    (p: any) => String(p._id || p.id) === String(pharmacyId)
  );
  return mem?.ownerId ? String(mem.ownerId) : null;
}

export interface SubmitStockReportDTO {
  pharmacyId: string;
  pharmacyName?: string;
  medicineId: string;
  medicineName: string;
  issueType: StockReportIssueType;
  reportedStatus?: 'out' | 'low' | 'available';
  notes?: string;
  reporterId?: string;
  reporterEmail?: string;
}

export interface StockReportRecordDTO {
  id: string;
  customerId?: string | null;
  pharmacyId: string;
  pharmacyName?: string;
  medicineId: string;
  medicineName: string;
  issueType: StockReportIssueType;
  reportedStatus?: 'out' | 'low' | 'available';
  notes?: string;
  status: StockReportStatus;
  resolutionNotes?: string;
  resolutionOutcome?: string;
  resolutionReason?: string;
  resolvedBy?: string | null;
  resolvedAt?: string;
  createdAt: string;
  flaggedUnverified?: boolean;
}

const VALID_ISSUE_TYPES: StockReportIssueType[] = [
  'out_of_stock',
  'incorrect_quantity',
  'wrong_price',
  'closed_unannounced',
  'other',
];

const inMemoryStockReports = new Map<string, any>();

function isConnected(): boolean {
  return isDatabaseConnected();
}

export function clearInMemoryStockReports(): void {
  inMemoryStockReports.clear();
}

export function getInMemoryStockReportsStore(): Map<string, any> {
  return inMemoryStockReports;
}

function formatReport(raw: any, includeFlagged?: boolean): StockReportRecordDTO {
  return {
    id: String(raw._id || raw.id),
    ...(raw.reporterId ? { customerId: String(raw.reporterId) } : {}),
    pharmacyId: String(raw.pharmacyId),
    pharmacyName: raw.pharmacyName,
    medicineId: String(raw.medicineId),
    medicineName: raw.medicineName,
    issueType: raw.issueType,
    reportedStatus: raw.reportedStatus,
    notes: raw.notes,
    status: raw.status || 'pending_review',
    resolutionNotes: raw.resolutionNotes,
    resolutionOutcome: raw.resolutionOutcome || raw.resolutionNotes || undefined,
    resolutionReason: raw.resolutionReason || undefined,
    resolvedBy: raw.resolvedByName || (raw.resolvedBy ? String(raw.resolvedBy) : undefined),
    resolvedAt: raw.resolvedAt ? new Date(raw.resolvedAt).toISOString() : undefined,
    createdAt: raw.createdAt ? new Date(raw.createdAt).toISOString() : new Date().toISOString(),
    ...(includeFlagged !== undefined ? { flaggedUnverified: includeFlagged } : {}),
  };
}

/**
 * Re-evaluates stock verification status after a report is resolved or flagged by Admin.
 * Clears 'unverified' back to 'available'/'low'/'out' when open reports drop below threshold
 * and the resolution confirms the pharmacy's stock, or marks 'unverified' when flagged.
 */
export async function syncStockVerificationAfterModeration(params: {
  pharmacyId: string;
  medicineId: string;
  outcome?: string;
  actorName?: string;
}): Promise<void> {
  const outcomeLower = (params.outcome || '').toLowerCase();
  const shouldFlagUnverified =
    outcomeLower.includes('flagged') || outcomeLower.includes('unverified') || outcomeLower.includes('stale');
  const shouldRestoreVerified =
    outcomeLower.includes('confirmed') || outcomeLower.includes('dismissed') || outcomeLower.includes('invalid');

  let threshold = 3;
  try {
    const q = await getQualityThresholds();
    threshold = q.unverifiedReportThreshold || 3;
  } catch {
    threshold = 3;
  }

  if (isConnected()) {
    const pharmFilter = Types.ObjectId.isValid(params.pharmacyId)
      ? { $in: [params.pharmacyId, new Types.ObjectId(params.pharmacyId)] }
      : params.pharmacyId;
    const medFilter = Types.ObjectId.isValid(params.medicineId)
      ? { $in: [params.medicineId, new Types.ObjectId(params.medicineId)] }
      : params.medicineId;

    const stock = await Stock.findOne({ pharmacyId: pharmFilter, medicineId: medFilter });
    if (!stock || typeof stock.save !== 'function') return;

    const oldStatus = stock.status || stock.stockStatus || 'available';
    if (shouldFlagUnverified && oldStatus !== 'unverified') {
      stock.status = 'unverified';
      stock.stockStatus = 'unverified';
      stock.updatedAt = new Date();
      await stock.save();
      await new StockHistory({
        historyId: generateHistoryId(),
        stockId: stock._id,
        pharmacyId: stock.pharmacyId,
        medicineId: stock.medicineId,
        oldStatus,
        newStatus: 'unverified',
        oldQuantity: stock.quantity ?? null,
        newQuantity: stock.quantity ?? null,
        changedBy: null,
        changedByName: params.actorName || 'Admin Report Review',
        changedAt: new Date(),
      })
        .save()
        .catch(() => undefined);
      return;
    }

    if (shouldRestoreVerified && oldStatus === 'unverified') {
      const openCount = await StockReport.countDocuments({
        pharmacyId: pharmFilter,
        medicineId: medFilter,
        status: 'pending_review',
      });
      if (openCount < threshold) {
        const nextStatus =
          typeof stock.quantity === 'number'
            ? stock.quantity === 0
              ? 'out'
              : stock.quantity <= 3
              ? 'low'
              : 'available'
            : 'available';
        stock.status = nextStatus;
        stock.stockStatus = nextStatus;
        stock.updatedAt = new Date();
        await stock.save();
        await new StockHistory({
          historyId: generateHistoryId(),
          stockId: stock._id,
          pharmacyId: stock.pharmacyId,
          medicineId: stock.medicineId,
          oldStatus,
          newStatus: nextStatus,
          oldQuantity: stock.quantity ?? null,
          newQuantity: stock.quantity ?? null,
          changedBy: null,
          changedByName: params.actorName || 'Admin Report Resolution',
          changedAt: new Date(),
        })
          .save()
          .catch(() => undefined);
      }
    }
    return;
  }

  const memStocks = getAllInMemoryStocks();
  const target = memStocks.find(
    (s) => String(s.pharmacyId) === params.pharmacyId && String(s.medicineId) === params.medicineId
  );
  if (!target) return;

  if (shouldFlagUnverified && target.status !== 'unverified') {
    target.status = 'unverified';
    target.stockStatus = 'unverified';
    target.updatedAt = new Date();
  } else if (shouldRestoreVerified && target.status === 'unverified') {
    let openCount = 0;
    for (const r of inMemoryStockReports.values()) {
      if (
        String(r.pharmacyId) === params.pharmacyId &&
        String(r.medicineId) === params.medicineId &&
        r.status === 'pending_review'
      ) {
        openCount += 1;
      }
    }
    if (openCount < threshold) {
      const nextStatus =
        typeof target.quantity === 'number'
          ? target.quantity === 0
            ? 'out'
            : target.quantity <= 3
            ? 'low'
            : 'available'
          : 'available';
      target.status = nextStatus;
      target.stockStatus = nextStatus;
      target.updatedAt = new Date();
    }
  }
}

async function flagStockUnverifiedIfThresholdReached(
  pharmacyId: string,
  medicineId: string
): Promise<boolean> {
  let threshold = 3;
  try {
    const q = await getQualityThresholds();
    threshold = q.unverifiedReportThreshold || 3;
  } catch {
    threshold = 3;
  }

  let openCount = 0;
  if (isConnected()) {
    const pharmFilter = Types.ObjectId.isValid(pharmacyId)
      ? { $in: [pharmacyId, new Types.ObjectId(pharmacyId)] }
      : pharmacyId;
    const medFilter = Types.ObjectId.isValid(medicineId)
      ? { $in: [medicineId, new Types.ObjectId(medicineId)] }
      : medicineId;

    openCount = await StockReport.countDocuments({
      pharmacyId: pharmFilter,
      medicineId: medFilter,
      status: 'pending_review',
    });

    if (openCount < threshold) return false;

    const stock = await Stock.findOne({ pharmacyId: pharmFilter, medicineId: medFilter });
    if (stock && stock.status !== 'unverified') {
      const oldStatus = stock.status || stock.stockStatus || 'available';
      stock.status = 'unverified';
      stock.stockStatus = 'unverified';
      stock.updatedAt = new Date();
      await stock.save();

      const histDoc = new StockHistory({
        historyId: generateHistoryId(),
        stockId: stock._id,
        pharmacyId: stock.pharmacyId,
        medicineId: stock.medicineId,
        oldStatus,
        newStatus: 'unverified',
        oldQuantity: stock.quantity ?? null,
        newQuantity: stock.quantity ?? null,
        changedBy: null,
        changedByName: 'Community Report Threshold',
        changedAt: new Date(),
      });
      await histDoc.save().catch(() => undefined);
      return true;
    }
    return false;
  }

  for (const r of inMemoryStockReports.values()) {
    if (
      String(r.pharmacyId) === pharmacyId &&
      String(r.medicineId) === medicineId &&
      r.status === 'pending_review'
    ) {
      openCount += 1;
    }
  }
  if (openCount < threshold) return false;

  const memStocks = getAllInMemoryStocks();
  const target = memStocks.find(
    (s) => String(s.pharmacyId) === pharmacyId && String(s.medicineId) === medicineId
  );
  if (target && target.status !== 'unverified') {
    target.status = 'unverified';
    target.stockStatus = 'unverified';
    target.updatedAt = new Date();
    return true;
  }
  return false;
}

export async function submitStockReport(
  payload: SubmitStockReportDTO
): Promise<StockReportRecordDTO> {
  assertDatabaseAvailable();

  const pharmacyId = String(payload.pharmacyId || '').trim();
  const medicineName = String(payload.medicineName || '').trim();
  const medicineId = String(payload.medicineId || 'unknown').trim() || 'unknown';
  const issueType = payload.issueType;

  if (!pharmacyId) {
    throw new ApplicationError(
      'Pharmacy ID is required to submit an availability report.',
      'VALIDATION_ERROR',
      422,
      { pharmacyId: 'Pharmacy ID is required.' }
    );
  }
  if (!medicineName) {
    throw new ApplicationError(
      'Medicine name is required to submit an availability report.',
      'VALIDATION_ERROR',
      422,
      { medicineName: 'Medicine name is required.' }
    );
  }
  if (!VALID_ISSUE_TYPES.includes(issueType)) {
    throw new ApplicationError(
      'Please select a valid discrepancy type.',
      'VALIDATION_ERROR',
      422,
      { issueType: 'Invalid discrepancy type.' }
    );
  }

  const reporterIdentity =
    payload.reporterId?.trim() || payload.reporterEmail?.trim().toLowerCase() || '';
  const windowCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);

  if (reporterIdentity) {
    if (isConnected()) {
      const dupFilter: Record<string, unknown> = {
        pharmacyId,
        medicineId,
        createdAt: { $gte: windowCutoff },
        $or: [
          ...(payload.reporterId ? [{ reporterId: payload.reporterId }] : []),
          ...(payload.reporterEmail
            ? [{ reporterEmail: payload.reporterEmail.trim().toLowerCase() }]
            : []),
        ],
      };
      const existing = await StockReport.findOne(dupFilter).lean();
      if (existing) {
        throw new ApplicationError(
          'You have already reported a discrepancy for this pharmacy and medicine in the last 24 hours.',
          'DUPLICATE_REPORT',
          409
        );
      }
    } else {
      for (const r of inMemoryStockReports.values()) {
        const sameReporter =
          (payload.reporterId && r.reporterId === payload.reporterId) ||
          (payload.reporterEmail &&
            r.reporterEmail === payload.reporterEmail.trim().toLowerCase());
        if (
          sameReporter &&
          String(r.pharmacyId) === pharmacyId &&
          String(r.medicineId) === medicineId &&
          new Date(r.createdAt).getTime() >= windowCutoff.getTime()
        ) {
          throw new ApplicationError(
            'You have already reported a discrepancy for this pharmacy and medicine in the last 24 hours.',
            'DUPLICATE_REPORT',
            409
          );
        }
      }
    }
  }

  const now = new Date();
  let resolvedPharmacyName = payload.pharmacyName?.trim() || undefined;
  if (!resolvedPharmacyName && isConnected() && Types.ObjectId.isValid(pharmacyId)) {
    const pharm = await Pharmacy.findById(pharmacyId).select('name').lean().catch(() => null);
    if (pharm?.name) resolvedPharmacyName = pharm.name;
  }

  let saved: any;
  if (isConnected()) {
    const doc = new StockReport({
      pharmacyId: Types.ObjectId.isValid(pharmacyId) ? new Types.ObjectId(pharmacyId) : pharmacyId,
      pharmacyName: resolvedPharmacyName,
      medicineId: Types.ObjectId.isValid(medicineId) ? new Types.ObjectId(medicineId) : medicineId,
      medicineName,
      issueType,
      reportedStatus: payload.reportedStatus,
      notes: payload.notes?.trim() || undefined,
      reporterId: payload.reporterId || null,
      reporterEmail: payload.reporterEmail?.trim().toLowerCase() || undefined,
      status: 'pending_review',
    });
    saved = await doc.save();
  } else {
    const id = `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    saved = {
      _id: id,
      id,
      pharmacyId,
      pharmacyName: resolvedPharmacyName,
      medicineId,
      medicineName,
      issueType,
      reportedStatus: payload.reportedStatus,
      notes: payload.notes?.trim() || undefined,
      reporterId: payload.reporterId || null,
      reporterEmail: payload.reporterEmail?.trim().toLowerCase() || undefined,
      status: 'pending_review' as StockReportStatus,
      createdAt: now,
      updatedAt: now,
    };
    inMemoryStockReports.set(id, saved);
  }

  const flagged = await flagStockUnverifiedIfThresholdReached(pharmacyId, medicineId);
  const formatted = formatReport(saved, flagged);
  const ownerId = await resolveOwnerIdForReport(pharmacyId);
  publishRealtimeEvent({
    event: 'stock_report.created',
    resourceId: formatted.id,
    resourceType: 'stock_report',
    data: {
      reportId: formatted.id,
      pharmacyId: formatted.pharmacyId,
      pharmacyName: formatted.pharmacyName,
      medicineId: formatted.medicineId,
      medicineName: formatted.medicineName,
      issueType: formatted.issueType,
      status: formatted.status,
      flaggedUnverified: flagged,
    },
    target: {
      roles: ['ADMIN'],
      userIds: ownerId ? [ownerId] : [],
      pharmacyIds: [pharmacyId],
    },
  });
  if (flagged) {
    publishRealtimeEvent({
      event: 'inventory.updated',
      resourceId: `${pharmacyId}:${medicineId}`,
      resourceType: 'inventory',
      data: {
        pharmacyId,
        medicineId,
        status: 'unverified',
        updatedAt: new Date().toISOString(),
      },
      target: {
        roles: ['ADMIN'],
        userIds: ownerId ? [ownerId] : [],
        pharmacyIds: [pharmacyId],
        publicVerifiedCustomerSignal: true,
      },
    });
  }
  return formatted;
}

export async function getOwnerStockReports(ownerId: string): Promise<StockReportRecordDTO[]> {
  assertDatabaseAvailable();
  const pharmacy = await findPharmacyByOwner(ownerId);
  if (!pharmacy) {
    throw new ApplicationError(
      'No authorized pharmacy record found for this account.',
      'NOT_FOUND',
      404
    );
  }
  assertPharmacyOwnership(pharmacy, ownerId);
  const pharmacyId = String((pharmacy as any)._id || (pharmacy as any).id);

  if (isConnected()) {
    const pharmFilter = Types.ObjectId.isValid(pharmacyId)
      ? { $in: [pharmacyId, new Types.ObjectId(pharmacyId)] }
      : pharmacyId;
    const list = await StockReport.find({ pharmacyId: pharmFilter })
      .select('-reporterEmail -reporterId')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    return list.map((r) => formatReport(r));
  }

  const results: StockReportRecordDTO[] = [];
  for (const r of inMemoryStockReports.values()) {
    if (String(r.pharmacyId) === pharmacyId) {
      results.push(formatReport(r));
    }
  }
  return results.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function acknowledgeOwnerStockReport(
  ownerId: string,
  reportId: string
): Promise<StockReportRecordDTO> {
  assertDatabaseAvailable();
  const pharmacy = await findPharmacyByOwner(ownerId);
  if (!pharmacy) {
    throw new ApplicationError('No authorized pharmacy record found.', 'NOT_FOUND', 404);
  }
  assertPharmacyOwnership(pharmacy, ownerId);
  const pharmacyId = String((pharmacy as any)._id || (pharmacy as any).id);

  if (isConnected()) {
    if (!Types.ObjectId.isValid(reportId)) {
      throw new ApplicationError('Invalid report ID format.', 'VALIDATION_ERROR', 400);
    }
    const pharmFilter = Types.ObjectId.isValid(pharmacyId)
      ? { $in: [pharmacyId, new Types.ObjectId(pharmacyId)] }
      : pharmacyId;
    const report = await StockReport.findOne({ _id: reportId, pharmacyId: pharmFilter });
    if (!report) {
      throw new ApplicationError('Availability report not found for this pharmacy.', 'NOT_FOUND', 404);
    }
    if (report.status === 'pending_review') {
      report.status = 'acknowledged';
      await report.save();
    }
    const formatted = formatReport(report);
    publishRealtimeEvent({
      event: 'stock_report.updated',
      resourceId: formatted.id,
      resourceType: 'stock_report',
      data: {
        reportId: formatted.id,
        pharmacyId: formatted.pharmacyId,
        medicineId: formatted.medicineId,
        medicineName: formatted.medicineName,
        status: formatted.status,
      },
      target: {
        roles: ['ADMIN'],
        userIds: [ownerId, ...(formatted.customerId ? [formatted.customerId] : [])],
        pharmacyIds: [pharmacyId],
      },
    });
    return formatted;
  }

  const mem = inMemoryStockReports.get(reportId);
  if (!mem || String(mem.pharmacyId) !== pharmacyId) {
    throw new ApplicationError('Availability report not found for this pharmacy.', 'NOT_FOUND', 404);
  }
  if (mem.status === 'pending_review') {
    mem.status = 'acknowledged';
    mem.updatedAt = new Date();
  }
  const formatted = formatReport(mem);
  publishRealtimeEvent({
    event: 'stock_report.updated',
    resourceId: formatted.id,
    resourceType: 'stock_report',
    data: {
      reportId: formatted.id,
      pharmacyId: formatted.pharmacyId,
      medicineId: formatted.medicineId,
      medicineName: formatted.medicineName,
      status: formatted.status,
    },
    target: {
      roles: ['ADMIN'],
      userIds: [ownerId, ...(formatted.customerId ? [formatted.customerId] : [])],
      pharmacyIds: [pharmacyId],
    },
  });
  return formatted;
}

export async function listAdminStockReports(
  status?: string
): Promise<StockReportRecordDTO[]> {
  assertDatabaseAvailable();
  if (isConnected()) {
    const filter: Record<string, unknown> = {};
    if (status && status !== 'all') filter.status = status;
    const list = await StockReport.find(filter).sort({ createdAt: -1 }).limit(200).lean();
    return list.map((r) => formatReport(r));
  }
  const results = Array.from(inMemoryStockReports.values()).filter(
    (r) => !status || status === 'all' || r.status === status
  );
  return results
    .map((r) => formatReport(r))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function getCustomerStockReports(
  customerId: string
): Promise<StockReportRecordDTO[]> {
  assertDatabaseAvailable();
  if (!customerId) return [];
  if (isConnected()) {
    const list = await StockReport.find({ reporterId: customerId })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    return list.map((r) => formatReport(r));
  }
  const results: StockReportRecordDTO[] = [];
  for (const r of inMemoryStockReports.values()) {
    if (r.reporterId && String(r.reporterId) === String(customerId)) {
      results.push(formatReport(r));
    }
  }
  return results.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function resolveAdminStockReport(
  reportId: string,
  status: StockReportStatus,
  resolutionNotes?: string,
  adminUserId?: string,
  options?: { outcome?: string; reason?: string; resolvedByName?: string }
): Promise<StockReportRecordDTO> {
  assertDatabaseAvailable();
  if (isConnected()) {
    if (!Types.ObjectId.isValid(reportId)) {
      throw new ApplicationError('Invalid report ID format.', 'VALIDATION_ERROR', 400);
    }
    const report = await StockReport.findById(reportId);
    if (!report) {
      throw new ApplicationError('Availability report not found.', 'NOT_FOUND', 404);
    }
    report.status = status;
    if (resolutionNotes) report.resolutionNotes = resolutionNotes.trim();
    if (options?.outcome) report.resolutionOutcome = options.outcome.trim();
    if (options?.reason) report.resolutionReason = options.reason.trim();
    if (status === 'resolved' || status === 'acknowledged') {
      report.resolvedBy = adminUserId || report.resolvedBy || null;
      report.resolvedByName = options?.resolvedByName || report.resolvedByName || null;
      report.resolvedAt = new Date();
    }
    await report.save();
    await syncStockVerificationAfterModeration({
      pharmacyId: String(report.pharmacyId),
      medicineId: String(report.medicineId),
      outcome: options?.outcome || resolutionNotes,
      actorName: options?.resolvedByName,
    });
    const formatted = formatReport(report);
    const ownerId = await resolveOwnerIdForReport(String(report.pharmacyId));
    publishRealtimeEvent({
      event: 'stock_report.updated',
      resourceId: formatted.id,
      resourceType: 'stock_report',
      data: {
        reportId: formatted.id,
        pharmacyId: formatted.pharmacyId,
        medicineId: formatted.medicineId,
        medicineName: formatted.medicineName,
        status: formatted.status,
      },
      target: {
        roles: ['ADMIN'],
        userIds: [
          ...(ownerId ? [ownerId] : []),
          ...(formatted.customerId ? [formatted.customerId] : []),
        ],
        pharmacyIds: [String(report.pharmacyId)],
      },
    });
    publishRealtimeEvent({
      event: 'inventory.updated',
      resourceId: `${String(report.pharmacyId)}:${String(report.medicineId)}`,
      resourceType: 'inventory',
      data: {
        pharmacyId: String(report.pharmacyId),
        medicineId: String(report.medicineId),
        updatedAt: new Date().toISOString(),
      },
      target: {
        roles: ['ADMIN'],
        userIds: ownerId ? [ownerId] : [],
        pharmacyIds: [String(report.pharmacyId)],
        publicVerifiedCustomerSignal: true,
      },
    });
    return formatted;
  }

  const mem = inMemoryStockReports.get(reportId);
  if (!mem) {
    throw new ApplicationError('Availability report not found.', 'NOT_FOUND', 404);
  }
  mem.status = status;
  if (resolutionNotes) mem.resolutionNotes = resolutionNotes.trim();
  if (options?.outcome) mem.resolutionOutcome = options.outcome.trim();
  if (options?.reason) mem.resolutionReason = options.reason.trim();
  if (status === 'resolved' || status === 'acknowledged') {
    mem.resolvedBy = adminUserId || mem.resolvedBy || null;
    mem.resolvedByName = options?.resolvedByName || mem.resolvedByName || null;
    mem.resolvedAt = new Date();
  }
  await syncStockVerificationAfterModeration({
    pharmacyId: String(mem.pharmacyId),
    medicineId: String(mem.medicineId),
    outcome: options?.outcome || resolutionNotes,
    actorName: options?.resolvedByName,
  });
  const formatted = formatReport(mem);
  const ownerId = await resolveOwnerIdForReport(String(mem.pharmacyId));
  publishRealtimeEvent({
    event: 'stock_report.updated',
    resourceId: formatted.id,
    resourceType: 'stock_report',
    data: {
      reportId: formatted.id,
      pharmacyId: formatted.pharmacyId,
      medicineId: formatted.medicineId,
      medicineName: formatted.medicineName,
      status: formatted.status,
    },
    target: {
      roles: ['ADMIN'],
      userIds: [
        ...(ownerId ? [ownerId] : []),
        ...(formatted.customerId ? [formatted.customerId] : []),
      ],
      pharmacyIds: [String(mem.pharmacyId)],
    },
  });
  publishRealtimeEvent({
    event: 'inventory.updated',
    resourceId: `${String(mem.pharmacyId)}:${String(mem.medicineId)}`,
    resourceType: 'inventory',
    data: {
      pharmacyId: String(mem.pharmacyId),
      medicineId: String(mem.medicineId),
      updatedAt: new Date().toISOString(),
    },
    target: {
      roles: ['ADMIN'],
      userIds: ownerId ? [ownerId] : [],
      pharmacyIds: [String(mem.pharmacyId)],
      publicVerifiedCustomerSignal: true,
    },
  });
  return formatted;
}
