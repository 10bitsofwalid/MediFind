// src/features/admin/AuditLogPage.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { adminService } from '../../services/adminService';
import type { AuditActionType, AuditLogEntry } from '../../types/admin';
import { AdminLayout } from './components/AdminLayout';
import { useRealtime } from '../../app/useRealtime';
import { RefreshCw, ShieldCheck, AlertCircle } from 'lucide-react';

const ACTION_OPTIONS: { value: 'ALL' | AuditActionType; label: string }[] = [
  { value: 'ALL', label: 'All actions' },
  { value: 'VERIFY_PHARMACY', label: 'Verify pharmacy' },
  { value: 'REJECT_PHARMACY', label: 'Reject pharmacy' },
  { value: 'SUSPEND_PHARMACY', label: 'Suspend pharmacy' },
  { value: 'REACTIVATE_PHARMACY', label: 'Reactivate pharmacy' },
  { value: 'CREATE_MEDICINE', label: 'Create medicine' },
  { value: 'UPDATE_MEDICINE', label: 'Update medicine' },
  { value: 'ACTIVATE_MEDICINE', label: 'Activate medicine' },
  { value: 'DEACTIVATE_MEDICINE', label: 'Deactivate medicine' },
  { value: 'RESOLVE_REPORT', label: 'Resolve report' },
  { value: 'ACKNOWLEDGE_REPORT', label: 'Review report' },
  { value: 'UPDATE_THRESHOLDS', label: 'Update thresholds' },
  { value: 'EXPORT_DATA', label: 'Export data' },
  { value: 'REVIEW_PRIVACY_REQUEST', label: 'Review privacy request' },
];

