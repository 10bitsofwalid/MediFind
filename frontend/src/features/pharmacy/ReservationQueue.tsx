// frontend/src/features/pharmacy/ReservationQueue.tsx
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ownerReservationService,
  type OwnerReservationRecord,
  type OwnerReservationSummary,
} from '../../services/ownerReservationService';
import { useRealtime } from '../../app/useRealtime';
import {
  CheckCircle2,
  Clock,
  PackageCheck,
  Search,
  ShieldCheck,
  XCircle,
  RefreshCw,
  AlertTriangle,
  Phone,
  Pill,
  User,
  KeyRound,
  X,
} from 'lucide-react';

interface ReservationQueueProps {
  pharmacyId: string;
  onStockUpdated?: () => void;
  onSummaryChange?: (summary: OwnerReservationSummary) => void;
  compact?: boolean;
}

type QueueTab = 'all' | 'active' | 'pending' | 'confirmed' | 'collected' | 'closed';

const QUICK_RELEASE_REASONS = [
  'Customer did not arrive within pickup window',
  'Shelf stock depleted before hold confirmation',
  'Valid prescription required at counter',
];

function formatRemainingTime(expiresAtIso: string, nowMs: number): {
  label: string;
  isUrgent: boolean;
  isExpired: boolean;
} {
  const diffMs = new Date(expiresAtIso).getTime() - nowMs;
  if (!Number.isFinite(diffMs) || diffMs <= 0) {
    return { label: 'Expired', isUrgent: false, isExpired: true };
  }
  const totalMins = Math.ceil(diffMs / 60_000);
  if (totalMins < 60) {
    return {
      label: `${totalMins}m left`,
      isUrgent: totalMins <= 25,
      isExpired: false,
    };
  }
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return {
    label: mins > 0 ? `${hrs}h ${mins}m left` : `${hrs}h left`,
    isUrgent: false,
    isExpired: false,
  };
}

function formatDateTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const ReservationQueue: React.FC<ReservationQueueProps> = ({
  pharmacyId,
  onStockUpdated,
  onSummaryChange,
  compact = false,
}) => {
  const [reservations, setReservations] = useState<OwnerReservationRecord[]>([]);
  const [summary, setSummary] = useState<OwnerReservationSummary>({
    total: 0,
    active: 0,
    pendingConfirmation: 0,
    confirmed: 0,
    collected: 0,
    cancelled: 0,
    expired: 0,
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<QueueTab>('active');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [busyId, setBusyId] = useState<string | null>(null);
  const [collectTargetId, setCollectTargetId] = useState<string | null>(null);
  const [pickupCodeInput, setPickupCodeInput] = useState<string>('');
  const [collectError, setCollectError] = useState<string | null>(null);

  const [releaseTargetId, setReleaseTargetId] = useState<string | null>(null);
  const [releaseReason, setReleaseReason] = useState<string>('');
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const { subscribeReconnect, isFallbackActive } = useRealtime();

  const loadReservations = useCallback(
    async (background = false) => {
      if (!pharmacyId) return;
      if (background) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMessage(null);
      try {
        const res = await ownerReservationService.getReservations(pharmacyId);
        setReservations(res.reservations);
        setSummary(res.summary);
        setNowMs(Date.now());
        if (onSummaryChange) {
          onSummaryChange(res.summary);
        }
      } catch (err: unknown) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to load customer pickup reservations.'
        );
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [pharmacyId, onSummaryChange]
  );

  useEffect(() => {
    let active = true;
    ownerReservationService
      .getReservations(pharmacyId)
      .then((res) => {
        if (!active) return;
        setReservations(res.reservations);
        setSummary(res.summary);
        setNowMs(Date.now());
        setErrorMessage(null);
        setIsLoading(false);
        if (onSummaryChange) {
          onSummaryChange(res.summary);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to load customer pickup reservations.'
        );
        setIsLoading(false);
      });

    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    const handleEvent = () => {
      void loadReservations(true);
    };
    window.addEventListener('medifind:reservation_created', handleEvent);
    window.addEventListener('medifind:reservation_updated', handleEvent);
    const unsubReconnect = subscribeReconnect(() => {
      void loadReservations(true);
    });
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('medifind:reservation_created', handleEvent);
      window.removeEventListener('medifind:reservation_updated', handleEvent);
      unsubReconnect();
    };
  }, [pharmacyId, loadReservations, onSummaryChange, subscribeReconnect]);

  useEffect(() => {
    if (!isFallbackActive || !pharmacyId) return;
    const pollId = window.setInterval(() => {
      void loadReservations(true);
    }, 15000);
    return () => window.clearInterval(pollId);
  }, [isFallbackActive, pharmacyId, loadReservations]);

  const filteredList = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return reservations.filter((item) => {
      if (activeTab === 'active' && item.status !== 'active' && item.status !== 'confirmed') {
        return false;
      }
      if (activeTab === 'pending' && item.status !== 'active') {
        return false;
      }
      if (activeTab === 'confirmed' && item.status !== 'confirmed') {
        return false;
      }
      if (activeTab === 'collected' && item.status !== 'collected') {
        return false;
      }
      if (activeTab === 'closed' && item.status !== 'cancelled' && item.status !== 'expired') {
        return false;
      }
      if (!q) return true;
      return `${item.pickupCode} ${item.medicineName} ${item.genericName || ''} ${item.customerName} ${item.customerPhone || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [reservations, activeTab, searchTerm]);

  const displayedList = compact ? filteredList.slice(0, 4) : filteredList;

  const handleConfirmHold = async (item: OwnerReservationRecord) => {
    if (busyId) return;
    setBusyId(item.id);
    setFeedbackMessage(null);
    setErrorMessage(null);
    try {
      await ownerReservationService.confirmHold(pharmacyId, item.id);
      await loadReservations(true);
      setFeedbackMessage(
        `Confirmed hold #${item.pickupCode} (${item.medicineName}) — customer notified as Ready for Pickup.`
      );
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to confirm hold.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitCollect = async (item: OwnerReservationRecord) => {
    if (busyId) return;
    const trimmed = pickupCodeInput.trim();
    if (!trimmed) {
      setCollectError('Enter the customer’s 4-digit pickup code to verify handoff.');
      return;
    }
    setBusyId(item.id);
    setCollectError(null);
    setFeedbackMessage(null);
    try {
      await ownerReservationService.collectHold(pharmacyId, item.id, trimmed);
      setCollectTargetId(null);
      setPickupCodeInput('');
      await loadReservations(true);
      if (onStockUpdated) onStockUpdated();
      setFeedbackMessage(
        `Verified code ${trimmed} and marked ${item.medicineName} (×${item.quantity}) as collected.`
      );
    } catch (err: unknown) {
      setCollectError(
        err instanceof Error ? err.message : 'Pickup verification failed. Check the 4-digit code.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitRelease = async (item: OwnerReservationRecord) => {
    if (busyId) return;
    if (!releaseReason.trim()) {
      setReleaseError('Please select or enter a reason for releasing this hold.');
      return;
    }
    setBusyId(item.id);
    setReleaseError(null);
    setFeedbackMessage(null);
    try {
      await ownerReservationService.releaseHold(pharmacyId, item.id, releaseReason.trim());
      setReleaseTargetId(null);
      setReleaseReason('');
      await loadReservations(true);
      setFeedbackMessage(`Released hold #${item.pickupCode} (${item.medicineName}).`);
    } catch (err: unknown) {
      setReleaseError(err instanceof Error ? err.message : 'Unable to release reservation hold.');
    } finally {
      setBusyId(null);
    }
  };

  const tabItems: Array<{ key: QueueTab; label: string; count: number }> = [
    { key: 'active', label: 'Active Holds', count: summary.active },
    { key: 'pending', label: 'Needs Confirmation', count: summary.pendingConfirmation },
    { key: 'confirmed', label: 'Ready for Pickup', count: summary.confirmed },
    { key: 'collected', label: 'Collected', count: summary.collected },
    { key: 'closed', label: 'Expired / Released', count: summary.cancelled + summary.expired },
    { key: 'all', label: 'All', count: summary.total },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Top Toolbar: Search + Refresh */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
        }}
      >
        <div style={{ position: 'relative', flex: '1 1 240px', minWidth: 0 }}>
          <Search
            size={15}
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--color-text-secondary)',
              pointerEvents: 'none',
            }}
          />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by 4-digit pickup code, medicine, or customer..."
            aria-label="Search pickup reservations"
            className="medifind-input"
            style={{
              padding: '9px 14px 9px 36px',
              backgroundColor: 'var(--color-surface-canvas)',
            }}
          />
        </div>

        <button
          type="button"
          onClick={() => void loadReservations(true)}
          disabled={isRefreshing}
          className="btn-secondary btn-action btn-action--secondary"
          style={{
            minHeight: '40px',
            padding: '8px 14px',
            fontSize: '13px',
            cursor: isRefreshing ? 'wait' : 'pointer',
          }}
        >
          <RefreshCw
            size={14}
            aria-hidden="true"
            style={{ animation: isRefreshing ? 'spin 0.8s linear infinite' : 'none' }}
          />
          <span>{isRefreshing ? 'Syncing...' : 'Refresh Queue'}</span>
        </button>
      </div>

      {/* Filter Tabs */}
      <div
        role="tablist"
        aria-label="Reservation status filter"
        style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}
      >
        {tabItems.map((tab) => {
          const isSelected = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab.key)}
              style={{
                padding: '7px 12px',
                minHeight: '36px',
                borderRadius: 'var(--radius-full)',
                border: isSelected
                  ? '1px solid var(--color-action-primary)'
                  : '1px solid var(--color-border-default)',
                backgroundColor: isSelected
                  ? 'var(--color-action-primary)'
                  : 'var(--color-surface-panel)',
                color: isSelected ? '#ffffff' : 'var(--color-text-secondary)',
                fontSize: '12.5px',
                fontWeight: isSelected ? 700 : 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span>{tab.label}</span>
              <span
                style={{
                  fontSize: '11px',
                  padding: '1px 6px',
                  borderRadius: 'var(--radius-full)',
                  backgroundColor: isSelected ? 'rgba(255,255,255,0.22)' : '#eef3f7',
                  color: isSelected ? '#ffffff' : 'var(--color-text-primary)',
                }}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Feedback & Errors */}
      {feedbackMessage && (
        <div
          role="status"
          aria-live="polite"
          style={{
            padding: '10px 14px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-status-available-bg)',
            border: '1px solid var(--color-status-available-border)',
            color: 'var(--color-status-available)',
            fontSize: '13px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <CheckCircle2 size={15} aria-hidden="true" />
            <span>{feedbackMessage}</span>
          </span>
          <button
            type="button"
            onClick={() => setFeedbackMessage(null)}
            aria-label="Dismiss status message"
            style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: '4px' }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-status-problem-bg)',
            border: '1px solid var(--color-status-problem-border)',
            color: 'var(--color-status-problem)',
            fontSize: '13px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <AlertTriangle size={15} aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* List */}
      {isLoading ? (
        <div style={{ padding: '28px', textAlign: 'center', color: 'var(--color-text-secondary)' }}>
          <div className="spinner" style={{ margin: '0 auto 10px' }} aria-hidden="true" />
          <span>Loading customer pickup holds...</span>
        </div>
      ) : displayedList.length === 0 ? (
        <div
          style={{
            padding: '28px 18px',
            borderRadius: 'var(--radius-lg)',
            backgroundColor: '#f8fafc',
            border: '1px dashed var(--color-border-default)',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <Clock size={22} color="var(--color-text-muted)" aria-hidden="true" />
          <strong style={{ fontSize: '14.5px', color: 'var(--color-text-primary)' }}>
            No matching pickup reservations
          </strong>
          <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-secondary)', maxWidth: '420px' }}>
            {activeTab === 'active'
              ? 'Customer pickup holds for your pharmacy will appear here as soon as patients reserve medicine.'
              : 'Try switching status tabs or clearing your search query.'}
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {displayedList.map((item) => {
            const sla = formatRemainingTime(item.expiresAt, nowMs);
            const isActiveHold = item.status === 'active' || item.status === 'confirmed';
            const isBusy = busyId === item.id;
            const isCollecting = collectTargetId === item.id;
            const isReleasing = releaseTargetId === item.id;

            return (
              <article
                key={item.id}
                style={{
                  padding: '15px 17px',
                  borderRadius: 'var(--radius-lg)',
                  backgroundColor: '#ffffff',
                  border: isActiveHold
                    ? '1.5px solid #b8d5e3'
                    : '1px solid var(--color-border-default)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    flexWrap: 'wrap',
                    gap: '12px',
                  }}
                >
                  <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                      {item.status === 'active' && (
                        <span className="pharmacy-status-pill pharmacy-status-pill--pending">
                          <Clock size={12} aria-hidden="true" />
                          <span>Pending Confirmation</span>
                        </span>
                      )}
                      {item.status === 'confirmed' && (
                        <span className="pharmacy-status-pill pharmacy-status-pill--verified">
                          <ShieldCheck size={12} aria-hidden="true" />
                          <span>Ready for Pickup</span>
                        </span>
                      )}
                      {item.status === 'collected' && (
                        <span className="pharmacy-status-pill pharmacy-status-pill--verified">
                          <PackageCheck size={12} aria-hidden="true" />
                          <span>Collected</span>
                        </span>
                      )}
                      {item.status === 'cancelled' && (
                        <span className="pharmacy-status-pill pharmacy-status-pill--neutral">
                          <XCircle size={12} aria-hidden="true" />
                          <span>Released / Cancelled</span>
                        </span>
                      )}
                      {item.status === 'expired' && (
                        <span className="pharmacy-status-pill pharmacy-status-pill--problem">
                          <Clock size={12} aria-hidden="true" />
                          <span>Expired</span>
                        </span>
                      )}

                      {isActiveHold && (
                        <span
                          className="pharmacy-pill-tag"
                          style={{
                            color: sla.isUrgent ? 'var(--color-status-problem)' : 'var(--color-action-primary)',
                            fontWeight: 700,
                          }}
                        >
                          {sla.label}
                        </span>
                      )}

                      {item.isDemoData && (
                        <span className="pharmacy-pill-tag" style={{ fontSize: '10.5px' }}>
                          Demo Hold
                        </span>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <Pill size={15} color="var(--color-action-primary)" aria-hidden="true" />
                      <strong style={{ fontSize: '15.5px', color: 'var(--color-text-primary)' }}>
                        {item.medicineName}
                      </strong>
                      <span className="pharmacy-pill-tag" style={{ fontWeight: 700 }}>
                        Qty: {item.quantity}
                      </span>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px',
                        flexWrap: 'wrap',
                        marginTop: '6px',
                        fontSize: '12.5px',
                        color: 'var(--color-text-secondary)',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}>
                        <User size={13} aria-hidden="true" />
                        <span>{item.customerName}</span>
                      </span>
                      {item.customerPhone && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <Phone size={13} aria-hidden="true" />
                          <span>{item.customerPhone}</span>
                        </span>
                      )}
                      <span>Requested {formatDateTimeShort(item.createdAt)}</span>
                    </div>

                    {item.notes && (
                      <div
                        style={{
                          marginTop: '6px',
                          fontSize: '12.5px',
                          color: 'var(--color-text-secondary)',
                          fontStyle: 'italic',
                        }}
                      >
                        Note: “{item.notes}”
                      </div>
                    )}

                    {item.cancellationReason && (
                      <div
                        style={{
                          marginTop: '6px',
                          fontSize: '12.5px',
                          color: 'var(--color-status-problem)',
                        }}
                      >
                        Reason: {item.cancellationReason}
                      </div>
                    )}
                  </div>

                  {/* Counter Pickup Code */}
                  <div
                    style={{
                      padding: '8px 14px',
                      borderRadius: 'var(--radius-md)',
                      backgroundColor: '#f8fbfd',
                      border: '1.5px dashed var(--color-action-primary)',
                      textAlign: 'center',
                      minWidth: '112px',
                    }}
                  >
                    <span
                      style={{
                        display: 'block',
                        fontSize: '10px',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        color: 'var(--color-text-muted)',
                      }}
                    >
                      Counter Code
                    </span>
                    <strong
                      style={{
                        fontSize: '19px',
                        letterSpacing: '3px',
                        fontFamily: 'var(--font-mono)',
                        color: 'var(--color-action-primary)',
                      }}
                    >
                      {item.pickupCode}
                    </strong>
                  </div>
                </div>

                {/* Actions for Active Holds */}
                {isActiveHold && (
                  <div
                    style={{
                      paddingTop: '10px',
                      borderTop: '1px solid #e7edf2',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                      {item.status === 'active' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleConfirmHold(item)}
                          className="btn-primary btn-action"
                          style={{
                            padding: '8px 14px',
                            minHeight: '40px',
                            fontSize: '13px',
                            cursor: isBusy ? 'wait' : 'pointer',
                          }}
                        >
                          <ShieldCheck size={14} aria-hidden="true" />
                          <span>Confirm Ready for Pickup</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setReleaseTargetId(null);
                          setReleaseError(null);
                          setCollectError(null);
                          if (isCollecting) {
                            setCollectTargetId(null);
                            setPickupCodeInput('');
                          } else {
                            setCollectTargetId(item.id);
                            setPickupCodeInput('');
                          }
                        }}
                        className="btn-secondary btn-action"
                        style={{
                          padding: '8px 14px',
                          minHeight: '40px',
                          fontSize: '13px',
                          borderColor: 'var(--color-status-available-border)',
                          color: 'var(--color-status-available)',
                          backgroundColor: 'var(--color-status-available-bg)',
                        }}
                      >
                        <KeyRound size={14} aria-hidden="true" />
                        <span>Verify Code &amp; Mark Collected</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setCollectTargetId(null);
                          setCollectError(null);
                          setReleaseError(null);
                          if (isReleasing) {
                            setReleaseTargetId(null);
                            setReleaseReason('');
                          } else {
                            setReleaseTargetId(item.id);
                            setReleaseReason('');
                          }
                        }}
                        className="btn-secondary btn-action btn-action--danger"
                        style={{
                          padding: '8px 14px',
                          minHeight: '40px',
                          fontSize: '13px',
                          marginLeft: 'auto',
                        }}
                      >
                        <XCircle size={14} aria-hidden="true" />
                        <span>Release Hold</span>
                      </button>
                    </div>

                    {/* Inline 4-digit Pickup Code Verification */}
                    {isCollecting && (
                      <div
                        style={{
                          padding: '12px 14px',
                          borderRadius: 'var(--radius-md)',
                          backgroundColor: '#f6faf8',
                          border: '1px solid var(--color-status-available-border)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                        }}
                      >
                        <label
                          htmlFor={`pickup-code-${item.id}`}
                          style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--color-text-primary)' }}
                        >
                          Ask customer for their 4-digit pickup code to complete handoff &amp; deduct stock:
                        </label>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                          <input
                            id={`pickup-code-${item.id}`}
                            type="text"
                            inputMode="numeric"
                            maxLength={4}
                            value={pickupCodeInput}
                            onChange={(e) => {
                              setPickupCodeInput(e.target.value.replace(/\D/g, '').slice(0, 4));
                              setCollectError(null);
                            }}
                            placeholder="e.g. 4729"
                            className="medifind-input"
                            style={{ width: '130px', fontFamily: 'var(--font-mono)', fontWeight: 700, letterSpacing: '3px' }}
                          />
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSubmitCollect(item)}
                            className="btn-primary"
                            style={{ padding: '8px 16px', minHeight: '40px', fontSize: '13px', borderRadius: 'var(--radius-md)' }}
                          >
                            {isBusy ? 'Verifying...' : 'Confirm Handoff'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCollectTargetId(null);
                              setPickupCodeInput('');
                              setCollectError(null);
                            }}
                            className="btn-secondary"
                            style={{ padding: '8px 12px', minHeight: '40px', fontSize: '13px', borderRadius: 'var(--radius-md)' }}
                          >
                            Cancel
                          </button>
                        </div>
                        {collectError && (
                          <div role="alert" style={{ fontSize: '12.5px', color: 'var(--color-status-problem)', fontWeight: 600 }}>
                            {collectError}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Inline Hold Release Reason */}
                    {isReleasing && (
                      <div
                        style={{
                          padding: '12px 14px',
                          borderRadius: 'var(--radius-md)',
                          backgroundColor: '#fdf6f7',
                          border: '1px solid var(--color-status-problem-border)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                        }}
                      >
                        <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--color-status-problem)' }}>
                          Select or enter a reason for releasing this hold:
                        </span>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          {QUICK_RELEASE_REASONS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => {
                                setReleaseReason(preset);
                                setReleaseError(null);
                              }}
                              className="pharmacy-pill-tag"
                              style={{
                                cursor: 'pointer',
                                border:
                                  releaseReason === preset
                                    ? '1px solid var(--color-status-problem)'
                                    : '1px solid var(--color-border-default)',
                                backgroundColor: releaseReason === preset ? '#ffffff' : '#f8fafc',
                              }}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                          <input
                            type="text"
                            value={releaseReason}
                            onChange={(e) => {
                              setReleaseReason(e.target.value);
                              setReleaseError(null);
                            }}
                            placeholder="Reason for releasing hold..."
                            aria-label="Reason for releasing hold"
                            className="medifind-input"
                            style={{ flex: '1 1 220px' }}
                          />
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSubmitRelease(item)}
                            className="btn-primary"
                            style={{
                              padding: '8px 16px',
                              minHeight: '40px',
                              fontSize: '13px',
                              borderRadius: 'var(--radius-md)',
                              backgroundColor: 'var(--color-status-problem)',
                            }}
                          >
                            {isBusy ? 'Releasing...' : 'Confirm Release'}
                          </button>
                        </div>
                        {releaseError && (
                          <div role="alert" style={{ fontSize: '12.5px', color: 'var(--color-status-problem)', fontWeight: 600 }}>
                            {releaseError}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
