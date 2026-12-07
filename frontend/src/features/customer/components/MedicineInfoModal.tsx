// frontend/src/features/customer/components/MedicineInfoModal.tsx
import React, { useEffect } from 'react';
import type { MedicineCatalogueDetails } from '../../../services/medicineService';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Info,
  PackageCheck,
  X,
} from 'lucide-react';

interface MedicineInfoModalProps {
  isOpen: boolean;
  medicine: MedicineCatalogueDetails | null;
  isLoading?: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onCheckNearbyStock: (medicineName: string) => void;
  onCheckAlternativeStock: (alternativeName: string) => void;
}

export const MedicineInfoModal: React.FC<MedicineInfoModalProps> = ({
  isOpen,
  medicine,
  isLoading = false,
  errorMessage = null,
  onClose,
  onCheckNearbyStock,
  onCheckAlternativeStock,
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

  if (!isOpen) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={medicine ? 'medicine-info-modal-title' : 'medicine-info-modal-status'}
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
          maxWidth: '860px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        {isLoading ? (
          <div
            role="status"
            aria-live="polite"
            style={{
              padding: '32px 16px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '14px',
              textAlign: 'center',
            }}
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close medicine information dialog"
              className="medifind-modal-close-btn"
              style={{ position: 'absolute', top: '14px', right: '14px' }}
            >
              <X size={18} aria-hidden="true" />
            </button>
            <div className="spinner" aria-hidden="true" style={{ width: '34px', height: '34px' }} />
            <span
              id="medicine-info-modal-status"
              style={{ fontSize: '14.5px', color: 'var(--color-text-secondary)', fontWeight: 500 }}
            >
              Loading medicine reference details...
            </span>
          </div>
        ) : errorMessage || !medicine ? (
          <div
            role="alert"
            style={{
              padding: '24px 12px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close medicine information dialog"
              className="medifind-modal-close-btn"
              style={{ position: 'absolute', top: '14px', right: '14px' }}
            >
              <X size={18} aria-hidden="true" />
            </button>
            <h2
              id="medicine-info-modal-status"
              style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: 'var(--color-status-problem)' }}
            >
              Medicine Information Unavailable
            </h2>
            <p style={{ margin: 0, fontSize: '14px', color: 'var(--color-text-secondary)', maxWidth: '460px' }}>
              {errorMessage || 'The requested medicine could not be found in the directory.'}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="btn-primary"
              style={{ padding: '8px 18px', borderRadius: 'var(--radius-md)', cursor: 'pointer' }}
            >
              Back to directory
            </button>
          </div>
        ) : (
          <>
            {/* Top Header Row: Medicine Identity + Actions + Close */}
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: '16px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '14px', flex: '1 1 320px', minWidth: 0 }}>
                <div className="customer-rx-emblem" aria-hidden="true">
                  Rx
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                    <span
                      style={{
                        fontSize: '11.5px',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.06em',
                        color: 'var(--color-action-primary)',
                      }}
                    >
                      {medicine.strength}
                    </span>
                    {medicine.category && (
                      <span className="pharmacy-pill-tag" style={{ fontSize: '11px', padding: '2px 8px' }}>
                        {medicine.category}
                      </span>
                    )}
                    <span
                      className={
                        medicine.prescriptionRequired
                          ? 'pharmacy-status-pill pharmacy-status-pill--pending'
                          : 'pharmacy-pill-tag'
                      }
                      style={{ fontSize: '11px', padding: '2px 8px' }}
                    >
                      {medicine.prescriptionRequired ? 'Prescription Required (Rx)' : 'Over-the-Counter (OTC)'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <h2
                      id="medicine-info-modal-title"
                      style={{
                        fontSize: 'clamp(20px, 3vw, 25px)',
                        fontWeight: 800,
                        color: 'var(--color-text-primary)',
                        margin: 0,
                        letterSpacing: '-0.02em',
                      }}
                    >
                      {medicine.name}
                    </h2>
                    {medicine.isCatalogueVerified && (
                      <span className="customer-trust-badge">
                        <CheckCircle2 size={12} aria-hidden="true" />
                        <span>Catalogue Verified</span>
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '10px' }}>
                    <span className="pharmacy-pill-tag">Generic: {medicine.genericName}</span>
                    <span className="pharmacy-pill-tag">Form: {medicine.form}</span>
                    <span className="pharmacy-pill-tag">Strength: {medicine.strength}</span>
                    {medicine.manufacturer && (
                      <span className="pharmacy-pill-tag">Mfg: {medicine.manufacturer}</span>
                    )}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => onCheckNearbyStock(medicine.name)}
                  className="btn-primary"
                  style={{
                    padding: '10px 16px',
                    borderRadius: 'var(--radius-md)',
                    fontSize: '13px',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <span>Check nearby stock</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close medicine information dialog"
                  className="medifind-modal-close-btn"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Drug Overview, Usage & Storage Info */}
            {(medicine.usageInfo || medicine.description || medicine.storageInfo) && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))',
                  gap: '12px',
                }}
              >
                {(medicine.usageInfo || medicine.description) && (
                  <div
                    style={{
                      padding: '12px 14px',
                      backgroundColor: 'var(--color-surface-canvas)',
                      border: '1px solid #d5e2ea',
                      borderRadius: 'var(--radius-md)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontSize: '12px',
                        fontWeight: 700,
                        color: 'var(--color-action-primary)',
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                        marginBottom: '6px',
                      }}
                    >
                      <Info size={14} aria-hidden="true" />
                      <span>Drug Overview &amp; Usage</span>
                    </div>
                    <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-primary)', lineHeight: 1.5 }}>
                      {medicine.usageInfo || medicine.description}
                    </p>
                  </div>
                )}

                {medicine.storageInfo && (
                  <div
                    style={{
                      padding: '12px 14px',
                      backgroundColor: 'var(--color-surface-canvas)',
                      border: '1px solid #d5e2ea',
                      borderRadius: 'var(--radius-md)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontSize: '12px',
                        fontWeight: 700,
                        color: 'var(--color-action-primary)',
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                        marginBottom: '6px',
                      }}
                    >
                      <PackageCheck size={14} aria-hidden="true" />
                      <span>Storage &amp; Handling</span>
                    </div>
                    <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-primary)', lineHeight: 1.5 }}>
                      {medicine.storageInfo}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Non-Clinical Reference Disclaimer */}
            <div
              style={{
                padding: '11px 14px',
                backgroundColor: 'var(--color-status-caution-bg)',
                border: '1px solid var(--color-status-caution-border)',
                borderRadius: 'var(--radius-md)',
                fontSize: '12.5px',
                color: 'var(--color-status-caution)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <AlertCircle size={15} style={{ flexShrink: 0 }} aria-hidden="true" />
              <span>
                <strong>Reference information only:</strong> MediFind does not provide medical or dosage advice. Follow a clinician’s prescription or official product label guidance.
              </span>
            </div>

            {/* Same-generic Alternatives Section */}
            {medicine.sameGenericAlternatives && medicine.sameGenericAlternatives.length > 0 && (
              <div style={{ borderTop: '1px solid #e1ebf1', paddingTop: '14px' }}>
                <h3
                  style={{
                    fontSize: '15px',
                    fontWeight: 700,
                    margin: '0 0 10px 0',
                    color: 'var(--color-text-primary)',
                  }}
                >
                  Same-generic alternatives
                </h3>
                <div className="customer-alt-grid">
                  {medicine.sameGenericAlternatives.map((alt) => (
                    <div
                      key={alt}
                      className="card card-interactive customer-panel-card"
                      style={{
                        padding: '13px 15px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        backgroundColor: 'var(--color-surface-canvas)',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                          {alt}
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                          Same generic active ingredient
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onCheckAlternativeStock(alt)}
                        className="btn-secondary"
                        style={{
                          padding: '7px 13px',
                          minHeight: '36px',
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid rgba(23, 107, 135, 0.28)',
                          backgroundColor: 'var(--color-action-subtle)',
                          color: 'var(--color-action-primary)',
                          fontSize: '12.5px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          whiteSpace: 'nowrap',
                        }}
                        aria-label={`Find stock availability for alternative medicine ${alt}`}
                      >
                        <span>Check stock &rarr;</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