export const AuditLogPage: React.FC = () => {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [actorFilter, setActorFilter] = useState<string>('');
  const [actionFilter, setActionFilter] = useState<'ALL' | AuditActionType>('ALL');
  const [targetFilter, setTargetFilter] = useState<string>('');
  const [dateFilter, setDateFilter] = useState<string>('');
  const { subscribe, subscribeReconnect, isFallbackActive } = useRealtime();

  const refreshLogsSilently = useCallback(async () => {
    try {
      const data = await adminService.getAuditLogs();
      setLogs(data);
    } catch {
      // Preserve current audit logs if background refresh fails
    }
  }, []);

  const loadLogs = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await adminService.getAuditLogs();
      setLogs(data);
    } catch {
      setErrorMsg('Failed to load audit history.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    adminService
      .getAuditLogs()
      .then((data) => {
        if (mounted) {
          setLogs(data);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (mounted) {
          setErrorMsg('Failed to load audit history.');
          setIsLoading(false);
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const unsub = subscribe(
      [
        'audit.created',
        'pharmacy_application.submitted',
        'pharmacy_application.status_changed',
        'stock_report.created',
        'stock_report.updated',
        'medicine.updated',
        'settings.updated',
        'privacy_request.created',
        'privacy_request.updated',
      ],
      () => {
        void refreshLogsSilently();
      }
    );
    const unsubReconnect = subscribeReconnect(() => {
      void refreshLogsSilently();
    });
    return () => {
      unsub();
      unsubReconnect();
    };
  }, [subscribe, subscribeReconnect, refreshLogsSilently]);

  useEffect(() => {
    if (!isFallbackActive) return;
    const pollId = window.setInterval(() => {
      void refreshLogsSilently();
    }, 15000);
    return () => window.clearInterval(pollId);
  }, [isFallbackActive, refreshLogsSilently]);

  const filteredLogs = useMemo(() => {
    const actorQ = actorFilter.trim().toLowerCase();
    const targetQ = targetFilter.trim().toLowerCase();

    return logs.filter((entry) => {
      if (actionFilter !== 'ALL' && entry.action !== actionFilter) return false;
      if (actorQ && !entry.actor.toLowerCase().includes(actorQ)) return false;
      if (targetQ && !entry.target.toLowerCase().includes(targetQ)) return false;
      if (dateFilter) {
        const entryDate = new Date(entry.timestamp).toISOString().slice(0, 10);
        if (entryDate !== dateFilter) return false;
      }
      return true;
    });
  }, [logs, actorFilter, actionFilter, targetFilter, dateFilter]);

  const clearFilters = () => {
    setActorFilter('');
    setActionFilter('ALL');
    setTargetFilter('');
    setDateFilter('');
  };

  return (
    <AdminLayout
      title="Admin workspace"
      subtitle="Catalogue, audit evidence, privacy requests, and platform controls."
      headerActions={
        <button
          type="button"
          onClick={loadLogs}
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

      {/* Filter Bar (Actor, Action, Target, Date) */}
      <section className="admin-card" style={{ padding: '16px 20px' }} aria-label="Audit log filters">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', alignItems: 'end' }}>
          <div>
            <label htmlFor="audit-actor-filter" style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '5px' }}>
              Actor
            </label>
            <input
              id="audit-actor-filter"
              type="text"
              value={actorFilter}
              onChange={(e) => setActorFilter(e.target.value)}
              placeholder="Filter by administrator..."
              className="admin-input"
            />
          </div>

          <div>
            <label htmlFor="audit-action-filter" style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '5px' }}>
              Action
            </label>
            <select
              id="audit-action-filter"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value as 'ALL' | AuditActionType)}
              className="admin-input"
            >
              {ACTION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="audit-target-filter" style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '5px' }}>
              Target
            </label>
            <input
              id="audit-target-filter"
              type="text"
              value={targetFilter}
              onChange={(e) => setTargetFilter(e.target.value)}
              placeholder="Pharmacy, medicine, dataset..."
              className="admin-input"
            />
          </div>

          <div>
            <label htmlFor="audit-date-filter" style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '5px' }}>
              Date
            </label>
            <input
              id="audit-date-filter"
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="admin-input"
            />
          </div>
        </div>

        {(actorFilter || actionFilter !== 'ALL' || targetFilter || dateFilter) && (
          <div style={{ marginTop: '12px', display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" onClick={clearFilters} className="admin-btn-outline" style={{ padding: '5px 12px', fontSize: '12px' }}>
              Clear filters
            </button>
          </div>
        )}
      </section>

      {/* Append-Only Audit Log Table */}
      <section className="admin-card" aria-labelledby="audit-log-heading">
        <div className="admin-section-header">
          <div>
            <h2 id="audit-log-heading" className="admin-section-title">
              Append-only audit log
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
              Every administrative decision is permanently logged with actor, target, reason, and timestamp. Records cannot be edited or deleted.
            </p>
          </div>
          <span className="admin-pill admin-pill--available">
            <ShieldCheck size={12} aria-hidden="true" />
            <span>Immutable ({filteredLogs.length})</span>
          </span>
        </div>

        {isLoading ? (
          <div style={{ textAlign: 'center', padding: '36px 0', color: 'var(--color-text-secondary)' }}>
            <div className="spinner" style={{ margin: '0 auto 12px' }} aria-hidden="true" />
            <span>Loading audit history...</span>
          </div>
        ) : filteredLogs.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '36px 16px', color: 'var(--color-text-secondary)', fontSize: '13.5px' }}>
            No audit log entries match the selected filters.
          </div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Date &amp; Time</th>
                  <th>Administrator</th>
                  <th>Action</th>
                  <th>Affected Target</th>
                  <th>Reason / Outcome</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.map((entry) => (
                  <tr key={entry.id}>
                    <td style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)', whiteSpace: 'nowrap' }}>
                      {new Date(entry.timestamp).toLocaleString()}
                    </td>
                    <td style={{ fontWeight: 600 }}>{entry.actor}</td>
                    <td>
                      <div style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>{entry.actionLabel}</div>
                      <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)', fontFamily: 'var(--font-mono)' }}>
                        {entry.action}
                      </div>
                    </td>
                    <td style={{ fontWeight: 500 }}>{entry.target}</td>
                    <td style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
                      {entry.reason && <div><strong>Reason:</strong> {entry.reason}</div>}
                      {entry.outcome && <div>{entry.outcome}</div>}
                      {!entry.reason && !entry.outcome && '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AdminLayout>
  );
};
