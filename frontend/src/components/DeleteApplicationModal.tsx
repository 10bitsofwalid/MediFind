// src/components/DeleteApplicationModal.tsx
import React, { useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';

interface DeleteApplicationModalProps {
  isOpen: boolean;
  pharmacyName: string;
  isDeleting: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
  titleId?: string;
}

export const DeleteApplicationModal: React.FC<DeleteApplicationModalProps> = ({
  isOpen,
  pharmacyName,
  isDeleting,
  error,
  onCancel,
  onConfirm,
  titleId = 'delete-application-modal-title',
}) => {
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    cancelBtnRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDeleting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [isOpen, isDeleting, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="medifind-modal-backdrop animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isDeleting) {
          onCancel();
        }
      }}
      style={{
        zIndex: 250,
      }}
    >
      <div
        className="card pharmacy-modal-panel animate-modal-panel"
        style={{
          maxWidth: '460px',
          textAlign: 'left',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', marginBottom: '12px' }}>
          <div
            className="pharmacy-status-medallion"
            style={{
              width: '42px',
              height: '42px',
              backgroundColor: 'var(--color-status-problem-bg)',
              color: 'var(--color-status-problem)',
              border: '1px solid var(--color-status-problem-border)',
            }}
            aria-hidden="true"
          >
            <AlertTriangle size={20} />
          </div>
          <div>
            <h3
              id={titleId}
              style={{ fontSize: '18px', fontWeight: 700, color: 'var(--color-text-primary)', margin: '0 0 4px' }}
            >
              Delete Submitted Application?
            </h3>
            <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)', lineHeight: 1.5, margin: 0 }}>
              This will permanently withdraw and delete your submitted application for <strong>{pharmacyName}</strong>. You
              can submit a new application later if needed.
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            style={{
              padding: '10px 12px',
              backgroundColor: 'var(--color-status-problem-bg)',
              border: '1px solid var(--color-status-problem-border)',
              borderRadius: 'var(--radius-md)',
              color: 'var(--color-status-problem)',
              fontSize: '13px',
              marginBottom: '16px',
            }}
          >
            {error}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '18px', flexWrap: 'wrap' }}>
          <button
            ref={cancelBtnRef}
            type="button"
            disabled={isDeleting}
            onClick={onCancel}
            className="btn-secondary btn-action btn-action--secondary"
            style={{
              cursor: isDeleting ? 'not-allowed' : 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onConfirm}
            className="btn-action btn-action--danger-solid"
            style={{
              cursor: isDeleting ? 'not-allowed' : 'pointer',
              opacity: isDeleting ? 0.75 : 1,
            }}
          >
            {isDeleting ? 'Deleting...' : 'Delete Application'}
          </button>
        </div>
      </div>
    </div>
  );
};

