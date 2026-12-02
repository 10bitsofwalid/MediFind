// src/types/admin.ts

export interface AdminOverviewStats {
  usersTotal: number;
  usersWeeklyDelta: number | null;
  verifiedPharmacies: number;
  pendingPharmacies: number;
  searchesToday: number | null;
  peakSearchTime: string | null;
  activeReservations: number | null;
  expiringReservationsSoon: number | null;
  isDemoMetrics?: boolean;
}

export interface TrustQualitySignal {
  id: string;
  pharmacyId: string;
  pharmacyName: string;
  issueDescription: string;
  severity: 'flagged' | 'review';
  linkTo: string;
  isDemo?: boolean;
}

export type AvailabilityReportStatus = 'pending_review' | 'acknowledged' | 'resolved';

export interface AdminAvailabilityReport {
  id: string;
  pharmacyId: string;
  pharmacyName: string;
  medicineId: string;
  medicineName: string;
  issueType: 'out_of_stock' | 'incorrect_quantity' | 'wrong_price' | 'closed_unannounced' | 'other';
  reportedStatus?: 'out' | 'low' | 'available';
  notes?: string;
  reporterEmail?: string;
  createdAt: string;
  status: AvailabilityReportStatus;
  resolutionOutcome?: string;
  resolutionReason?: string;
  resolvedBy?: string;
  resolvedAt?: string;
  isDemo?: boolean;
}

export type AuditActionType =
  | 'VERIFY_PHARMACY'
  | 'REJECT_PHARMACY'
  | 'SUSPEND_PHARMACY'
  | 'REACTIVATE_PHARMACY'
  | 'CREATE_MEDICINE'
  | 'UPDATE_MEDICINE'
  | 'ACTIVATE_MEDICINE'
  | 'DEACTIVATE_MEDICINE'
  | 'RESOLVE_REPORT'
  | 'ACKNOWLEDGE_REPORT'
  | 'UPDATE_THRESHOLDS'
  | 'EXPORT_DATA'
  | 'REVIEW_PRIVACY_REQUEST';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  actorRole: string;
  action: AuditActionType;
  actionLabel: string;
  target: string;
  reason?: string;
  outcome?: string;
  isDemo?: boolean;
}

export interface AdminThresholds {
  staleStockHours: number;
  reportThreshold: number;
  alertRadiusKm: number;
  reservationHoldHours: number;
  updatedAt?: string;
  updatedBy?: string;
}

export type ExportDatasetType = 'pharmacies' | 'reservations' | 'audit_logs';

export type PrivacyRequestType = 'data_export' | 'account_deletion' | 'data_correction';
export type PrivacyRequestStatus = 'pending' | 'under_review' | 'approved_for_retention' | 'completed' | 'rejected';

export interface PrivacyRequestItem {
  id: string;
  requesterName: string;
  requesterEmail: string;
  requestType: PrivacyRequestType;
  submittedAt: string;
  status: PrivacyRequestStatus;
  notes?: string;
  reviewNotes?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  isDemo?: boolean;
}
