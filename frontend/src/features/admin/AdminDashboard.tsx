// src/features/admin/AdminDashboard.tsx
import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { adminService, type AdminPharmacyApplicationItem } from '../../services/adminService';
import type { AdminOverviewStats, AuditLogEntry, TrustQualitySignal } from '../../types/admin';
import { AdminLayout } from './components/AdminLayout';
import { useRealtime } from '../../app/useRealtime';
import { AlertCircle, RefreshCw } from 'lucide-react';

function formatRelativeOrTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Recently';
  const now = new Date();
  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays === 0) {
    return `Today, ${date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  }
  if (diffDays === 1) return 'Yesterday';
  return date.toLocaleDateString();
}

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export const AdminDashboard: React.FC = () => {
  const [stats, setStats] = useState<AdminOverviewStats | null>(null);
  const [queueItems, setQueueItems] = useState<AdminPharmacyApplicationItem[]>([]);
  const [trustSignals, setTrustSignals] = useState<TrustQualitySignal[]>([]);
  const [recentActivity, setRecentActivity] = useState<AuditLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const { subscribe, subscribeReconnect, isFallbackActive } = useRealtime();

  const refreshOverviewSilently = useCallback(async () => {
    try {
      const [nextStats, apps, signals, logs] = await Promise.all([
        adminService.getOverviewStats(),
        adminService.getPharmacyApplications(),
        adminService.getTrustQualitySignals(),
        adminService.getAuditLogs(),
      ]);
      setStats(nextStats);
      setQueueItems(apps.filter((a) => a.application.status === 'pending'));
      setTrustSignals(signals);
      setRecentActivity(logs.slice(0, 4));
    } catch {
      // Keep current dashboard data visible if background refresh fails
    }
  }, []);

  const loadOverview = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const [nextStats, apps, signals, logs] = await Promise.all([
        adminService.getOverviewStats(),
        adminService.getPharmacyApplications(),
        adminService.getTrustQualitySignals(),
        adminService.getAuditLogs(),
      ]);
      setStats(nextStats);
      setQueueItems(apps.filter((a) => a.application.status === 'pending'));
      setTrustSignals(signals);
      setRecentActivity(logs.slice(0, 4));
    } catch {
      setErrorMsg('Unable to load administration overview data.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    Promise.all([
      adminService.getOverviewStats(),
      adminService.getPharmacyApplications(),
      adminService.getTrustQualitySignals(),
      adminService.getAuditLogs(),
    ])
      .then(([nextStats, apps, signals, logs]) => {
        if (!mounted) return;
        setStats(nextStats);
        setQueueItems(apps.filter((a) => a.application.status === 'pending'));
        setTrustSignals(signals);
        setRecentActivity(logs.slice(0, 4));
        setIsLoading(false);
      })
      .catch(() => {
        if (mounted) {
          setErrorMsg('Unable to load administration overview data.');
          setIsLoading(false);
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const unsubEvents = subscribe(
      [
        'pharmacy_application.submitted',
        'pharmacy_application.updated',
        'pharmacy_application.withdrawn',
        'pharmacy_application.status_changed',
        'reservation.created',
        'reservation.updated',
        'stock_report.created',
        'stock_report.updated',
        'inventory.updated',
        'pharmacy.status_changed',
        'pharmacy.updated',
        'medicine.updated',
        'settings.updated',
        'audit.created',
        'privacy_request.created',
        'privacy_request.updated',
        'search_history.updated',
      ],
      () => {
        void refreshOverviewSilently();
      }
    );
    const unsubReconnect = subscribeReconnect(() => {
      void refreshOverviewSilently();
    });
    return () => {
      unsubEvents();
      unsubReconnect();
    };
  }, [subscribe, subscribeReconnect, refreshOverviewSilently]);

  useEffect(() => {
    if (!isFallbackActive) return;
    const pollId = window.setInterval(() => {
      void refreshOverviewSilently();
    }, 15000);
    return () => window.clearInterval(pollId);
  }, [isFallbackActive, refreshOverviewSilently]);

  const pendingCount = stats?.pendingPharmacies ?? queueItems.length;

  return (
    <AdminLayout
      title="Administration overview"
      subtitle="System health, verification work, and trust signals."
      headerActions={
        <button
          type="button"
          onClick={loadOverview}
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

      {/* Four Statistics Cards (Page 9 Reference) */}
      <section aria-label="Platform statistics" className="admin-stats-grid">
        <div className="admin-stat-card">
          <div className="admin-stat-label">Users</div>
          <div className="admin-stat-value" style={{ color: '#1F6E9C' }}>
            {isLoading ? '—' : (stats?.usersTotal ?? 0).toLocaleString()}
          </div>
          <div className="admin-stat-sub">
            {stats?.usersWeeklyDelta != null ? `+${stats.usersWeeklyDelta} this week` : 'Registered accounts'}
          </div>
        </div>

        <div className="admin-stat-card">
          <div className="admin-stat-label">Verified Pharmacies</div>
          <div className="admin-stat-value" style={{ color: 'var(--color-status-available)' }}>
            {isLoading ? '—' : (stats?.verifiedPharmacies ?? 0).toLocaleString()}
          </div>
          <div className="admin-stat-sub">{pendingCount} pending</div>
        </div>

        <div className="admin-stat-card">
          <div className="admin-stat-label">Searches Today</div>
          <div className="admin-stat-value" style={{ color: '#2B3A67' }}>
            {isLoading ? '—' : stats?.searchesToday != null ? stats.searchesToday.toLocaleString() : '—'}
          </div>
          <div className="admin-stat-sub">
            {stats?.peakSearchTime ? `Peak ${stats.peakSearchTime}` : 'Search telemetry'}
          </div>
        </div>

        <div className="admin-stat-card">
          <div className="admin-stat-label">Active Reservations</div>
          <div className="admin-stat-value" style={{ color: '#A16207' }}>
            {isLoading ? '—' : stats?.activeReservations != null ? stats.activeReservations.toLocaleString() : '—'}
          </div>
          <div className="admin-stat-sub">
            {stats?.expiringReservationsSoon != null
              ? `${stats.expiringReservationsSoon} expire soon`
              : 'Pickup holds'}
          </div>
        </div>
      </section>

      {stats?.isDemoMetrics && (
        <div className="admin-alert admin-alert--info" style={{ padding: '8px 14px', fontSize: '12px' }}>
          <span>
            Note: Search telemetry and aggregate user counts display demo values when backend analytics endpoints are not yet connected. Pharmacy verification counts reflect live/local records.
          </span>
        </div>
      )}

      {/* Main Split: Pharmacy Verification Queue & Trust & Data Quality */}
      <div className="admin-overview-split">
        {/* A. Pharmacy Verification Queue */}
        <section className="admin-card" aria-labelledby="overview-queue-heading">
          <div className="admin-section-header">
            <h2 id="overview-queue-heading" className="admin-section-title">
              Pharmacy verification queue
            </h2>
            <span className="admin-pill admin-pill--caution">{pendingCount} PENDING</span>
          </div>

          {isLoading ? (
            <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--color-text-secondary)', fontSize: '13px' }}>
              Loading verification queue...
            </div>
          ) : queueItems.length === 0 ? (
            <div style={{ padding: '24px 0', color: 'var(--color-text-secondary)', fontSize: '13.5px' }}>
              No pending pharmacy applications right now.{' '}
              <Link to="/admin/verification" style={{ color: 'var(--color-action-primary)', fontWeight: 600 }}>
                View all applications
              </Link>
            </div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Pharmacy</th>
                    <th>Submitted</th>
                    <th>License</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {queueItems.slice(0, 5).map(({ application }) => {
                    const hasLicense = Boolean(application.data.licenseNo && application.data.licenseNo.trim());
                    return (
                      <tr key={application.applicationId}>
                        <td style={{ fontWeight: 600 }}>{application.data.name}</td>
                        <td style={{ color: 'var(--color-text-secondary)', fontSize: '12.5px' }}>
                          {formatRelativeOrTime(application.submittedAt)}
                        </td>
                        <td>
                          <span className={`admin-pill ${hasLicense ? 'admin-pill--available' : 'admin-pill--caution'}`}>
                            {hasLicense ? 'Uploaded' : 'Needs review'}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                            <Link
                              to={`/admin/verification?id=${encodeURIComponent(application.applicationId)}`}
                              className="admin-btn-outline"
                              style={{ padding: '6px 14px', fontSize: '12.5px' }}
                            >
                              Review
                            </Link>
                            <Link
                              to={`/admin/verification?id=${encodeURIComponent(application.applicationId)}&open=1`}
                              className="admin-btn-primary"
                              style={{ padding: '6px 16px', fontSize: '12.5px' }}
                            >
                              Open
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <p style={{ margin: '16px 0 0', fontSize: '12px', color: 'var(--color-text-secondary)' }}>
            Review licence + ownership; approve, reject, or request corrections. Pending pharmacies stay hidden.
          </p>
        </section>

        {/* B. Trust & Data Quality */}
        <section className="admin-card" aria-labelledby="overview-trust-heading">
          <div className="admin-section-header">
            <h2 id="overview-trust-heading" className="admin-section-title">
              Trust &amp; data quality
            </h2>
          </div>

          {isLoading ? (
            <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--color-text-secondary)', fontSize: '13px' }}>
              Checking trust signals...
            </div>
          ) : trustSignals.length === 0 ? (
            <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', margin: 0 }}>
              No flagged pharmacies or stale inventory alerts.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {trustSignals.slice(0, 5).map((sig, idx) => (
                <div
                  key={sig.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '12px 0',
                    borderBottom: idx < Math.min(trustSignals.length, 5) - 1 ? '1px solid #E9EFF4' : 'none',
                  }}
                >
                  <div>
                    <Link
                      to={sig.linkTo}
                      style={{
                        fontWeight: 600,
                        fontSize: '13.5px',
                        color: 'var(--color-text-primary)',
                        textDecoration: 'none',
                      }}
                    >
                      {sig.pharmacyName}
                    </Link>
                    <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                      {sig.issueDescription}
                    </div>
                  </div>
                  <Link
                    to={sig.linkTo}
                    className={`admin-pill ${sig.severity === 'flagged' ? 'admin-pill--problem' : 'admin-pill--caution'}`}
                    style={{ textDecoration: 'none' }}
                  >
                    {sig.severity === 'flagged' ? 'Flagged' : 'Review'}
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Bottom Split: Quick Admin Actions & Recent Administrative Activity */}
      <div className="admin-bottom-split">
        {/* C. Quick Admin Actions */}
        <section className="admin-card admin-card--tinted" aria-labelledby="quick-actions-heading">
          <h2 id="quick-actions-heading" className="admin-section-title" style={{ marginBottom: '14px' }}>
            Quick admin actions
          </h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '18px' }}>
            <Link to="/admin/catalogue" className="admin-btn-outline">
              Manage catalogue
            </Link>
            <Link to="/admin/audit-log" className="admin-btn-outline">
              Audit log
            </Link>
            <Link to="/admin/exports" className="admin-btn-outline">
              Export data
            </Link>
            <Link to="/admin/thresholds" className="admin-btn-outline">
              Thresholds
            </Link>
          </div>
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--color-text-secondary)' }}>
            Every decision is logged with actor, target, reason, and timestamp.
          </p>
        </section>

        {/* D. Recent Administrative Activity */}
        <section className="admin-card" aria-labelledby="recent-activity-heading">
          <div className="admin-section-header" style={{ marginBottom: '10px' }}>
            <h2 id="recent-activity-heading" className="admin-section-title">
              Recent administrative activity
            </h2>
            <Link to="/admin/audit-log" style={{ fontSize: '12.5px', color: 'var(--color-action-primary)', fontWeight: 600, textDecoration: 'none' }}>
              View all
            </Link>
          </div>

          {recentActivity.length === 0 ? (
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-secondary)' }}>
              No administrative actions recorded yet.
            </p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {recentActivity.map((entry) => (
                <li
                  key={entry.id}
                  style={{
                    fontSize: '13px',
                    color: 'var(--color-text-secondary)',
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '4px',
                  }}
                >
                  <span style={{ color: 'var(--color-text-primary)', fontWeight: 500 }}>{entry.actionLabel}</span>
                  <span>·</span>
                  <span>{entry.actor}</span>
                  <span>·</span>
                  <span>{formatShortTime(entry.timestamp)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AdminLayout>
  );
};
