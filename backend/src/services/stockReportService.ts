// backend/src/services/stockReportService.ts
import { Types } from 'mongoose';
import {
  StockReport,
  type StockReportIssueType,
  type StockReportStatus,
} from '../models/StockReport';
import { Stock } from '../models/Stock';
import { StockHistory } from '../models/StockHistory';
import { assertDatabaseAvailable, isDatabaseConnected } from '../config/database';
import { getQualityThresholds } from './systemSettingService';
import { findPharmacyByOwner } from './pharmacyService';
import { assertPharmacyOwnership } from '../auth/ownership';
import { ApplicationError } from '../utils/errors';
import { generateHistoryId, getAllInMemoryStocks } from './stockService';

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
  pharmacyId: string;
  pharmacyName?: string;
  medicineId: string;
  medicineName: string;
  issueType: StockReportIssueType;
  reportedStatus?: 'out' | 'low' | 'available';
  notes?: string;
  status: StockReportStatus;
  resolutionNotes?: string;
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

function formatReport(raw: any, includeFlagged?: boolean): StockReportRecordDTO {
  return {
    id: String(raw._id || raw.id),
    pharmacyId: String(raw.pharmacyId),
    pharmacyName: raw.pharmacyName,
    medicineId: String(raw.medicineId),
    medicineName: raw.medicineName,
    issueType: raw.issueType,
    reportedStatus: raw.reportedStatus,
    notes: raw.notes,
    status: raw.status || 'pending_review',
    resolutionNotes: raw.resolutionNotes,
    resolvedAt: raw.resolvedAt ? new Date(raw.resolvedAt).toISOString() : undefined,
    createdAt: raw.createdAt ? new Date(raw.createdAt).toISOString() : new Date().toISOString(),
    ...(includeFlagged !== undefined ? { flaggedUnverified: includeFlagged } : {}),
  };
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
  let saved: any;
  if (isConnected()) {
    const doc = new StockReport({
      pharmacyId: Types.ObjectId.isValid(pharmacyId) ? new Types.ObjectId(pharmacyId) : pharmacyId,
      pharmacyName: payload.pharmacyName?.trim() || undefined,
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
      pharmacyName: payload.pharmacyName?.trim() || undefined,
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
  return formatReport(saved, flagged);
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
    return formatReport(report);
  }

  const mem = inMemoryStockReports.get(reportId);
  if (!mem || String(mem.pharmacyId) !== pharmacyId) {
    throw new ApplicationError('Availability report not found for this pharmacy.', 'NOT_FOUND', 404);
  }
  if (mem.status === 'pending_review') {
    mem.status = 'acknowledged';
    mem.updatedAt = new Date();
  }
  return formatReport(mem);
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

export async function resolveAdminStockReport(
  reportId: string,
  status: StockReportStatus,
  resolutionNotes?: string,
  adminUserId?: string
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
    if (status === 'resolved') {
      report.resolvedBy = adminUserId || null;
      report.resolvedAt = new Date();
    }
    await report.save();
    return formatReport(report);
  }

  const mem = inMemoryStockReports.get(reportId);
  if (!mem) {
    throw new ApplicationError('Availability report not found.', 'NOT_FOUND', 404);
  }
  mem.status = status;
  if (resolutionNotes) mem.resolutionNotes = resolutionNotes.trim();
  if (status === 'resolved') {
    mem.resolvedBy = adminUserId || null;
    mem.resolvedAt = new Date();
  }
  return formatReport(mem);
}
