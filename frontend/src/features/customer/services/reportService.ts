// frontend/src/features/customer/services/reportService.ts
// Service for customer reporting of incorrect pharmacy availability or medicine discrepancies
import { api } from '../../../services/api';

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
}

const STORAGE_KEY = 'medifind_availability_reports';

function hasAuthToken(): boolean {
  try {
    return typeof localStorage !== 'undefined' && Boolean(localStorage.getItem('token'));
  } catch {
    return false;
  }
}

export const reportService = {
  /**
   * Submit an incorrect availability report (submits to /api/v1/reports when authenticated, with local fallback)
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

    if (hasAuthToken()) {
      try {
        const res = await api.post('/v1/reports', payload);
        if (res.data?.data) {
          return res.data.data as AvailabilityReportRecord;
        }
      } catch (err: any) {
        const serverMsg = err?.response?.data?.error?.message;
        if (err?.response && serverMsg) {
          throw new Error(serverMsg);
        }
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
