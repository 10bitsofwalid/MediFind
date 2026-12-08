// src/features/admin/AvailabilityReportsPage.tsx
import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { adminService } from '../../services/adminService';
import type { AdminAvailabilityReport, AvailabilityReportStatus } from '../../types/admin';
import { AdminLayout } from './components/AdminLayout';
import { useRealtime } from '../../app/useRealtime';
import {
  Search,
  AlertCircle,
  CheckCircle2,
  Clock3,
  Eye,
  Flag,
  RefreshCw,
  X,
} from 'lucide-react';

type ReportFilter = 'all' | AvailabilityReportStatus;

const ISSUE_LABELS: Record<AdminAvailabilityReport['issueType'], string> = {
  out_of_stock: 'Out of stock',
  incorrect_quantity: 'Incorrect quantity',
  wrong_price: 'Wrong price',
  closed_unannounced: 'Closed unannounced',
  other: 'Other discrepancy',
};

const OUTCOME_OPTIONS = [
  'Pharmacy confirmed & updated stock',
  'Stock flagged as stale / unverified',
  'Duplicate or invalid report dismissed',
  'Pharmacy warned for repeated discrepancies',
];

export const AvailabilityReportsPage: React.FC = () => {
  const [reports, setReports] = useState<AdminAvailabilityReport[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [statusFilter, setStatusFilter] = useState<ReportFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedReport, setSelectedReport] = useState<AdminAvailabilityReport | null>(null);
  const [resolutionStatus, setResolutionStatus] = useState<AvailabilityReportStatus>('resolved');
  const [resolutionOutcome, setResolutionOutcome] = useState<string>(OUTCOME_OPTIONS[0]);
  const [resolutionReason, setResolutionReason] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const { subscribe, subscribeReconnect, isFallbackActive } = useRealtime();

  const refreshReportsSilently = useCallback(async () => {
    try {
      const list = await adminService.getAvailabilityReports();
      setReports(list);
    } catch {
      // Preserve current reports list on background sync failure
    }
  }, []);

  const loadReports = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const list = await adminService.getAvailabilityReports();
      setReports(list);
    } catch {
      setErrorMsg('Failed to load availability reports.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    adminService
      .getAvailabilityReports()
      .then((list) => {
        if (mounted) {
          setReports(list);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (mounted) {
          setErrorMsg('Failed to load availability reports.');
          setIsLoading(false);
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const unsubEvents = subscribe(['stock_report.created', 'stock_report.updated'], () => {
      void refreshReportsSilently();
    });
    const unsubReconnect = subscribeReconnect(() => {
      void refreshReportsSilently();
    });
    return () => {
      unsubEvents();
      unsubReconnect();
    };
  }, [subscribe, subscribeReconnect, refreshReportsSilently]);

  useEffect(() => {
    if (!isFallbackActive) return;
    const pollId = window.setInterval(() => {
      void refreshReportsSilently();
    }, 15000);
    return () => window.clearInterval(pollId);
  }, [isFallbackActive, refreshReportsSilently]);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reports.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.pharmacyName.toLowerCase().includes(q) ||
        r.medicineName.toLowerCase().includes(q) ||
        (r.notes ? r.notes.toLowerCase().includes(q) : false)
      );
    });
  }, [reports, statusFilter, searchQuery]);

  const openDetail = (report: AdminAvailabilityReport) => {
    setSelectedReport(report);
    setResolutionStatus(report.status === 'resolved' ? 'resolved' : 'resolved');
    setResolutionOutcome(report.resolutionOutcome || OUTCOME_OPTIONS[0]);
    setResolutionReason(report.resolutionReason || '');
    setErrorMsg(null);
  };

  const handleResolveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReport) return;
    if (!resolutionReason.trim() || !resolutionOutcome.trim()) {
      setErrorMsg('Please provide both a resolution outcome and a reason.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await adminService.resolveAvailabilityReport(
        selectedReport.id,
        resolutionStatus,
        resolutionOutcome,
        resolutionReason
      );
      setReports((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setSelectedReport(null);
      setSuccessMsg(
        `Report for "${updated.pharmacyName} · ${updated.medicineName}" marked as ${
          updated.status === 'resolved' ? 'Resolved' : 'Reviewed'
        }.`
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update availability report.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderStatusPill = (status: AvailabilityReportStatus) => {
    if (status === 'resolved') {
      return (
        <span className="admin-pill admin-pill--available">
          <CheckCircle2 size={12} aria-hidden="true" />
          <span>Resolved</span>
        </span>
      );
    }
    if (status === 'acknowledged') {
      return (
        <span className="admin-pill admin-pill--neutral">
          <Eye size={12} aria-hidden="true" />
          <span>Reviewed</span>
        </span>
      );
    }
    return (
      <span className="admin-pill admin-pill--caution">
        <Clock3 size={12} aria-hidden="true" />
        <span>Pending</span>
      </span>
    );
  };

  const hasDemoReports = reports.some((r) => r.isDemo);

  return (
    <AdminLayout
      title="Availability reports"
      subtitle="Review customer-submitted incorrect-stock reports and record resolution outcomes."
      headerActions={
        <button
          type="button"
          onClick={loadReports}
          disabled={isLoading}
          className="admin-btn-outline"
          style={{ padding: '6px 12px', fontSize: '12px' }}
        >
          <RefreshCw size={13} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      }
    >
      {errorMsg && (
        <div role="alert" className="admin-alert admin-alert--error">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div role="status" aria-live="polite" className="admin-alert admin-alert--success">
          <CheckCircle2 size={16} aria-hidden="true" />
          <span>{successMsg}</span>
        </div>
      )}

      {hasDemoReports && (
        <div className="admin-alert admin-alert--info" style={{ fontSize: '12.5px' }}>
          <span>
            Showing demo availability reports alongside any customer-submitted reports because the backend `/api/admin/reports` endpoint is not yet mounted.
          </span>
        </div>
      )}

      {/* Search & Status Filters */}
      <div className="admin-card" style={{ padding: '16px 20px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }} role="tablist" aria-label="Filter reports by status">
            {(
              [
                { key: 'all', label: 'All' },
                { key: 'pending_review', label: 'Pending' },
                { key: 'acknowledged', label: 'Reviewed' },
                { key: 'resolved', label: 'Resolved' },
              ] as { key: ReportFilter; label: string }[]
            ).map((tab) => {
              const active = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(tab.key)}
                  style={{
                    padding: '6px 13px',
                    borderRadius: 'var(--radius-full)',
                    border: active ? '1px solid var(--color-action-primary)' : '1px solid var(--color-border-default)',
                    backgroundColor: active ? 'var(--color-action-primary)' : '#ffffff',
                    color: active ? '#ffffff' : 'var(--color-text-secondary)',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div style={{ position: 'relative', minWidth: '240px', flex: '1 1 260px', maxWidth: '360px' }}>
            <Search
              size={15}
              color="var(--color-text-secondary)"
              style={{ position: 'absolute', left: '12px', top: '11px', pointerEvents: 'none' }}
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by pharmacy or medicine..."
              aria-label="Search availability reports"
              className="admin-input"
              style={{ paddingLeft: '34px' }}
            />
          </div>
        </div>
      </div>

      {/* Reports Table */}
      <section className="admin-card" style={{ padding: '8px 22px' }} aria-label="Availability reports list">
        {isLoading ? (
          <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--color-text-secondary)' }}>
            <div className="spinner" style={{ margin: '0 auto 12px' }} aria-hidden="true" />
            <span>Loading availability reports...</span>
          </div>
        ) : filteredReports.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '40px 16px', color: 'var(--color-text-secondary)' }}>
            <Flag size={28} style={{ margin: '0 auto 10px' }} aria-hidden="true" />
            <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '4px' }}>
              No Availability Reports Found
            </div>
            <div style={{ fontSize: '13px' }}>
              {reports.length === 0
                ? 'Customer-submitted incorrect-stock reports will appear here.'
                : 'No reports match the current filter or search query.'}
            </div>
          </div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Pharmacy</th>
                  <th>Medicine &amp; Issue</th>
                  <th>Report Date</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredReports.map((report) => (
                  <tr key={report.id}>
                    <td style={{ fontWeight: 600 }}>{report.pharmacyName}</td>
                    <td>
                      <div style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>{report.medicineName}</div>
                      <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                        {ISSUE_LABELS[report.issueType] || report.issueType}
                      </div>
                    </td>
                    <td style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
                      {new Date(report.createdAt).toLocaleString()}
                    </td>
                    <td>{renderStatusPill(report.status)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        onClick={() => openDetail(report)}
                        className="admin-btn-outline"
                        style={{ padding: '6px 14px', fontSize: '12.5px' }}
                      >
                        <Eye size={13} aria-hidden="true" />
                        <span>{report.status === 'resolved' ? 'View' : 'Review'}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Report Detail & Resolution Modal */}
      {selectedReport && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-detail-modal-title"
          className="admin-modal-backdrop"
        >
          <div className="admin-modal-card" style={{ maxWidth: '560px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '14px' }}>
              <div>
                <h2 id="report-detail-modal-title" style={{ margin: '0 0 6px', fontSize: '18px', fontWeight: 700 }}>
                  Availability report details
                </h2>
                {renderStatusPill(selectedReport.status)}
              </div>
              <button
                type="button"
                onClick={() => setSelectedReport(null)}
                aria-label="Close report details"
                style={{ border: 'none', background: 'transparent', color: 'var(--color-text-secondary)', cursor: 'pointer', padding: '4px' }}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <div style={{ padding: '12px 14px', borderRadius: 'var(--radius-md)', backgroundColor: '#F7FAFC', border: '1px solid #E2EBF1', marginBottom: '16px', fontSize: '13px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div><strong>Pharmacy:</strong> {selectedReport.pharmacyName}</div>
              <div><strong>Medicine:</strong> {selectedReport.medicineName}</div>
              <div><strong>Issue Type:</strong> {ISSUE_LABELS[selectedReport.issueType] || selectedReport.issueType}</div>
              <div><strong>Reported At:</strong> {new Date(selectedReport.createdAt).toLocaleString()}</div>
              {selectedReport.notes && <div><strong>Customer Notes:</strong> {selectedReport.notes}</div>}
              {selectedReport.resolvedAt && (
                <div>
                  <strong>Resolved:</strong> {new Date(selectedReport.resolvedAt).toLocaleString()} by {selectedReport.resolvedBy || 'Admin'}
                </div>
              )}
            </div>

            <form onSubmit={handleResolveSubmit} noValidate>
              <div style={{ marginBottom: '12px' }}>
                <label htmlFor="report-resolution-status" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '5px' }}>
                  Update Status
                </label>
                <select
                  id="report-resolution-status"
                  value={resolutionStatus}
                  onChange={(e) => setResolutionStatus(e.target.value as AvailabilityReportStatus)}
                  disabled={isSubmitting}
                  className="admin-input"
                >
                  <option value="acknowledged">Reviewed (Under Investigation)</option>
                  <option value="resolved">Resolved</option>
                </select>
              </div>

              <div style={{ marginBottom: '12px' }}>
                <label htmlFor="report-resolution-outcome" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '5px' }}>
                  Resolution Outcome *
                </label>
                <select
                  id="report-resolution-outcome"
                  value={resolutionOutcome}
                  onChange={(e) => setResolutionOutcome(e.target.value)}
                  disabled={isSubmitting}
                  className="admin-input"
                >
                  {OUTCOME_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label htmlFor="report-resolution-reason" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '5px' }}>
                  Resolution Reason / Notes *
                </label>
                <textarea
                  id="report-resolution-reason"
                  rows={3}
                  value={resolutionReason}
                  onChange={(e) => setResolutionReason(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="Record verification steps taken and reason for this outcome..."
                  className="admin-input"
                  style={{ resize: 'vertical' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', paddingTop: '10px', borderTop: '1px solid #E9EFF4' }}>
                <button type="button" onClick={() => setSelectedReport(null)} disabled={isSubmitting} className="admin-btn-outline">
                  Cancel
                </button>
                <button type="submit" disabled={isSubmitting || !resolutionReason.trim()} className="admin-btn-primary">
                  {isSubmitting ? 'Saving...' : resolutionStatus === 'resolved' ? 'Resolve report' : 'Mark as reviewed'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminLayout>
  );
};
