// src/services/adminService.ts
import { api } from './api';
import axios from 'axios';
import type { Medicine } from '../types/medicine';
import type { PharmacyApplicationResponse, VerificationStatus } from '../types/pharmacy';
import type {
  AdminAvailabilityReport,
  AdminOverviewStats,
  AdminThresholds,
  AuditActionType,
  AuditLogEntry,
  AvailabilityReportStatus,
  ExportDatasetType,
  PrivacyRequestItem,
  PrivacyRequestStatus,
  TrustQualitySignal,
} from '../types/admin';
import { isMockApiEnabled } from './pharmacyService';
import { ensureMockDataSeeded } from './mockSeedData';
import { PHARMACY_STATUS_UPDATED_EVENT } from './stockReminderService';
import { reportService } from '../features/customer/services/reportService';
import { reservationService } from '../features/customer/services/reservationService';

const MOCK_CATALOGUE_STORAGE_KEY = 'medifind_mock_catalogue';
const MOCK_APP_PREFIX = 'medifind_mock_pharmacy_application';
const AUDIT_LOG_STORAGE_KEY = 'medifind_admin_audit_log';
const THRESHOLDS_STORAGE_KEY = 'medifind_admin_thresholds';
const PRIVACY_REQUESTS_STORAGE_KEY = 'medifind_admin_privacy_requests';
const REPORTS_STORAGE_KEY = 'medifind_availability_reports';

export const DEFAULT_THRESHOLDS: AdminThresholds = {
  staleStockHours: 24,
  reportThreshold: 3,
  alertRadiusKm: 5,
  reservationHoldHours: 2,
};

const SEEDED_DEMO_AUDIT_LOGS: AuditLogEntry[] = [
  {
    id: 'audit_seed_1',
    timestamp: new Date(Date.now() - 35 * 60 * 1000).toISOString(),
    actor: 'A. Rahman',
    actorRole: 'ADMIN',
    action: 'VERIFY_PHARMACY',
    actionLabel: 'Verified BrightCare Pharmacy',
    target: 'BrightCare Pharmacy',
    outcome: 'Approved & verified after drug trade license check',
    isDemo: true,
  },
  {
    id: 'audit_seed_2',
    timestamp: new Date(Date.now() - 62 * 60 * 1000).toISOString(),
    actor: 'Admin',
    actorRole: 'ADMIN',
    action: 'DEACTIVATE_MEDICINE',
    actionLabel: 'Deactivated duplicate medicine entry',
    target: 'Legacy product X',
    reason: 'Duplicate / retired formulation',
    outcome: 'Excluded from customer search',
    isDemo: true,
  },
];

const SEEDED_DEMO_PRIVACY_REQUESTS: PrivacyRequestItem[] = [
  {
    id: 'priv_demo_1',
    requesterName: 'Tariq Hasan',
    requesterEmail: 'tariq.hasan@example.com',
    requestType: 'data_export',
    submittedAt: new Date(Date.now() - 18 * 60 * 60 * 1000).toISOString(),
    status: 'pending',
    notes: 'Requested copy of reservation history and saved availability alerts.',
    isDemo: true,
  },
  {
    id: 'priv_demo_2',
    requesterName: 'Nadia Islam',
    requesterEmail: 'nadia.islam@example.com',
    requestType: 'account_deletion',
    submittedAt: new Date(Date.now() - 42 * 60 * 60 * 1000).toISOString(),
    status: 'under_review',
    notes: 'Account deletion request subject to 30-day audit retention policy.',
    isDemo: true,
  },
];

function getCurrentActorName(): string {
  try {
    const raw = localStorage.getItem('user');
    if (raw) {
      const parsed = JSON.parse(raw) as { name?: string; email?: string };
      if (parsed.name && parsed.name.trim()) return parsed.name.trim();
      if (parsed.email && parsed.email.trim()) return parsed.email.trim();
    }
  } catch {
    // ignore storage errors
  }
  return 'Administrator';
}

export function getStoredAuditLogs(): AuditLogEntry[] {
  try {
    const raw = localStorage.getItem(AUDIT_LOG_STORAGE_KEY);
    if (!raw) return SEEDED_DEMO_AUDIT_LOGS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : SEEDED_DEMO_AUDIT_LOGS;
  } catch {
    return SEEDED_DEMO_AUDIT_LOGS;
  }
}

