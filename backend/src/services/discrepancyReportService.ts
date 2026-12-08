// backend/src/services/discrepancyReportService.ts
import { Types } from 'mongoose';
import { DiscrepancyReport, type DiscrepancyIssueType } from '../models/DiscrepancyReport';
import { assertDatabaseAvailable, isDatabaseConnected } from '../config/database';
import { isFailClosedEnvironment } from '../config/env';
import { escapeRegex } from '../utils/queryHelpers';
import { ApplicationError } from '../utils/errors';

export interface CreateDiscrepancyReportDTO {
  pharmacyId: string;
  pharmacyName: string;
  medicineId: string;
  medicineName: string;
  issueType: DiscrepancyIssueType;
  reportedStatus?: 'out' | 'low' | 'available';
  notes?: string;
}

export interface DiscrepancyReportDTO extends CreateDiscrepancyReportDTO {
  id: string;
  customerId: string;
  status: 'pending_review' | 'acknowledged' | 'resolved';
  resolutionOutcome?: string;
  resolutionReason?: string;
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
}

const inMemoryReports = new Map<string, DiscrepancyReportDTO[]>();

function useInMemoryFallback(): boolean {
  return (
    !isDatabaseConnected() &&
    process.env.NODE_ENV !== 'test' &&
    !process.env.JEST_WORKER_ID
  );
}

export class DiscrepancyReportService {
  async createReport(customerId: string, data: CreateDiscrepancyReportDTO): Promise<DiscrepancyReportDTO> {
    assertDatabaseAvailable();
    if (!data.pharmacyId || !data.medicineName || !data.issueType) {
      const err = new Error('pharmacyId, medicineName, and issueType are required.');
      (err as any).status = 400;
      throw err;
    }

    if (useInMemoryFallback()) {
      const record: DiscrepancyReportDTO = {
        id: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        customerId,
        pharmacyId: String(data.pharmacyId),
        pharmacyName: String(data.pharmacyName || 'Pharmacy').trim(),
        medicineId: String(data.medicineId || 'unknown'),
        medicineName: String(data.medicineName).trim(),
        issueType: data.issueType,
        reportedStatus: data.reportedStatus,
        notes: data.notes?.trim(),
        status: 'pending_review',
        createdAt: new Date().toISOString(),
      };
      const existing = inMemoryReports.get(customerId) || [];
      inMemoryReports.set(customerId, [record, ...existing]);
      return record;
    }

    const created = await DiscrepancyReport.create({
      customerId,
      pharmacyId: String(data.pharmacyId),
      pharmacyName: String(data.pharmacyName || 'Pharmacy').trim(),
      medicineId: String(data.medicineId || 'unknown'),
      medicineName: String(data.medicineName).trim(),
      issueType: data.issueType,
      reportedStatus: data.reportedStatus,
      notes: data.notes?.trim(),
      status: 'pending_review',
    });

    return {
      id: String(created._id),
      customerId: String(created.customerId),
      pharmacyId: String(created.pharmacyId),
      pharmacyName: created.pharmacyName,
      medicineId: created.medicineId,
      medicineName: created.medicineName,
      issueType: created.issueType,
      reportedStatus: created.reportedStatus,
      notes: created.notes,
      status: created.status,
      createdAt: new Date(created.createdAt).toISOString(),
    };
  }

  async getMyReports(customerId: string): Promise<DiscrepancyReportDTO[]> {
    assertDatabaseAvailable();
    if (useInMemoryFallback()) {
      return [...(inMemoryReports.get(customerId) || [])];
    }

    const docs = await DiscrepancyReport.find({ customerId })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();

    return docs.map((d: any) => ({
      id: String(d._id),
      customerId: String(d.customerId),
      pharmacyId: String(d.pharmacyId),
      pharmacyName: d.pharmacyName,
      medicineId: d.medicineId,
      medicineName: d.medicineName,
      issueType: d.issueType,
      reportedStatus: d.reportedStatus,
      notes: d.notes,
      status: d.status,
      resolutionOutcome: d.resolutionOutcome || undefined,
      resolutionReason: d.resolutionReason || undefined,
      resolvedBy: d.resolvedBy || undefined,
      resolvedAt: d.resolvedAt ? new Date(d.resolvedAt).toISOString() : undefined,
      createdAt: new Date(d.createdAt).toISOString(),
    }));
  }

