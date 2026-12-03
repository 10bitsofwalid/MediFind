// frontend/src/features/customer/components/MobileResultsPreview.tsx
import React from 'react';
import { AvailabilityStatus } from '../../../components/AvailabilityStatus';
import { FreshnessBadge } from '../../../components/FreshnessBadge';
import { ChevronRight, Phone, CheckCircle2, MapPin, Building2 } from 'lucide-react';
import type { NearbyPharmacyResult } from '../types';

interface MobileResultsPreviewProps {
  results: NearbyPharmacyResult[];
  subtitle?: string;
  isLoading?: boolean;
  onSelectPharmacy?: (pharmacyId: string) => void;
  onCallPharmacy?: (phone: string) => void;
}

export const MobileResultsPreview: React.FC<MobileResultsPreviewProps> = ({
  results,
  subtitle = 'Verified nearby pharmacy availability',
  isLoading = false,
  onSelectPharmacy,
  onCallPharmacy,
}) => {
  return (
    <section aria-label="Nearby pharmacy results preview" className="card customer-panel-card" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '10px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div className="pharmacy-section-icon" aria-hidden="true" style={{ width: '34px', height: '34px', borderRadius: '10px' }}>
            <Building2 size={17} />
          </div>
          <div>
            <h3
              style={{
                fontSize: '15px',
                fontWeight: 700,
                color: 'var(--color-text-primary)',
                margin: 0,
              }}
            >
              Nearby Results Preview
            </h3>
            <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>
              {subtitle}
            </span>
          </div>
        </div>
        <span className="pharmacy-pill-tag">
          {isLoading ? 'Loading...' : `${results.length} reported`}
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {isLoading ? (
          <div style={{ padding: '20px 12px', textAlign: 'center', fontSize: '13px', color: 'var(--color-text-secondary)' }}>
            Checking nearby verified pharmacies...
          </div>
        ) : results.length === 0 ? (
          <div
            style={{
              padding: '20px 14px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: '#f8fafc',
              border: '1px solid #e3ebf1',
              fontSize: '13px',
              color: 'var(--color-text-secondary)',
              textAlign: 'center',
              lineHeight: 1.5,
            }}
          >
            Search a medicine name and area above to see live verified pharmacy availability near you.
          </div>
        ) : (
          results.map((item) => (
          <article
            key={item.id}
            className="customer-result-card"
            style={{ padding: '15px 16px' }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
              <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                  <h4
                    style={{
                      fontSize: '15.5px',
                      fontWeight: 700,
                      color: 'var(--color-text-primary)',
                      margin: 0,
                    }}
                  >
                    {item.pharmacyName}
                  </h4>
                  {item.isVerified && (
                    <span
                      className="customer-trust-badge"
                      title="Verified licensed pharmacy"
                    >
                      <CheckCircle2 size={11} aria-hidden="true" />
                      <span>Verified</span>
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <span className="customer-distance-pill">
                    <MapPin size={11} aria-hidden="true" />
                    <span>{item.distanceKm} km</span>
                  </span>
                  {item.openingHoursText && <span>{item.openingHoursText}</span>}
                </div>
              </div>

              {item.isDemoData && (
                <span className="pharmacy-pill-tag" style={{ fontSize: '10px', textTransform: 'uppercase' }}>
                  Demo Data
                </span>
              )}
            </div>

            {/* Availability status & freshness indicators */}
            <div className="customer-status-strip">
              <AvailabilityStatus status={item.stockStatus} quantity={item.quantity} size="sm" />
              <FreshnessBadge updatedAt={item.updatedAt} isStale={item.isStale} />
            </div>

            {/* Actions: Details & Call */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              {item.phone ? (
                <button
                  type="button"
                  onClick={() => onCallPharmacy?.(item.phone!)}
                  className="btn-secondary touch-target-btn"
                  style={{
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--color-border-default)',
                    backgroundColor: 'var(--color-surface-panel)',
                    color: 'var(--color-action-primary)',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    cursor: 'pointer',
                    padding: '7px 12px',
                    minHeight: '38px',
                  }}
                  aria-label={`Call ${item.pharmacyName} to confirm stock at ${item.phone}`}
                >
                  <Phone size={13} aria-hidden="true" />
                  <span>Call to confirm</span>
                </button>
              ) : (
                <span style={{ fontSize: '11.5px', color: 'var(--color-text-secondary)' }}>
                  Phone not listed
                </span>
              )}

              <button
                type="button"
                onClick={() => onSelectPharmacy?.(item.pharmacyId)}
                className="btn-secondary touch-target-btn"
                style={{
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid rgba(23, 107, 135, 0.28)',
                  backgroundColor: 'var(--color-action-subtle)',
                  color: 'var(--color-action-primary)',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  cursor: 'pointer',
                  padding: '7px 12px',
                  minHeight: '38px',
                }}
                aria-label={`View medicine availability details for ${item.pharmacyName}`}
              >
                <span>Details</span>
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            </div>
          </article>
          ))
        )}
      </div>

      <div
        role="note"
        aria-label="Stock disclaimer notice"
        style={{
          fontSize: '11.5px',
          color: 'var(--color-text-secondary)',
          textAlign: 'center',
          lineHeight: 1.45,
          paddingTop: '4px',
        }}
      >
        Reported stock may change. Check freshness. Always call the pharmacy before travelling.
      </div>
    </section>
  );
};
