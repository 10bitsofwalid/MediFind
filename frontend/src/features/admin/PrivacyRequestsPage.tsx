// src/features/admin/PrivacyRequestsPage.tsx
import React, { useCallback, useEffect, useState } from 'react';
import { adminService } from '../../services/adminService';
import type { PrivacyRequestItem, PrivacyRequestStatus } from '../../types/admin';
import { AdminLayout } from './components/AdminLayout';
import { useRealtime } from '../../app/useRealtime';
import { AlertCircle, CheckCircle2, Eye, RefreshCw, ShieldAlert, X } from 'lucide-react';

const TYPE_LABELS: Record<PrivacyRequestItem['requestType'], string> = {
  data_export: 'Data export',
  account_deletion: 'Account deletion',
  data_correction: 'Data correction',
};

export const PrivacyRequestsPage: React.FC = () => {
  const [requests, setRequests] = useState<PrivacyRequestItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [selected, setSelected] = useState<PrivacyRequestItem | null>(null);
  const [nextStatus, setNextStatus] = useState<PrivacyRequestStatus>('under_review');
  const [reviewNotes, setReviewNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const { subscribe, subscribeReconnect, isFallbackActive } = useRealtime();

  const refreshRequestsSilently = useCallback(async () => {
    try {
      const data = await adminService.getPrivacyRequests();
      setRequests(data);
    } catch {
      // Preserve current list on background refresh failure
    }
  }, []);

  const loadRequests = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await adminService.getPrivacyRequests();
      setRequests(data);
    } catch {
      setErrorMsg('Failed to load privacy requests.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    adminService
      .getPrivacyRequests()
      .then((data) => {
        if (mounted) {
          setRequests(data);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (mounted) {
          setErrorMsg('Failed to load privacy requests.');
          setIsLoading(false);
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const unsub = subscribe(['privacy_request.created', 'privacy_request.updated'], () => {
      void refreshRequestsSilently();
    });
    const unsubReconnect = subscribeReconnect(() => {
      void refreshRequestsSilently();
    });
    return () => {
      unsub();
      unsubReconnect();
    };
  }, [subscribe, subscribeReconnect, refreshRequestsSilently]);

  useEffect(() => {
    if (!isFallbackActive) return;
    const pollId = window.setInterval(() => {
      void refreshRequestsSilently();
    }, 15000);
    return () => window.clearInterval(pollId);
  }, [isFallbackActive, refreshRequestsSilently]);

  const openRequest = (req: PrivacyRequestItem) => {
    setSelected(req);
    setNextStatus(req.status === 'pending' ? 'under_review' : req.status);
    setReviewNotes(req.reviewNotes || '');
    setErrorMsg(null);
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    if (!reviewNotes.trim()) {
      setErrorMsg('Please enter review notes before saving.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await adminService.reviewPrivacyRequest(selected.id, nextStatus, reviewNotes);
      setRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setSelected(null);
      setSuccessMsg(`Updated privacy request for ${updated.requesterEmail} to "${updated.status}".`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update privacy request.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderStatusPill = (status: PrivacyRequestStatus) => {
    if (status === 'completed' || status === 'approved_for_retention') {
      return <span className="admin-pill admin-pill--available">{status.replace(/_/g, ' ')}</span>;
    }
    if (status === 'rejected') {
      return <span className="admin-pill admin-pill--problem">Rejected</span>;
    }
    if (status === 'under_review') {
      return <span className="admin-pill admin-pill--neutral">Under review</span>;
    }
    return <span className="admin-pill admin-pill--caution">Pending</span>;
  };

  return (
    <AdminLayout
      title="Admin workspace"
      subtitle="Catalogue, audit evidence, privacy requests, and platform controls."
      headerActions={
        <button
          type="button"
          onClick={loadRequests}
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

      <div className="admin-alert admin-alert--info" style={{ fontSize: '12.5px' }}>
        <ShieldAlert size={16} color="#176B87" aria-hidden="true" />
        <span>
          Pending deletion requests follow retention policy. Destructive account deletion requires a backend-approved retention workflow.
        </span>
      </div>

      <section className="admin-card" aria-labelledby="privacy-requests-heading">
        <div className="admin-section-header">
          <h2 id="privacy-requests-heading" className="admin-section-title">
            Privacy requests
          </h2>
        </div>

        {isLoading ? (
          <div style={{ textAlign: 'center', padding: '36px 0', color: 'var(--color-text-secondary)' }}>
            <div className="spinner" style={{ margin: '0 auto 12px' }} aria-hidden="true" />
            <span>Loading privacy requests...</span>
          </div>
        ) : requests.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '36px 16px', color: 'var(--color-text-secondary)', fontSize: '13.5px' }}>
            No pending privacy requests.
          </div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Requester</th>
                  <th>Request Type</th>
                  <th>Submitted</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((req) => (
                  <tr key={req.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{req.requesterName}</div>
                      <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>{req.requesterEmail}</div>
                    </td>
                    <td style={{ fontWeight: 500 }}>{TYPE_LABELS[req.requestType]}</td>
                    <td style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
                      {new Date(req.submittedAt).toLocaleDateString()}
                    </td>
                    <td>{renderStatusPill(req.status)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        onClick={() => openRequest(req)}
                        className="admin-btn-primary"
                        style={{ padding: '6px 14px', fontSize: '12.5px' }}
                      >
                        <Eye size={13} aria-hidden="true" />
                        <span>Review requests</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selected && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="privacy-modal-title"
          className="admin-modal-backdrop"
        >
          <div className="admin-modal-card" style={{ maxWidth: '520px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '14px' }}>
              <div>
                <h2 id="privacy-modal-title" style={{ margin: '0 0 6px', fontSize: '18px', fontWeight: 700 }}>
                  Privacy request details
                </h2>
                {renderStatusPill(selected.status)}
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close privacy request details"
                style={{ border: 'none', background: 'transparent', color: 'var(--color-text-secondary)', cursor: 'pointer', padding: '4px' }}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <div style={{ padding: '12px 14px', borderRadius: 'var(--radius-md)', backgroundColor: '#F7FAFC', border: '1px solid #E2EBF1', marginBottom: '16px', fontSize: '13px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div><strong>Requester:</strong> {selected.requesterName} ({selected.requesterEmail})</div>
              <div><strong>Type:</strong> {TYPE_LABELS[selected.requestType]}</div>
              <div><strong>Submitted:</strong> {new Date(selected.submittedAt).toLocaleString()}</div>
              {selected.notes && <div><strong>Details:</strong> {selected.notes}</div>}
            </div>

            <form onSubmit={handleReviewSubmit} noValidate>
              <div style={{ marginBottom: '12px' }}>
                <label htmlFor="privacy-next-status" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '5px' }}>
                  Review Status
                </label>
                <select
                  id="privacy-next-status"
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as PrivacyRequestStatus)}
                  disabled={isSubmitting}
                  className="admin-input"
                >
                  <option value="under_review">Under review</option>
                  <option value="approved_for_retention">Approved for retention queue</option>
                  <option value="completed">Completed (Export fulfilled)</option>
                  <option value="rejected">Rejected</option>
                </select>
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label htmlFor="privacy-review-notes" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '5px' }}>
                  Review Notes *
                </label>
                <textarea
                  id="privacy-review-notes"
                  rows={3}
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="Document retention check or fulfilment outcome..."
                  className="admin-input"
                  style={{ resize: 'vertical' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', paddingTop: '10px', borderTop: '1px solid #E9EFF4' }}>
                <button type="button" onClick={() => setSelected(null)} disabled={isSubmitting} className="admin-btn-outline">
                  Cancel
                </button>
                <button type="submit" disabled={isSubmitting || !reviewNotes.trim()} className="admin-btn-primary">
                  {isSubmitting ? 'Saving...' : 'Save review'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminLayout>
  );
};
