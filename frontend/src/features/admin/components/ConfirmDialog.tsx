// src/features/admin/components/ConfirmDialog.tsx
import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger' | 'warning';
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  isSubmitting?: boolean;
  onConfirm: (reason?: string) => void | Promise<void>;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'primary',
  requireReason = false,
  reasonLabel = 'Decision Reason *',
  reasonPlaceholder = 'Enter a clear reason for this administrative decision...',
  isSubmitting = false,
  onConfirm,
  onCancel,
}) => {
  const [reason, setReason] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setReason('');
      setValidationError(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onCancel]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (requireReason && !reason.trim()) {
      setValidationError('A reason is required to record this decision.');
      return;
    }
    setValidationError(null);
    onConfirm(requireReason ? reason.trim() : undefined);
  };

  const confirmBg =
    tone === 'danger'
      ? 'var(--color-status-problem)'
      : tone === 'warning'
      ? 'var(--color-status-caution)'
      : 'var(--color-action-primary)';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-confirm-dialog-title"
      className="admin-modal-backdrop"
    >
      <div className="admin-modal-card" style={{ maxWidth: '460px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {tone !== 'primary' && (
              <span
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  backgroundColor:
                    tone === 'danger' ? 'var(--color-status-problem-bg)' : 'var(--color-status-caution-bg)',
                  color: tone === 'danger' ? 'var(--color-status-problem)' : 'var(--color-status-caution)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
                aria-hidden="true"
              >
                <AlertTriangle size={17} />
              </span>
            )}
            <h3 id="admin-confirm-dialog-title" style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            aria-label="Close dialog"
            style={{
              border: 'none',
              background: 'transparent',
              color: 'var(--color-text-secondary)',
              cursor: isSubmitting ? 'not-allowed' : 'pointer',
              padding: '4px',
              borderRadius: 'var(--radius-sm)',
            }}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <p style={{ margin: '0 0 16px', fontSize: '13px', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
          {description}
        </p>

        <form onSubmit={handleSubmit} noValidate>
          {requireReason && (
            <div style={{ marginBottom: '16px' }}>
              <label
                htmlFor="confirm-dialog-reason"
                style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '6px' }}
              >
                {reasonLabel}
              </label>
              <textarea
                id="confirm-dialog-reason"
                rows={3}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder={reasonPlaceholder}
                disabled={isSubmitting}
                className="admin-input"
                style={{ resize: 'vertical' }}
              />
              {validationError && (
                <div role="alert" style={{ marginTop: '6px', fontSize: '12px', color: 'var(--color-status-problem)', fontWeight: 500 }}>
                  {validationError}
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <button
              type="button"
              onClick={onCancel}
              disabled={isSubmitting}
              className="admin-btn-outline"
            >
              {cancelLabel}
            </button>
            <button
              type="submit"
              disabled={isSubmitting || (requireReason && !reason.trim())}
              style={{
                padding: '8px 16px',
                borderRadius: 'var(--radius-sm)',
                border: 'none',
                backgroundColor: confirmBg,
                color: '#ffffff',
                fontSize: '13px',
                fontWeight: 600,
                cursor: isSubmitting || (requireReason && !reason.trim()) ? 'not-allowed' : 'pointer',
                opacity: isSubmitting || (requireReason && !reason.trim()) ? 0.6 : 1,
              }}
            >
              {isSubmitting ? 'Processing...' : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