export function appendAuditLogEntry(entry: {
  action: AuditActionType;
  actionLabel: string;
  target: string;
  reason?: string;
  outcome?: string;
}): AuditLogEntry {
  const next: AuditLogEntry = {
    id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    actor: getCurrentActorName(),
    actorRole: 'ADMIN',
    action: entry.action,
    actionLabel: entry.actionLabel,
    target: entry.target,
    reason: entry.reason?.trim() || undefined,
    outcome: entry.outcome?.trim() || undefined,
  };
  try {
    const current = getStoredAuditLogs();
    localStorage.setItem(AUDIT_LOG_STORAGE_KEY, JSON.stringify([next, ...current]));
  } catch {
    // ignore storage errors
  }
  return next;
}

export interface AdminPharmacyApplicationItem {
  storageKey?: string;
  application: PharmacyApplicationResponse;
}

interface CreateMedicinePayload {
  name: string;
  genericName: string;
  form: string;
  strength: string;
  manufacturer?: string;
  description?: string;
  prescriptionRequired?: boolean;
}

export function getStoredCatalogue(): Medicine[] {
  try {
    const raw = localStorage.getItem(MOCK_CATALOGUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const adminService = {
  async getPharmacyApplications(): Promise<AdminPharmacyApplicationItem[]> {
    if (isMockApiEnabled()) {
      ensureMockDataSeeded();
      await new Promise((resolve) => setTimeout(resolve, 200));
      const results: AdminPharmacyApplicationItem[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith(MOCK_APP_PREFIX)) continue;
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw) as PharmacyApplicationResponse;
          if (parsed && parsed.applicationId && parsed.data && typeof parsed.data.name === 'string') {
            results.push({ storageKey: key, application: parsed });
          }
        } catch {
          // skip malformed storage entries
        }
      }
      return results.sort(
        (a, b) =>
          new Date(b.application.submittedAt).getTime() - new Date(a.application.submittedAt).getTime()
      );
    }

    try {
      const response = await api.get('/admin/pharmacy-applications');
      const data = response.data?.data || response.data;
      if (!Array.isArray(data)) return [];
      return data.map((app: PharmacyApplicationResponse) => ({ application: app }));
    } catch {
      return [];
    }
  },

  async reviewPharmacyApplication(
    applicationId: string,
    decision: VerificationStatus,
    reason?: string,
    storageKey?: string
  ): Promise<PharmacyApplicationResponse> {
    if ((decision === 'rejected' || decision === 'suspended') && (!reason || !reason.trim())) {
      throw new Error(`Please provide a clear reason before marking an application as ${decision}.`);
    }

    if (isMockApiEnabled()) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      let targetKey = storageKey;
      if (!targetKey) {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (!key || !key.startsWith(MOCK_APP_PREFIX)) continue;
          const raw = localStorage.getItem(key);
          if (!raw) continue;
          try {
            const parsed = JSON.parse(raw) as PharmacyApplicationResponse;
            if (parsed.applicationId === applicationId) {
              targetKey = key;
              break;
            }
          } catch {
            // continue searching
          }
        }
      }

      if (!targetKey) {
        throw new Error('Pharmacy application record not found.');
      }

      const raw = localStorage.getItem(targetKey);
      if (!raw) {
        throw new Error('Pharmacy application record not found.');
      }

      const app = JSON.parse(raw) as PharmacyApplicationResponse;
      const trimmedReason = reason?.trim() || undefined;
      let nextStep: string | undefined;

      if (decision === 'verified') {
        nextStep = 'Pharmacy listing is verified and eligible for public medicine availability reporting.';
      } else if (decision === 'rejected') {
        nextStep = 'Update the flagged license or business details and resubmit your onboarding application.';
      } else if (decision === 'suspended') {
        nextStep = 'Contact MediFind Compliance with your Drug License number to initiate a compliance review.';
      }

      const updated: PharmacyApplicationResponse = {
        ...app,
        status: decision,
        verificationReason: trimmedReason,
        decisionReason: trimmedReason,
        nextStep,
      };

      localStorage.setItem(targetKey, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent(PHARMACY_STATUS_UPDATED_EVENT));
      const actionMap: Record<VerificationStatus, { action: AuditActionType; label: string }> = {
        verified: { action: 'VERIFY_PHARMACY', label: `Verified ${app.data.name}` },
        rejected: { action: 'REJECT_PHARMACY', label: `Rejected ${app.data.name}` },
        suspended: { action: 'SUSPEND_PHARMACY', label: `Suspended ${app.data.name}` },
        pending: { action: 'REACTIVATE_PHARMACY', label: `Reactivated ${app.data.name}` },
      };
      appendAuditLogEntry({
        action: actionMap[decision].action,
        actionLabel: actionMap[decision].label,
        target: app.data.name,
        reason: trimmedReason,
        outcome: `Status changed to ${decision}`,
      });
      return updated;
    }

    try {
      let endpoint = `/admin/pharmacy-applications/${applicationId}/approve`;
      if (decision === 'rejected') {
        endpoint = `/admin/pharmacy-applications/${applicationId}/reject`;
      } else if (decision === 'suspended') {
        endpoint = `/admin/pharmacies/${applicationId}/suspend`;
      } else if (decision === 'pending') {
        endpoint = `/admin/pharmacies/${applicationId}/reactivate`;
      }
      const res = await api.post(endpoint, reason ? { reason: reason.trim() } : undefined);
      return res.data?.data || res.data;
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.response?.data?.error?.message) {
        throw new Error(err.response.data.error.message, { cause: err });
      }
      throw new Error('Failed to record verification decision.', { cause: err });
    }
  },

  async getCatalogueMedicines(): Promise<Medicine[]> {
    if (isMockApiEnabled()) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return getStoredCatalogue();
    }

    try {
      const res = await api.get('/admin/medicines');
      const data = res.data?.data || res.data;
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  },

  async createCatalogueMedicine(payload: CreateMedicinePayload): Promise<Medicine> {
    if (!payload.name.trim() || !payload.genericName.trim() || !payload.strength.trim() || !payload.form.trim()) {
      throw new Error('Medicine name, generic name, form, and strength are required.');
    }

    if (isMockApiEnabled()) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      const current = getStoredCatalogue();
      const newMed: Medicine = {
        id: `med_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: payload.name.trim(),
        genericName: payload.genericName.trim(),
        form: payload.form.trim(),
        strength: payload.strength.trim(),
        manufacturer: payload.manufacturer?.trim() || undefined,
        description: payload.description?.trim() || undefined,
        prescriptionRequired: Boolean(payload.prescriptionRequired),
        active: true,
      };
      localStorage.setItem(MOCK_CATALOGUE_STORAGE_KEY, JSON.stringify([newMed, ...current]));
      appendAuditLogEntry({
        action: 'CREATE_MEDICINE',
        actionLabel: `Added medicine ${newMed.name}`,
        target: `${newMed.name} (${newMed.strength})`,
        outcome: 'Active in curated catalogue',
      });
      return newMed;
    }

    try {
      const res = await api.post('/admin/medicines', payload);
      return res.data?.data || res.data;
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.response?.data?.error?.message) {
        throw new Error(err.response.data.error.message, { cause: err });
      }
      throw new Error('Failed to add medicine to catalogue.', { cause: err });
    }
  },

  async updateCatalogueMedicine(
    medicineId: string,
    payload: Partial<CreateMedicinePayload>
  ): Promise<Medicine> {
    if (payload.name !== undefined && !payload.name.trim()) {
      throw new Error('Medicine name cannot be empty.');
    }
    if (payload.genericName !== undefined && !payload.genericName.trim()) {
      throw new Error('Generic name cannot be empty.');
    }
    if (payload.strength !== undefined && !payload.strength.trim()) {
      throw new Error('Strength cannot be empty.');
    }
    if (payload.form !== undefined && !payload.form.trim()) {
      throw new Error('Dosage form cannot be empty.');
    }

    if (isMockApiEnabled()) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      const current = getStoredCatalogue();
      const idx = current.findIndex((m) => m.id === medicineId);
      if (idx === -1) {
        throw new Error('Medicine record not found.');
      }

      const existing = current[idx];
      const updated: Medicine = {
        ...existing,
        name: payload.name !== undefined ? payload.name.trim() : existing.name,
        genericName:
          payload.genericName !== undefined ? payload.genericName.trim() : existing.genericName,
        form: payload.form !== undefined ? payload.form.trim() : existing.form,
        strength: payload.strength !== undefined ? payload.strength.trim() : existing.strength,
        manufacturer:
          payload.manufacturer !== undefined
            ? payload.manufacturer.trim() || undefined
            : existing.manufacturer,
        description:
          payload.description !== undefined
            ? payload.description.trim() || undefined
            : existing.description,
        prescriptionRequired:
          payload.prescriptionRequired !== undefined
            ? payload.prescriptionRequired
            : existing.prescriptionRequired,
      };
      current[idx] = updated;
      localStorage.setItem(MOCK_CATALOGUE_STORAGE_KEY, JSON.stringify(current));
      appendAuditLogEntry({
        action: 'UPDATE_MEDICINE',
        actionLabel: `Updated medicine ${updated.name}`,
        target: `${updated.name} (${updated.strength})`,
        outcome: 'Catalogue metadata updated',
      });
      return updated;
    }

    try {
      const res = await api.patch(`/admin/medicines/${medicineId}`, payload);
      return res.data?.data || res.data;
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.response?.data?.error?.message) {
        throw new Error(err.response.data.error.message, { cause: err });
      }
      throw new Error('Failed to update medicine entry.', { cause: err });
    }
  },

  async toggleMedicineActive(medicineId: string, active: boolean): Promise<Medicine> {
    if (isMockApiEnabled()) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      const current = getStoredCatalogue();
      const idx = current.findIndex((m) => m.id === medicineId);
      if (idx === -1) {
        throw new Error('Medicine record not found.');
      }
      const updated: Medicine = { ...current[idx], active };
      current[idx] = updated;
      localStorage.setItem(MOCK_CATALOGUE_STORAGE_KEY, JSON.stringify(current));
      appendAuditLogEntry({
        action: active ? 'ACTIVATE_MEDICINE' : 'DEACTIVATE_MEDICINE',
        actionLabel: `${active ? 'Activated' : 'Deactivated'} medicine ${updated.name}`,
        target: updated.name,
        outcome: active ? 'Included in customer search' : 'Excluded from customer search',
      });
      return updated;
    }

    try {
      const endpoint = active
        ? `/admin/medicines/${medicineId}/activate`
        : `/admin/medicines/${medicineId}/deactivate`;
      const res = await api.post(endpoint);
      return res.data?.data || res.data;
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.response?.data?.error?.message) {
        throw new Error(err.response.data.error.message, { cause: err });
      }
      throw new Error('Failed to update medicine status.', { cause: err });
    }
  },

  async getOverviewStats(): Promise<AdminOverviewStats> {
    const apps = await this.getPharmacyApplications();
    const verifiedPharmacies = apps.filter((a) => a.application.status === 'verified').length;
    const pendingPharmacies = apps.filter((a) => a.application.status === 'pending').length;
    const reservations = reservationService.getStoredReservations();
    const activeReservationsList = reservations.filter(
      (r) => r.status === 'pending' || r.status === 'confirmed' || r.status === 'ready_for_pickup'
    );
    const soonThreshold = Date.now() + 60 * 60 * 1000;
    const expiringSoon = activeReservationsList.filter(
      (r) => new Date(r.expiresAt).getTime() <= soonThreshold
    ).length;

    let usersTotal = 0;
    try {
      if (isMockApiEnabled()) {
        ensureMockDataSeeded();
      }
      const rawUsers = localStorage.getItem('medifind_mock_users');
      if (rawUsers) {
        const parsed = JSON.parse(rawUsers);
        if (Array.isArray(parsed)) usersTotal = parsed.length;
      }
    } catch {
      usersTotal = 0;
    }

    if (!isMockApiEnabled()) {
      try {
        const res = await api.get('/admin/overview');
        const data = res.data?.data || res.data;
        if (data && typeof data === 'object') {
          return {
            usersTotal: typeof data.usersTotal === 'number' ? data.usersTotal : 0,
            usersWeeklyDelta: typeof data.usersWeeklyDelta === 'number' ? data.usersWeeklyDelta : null,
            verifiedPharmacies:
              typeof data.verifiedPharmacies === 'number' ? data.verifiedPharmacies : verifiedPharmacies,
            pendingPharmacies:
              typeof data.pendingPharmacies === 'number' ? data.pendingPharmacies : pendingPharmacies,
            searchesToday: typeof data.searchesToday === 'number' ? data.searchesToday : null,
            peakSearchTime: typeof data.peakSearchTime === 'string' ? data.peakSearchTime : null,
            activeReservations:
              typeof data.activeReservations === 'number' ? data.activeReservations : 0,
            expiringReservationsSoon:
              typeof data.expiringReservationsSoon === 'number' ? data.expiringReservationsSoon : null,
            isDemoMetrics: false,
          };
        }
      } catch {
        // /admin/overview endpoint not available; return live application counts without fabricated demo numbers
      }

      return {
        usersTotal: 0,
        usersWeeklyDelta: null,
        verifiedPharmacies,
        pendingPharmacies,
        searchesToday: null,
        peakSearchTime: null,
        activeReservations: 0,
        expiringReservationsSoon: null,
        isDemoMetrics: false,
      };
    }

    return {
      usersTotal: usersTotal > 0 ? usersTotal : 1284,
      usersWeeklyDelta: usersTotal > 0 ? null : 32,
      verifiedPharmacies,
      pendingPharmacies,
      searchesToday: 3910,
      peakSearchTime: '11:00 AM',
      activeReservations: activeReservationsList.length > 0 ? activeReservationsList.length : 64,
      expiringReservationsSoon: activeReservationsList.length > 0 ? expiringSoon : 8,
      isDemoMetrics: true,
    };
  },

  async getTrustQualitySignals(): Promise<TrustQualitySignal[]> {
    const reports = await this.getAvailabilityReports();
    const apps = await this.getPharmacyApplications();
    const signals: TrustQualitySignal[] = [];

    const reportCountByPharmacy = new Map<string, { name: string; count: number }>();
    for (const r of reports) {
      if (r.status === 'resolved') continue;
      const existing = reportCountByPharmacy.get(r.pharmacyId) || { name: r.pharmacyName, count: 0 };
      existing.count += 1;
      reportCountByPharmacy.set(r.pharmacyId, existing);
    }

    reportCountByPharmacy.forEach((info, pharmacyId) => {
      signals.push({
        id: `signal_rep_${pharmacyId}`,
        pharmacyId,
        pharmacyName: info.name,
        issueDescription:
          info.count > 1 ? `${info.count} incorrect reports` : 'Repeated stock reports',
        severity: info.count >= 3 ? 'flagged' : 'review',
        linkTo: '/admin/reports',
      });
    });

    for (const item of apps) {
      if (item.application.status === 'suspended' || item.application.status === 'rejected') {
        signals.push({
          id: `signal_app_${item.application.applicationId}`,
          pharmacyId: item.application.pharmacyId || item.application.applicationId,
          pharmacyName: item.application.data.name,
          issueDescription:
            item.application.decisionReason ||
            item.application.verificationReason ||
            `Listing ${item.application.status}`,
          severity: 'flagged',
          linkTo: '/admin/verification',
        });
      }
    }

    if (signals.length === 0 && isMockApiEnabled()) {
      return [
        {
          id: 'demo_sig_1',
          pharmacyId: 'demo_ph_1',
          pharmacyName: 'Central Meds',
          issueDescription: 'Repeated stock reports',
          severity: 'flagged',
          linkTo: '/admin/reports',
          isDemo: true,
        },
        {
          id: 'demo_sig_2',
          pharmacyId: 'demo_ph_2',
          pharmacyName: 'Wellness Point',
          issueDescription: 'Stale inventory',
          severity: 'review',
          linkTo: '/admin/reports',
          isDemo: true,
        },
        {
          id: 'demo_sig_3',
          pharmacyId: 'demo_ph_3',
          pharmacyName: 'CityCare Pharmacy',
          issueDescription: '3 incorrect reports',
          severity: 'flagged',
          linkTo: '/admin/reports',
          isDemo: true,
        },
      ];
    }

    return signals;
  },

  async getAvailabilityReports(): Promise<AdminAvailabilityReport[]> {
    if (!isMockApiEnabled()) {
      try {
        const res = await api.get('/admin/reports');
        const data = res.data?.data || res.data;
        if (Array.isArray(data)) return data;
      } catch {
        // Reports endpoint not mounted yet; return empty list in live mode
      }
      return [];
    }

    const stored = reportService.getStoredReports();
    if (stored.length > 0) {
      return stored.map((r) => ({ ...r }));
    }

    return [
      {
        id: 'rep_demo_1',
        pharmacyId: 'ph_demo_central',
        pharmacyName: 'Central Meds',
        medicineId: 'med_demo_1',
        medicineName: 'Paracetamol 500 mg',
        issueType: 'out_of_stock',
        reportedStatus: 'out',
        notes: 'Customer reported shelf empty despite Available listing.',
        createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
        status: 'pending_review',
        isDemo: true,
      },
      {
        id: 'rep_demo_2',
        pharmacyId: 'ph_demo_citycare',
        pharmacyName: 'CityCare Pharmacy',
        medicineId: 'med_demo_2',
        medicineName: 'Amoxicillin 250 mg',
        issueType: 'incorrect_quantity',
        reportedStatus: 'low',
        notes: 'Listed available but only 1 strip remaining.',
        createdAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
        status: 'acknowledged',
        isDemo: true,
      },
    ];
  },

  async resolveAvailabilityReport(
    reportId: string,
    status: AvailabilityReportStatus,
    outcome: string,
    reason: string
  ): Promise<AdminAvailabilityReport> {
    if (!outcome.trim() || !reason.trim()) {
      throw new Error('Resolution outcome and reason are required.');
    }

    if (!isMockApiEnabled()) {
      try {
        const res = await api.post(`/admin/reports/${reportId}/resolve`, {
          status,
          outcome: outcome.trim(),
          reason: reason.trim(),
        });
        const data = res.data?.data || res.data;
        if (data) return data;
      } catch {
        // Fall through to local persistence if backend endpoint is not yet mounted
      }
    }

    const existing = await this.getAvailabilityReports();
    const target = existing.find((r) => r.id === reportId);
    if (!target) {
      throw new Error('Availability report not found.');
    }

    const updated: AdminAvailabilityReport = {
      ...target,
      status,
      resolutionOutcome: outcome.trim(),
      resolutionReason: reason.trim(),
      resolvedBy: getCurrentActorName(),
      resolvedAt: new Date().toISOString(),
    };

    const nextList = existing.map((r) => (r.id === reportId ? updated : r));
    try {
      localStorage.setItem(REPORTS_STORAGE_KEY, JSON.stringify(nextList));
    } catch {
      // ignore storage failure
    }

    appendAuditLogEntry({
      action: status === 'resolved' ? 'RESOLVE_REPORT' : 'ACKNOWLEDGE_REPORT',
      actionLabel: `${status === 'resolved' ? 'Resolved' : 'Reviewed'} availability report`,
      target: `${updated.pharmacyName} · ${updated.medicineName}`,
      reason: reason.trim(),
      outcome: outcome.trim(),
    });

    return updated;
  },

  async getAuditLogs(): Promise<AuditLogEntry[]> {
    if (!isMockApiEnabled()) {
      try {
        const res = await api.get('/admin/audit-logs');
        const data = res.data?.data || res.data;
        if (Array.isArray(data)) return data;
      } catch {
        // Audit log feed not mounted yet; do not show synthetic demo audit entries in production
      }
      return [];
    }
    return getStoredAuditLogs();
  },

  async getThresholds(): Promise<AdminThresholds> {
    if (!isMockApiEnabled()) {
      const res = await api.get('/admin/settings/quality-thresholds');
      const data = res.data?.data || res.data;
      if (data && typeof data === 'object') {
        const raw = data as Record<string, unknown>;
        return {
          staleStockHours:
            typeof raw.staleThresholdHours === 'number'
              ? raw.staleThresholdHours
              : typeof raw.staleStockHours === 'number'
              ? raw.staleStockHours
              : DEFAULT_THRESHOLDS.staleStockHours,
          reportThreshold:
            typeof raw.unverifiedReportThreshold === 'number'
              ? raw.unverifiedReportThreshold
              : typeof raw.reportThreshold === 'number'
              ? raw.reportThreshold
              : DEFAULT_THRESHOLDS.reportThreshold,
          alertRadiusKm:
            typeof raw.alertRadiusKm === 'number' ? raw.alertRadiusKm : DEFAULT_THRESHOLDS.alertRadiusKm,
          reservationHoldHours:
            typeof raw.reservationHoldHours === 'number'
              ? raw.reservationHoldHours
              : DEFAULT_THRESHOLDS.reservationHoldHours,
          updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
          updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : undefined,
        };
      }
      return DEFAULT_THRESHOLDS;
    }
    try {
      const raw = localStorage.getItem(THRESHOLDS_STORAGE_KEY);
      if (raw) {
        return { ...DEFAULT_THRESHOLDS, ...(JSON.parse(raw) as Partial<AdminThresholds>) };
      }
    } catch {
      // ignore
    }
    return DEFAULT_THRESHOLDS;
  },

  async saveThresholds(next: AdminThresholds): Promise<AdminThresholds> {
    const validationError = validateThresholds(next);
    if (validationError) {
      throw new Error(validationError);
    }

    if (!isMockApiEnabled()) {
      try {
        const res = await api.patch('/admin/settings/quality-thresholds', {
          staleThresholdHours: next.staleStockHours,
          unverifiedReportThreshold: next.reportThreshold,
          alertRadiusKm: next.alertRadiusKm,
          reservationHoldHours: next.reservationHoldHours,
        });
        const data = (res.data?.data || res.data || {}) as Record<string, unknown>;
        return {
          staleStockHours:
            typeof data.staleThresholdHours === 'number' ? data.staleThresholdHours : next.staleStockHours,
          reportThreshold:
            typeof data.unverifiedReportThreshold === 'number'
              ? data.unverifiedReportThreshold
              : next.reportThreshold,
          alertRadiusKm:
            typeof data.alertRadiusKm === 'number' ? data.alertRadiusKm : next.alertRadiusKm,
          reservationHoldHours:
            typeof data.reservationHoldHours === 'number'
              ? data.reservationHoldHours
              : next.reservationHoldHours,
          updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
          updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
        };
      } catch (err: unknown) {
        if (axios.isAxiosError(err) && err.response?.data?.error?.message) {
          throw new Error(err.response.data.error.message, { cause: err });
        }
        throw new Error('Failed to save thresholds.', { cause: err });
      }
    }

    const saved: AdminThresholds = {
      ...next,
      updatedAt: new Date().toISOString(),
      updatedBy: getCurrentActorName(),
    };
    localStorage.setItem(THRESHOLDS_STORAGE_KEY, JSON.stringify(saved));
    appendAuditLogEntry({
      action: 'UPDATE_THRESHOLDS',
      actionLabel: 'Updated platform thresholds',
      target: 'Platform Thresholds',
      outcome: `Stale: ${saved.staleStockHours}h, Reports: ${saved.reportThreshold}, Radius: ${saved.alertRadiusKm}km, Hold: ${saved.reservationHoldHours}h`,
    });
    return saved;
  },

  async prepareCsvExport(dataset: ExportDatasetType): Promise<{ filename: string; csv: string; rowCount: number }> {
    let rows: Record<string, unknown>[];

    if (dataset === 'pharmacies') {
      const apps = await this.getPharmacyApplications();
      rows = apps.map(({ application }) => ({
        applicationId: application.applicationId,
        pharmacyName: application.data.name,
        ownerName: application.data.ownerName,
        licenseNo: application.data.licenseNo,
        status: application.status,
        city: application.data.city,
        area: application.data.area,
        phone: application.data.phone,
        submittedAt: application.submittedAt,
      }));
    } else if (dataset === 'reservations') {
      if (!isMockApiEnabled()) {
        try {
          const res = await api.get('/admin/reservations');
          const list = Array.isArray(res.data?.data) ? res.data.data : [];
          rows = list.map((r: Record<string, unknown>) => ({
            reservationId: r.reservationId || '',
            pharmacyName: r.pharmacyName || '',
            medicineName: r.medicineName || '',
            quantity: r.quantity ?? 1,
            status: r.status || '',
            createdAt: r.createdAt || '',
            expiresAt: r.expiresAt || '',
          }));
        } catch {
          rows = [];
        }
      } else {
        const reservations = reservationService.getStoredReservations();
        rows = reservations.map((r) => ({
          reservationId: r.id,
          pharmacyName: r.pharmacyName,
          medicineName: r.medicineName,
          quantity: r.quantity,
          status: r.status,
          createdAt: r.createdAt,
          expiresAt: r.expiresAt,
        }));
      }
    } else {
      const logs = await this.getAuditLogs();
      rows = logs.map((l) => ({
        id: l.id,
        timestamp: l.timestamp,
        actor: l.actor,
        action: l.action,
        target: l.target,
        reason: l.reason || '',
        outcome: l.outcome || '',
      }));
    }

    const csv = buildCsvContent(rows);
    const dateSlug = new Date().toISOString().slice(0, 10);
    const filename = `medifind-${dataset}-${dateSlug}.csv`;

    appendAuditLogEntry({
      action: 'EXPORT_DATA',
      actionLabel: `Prepared ${dataset} CSV export`,
      target: filename,
      outcome: `${rows.length} record(s) exported`,
    });

    return { filename, csv, rowCount: rows.length };
  },

  async getPrivacyRequests(): Promise<PrivacyRequestItem[]> {
    if (!isMockApiEnabled()) {
      try {
        const res = await api.get('/admin/privacy-requests');
        const data = res.data?.data || res.data;
        if (Array.isArray(data)) return data;
      } catch {
        // Privacy requests endpoint not mounted yet; never show seeded demo requests in production
      }
      return [];
    }
    try {
      const raw = localStorage.getItem(PRIVACY_REQUESTS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return SEEDED_DEMO_PRIVACY_REQUESTS;
  },

  async reviewPrivacyRequest(
    requestId: string,
    status: PrivacyRequestStatus,
    reviewNotes: string
  ): Promise<PrivacyRequestItem> {
    if (!reviewNotes.trim()) {
      throw new Error('Review notes are required.');
    }

    if (!isMockApiEnabled()) {
      try {
        const res = await api.patch(`/admin/privacy-requests/${encodeURIComponent(requestId)}`, {
          status,
          reviewNotes: reviewNotes.trim(),
        });
        const data = res.data?.data || res.data;
        if (data) return data;
      } catch (err: unknown) {
        if (axios.isAxiosError(err) && err.response?.data?.error?.message) {
          throw new Error(String(err.response.data.error.message), { cause: err });
        }
        throw new Error('Failed to update privacy request.', { cause: err });
      }
    }

    const current = await this.getPrivacyRequests();
    const target = current.find((r) => r.id === requestId);
    if (!target) {
      throw new Error('Privacy request not found.');
    }

    const updated: PrivacyRequestItem = {
      ...target,
      status,
      reviewNotes: reviewNotes.trim(),
      reviewedBy: getCurrentActorName(),
      reviewedAt: new Date().toISOString(),
    };
    const next = current.map((r) => (r.id === requestId ? updated : r));
    localStorage.setItem(PRIVACY_REQUESTS_STORAGE_KEY, JSON.stringify(next));

    appendAuditLogEntry({
      action: 'REVIEW_PRIVACY_REQUEST',
      actionLabel: `Reviewed privacy request (${target.requestType})`,
      target: target.requesterEmail,
      reason: reviewNotes.trim(),
      outcome: `Status set to ${status}`,
    });

    return updated;
  },
};

export function validateThresholds(t: AdminThresholds): string | null {
  if (!Number.isFinite(t.staleStockHours) || t.staleStockHours < 1 || t.staleStockHours > 168) {
    return 'Stale stock period must be between 1 and 168 hours.';
  }
  if (!Number.isFinite(t.reportThreshold) || t.reportThreshold < 1 || t.reportThreshold > 50) {
    return 'Report threshold must be between 1 and 50 reports.';
  }
  if (!Number.isFinite(t.alertRadiusKm) || t.alertRadiusKm < 1 || t.alertRadiusKm > 50) {
    return 'Alert radius must be between 1 and 50 km.';
  }
  if (!Number.isFinite(t.reservationHoldHours) || t.reservationHoldHours < 1 || t.reservationHoldHours > 24) {
    return 'Reservation hold duration must be between 1 and 24 hours.';
  }
  return null;
}

export function buildCsvContent(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const escapeCell = (val: unknown): string => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [
    headers.join(','),
    ...rows.map((row) => headers.map((h) => escapeCell(row[h])).join(',')),
  ];
  return lines.join('\n');
}

