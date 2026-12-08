// frontend/src/features/customer/components/StockAlertModal.tsx
import React, { useState, useEffect, useCallback } from 'react';
import { alertService, type StockAlertSubscription } from '../services/alertService';
import { Bell, CheckCircle2, X, AlertTriangle, Loader, Mail } from 'lucide-react';

interface StockAlertModalProps {
  medicineId?: string;
  medicineName: string;
  genericName?: string;
  strength?: string;
  area: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (alert: StockAlertSubscription) => void;
}

export const StockAlertModal: React.FC<StockAlertModalProps> = ({
  medicineId,
  medicineName,
  genericName,
  strength,
  area,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [emailOrPhone, setEmailOrPhone] = useState('');
  const [targetArea, setTargetArea] = useState(area || 'Dhanmondi, Dhaka');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createdAlert, setCreatedAlert] = useState<StockAlertSubscription | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const alert = await alertService.subscribeAlert({
        medicineId,
        medicineName,
        genericName,
        strength,
        area: targetArea,
        emailOrPhone,
      });

      setCreatedAlert(alert);
      if (onSuccess) onSuccess(alert);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to subscribe to alerts.';
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetAndClose = useCallback(() => {
    setCreatedAlert(null);
    setErrorMessage(null);
    setEmailOrPhone('');
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleResetAndClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleResetAndClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="alert-modal-title"
      className="medifind-modal-backdrop animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleResetAndClose();
      }}
      style={{
        zIndex: 9999,
      }}
    >
      <div
        className="pharmacy-modal-panel animate-modal-panel"
        style={{
          maxWidth: '440px',
        }}
      >
        <button
          type="button"
          onClick={handleResetAndClose}
          aria-label="Close alert subscription modal"
          className="medifind-modal-close-btn"
          style={{
            position: 'absolute',
            top: '14px',
            right: '14px',
          }}
        >
          <X size={18} aria-hidden="true" />
        </button>

        {createdAlert ? (
          <div
            role="status"
            aria-live="polite"
            style={{
              textAlign: 'center',
              padding: '16px 0',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <div
              style={{
                width: '48px',
                height: '48px',
                borderRadius: '50%',
                backgroundColor: 'rgba(10, 126, 81, 0.12)',
                color: 'var(--color-status-available)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <CheckCircle2 size={26} aria-hidden="true" />
            </div>

            <h3
              id="alert-modal-title"
              style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: 'var(--color-text-primary)' }}
            >
              Restock Alert Activated!
            </h3>

            <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
              We will notify <strong>{createdAlert.emailOrPhone}</strong> the moment a verified pharmacy in <strong>{createdAlert.area}</strong> reports fresh stock of <strong>{createdAlert.medicineName}</strong>.
            </p>

            <button
              type="button"
              onClick={handleResetAndClose}
              className="btn-primary"
              style={{
                marginTop: '10px',
                padding: '8px 24px',
                borderRadius: 'var(--radius-md)',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', paddingRight: '40px' }}>
              <div className="pharmacy-section-icon" aria-hidden="true">
                <Bell size={18} />
              </div>
              <div>
                <h3
                  id="alert-modal-title"
                  style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: 'var(--color-text-primary)' }}
                >
                  Get Restock Notifications
                </h3>
                <span style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
                  We'll alert you as soon as stock updates
                </span>
              </div>
            </div>

            {/* Medicine details badge */}
            <div className="pharmacy-info-tile" style={{ flexDirection: 'column', gap: '3px' }}>
              <div>
                <strong style={{ color: 'var(--color-text-primary)', fontSize: '14px' }}>{medicineName}</strong>
                {strength && <span style={{ color: 'var(--color-text-secondary)', fontSize: '13px' }}> • {strength}</span>}
              </div>
              {genericName && (
                <div style={{ color: 'var(--color-text-secondary)', fontSize: '12px' }}>
                  Active ingredient: {genericName}
                </div>
              )}
            </div>

            {errorMessage && (
              <div
                role="alert"
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'rgba(217, 56, 58, 0.08)',
                  border: '1px solid var(--color-status-problem)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: '12px',
                  color: 'var(--color-status-problem)',
                }}
              >
                <AlertTriangle size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Area */}
            <div>
              <label
                htmlFor="alert-area-input"
                style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '6px' }}
              >
                Target Dhaka Area
              </label>
              <input
                id="alert-area-input"
                type="text"
                value={targetArea}
                onChange={(e) => setTargetArea(e.target.value)}
                placeholder="E.g. Dhanmondi, Gulshan, Mirpur"
                required
                className="medifind-input"
              />
            </div>

            {/* Email or Phone */}
            <div>
              <label
                htmlFor="alert-contact-input"
                style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '6px' }}
              >
                Send notification to
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  id="alert-contact-input"
                  type="text"
                  value={emailOrPhone}
                  onChange={(e) => setEmailOrPhone(e.target.value)}
                  placeholder="Email or mobile number (01XXXXXXXXX)"
                  required
                  className="medifind-input"
                  style={{ paddingLeft: '36px' }}
                />
                <Mail
                  size={15}
                  color="var(--color-text-secondary)"
                  aria-hidden="true"
                  style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
                />
              </div>
              <span style={{ display: 'block', fontSize: '11.5px', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
                No marketing or spam. Only automated stock notices.
              </span>
            </div>

            {/* Buttons */}
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', paddingTop: '6px' }}>
              <button
                type="button"
                onClick={handleResetAndClose}
                disabled={isSubmitting}
                className="btn-secondary btn-action btn-action--secondary"
                style={{
                  color: 'var(--color-text-secondary)',
                  cursor: isSubmitting ? 'not-allowed' : 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="btn-primary btn-action"
                style={{
                  cursor: isSubmitting ? 'not-allowed' : 'pointer',
                }}
              >
                {isSubmitting ? (
                  <>
                    <Loader size={14} className="spin" aria-hidden="true" />
                    <span>Subscribing...</span>
                  </>
                ) : (
                  <>
                    <Bell size={14} aria-hidden="true" />
                    <span>Notify Me</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
