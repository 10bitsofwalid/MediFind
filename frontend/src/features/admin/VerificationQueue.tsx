// src/features/admin/VerificationQueue.tsx
import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { adminService, type AdminPharmacyApplicationItem } from '../../services/adminService';
import type { VerificationStatus } from '../../types/pharmacy';
import { AdminLayout } from './components/AdminLayout';
import { ConfirmDialog } from './components/ConfirmDialog';
import { useRealtime } from '../../app/useRealtime';
import {
  Search,
  CheckCircle2,
  XCircle,
  AlertOctagon,
  Clock3,
  RefreshCw,
  Building2,
  FileText,
  MapPin,
  AlertCircle,
  User,
  Phone,
  Eye,
  X,
} from 'lucide-react';

type StatusFilter = 'all' | VerificationStatus;

interface PendingDecision {
  item: AdminPharmacyApplicationItem;
  decision: VerificationStatus;
  mode: 'approve' | 'reactivate' | 'reject' | 'suspend';
}

export const VerificationQueue: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState<AdminPharmacyApplicationItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [selectedItem, setSelectedItem] = useState<AdminPharmacyApplicationItem | null>(null);
  const [pendingDecision, setPendingDecision] = useState<PendingDecision | null>(null);
  const { subscribe, subscribeReconnect, isFallbackActive } = useRealtime();

  const refreshApplicationsSilently = useCallback(async () => {
    try {
      const list = await adminService.getPharmacyApplications();
      setItems(list);
      setSelectedItem((prev) => {
        if (!prev) return null;
        return (
          list.find((entry) => entry.application.applicationId === prev.application.applicationId) ||
          prev
        );
      });
    } catch {
      // Keep current list visible if background sync fails
    }
  }, []);

  const loadApplications = async () => {
    setIsLoading(true);
    setActionError(null);
    try {
      const list = await adminService.getPharmacyApplications();
      setItems(list);
    } catch {
      setActionError('Failed to load pharmacy verification queue.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let isMounted = true;
    adminService
      .getPharmacyApplications()
      .then((list) => {
        if (!isMounted) return;
        setItems(list);
        setIsLoading(false);

        const targetId = searchParams.get('id');
        if (targetId) {
          const match = list.find((entry) => entry.application.applicationId === targetId);
          if (match) {
            setSelectedItem(match);
          }
        }
      })
      .catch(() => {
        if (isMounted) {
          setActionError('Failed to load pharmacy verification queue.');
          setIsLoading(false);
        }
      });
    return () => {
      isMounted = false;
    };
  }, [searchParams]);

  useEffect(() => {
    const unsubEvents = subscribe(
      [
        'pharmacy_application.submitted',
        'pharmacy_application.updated',
        'pharmacy_application.withdrawn',
        'pharmacy_application.status_changed',
        'pharmacy.status_changed',
        'pharmacy.updated',
      ],
      () => {
        void refreshApplicationsSilently();
      }
    );
    const unsubReconnect = subscribeReconnect(() => {
      void refreshApplicationsSilently();
    });
    return () => {
      unsubEvents();
      unsubReconnect();
    };
  }, [subscribe, subscribeReconnect, refreshApplicationsSilently]);

  useEffect(() => {
    if (!isFallbackActive) return;
    const pollId = window.setInterval(() => {
      void refreshApplicationsSilently();
    }, 15000);
    return () => window.clearInterval(pollId);
  }, [isFallbackActive, refreshApplicationsSilently]);

  const pendingCount = useMemo(
    () => items.filter((entry) => entry.application.status === 'pending').length,
    [items]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter(({ application }) => {
      if (statusFilter !== 'all' && application.status !== statusFilter) return false;
      if (!q) return true;
      return (
        application.data.name.toLowerCase().includes(q) ||
        application.data.licenseNo.toLowerCase().includes(q) ||
        application.data.ownerName.toLowerCase().includes(q) ||
        application.data.city.toLowerCase().includes(q) ||
        application.data.area.toLowerCase().includes(q)
      );
    });
  }, [items, statusFilter, searchQuery]);

  const executeDecision = async (reason?: string) => {
    if (!pendingDecision) return;
    const { item, decision } = pendingDecision;
    setProcessingId(item.application.applicationId);
    setActionError(null);
    setActionFeedback(null);

    try {
      const updated = await adminService.reviewPharmacyApplication(
        item.application.applicationId,
        decision,
        reason,
        item.storageKey
      );
      setItems((prev) =>
        prev.map((entry) =>
          entry.application.applicationId === updated.applicationId
            ? { ...entry, application: updated }
            : entry
        )
      );
      if (selectedItem?.application.applicationId === updated.applicationId) {
        setSelectedItem({ ...selectedItem, application: updated });
      }
      setActionFeedback(`Updated "${updated.data.name}" status to ${updated.status.toUpperCase()}.`);
      setPendingDecision(null);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to record verification decision.');
    } finally {
      setProcessingId(null);
    }
  };

  const closeDetailModal = () => {
    setSelectedItem(null);
    if (searchParams.has('id')) {
      const next = new URLSearchParams(searchParams);
      next.delete('id');
      next.delete('open');
      setSearchParams(next, { replace: true });
    }
  };

  const renderStatusPill = (status: VerificationStatus) => {
    const pillClass =
      status === 'verified'
        ? 'admin-pill admin-pill--available'
        : status === 'pending'
        ? 'admin-pill admin-pill--caution'
        : 'admin-pill admin-pill--problem';

    return (
      <span className={pillClass} style={{ textTransform: 'uppercase', fontSize: '11px' }}>
        {status === 'verified' && <CheckCircle2 size={12} aria-hidden="true" />}
        {status === 'pending' && <Clock3 size={12} aria-hidden="true" />}
        {status === 'rejected' && <XCircle size={12} aria-hidden="true" />}
        {status === 'suspended' && <AlertOctagon size={12} aria-hidden="true" />}
        <span>{status === 'pending' ? 'Pending verification' : status}</span>
      </span>
    );
  };

  return (
    <AdminLayout
      title="Pharmacy verification"
      subtitle="Review licence evidence and ownership; approve, reject with reason, suspend, or reactivate."
      headerActions={
        <button
          type="button"
          onClick={loadApplications}
          disabled={isLoading}
          className="admin-btn-outline"
          style={{ padding: '6px 12px', fontSize: '12px' }}
        >
          <RefreshCw size={13} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      }
    >
      {/* Filter & Search Toolbar */}
      <div className="admin-card" style={{ padding: '16px 20px' }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '12px',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }} role="tablist" aria-label="Filter by verification status">
            {(['all', 'pending', 'verified', 'rejected', 'suspended'] as StatusFilter[]).map((st) => {
              const active = statusFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(st)}
                  style={{
                    padding: '6px 13px',
                    borderRadius: 'var(--radius-full)',
                    border: active ? '1px solid var(--color-action-primary)' : '1px solid var(--color-border-default)',
                    backgroundColor: active ? 'var(--color-action-primary)' : '#ffffff',
                    color: active ? '#ffffff' : 'var(--color-text-secondary)',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    textTransform: 'capitalize',
                    cursor: 'pointer',
                  }}
                >
                  {st === 'pending' ? `Pending (${pendingCount})` : st}
                </button>
              );
            })}
          </div>

          <div style={{ position: 'relative', minWidth: 'min(240px, 100%)', flex: '1 1 240px', maxWidth: '360px' }}>
            <Search
              size={15}
              color="var(--color-text-secondary)"
              style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by pharmacy name, licence, owner, or city..."
              aria-label="Search pharmacy applications"
              className="admin-input"
              style={{ paddingLeft: '34px' }}
            />
          </div>
        </div>
      </div>

      {/* Feedback & Errors */}
      {actionError && (
        <div role="alert" className="admin-alert admin-alert--error">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {actionFeedback && (
        <div role="status" aria-live="polite" className="admin-alert admin-alert--success">
          <CheckCircle2 size={16} aria-hidden="true" />
          <span>{actionFeedback}</span>
        </div>
      )}

      {/* Applications List */}
      {isLoading ? (
        <div className="admin-card" style={{ textAlign: 'center', padding: '48px 20px', color: 'var(--color-text-secondary)' }}>
          <div className="spinner" style={{ margin: '0 auto 12px' }} aria-hidden="true" />
          <span>Loading verification queue...</span>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="admin-card" style={{ textAlign: 'center', padding: '40px 24px', borderStyle: 'dashed', color: 'var(--color-text-secondary)' }}>
          <Building2 size={30} style={{ margin: '0 auto 10px' }} aria-hidden="true" />
          <h2 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--color-text-primary)', margin: '0 0 6px' }}>
            No Pharmacy Applications Found
          </h2>
          <p style={{ fontSize: '13px', margin: 0 }}>
            {items.length === 0
              ? 'Submitted pharmacy onboarding applications will appear here for regulatory review.'
              : 'No applications match the selected status filter or search query.'}
          </p>
        </div>
      ) : (
        <div className="admin-card" style={{ padding: '8px 22px' }}>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Pharmacy &amp; Ownership</th>
                  <th>Submitted</th>
                  <th>Licence Evidence</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item) => {
                  const { application } = item;
                  const d = application.data;
                  const isBusy = processingId === application.applicationId;
                  const status = application.status;

                  return (
                    <tr key={application.applicationId}>
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--color-text-primary)' }}>{d.name}</div>
                        <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                          Owner: {d.ownerName} · {d.area || d.city}
                        </div>
                      </td>
                      <td style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
                        {new Date(application.submittedAt).toLocaleDateString()}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, fontFamily: 'var(--font-mono)', fontSize: '12.5px' }}>
                          {d.licenseNo || 'Missing'}
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                          {d.issuingAuthority || '—'}
                        </div>
                      </td>
                      <td>{renderStatusPill(status)}</td>
                      <td>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={() => setSelectedItem(item)}
                            className="admin-btn-outline"
                            style={{ padding: '6px 12px', fontSize: '12.5px' }}
                          >
                            <Eye size={13} aria-hidden="true" />
                            <span>Open</span>
                          </button>

                          {status === 'pending' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setPendingDecision({ item, decision: 'verified', mode: 'approve' })}
                              className="admin-btn-primary"
                              style={{ padding: '6px 12px', fontSize: '12.5px' }}
                            >
                              <CheckCircle2 size={13} aria-hidden="true" />
                              <span>Approve</span>
                            </button>
                          )}

                          {status === 'suspended' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setPendingDecision({ item, decision: 'verified', mode: 'reactivate' })}
                              className="admin-btn-primary"
                              style={{ padding: '6px 12px', fontSize: '12.5px' }}
                            >
                              <CheckCircle2 size={13} aria-hidden="true" />
                              <span>Reactivate</span>
                            </button>
                          )}

                          {status !== 'rejected' && status !== 'verified' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setPendingDecision({ item, decision: 'rejected', mode: 'reject' })}
                              className="admin-btn-danger-outline"
                              style={{ padding: '6px 12px', fontSize: '12.5px' }}
                            >
                              <XCircle size={13} aria-hidden="true" />
                              <span>Reject</span>
                            </button>
                          )}

                          {status === 'verified' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setPendingDecision({ item, decision: 'suspended', mode: 'suspend' })}
                              className="admin-btn-danger-outline"
                              style={{ padding: '6px 12px', fontSize: '12.5px' }}
                            >
                              <AlertOctagon size={13} aria-hidden="true" />
                              <span>Suspend</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p style={{ margin: '12px 0 8px', fontSize: '12px', color: 'var(--color-text-secondary)' }}>
            Pending pharmacies remain hidden from public customer search until an administrator verifies their licence and ownership.
          </p>
        </div>
      )}

      {/* Pharmacy Application Detail Modal */}
      {selectedItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pharmacy-detail-modal-title"
          className="admin-modal-backdrop"
        >
          <div className="admin-modal-card" style={{ maxWidth: '620px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '16px' }}>
              <div>
                <h2 id="pharmacy-detail-modal-title" style={{ margin: '0 0 6px', fontSize: '19px', fontWeight: 700 }}>
                  {selectedItem.application.data.name}
                </h2>
                {renderStatusPill(selectedItem.application.status)}
              </div>
              <button
                type="button"
                onClick={closeDetailModal}
                aria-label="Close pharmacy details"
                style={{ border: 'none', background: 'transparent', color: 'var(--color-text-secondary)', cursor: 'pointer', padding: '4px' }}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(230px, 100%), 1fr))', gap: '14px', marginBottom: '18px' }}>
              <div style={{ padding: '12px 14px', borderRadius: 'var(--radius-md)', backgroundColor: '#F7FAFC', border: '1px solid #E2EBF1' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', marginBottom: '6px' }}>
                  <User size={13} aria-hidden="true" />
                  <span>Ownership</span>
                </div>
                <div style={{ fontSize: '13.5px', fontWeight: 600 }}>{selectedItem.application.data.ownerName}</div>
                <div style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                  Submitted {new Date(selectedItem.application.submittedAt).toLocaleString()}
                </div>
              </div>

              <div style={{ padding: '12px 14px', borderRadius: 'var(--radius-md)', backgroundColor: '#F7FAFC', border: '1px solid #E2EBF1' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', marginBottom: '6px' }}>
                  <Phone size={13} aria-hidden="true" />
                  <span>Contact</span>
                </div>
                <div style={{ fontSize: '13.5px', fontWeight: 600 }}>{selectedItem.application.data.phone}</div>
                <div style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                  {selectedItem.application.data.email}
                </div>
              </div>

              <div style={{ padding: '12px 14px', borderRadius: 'var(--radius-md)', backgroundColor: '#F7FAFC', border: '1px solid #E2EBF1' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', marginBottom: '6px' }}>
                  <FileText size={13} aria-hidden="true" />
                  <span>Licence Evidence</span>
                </div>
                <div style={{ fontSize: '13.5px', fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
                  {selectedItem.application.data.licenseNo}
                </div>
                <div style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                  {selectedItem.application.data.issuingAuthority}
                  {selectedItem.application.data.licenseType ? ` · ${selectedItem.application.data.licenseType}` : ''}
                </div>
                {selectedItem.application.data.licenseExpiryDate && (
                  <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                    Expires: {selectedItem.application.data.licenseExpiryDate}
                  </div>
                )}
              </div>

              <div style={{ padding: '12px 14px', borderRadius: 'var(--radius-md)', backgroundColor: '#F7FAFC', border: '1px solid #E2EBF1' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', marginBottom: '6px' }}>
                  <MapPin size={13} aria-hidden="true" />
                  <span>Address &amp; Hours</span>
                </div>
                <div style={{ fontSize: '13px', fontWeight: 500 }}>{selectedItem.application.data.formattedAddress}</div>
                <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '3px' }}>
                  {selectedItem.application.data.latitude.toFixed(5)}, {selectedItem.application.data.longitude.toFixed(5)}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '3px' }}>
                  Hours: {selectedItem.application.data.openingHours || 'Not provided'}
                </div>
              </div>
            </div>

            {(selectedItem.application.decisionReason || selectedItem.application.verificationReason) && (
              <div className="admin-alert admin-alert--error" style={{ marginBottom: '16px' }}>
                <span>
                  <strong>Recorded Decision Reason:</strong>{' '}
                  {selectedItem.application.decisionReason || selectedItem.application.verificationReason}
                </span>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', flexWrap: 'wrap', paddingTop: '8px', borderTop: '1px solid #E9EFF4' }}>
              <button type="button" onClick={closeDetailModal} className="admin-btn-outline">
                Close
              </button>

              {selectedItem.application.status !== 'verified' && (
                <button
                  type="button"
                  onClick={() =>
                    setPendingDecision({
                      item: selectedItem,
                      decision: 'verified',
                      mode: selectedItem.application.status === 'suspended' ? 'reactivate' : 'approve',
                    })
                  }
                  className="admin-btn-primary"
                >
                  <CheckCircle2 size={14} aria-hidden="true" />
                  <span>
                    {selectedItem.application.status === 'suspended' ? 'Reactivate & Verify' : 'Approve & Verify'}
                  </span>
                </button>
              )}

              {selectedItem.application.status !== 'rejected' && selectedItem.application.status !== 'verified' && (
                <button
                  type="button"
                  onClick={() => setPendingDecision({ item: selectedItem, decision: 'rejected', mode: 'reject' })}
                  className="admin-btn-danger-outline"
                >
                  <XCircle size={14} aria-hidden="true" />
                  <span>Reject</span>
                </button>
              )}

              {selectedItem.application.status === 'verified' && (
                <button
                  type="button"
                  onClick={() => setPendingDecision({ item: selectedItem, decision: 'suspended', mode: 'suspend' })}
                  className="admin-btn-danger-outline"
                >
                  <AlertOctagon size={14} aria-hidden="true" />
                  <span>Suspend</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirmation & Mandatory Reason Dialog */}
      <ConfirmDialog
        isOpen={Boolean(pendingDecision)}
        title={
          pendingDecision?.mode === 'approve'
            ? 'Approve & Verify Pharmacy'
            : pendingDecision?.mode === 'reactivate'
            ? 'Reactivate Pharmacy Listing'
            : pendingDecision?.mode === 'reject'
            ? 'Reject Pharmacy Application'
            : 'Suspend Verified Pharmacy'
        }
        description={
          pendingDecision?.mode === 'approve'
            ? `Confirm that "${pendingDecision.item.application.data.name}" has a valid drug trade licence and ownership record. It will become publicly visible as Verified.`
            : pendingDecision?.mode === 'reactivate'
            ? `Confirm reactivation of "${pendingDecision.item.application.data.name}". It will return to Verified status.`
            : `Provide a mandatory compliance reason for "${pendingDecision?.item.application.data.name ?? ''}". This reason is logged and visible to the pharmacy owner.`
        }
        confirmLabel={
          pendingDecision?.mode === 'approve'
            ? 'Confirm Approval'
            : pendingDecision?.mode === 'reactivate'
            ? 'Confirm Reactivation'
            : pendingDecision?.mode === 'reject'
            ? 'Confirm Rejection'
            : 'Confirm Suspension'
        }
        tone={pendingDecision?.mode === 'reject' || pendingDecision?.mode === 'suspend' ? 'danger' : 'primary'}
        requireReason={pendingDecision?.mode === 'reject' || pendingDecision?.mode === 'suspend'}
        isSubmitting={Boolean(processingId)}
        onConfirm={executeDecision}
        onCancel={() => setPendingDecision(null)}
      />
    </AdminLayout>
  );
};
