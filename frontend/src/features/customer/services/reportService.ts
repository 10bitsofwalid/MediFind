// frontend/src/features/customer/services/reportService.ts
// Service for customer reporting of incorrect pharmacy availability or medicine discrepancies
import axios from 'axios';
import { api } from '../../../services/api';
import { isMockApiEnabled } from '../../../services/pharmacyService';

export interface AvailabilityReportPayload {
  pharmacyId: string;
  pharmacyName: string;
  medicineId: string;
  medicineName: string;
  issueType: 'out_of_stock' | 'incorrect_quantity' | 'wrong_price' | 'closed_unannounced' | 'other';
  reportedStatus?: 'out' | 'low' | 'available';
  notes?: string;
  reporterEmail?: string;
}

export interface AvailabilityReportRecord extends AvailabilityReportPayload {
  id: string;
  createdAt: string;
  status: 'pending_review' | 'acknowledged' | 'resolved';
  flaggedUnverified?: boolean;
}

const STORAGE_KEY = 'medifind_availability_reports';
const THRESHOLDS_STORAGE_KEY = 'medifind_admin_thresholds';
const MOCK_STOCK_STORAGE_KEY = 'medifind_mock_stock_inventory';

function getMockReportThreshold(): number {
  try {
    const raw = localStorage.getItem(THRESHOLDS_STORAGE_KEY);
    if (!raw) return 3;
    const parsed = JSON.parse(raw) as { reportThreshold?: number };
    return typeof parsed.reportThreshold === 'number' && parsed.reportThreshold > 0
      ? parsed.reportThreshold
      : 3;
  } catch {
    return 3;
  }
}

function maybeFlagMockStockUnverified(
  pharmacyId: string,
  medicineId: string,
  allReports: AvailabilityReportRecord[]
): boolean {
  const threshold = getMockReportThreshold();
  const openCount = allReports.filter(
    (r) =>
      r.pharmacyId === pharmacyId &&
      r.medicineId === medicineId &&
      r.status === 'pending_review'
  ).length;
  if (openCount < threshold) return false;

  try {
    const key = `${MOCK_STOCK_STORAGE_KEY}_${pharmacyId}`;
    const raw = localStorage.getItem(key);
    if (!raw) return false;
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return false;
    let changed = false;
    const updated = list.map((item: Record<string, unknown>) => {
      if (item.medicineId === medicineId && item.status !== 'unverified') {
        changed = true;
        return {
          ...item,
          status: 'unverified',
          updatedAt: new Date().toISOString(),
        };
      }
      return item;
    });
    if (changed) {
      localStorage.setItem(key, JSON.stringify(updated));
    }
    return changed;
  } catch {
    return false;
  }
}

function hasAuthToken(): boolean {
  try {
    return typeof localStorage !== 'undefined' && Boolean(localStorage.getItem('token'));
  } catch {
    return false;
  }
}

export const reportService = {
  /**
   * Submit an incorrect availability report (submits to backend API in live mode, or mock store)
   */
  async submitReport(payload: AvailabilityReportPayload): Promise<AvailabilityReportRecord> {
    if (!payload.pharmacyId) {
      throw new Error('Pharmacy ID is required to submit an availability report.');
    }
    if (!payload.medicineName) {
      throw new Error('Medicine name is required to submit an availability report.');
    }
    if (!payload.issueType) {
      throw new Error('Please select the type of discrepancy observed.');
    }

    if (!isMockApiEnabled()) {
      try {
        const res = await api.post('/v1/stock-reports', payload);
        if (hasAuthToken()) {
          void api.post('/v1/reports', payload).catch(() => undefined);
        }
        const serverData = res.data?.data ?? res.data;
        const record: AvailabilityReportRecord = {
          ...payload,
          id: String(serverData?.id || serverData?._id || `rep_${Date.now()}`),
          createdAt: serverData?.createdAt || new Date().toISOString(),
          status: serverData?.status || 'pending_review',
          flaggedUnverified: Boolean(serverData?.flaggedUnverified),
        };
        try {
          const existing = this.getStoredReports();
          existing.unshift(record);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(existing));
        } catch {
          // ignore local cache failure
        }
        return record;
      } catch (err: unknown) {
        if (axios.isAxiosError(err) && err.response?.data?.error?.message) {
          throw new Error(String(err.response.data.error.message), { cause: err });
        }
        throw new Error('Unable to submit discrepancy report right now. Please try again.', {
          cause: err,
        });
      }
    }

    const newRecord: AvailabilityReportRecord = {
      ...payload,
      id: `rep_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      createdAt: new Date().toISOString(),
      status: 'pending_review',
    };

    try {
      const existing = this.getStoredReports();
      existing.unshift(newRecord);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(existing));
      newRecord.flaggedUnverified = maybeFlagMockStockUnverified(
        payload.pharmacyId,
        payload.medicineId,
        existing
      );
    } catch (e) {
      console.warn('Unable to persist report to localStorage:', e);
    }

    return newRecord;
  },

  async getMyReports(): Promise<AvailabilityReportRecord[]> {
    if (hasAuthToken()) {
      try {
        const res = await api.get('/v1/reports/me');
        if (Array.isArray(res.data?.data)) {
          return res.data.data;
        }
      } catch {
        // Fallback
      }
    }
    return this.getStoredReports();
  },

  /**
   * Fetch discrepancy reports for the authenticated pharmacy owner's store
   */
  async getOwnerReports(pharmacyId: string): Promise<AvailabilityReportRecord[]> {
    if (isMockApiEnabled()) {
      return this.getStoredReports().filter((r) => r.pharmacyId === pharmacyId);
    }

    try {
      const res = await api.get('/owner/stock-reports');
      const data = res.data?.data ?? res.data;
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  },

  /**
   * Acknowledge a customer discrepancy report from the pharmacy workspace
   */
  async acknowledgeOwnerReport(reportId: string): Promise<AvailabilityReportRecord | null> {
    if (isMockApiEnabled()) {
      const list = this.getStoredReports();
      const idx = list.findIndex((r) => r.id === reportId);
      if (idx === -1) return null;
      list[idx] = { ...list[idx], status: 'acknowledged' };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
      } catch {
        // ignore storage errors
      }
      return list[idx];
    }

    const res = await api.post(`/owner/stock-reports/${encodeURIComponent(reportId)}/acknowledge`);
    return res.data?.data ?? res.data ?? null;
  },

  /**
   * Retrieve all reports submitted by the customer
   */
  getStoredReports(): AvailabilityReportRecord[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  },

  /**
   * Clear reports (useful for testing)
   */
  clearReports(): void {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  },
};