  /**
   * Lists availability discrepancy reports for Admin review with filtering & pagination.
   */
  async listAdminReports(filters: {
    status?: string;
    issueType?: string;
    pharmacyId?: string;
    search?: string;
    page?: number;
    limit?: number;
  } = {}): Promise<{
    items: DiscrepancyReportDTO[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    assertDatabaseAvailable();
    const page = Math.max(1, filters.page || 1);
    const limit = Math.min(100, Math.max(1, filters.limit || 50));
    const skip = (page - 1) * limit;

    if (isDatabaseConnected()) {
      const query: Record<string, unknown> = {};
      if (filters.status && filters.status !== 'all') {
        query.status = filters.status.trim();
      }
      if (filters.issueType && filters.issueType !== 'all') {
        query.issueType = filters.issueType.trim();
      }
      if (filters.pharmacyId) {
        query.pharmacyId = filters.pharmacyId.trim();
      }
      if (filters.search) {
        const rx = new RegExp(escapeRegex(filters.search.trim()), 'i');
        query.$or = [
          { pharmacyName: rx },
          { medicineName: rx },
          { notes: rx },
          { resolutionOutcome: rx },
        ];
      }

      const [docs, total] = await Promise.all([
        DiscrepancyReport.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        DiscrepancyReport.countDocuments(query),
      ]);

      return {
        items: docs.map((d: any) => ({
          id: String(d._id),
          customerId: String(d.customerId),
          pharmacyId: String(d.pharmacyId),
          pharmacyName: d.pharmacyName,
          medicineId: d.medicineId,
          medicineName: d.medicineName,
          issueType: d.issueType,
          reportedStatus: d.reportedStatus,
          notes: d.notes,
          status: d.status,
          resolutionOutcome: d.resolutionOutcome || undefined,
          resolutionReason: d.resolutionReason || undefined,
          resolvedBy: d.resolvedBy || undefined,
          resolvedAt: d.resolvedAt ? new Date(d.resolvedAt).toISOString() : undefined,
          createdAt: new Date(d.createdAt).toISOString(),
        })),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      };
    }

    if (isFailClosedEnvironment()) {
      assertDatabaseAvailable();
    }

    let items: DiscrepancyReportDTO[] = [];
    for (const list of inMemoryReports.values()) {
      items.push(...list);
    }

    if (filters.status && filters.status !== 'all') {
      items = items.filter((r) => r.status === filters.status!.trim());
    }
    if (filters.issueType && filters.issueType !== 'all') {
      items = items.filter((r) => r.issueType === filters.issueType!.trim());
    }
    if (filters.pharmacyId) {
      items = items.filter((r) => r.pharmacyId === filters.pharmacyId!.trim());
    }
    if (filters.search) {
      const q = filters.search.trim().toLowerCase();
      items = items.filter(
        (r) =>
          r.pharmacyName.toLowerCase().includes(q) ||
          r.medicineName.toLowerCase().includes(q) ||
          (r.notes && r.notes.toLowerCase().includes(q))
      );
    }

    items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const total = items.length;
    return {
      items: items.slice(skip, skip + limit),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  /**
   * Resolves or acknowledges an availability report while preserving all original evidence.
   */
  async resolveAdminReport(
    reportId: string,
    decision: {
      status: 'acknowledged' | 'resolved';
      outcome: string;
      reason: string;
      resolvedBy: string;
    }
  ): Promise<DiscrepancyReportDTO> {
    assertDatabaseAvailable();
    const targetId = String(reportId).trim();
    const now = new Date();

    if (isDatabaseConnected()) {
      if (!Types.ObjectId.isValid(targetId)) {
        throw new ApplicationError('Availability report not found.', 'NOT_FOUND', 404);
      }
      const doc = await DiscrepancyReport.findByIdAndUpdate(
        targetId,
        {
          $set: {
            status: decision.status,
            resolutionOutcome: decision.outcome,
            resolutionReason: decision.reason,
            resolvedBy: decision.resolvedBy,
            resolvedAt: now,
          },
        },
        { new: true }
      ).lean();

      if (!doc) {
        throw new ApplicationError('Availability report not found.', 'NOT_FOUND', 404);
      }

      return {
        id: String((doc as any)._id),
        customerId: String((doc as any).customerId),
        pharmacyId: String((doc as any).pharmacyId),
        pharmacyName: (doc as any).pharmacyName,
        medicineId: (doc as any).medicineId,
        medicineName: (doc as any).medicineName,
        issueType: (doc as any).issueType,
        reportedStatus: (doc as any).reportedStatus,
        notes: (doc as any).notes,
        status: (doc as any).status,
        resolutionOutcome: (doc as any).resolutionOutcome,
        resolutionReason: (doc as any).resolutionReason,
        resolvedBy: (doc as any).resolvedBy,
        resolvedAt: (doc as any).resolvedAt ? new Date((doc as any).resolvedAt).toISOString() : undefined,
        createdAt: new Date((doc as any).createdAt).toISOString(),
      };
    }

    if (isFailClosedEnvironment()) {
      assertDatabaseAvailable();
    }

    for (const [customerId, list] of inMemoryReports.entries()) {
      const idx = list.findIndex((r) => r.id === targetId);
      if (idx !== -1) {
        const updated: DiscrepancyReportDTO = {
          ...list[idx],
          status: decision.status,
          resolutionOutcome: decision.outcome,
          resolutionReason: decision.reason,
          resolvedBy: decision.resolvedBy,
          resolvedAt: now.toISOString(),
        };
        list[idx] = updated;
        inMemoryReports.set(customerId, list);
        return updated;
      }
    }

    throw new ApplicationError('Availability report not found.', 'NOT_FOUND', 404);
  }

  /**
   * Seeds an in-memory discrepancy report (dev/test only).
   */
  seedInMemoryReport(report: DiscrepancyReportDTO): DiscrepancyReportDTO {
    const existing = inMemoryReports.get(report.customerId) || [];
    inMemoryReports.set(report.customerId, [report, ...existing]);
    return report;
  }

  /**
   * Clears in-memory discrepancy reports (test isolation).
   */
  clearInMemoryReports(): void {
    inMemoryReports.clear();
  }
}

export const discrepancyReportService = new DiscrepancyReportService();
