// frontend/src/features/customer/components/LocationRequestBanner.tsx
import React from 'react';
import { MapPin, Navigation, Loader, AlertTriangle, X } from 'lucide-react';

interface LocationRequestBannerProps {
  isLoading: boolean;
  permissionDenied: boolean;
  error: string | null;
  onRequestLocation: () => void;
  onDismiss: () => void;
  onSelectArea?: (area: string) => void;
}

const DHAKA_AREA_PILLS = ['Dhanmondi', 'Gulshan', 'Banani', 'Uttara', 'Mirpur', 'Motijheel'];

export const LocationRequestBanner: React.FC<LocationRequestBannerProps> = ({
  isLoading,
  permissionDenied,
  error,
  onRequestLocation,
  onDismiss,
  onSelectArea,
}) => {
  // If permission was explicitly denied — show manual fallback prompt only
  if (permissionDenied) {
    return (
      <div
        role="alert"
        aria-live="polite"
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: '12px',
          padding: '14px 16px',
          borderRadius: 'var(--radius-lg)',
          backgroundColor: 'var(--color-status-caution-bg)',
          border: '1px solid var(--color-status-caution-border)',
          fontSize: '13px',
          lineHeight: '1.5',
        }}
      >
        <AlertTriangle
          size={18}
          color="var(--color-status-caution)"
          style={{ flexShrink: 0, marginTop: '2px' }}
          aria-hidden="true"
        />
        <div>
          <strong style={{ color: 'var(--color-text-primary)' }}>Location access denied</strong>
          <p style={{ margin: '3px 0 0', color: 'var(--color-text-secondary)' }}>
            Please type your area name above (e.g. Dhanmondi, Dhaka) or select a Dhaka area below:
          </p>
          {onSelectArea && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
              {DHAKA_AREA_PILLS.map((ward) => (
                <button
                  key={ward}
                  type="button"
                  onClick={() => onSelectArea(`${ward}, Dhaka`)}
                  className="customer-quick-chip"
                  style={{ fontSize: '12px', padding: '4px 10px' }}
                >
                  {ward}
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss location banner"
          style={{
            marginLeft: 'auto',
            flexShrink: 0,
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            width: '32px',
            height: '32px',
            borderRadius: 'var(--radius-full)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--color-text-secondary)',
          }}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    );
  }

  // If there's a generic error (timeout, unavailable, etc.)
  if (error) {
    return (
      <div
        role="alert"
        aria-live="polite"
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: '12px',
          padding: '14px 16px',
          borderRadius: 'var(--radius-lg)',
          backgroundColor: 'var(--color-status-problem-bg)',
          border: '1px solid var(--color-status-problem-border)',
          fontSize: '13px',
          lineHeight: '1.5',
        }}
      >
        <AlertTriangle
          size={18}
          color="var(--color-status-problem)"
          style={{ flexShrink: 0, marginTop: '2px' }}
          aria-hidden="true"
        />
        <div>
          <strong style={{ color: 'var(--color-text-primary)' }}>Location unavailable</strong>
          <p style={{ margin: '3px 0 0', color: 'var(--color-text-secondary)' }}>{error}</p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss location error"
          style={{
            marginLeft: 'auto',
            flexShrink: 0,
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            width: '32px',
            height: '32px',
            borderRadius: 'var(--radius-full)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--color-text-secondary)',
          }}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    );
  }

  // Default: invite user to share location
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px',
        padding: '14px 18px',
        borderRadius: 'var(--radius-lg)',
        background: 'linear-gradient(135deg, #f3f9fb 0%, #ffffff 75%)',
        border: '1px solid #cfe0e8',
        fontSize: '13px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
        <div
          className="pharmacy-info-tile-icon"
          style={{ borderRadius: 'var(--radius-full)' }}
          aria-hidden="true"
        >
          <MapPin size={16} />
        </div>
        <span style={{ color: 'var(--color-text-primary)', fontWeight: 500, lineHeight: '1.45' }}>
          Share your location for accurate distance sorting to nearby pharmacies.
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
        <button
          type="button"
          onClick={onRequestLocation}
          disabled={isLoading}
          aria-busy={isLoading}
          aria-label={isLoading ? 'Acquiring GPS location…' : 'Use my GPS location'}
          className="btn-primary btn-action"
          style={{
            padding: '8px 15px',
            minHeight: '40px',
            fontSize: '13px',
            cursor: isLoading ? 'wait' : 'pointer',
            opacity: isLoading ? 0.75 : 1,
          }}
        >
          {isLoading ? (
            <>
              <Loader size={14} className="spin" aria-hidden="true" />
              <span>Locating…</span>
            </>
          ) : (
            <>
              <Navigation size={14} aria-hidden="true" />
              <span>Use my location</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="Skip location, use area search only"
          className="btn-secondary"
          style={{
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border-default)',
            backgroundColor: 'var(--color-surface-panel)',
            cursor: 'pointer',
            fontSize: '12.5px',
            fontWeight: 600,
            color: 'var(--color-text-secondary)',
            padding: '8px 12px',
            minHeight: '40px',
          }}
        >
          Not now
        </button>
      </div>
    </div>
  );
};
