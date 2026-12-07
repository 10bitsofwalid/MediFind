// backend/src/services/discrepancyReportService.ts
import { DiscrepancyReport, type DiscrepancyIssueType } from '../models/DiscrepancyReport';
import { assertDatabaseAvailable, isDatabaseConnected } from '../config/database';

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
      createdAt: new Date(d.createdAt).toISOString(),
    }));
  }
}

export const discrepancyReportService = new DiscrepancyReportService();
