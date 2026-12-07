// frontend/src/features/customer/components/ReservationReceiptModal.tsx
import React, { useEffect, useState } from 'react';
import type { ReservationRecord } from '../services/reservationService';
import {
  downloadReservationReceipt,
  getReservationReceiptStatusMeta,
} from '../utils/receiptUtils';
import {
  CheckCircle2,
  Clock,
  Download,
  Printer,
  X,
  XCircle,
} from 'lucide-react';

interface ReservationReceiptCardProps {
  record: ReservationRecord;
  printableId?: string;
}

export const ReservationReceiptCard: React.FC<ReservationReceiptCardProps> = ({
  record,
  printableId = 'reservation-receipt-printable',
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const syncTimer = window.setTimeout(() => {
      setNowMs(Date.now());
    }, 0);
    return () => window.clearTimeout(syncTimer);
  }, [record]);

  const meta = getReservationReceiptStatusMeta(record, nowMs);
  const isCancelled = record.status === 'cancelled';
  const isExpired =
    record.status === 'expired' ||
    (record.status !== 'completed' &&
      record.status !== 'cancelled' &&
      new Date(record.expiresAt).getTime() < nowMs);

  return (
    <div
      id={printableId}
      className="reservation-receipt-printable"
      style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <div
          style={{
            width: '42px',
            height: '42px',
            borderRadius: '50%',
            backgroundColor: meta.badgeBg,
            color: meta.accentHex,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          {isCancelled ? (
            <XCircle size={22} aria-hidden="true" />
          ) : isExpired ? (
            <Clock size={22} aria-hidden="true" />
          ) : (
            <CheckCircle2 size={22} aria-hidden="true" />
          )}
        </div>
        <div>
          <span
            style={{
              fontSize: '11px',
              fontWeight: 700,
              textTransform: 'uppercase',
              color: meta.accentHex,
            }}
          >
            {meta.kicker}
          </span>
          <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: 'var(--color-text-primary)' }}>
            {meta.headline}
          </h3>
        </div>
      </div>

      {/* Prominent Confirmation Code Box */}
      <div
        style={{
          backgroundColor: 'var(--color-surface-canvas)',
          border: '2px dashed var(--color-action-primary)',
          borderRadius: 'var(--radius-lg)',
          padding: '14px 16px',
          textAlign: 'center',
        }}
      >
        <span
          style={{
            fontSize: '11px',
            textTransform: 'uppercase',
            fontWeight: 700,
            color: 'var(--color-text-muted)',
            display: 'block',
          }}
        >
          Pickup Confirmation Code
        </span>
        <span
          style={{
            fontSize: '30px',
            fontWeight: 800,
            letterSpacing: '5px',
            color: 'var(--color-action-primary)',
          }}
        >
          {record.pickupCode}
        </span>
        <div style={{ fontSize: '11.5px', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
          {meta.subline}
        </div>
      </div>

      {/* Structured Receipt Details */}
      <div
        style={{
          backgroundColor: 'var(--color-surface-canvas)',
          border: '1px solid var(--color-border-default)',
          borderRadius: 'var(--radius-md)',
          padding: '12px 14px',
          fontSize: '12.5px',
          display: 'flex',
          flexDirection: 'column',
          gap: '7px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
          <span style={{ color: 'var(--color-text-secondary)' }}>Receipt ID:</span>
          <strong style={{ color: 'var(--color-text-primary)', fontFamily: 'monospace', fontSize: '11.5px' }}>
            {record.id}
          </strong>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
          <span style={{ color: 'var(--color-text-secondary)' }}>Pharmacy:</span>
          <strong style={{ color: 'var(--color-text-primary)', textAlign: 'right' }}>
            {record.pharmacyName}
          </strong>
        </div>
        {record.pharmacyAddress && (
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
            <span style={{ color: 'var(--color-text-secondary)' }}>Location:</span>
            <strong style={{ color: 'var(--color-text-primary)', textAlign: 'right' }}>
              {record.pharmacyAddress}
            </strong>
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
          <span style={{ color: 'var(--color-text-secondary)' }}>Medicine:</span>
          <strong style={{ color: 'var(--color-text-primary)', textAlign: 'right' }}>
            {record.medicineName}
          </strong>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
          <span style={{ color: 'var(--color-text-secondary)' }}>Quantity:</span>
          <strong style={{ color: 'var(--color-text-primary)' }}>
            {record.quantity} unit(s)
          </strong>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
          <span style={{ color: 'var(--color-text-secondary)' }}>Pickup Name:</span>
          <strong style={{ color: 'var(--color-text-primary)' }}>
            {record.customerName || 'Valued Customer'}
          </strong>
        </div>
      </div>
    </div>
  );
};

interface ReservationReceiptModalProps {
  record: ReservationRecord | null;
  isOpen: boolean;
  onClose: () => void;
}

export const ReservationReceiptModal: React.FC<ReservationReceiptModalProps> = ({
  record,
  isOpen,
  onClose,
}) => {
  useEffect(() => {
    if (!isOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen || !record) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-modal-heading"
      className="medifind-modal-backdrop animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      style={{ zIndex: 9999 }}
    >
      <div
        className="pharmacy-modal-panel animate-modal-panel"
        style={{
          maxWidth: '520px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
          <span
            id="receipt-modal-heading"
            style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}
          >
            Show at Pharmacy Counter
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt dialog"
            className="medifind-modal-close-btn"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <ReservationReceiptCard record={record} />

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <button
            type="button"
            onClick={() => downloadReservationReceipt(record)}
            className="btn-primary"
            style={{
              width: '100%',
              padding: '11px 16px',
              borderRadius: 'var(--radius-md)',
              fontSize: '13.5px',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              cursor: 'pointer',
            }}
          >
            <Download size={16} aria-hidden="true" />
            <span>Download Receipt (PNG)</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="btn-secondary"
            style={{
              width: '100%',
              padding: '9px 14px',
              borderRadius: 'var(--radius-md)',
              fontSize: '13px',
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '7px',
              cursor: 'pointer',
            }}
          >
            <Printer size={15} aria-hidden="true" />
            <span>Print / Save as PDF</span>
          </button>
        </div>
      </div>
    </div>
  );
};
