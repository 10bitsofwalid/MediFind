// frontend/src/features/customer/components/SearchResultsList.tsx
import React from 'react';
import { AvailabilityStatus } from '../../../components/AvailabilityStatus';
import { FreshnessBadge } from '../../../components/FreshnessBadge';
import { ChevronRight, Phone, PhoneOff, Navigation, CheckCircle2, AlertTriangle, RefreshCw, SearchX, Bell, MapPin, Clock, Scale } from 'lucide-react';
import { getDirectionsRoute, sanitizePhoneNumber } from '../utils/routingUtils';
import type { NearbyPharmacyResult, SortOption } from '../types';

const SORT_LABELS: Record<SortOption, string> = {
  distance: 'Sorted by distance',
  price: 'Sorted by price',
  freshness: 'Sorted by freshness',
  availability: 'Sorted by availability',
};

interface SearchResultsListProps {
  results: NearbyPharmacyResult[];
  isLoading: boolean;
  errorMessage: string | null;
  searchQuery: string;
  medicineName?: string;
  sortBy?: SortOption;
  onRetry: () => void;
  onSelectPharmacy?: (pharmacyId: string) => void;
  onCallPharmacy?: (phone: string) => void;
  onDirections?: (pharmacy: NearbyPharmacyResult) => void;
  onSelectAlternative?: (altQuery: string) => void;
  onReportDiscrepancy?: (pharmacy: NearbyPharmacyResult) => void;
  onSubscribeAlert?: (medicineQuery: string) => void;
  comparedIds?: string[];
  onToggleCompare?: (pharmacy: NearbyPharmacyResult) => void;
}

export const SearchResultsList: React.FC<SearchResultsListProps> = ({
  results,
  isLoading,
  errorMessage,
  searchQuery,
  medicineName,
  sortBy = 'distance',
  onRetry,
  onSelectPharmacy,
  onCallPharmacy,
  onDirections,
  onSelectAlternative,
  onReportDiscrepancy,
  onSubscribeAlert,
  comparedIds = [],
  onToggleCompare,
}) => {
  // 1. Loading State
  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '36px 16px',
          backgroundColor: 'var(--color-surface-panel)',
          borderRadius: 'var(--radius-xl)',
          border: '1px solid var(--color-border-default)',
          gap: '16px',
          width: '100%',
          boxSizing: 'border-box',
        }}
      >
        <div className="spinner" aria-hidden="true" style={{ width: '36px', height: '36px' }} />
        <div style={{ textAlign: 'center' }}>
          <span style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-text-primary)', display: 'block' }}>
            Checking verified pharmacy availability...
          </span>
          <span style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginTop: '4px', display: 'block' }}>
            Matching "{searchQuery}" against nearby pharmacy stock reports
          </span>
        </div>

        {/* Skeleton placeholder cards for visual continuity */}
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '8px' }}>
          {[1, 2].map((i) => (
            <div
              key={i}
              style={{
                padding: '16px',
                borderRadius: 'var(--radius-lg)',
                border: '1px solid var(--color-border-default)',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div className="skeleton-shimmer" style={{ width: '160px', height: '16px' }} />
                <div className="skeleton-shimmer" style={{ width: '60px', height: '14px' }} />
              </div>
              <div className="skeleton-shimmer" style={{ width: '220px', height: '12px' }} />
              <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                <div className="skeleton-shimmer" style={{ width: '90px', height: '24px', borderRadius: 'var(--radius-full)' }} />
                <div className="skeleton-shimmer" style={{ width: '110px', height: '24px', borderRadius: 'var(--radius-full)' }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 2. Network / API Error State
  if (errorMessage) {
    return (
      <div
        role="alert"
        style={{
          padding: '32px 20px',
          backgroundColor: 'var(--color-surface-panel)',
          borderRadius: 'var(--radius-xl)',
          border: '1px solid rgba(180, 35, 47, 0.3)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: '14px',
        }}
      >
        <div
          style={{
            width: '48px',
            height: '48px',
            borderRadius: '50%',
            backgroundColor: 'var(--color-status-problem-bg)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--color-status-problem)',
          }}
        >
          <AlertTriangle size={24} aria-hidden="true" />
        </div>
        <div>
          <h3 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 6px 0', color: 'var(--color-text-primary)' }}>
            Unable to Load Pharmacy Availability
          </h3>
          <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', margin: 0, maxWidth: '440px' }}>
            {errorMessage}
          </p>
        </div>
        <button
          type="button"
          onClick={onRetry}
          className="btn-primary"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 18px',
            borderRadius: 'var(--radius-md)',
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
          aria-label="Retry loading nearby pharmacy availability"
        >
          <RefreshCw size={14} aria-hidden="true" />
          <span>Retry Search</span>
        </button>
      </div>
    );
  }

  // 3. Empty State (No Results Guidance)
  if (results.length === 0) {
    return (
      <div
        role="status"
        aria-live="polite"
        style={{
          padding: '40px 24px',
          backgroundColor: 'var(--color-surface-panel)',
          borderRadius: 'var(--radius-xl)',
          border: '1px solid var(--color-border-default)',
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '16px',
        }}
      >
        <div
          style={{
            width: '52px',
            height: '52px',
            borderRadius: '50%',
            backgroundColor: 'var(--color-surface-canvas)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--color-text-secondary)',
          }}
        >
          <SearchX size={26} aria-hidden="true" />
        </div>

        <div>
          <h3 style={{ fontSize: '17px', fontWeight: 700, margin: '0 0 8px 0', color: 'var(--color-text-primary)' }}>
            No nearby pharmacies reporting "{searchQuery}"
          </h3>
          <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', margin: 0, maxWidth: '460px', lineHeight: 1.5 }}>
            No participating pharmacies in this area currently report stock for this query. Stock changes throughout the day as pharmacies restock.
          </p>
        </div>

        {/* Helpful No-Results Guidance Checklist */}
        <div
          style={{
            textAlign: 'left',
            backgroundColor: 'var(--color-surface-canvas)',
            borderRadius: 'var(--radius-lg)',
            padding: '14px 18px',
            border: '1px solid var(--color-border-default)',
            maxWidth: '440px',
            width: '100%',
            boxSizing: 'border-box',
          }}
        >
          <strong style={{ fontSize: '12px', color: 'var(--color-text-primary)', display: 'block', marginBottom: '8px' }}>
            Recommended next steps:
          </strong>
          <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12px', color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
            <li>Search by generic active ingredient (e.g. <em>Paracetamol</em> instead of a specific brand).</li>
            <li>Try searching a standard dosage strength (e.g. <em>500 mg</em>).</li>
            <li>Expand your search area or check neighboring wards.</li>
          </ul>
        </div>

        {/* Restock alert trigger button */}
        {onSubscribeAlert && (
          <div style={{ marginTop: '4px' }}>
            <button
              type="button"
              onClick={() => onSubscribeAlert(searchQuery)}
              className="btn-primary"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '9px 18px',
                borderRadius: 'var(--radius-md)',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
              aria-label={`Subscribe to restock notification for ${searchQuery}`}
            >
              <Bell size={14} aria-hidden="true" />
              <span>Notify me when restocked</span>
            </button>
          </div>
        )}

        {/* Common Searches */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
          <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
            Try common medicines:
          </span>
          {['Paracetamol 500 mg', 'Amoxicillin 500 mg', 'Cetirizine 10 mg'].map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => onSelectAlternative?.(suggestion)}
              style={{
                backgroundColor: 'var(--color-surface-canvas)',
                border: '1px solid var(--color-border-default)',
                borderRadius: 'var(--radius-full)',
                padding: '4px 12px',
                fontSize: '12px',
                color: 'var(--color-action-primary)',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {suggestion}
            </button>
          ))}
        </div>
      </div>
    );
  }

  // 4. Success State (Render List of Pharmacy Results)
  const displayMedicine = medicineName || searchQuery;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px',
          padding: '0 4px',
        }}
      >
        <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
          {results.length} {results.length === 1 ? 'pharmacy' : 'pharmacies'} reporting{' '}
          <strong style={{ color: 'var(--color-text-primary)' }}>{displayMedicine}</strong>
        </span>
        <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
          {SORT_LABELS[sortBy]}
        </span>
      </div>

      {results.map((pharmacy) => (
        <article
          key={pharmacy.id}
          className="card customer-result-card"
        >
          {/* Pharmacy Name, Verification Status, Distance & Hours */}
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{ minWidth: 0, flex: '1 1 240px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h3
                  style={{
                    fontSize: '16.5px',
                    fontWeight: 700,
                    color: 'var(--color-text-primary)',
                    margin: 0,
                  }}
                >
                  {pharmacy.pharmacyName}
                </h3>

                {pharmacy.isVerified ? (
                  <span
                    className="customer-trust-badge"
                    title="Verified licensed pharmacy"
                  >
                    <CheckCircle2 size={12} aria-hidden="true" />
                    <span>Verified</span>
                  </span>
                ) : (
                  <span
                    className="pharmacy-status-pill pharmacy-status-pill--neutral"
                    style={{ padding: '2px 8px', fontSize: '11px' }}
                    title="Community submitted or unverified listing"
                  >
                    <span>Unverified</span>
                  </span>
                )}
              </div>

              <div style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginTop: '5px', display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                <MapPin size={13} color="var(--color-action-primary)" aria-hidden="true" style={{ flexShrink: 0 }} />
                <span>{pharmacy.address}</span>
              </div>

              <div
                style={{
                  fontSize: '12.5px',
                  color: 'var(--color-text-secondary)',
                  marginTop: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  flexWrap: 'wrap',
                }}
              >
                <span className="customer-distance-pill">
                  <span>{pharmacy.distanceKm} km away</span>
                </span>
                {typeof pharmacy.price === 'number' && (
                  <span className="pharmacy-pill-tag" style={{ fontWeight: 700 }}>
                    ৳{pharmacy.price.toFixed(2)} / unit
                  </span>
                )}
                {pharmacy.is24Hours && (
                  <span
                    className="pharmacy-pill-tag"
                    style={{
                      backgroundColor: 'rgba(16, 185, 129, 0.12)',
                      color: 'var(--color-status-available)',
                      fontWeight: 700,
                    }}
                  >
                    24/7 Open
                  </span>
                )}
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontWeight: 600,
                    color: pharmacy.isOpen ? 'var(--color-status-available)' : 'var(--color-status-problem)',
                  }}
                >
                  <Clock size={12} aria-hidden="true" />
                  <span>
                    {pharmacy.isOpen ? 'Open Now' : 'Closed'}
                    {pharmacy.openingHoursText ? ` (${pharmacy.openingHoursText})` : ''}
                  </span>
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {onToggleCompare && (
                <button
                  type="button"
                  onClick={() => onToggleCompare(pharmacy)}
                  className={comparedIds.includes(pharmacy.id) ? 'btn-primary' : 'btn-secondary'}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '11.5px',
                    padding: '4px 10px',
                    borderRadius: 'var(--radius-md)',
                  }}
                  aria-pressed={comparedIds.includes(pharmacy.id)}
                >
                  <Scale size={12} aria-hidden="true" />
                  <span>{comparedIds.includes(pharmacy.id) ? 'Comparing' : 'Compare'}</span>
                </button>
              )}
              {pharmacy.isDemoData && (
                <span className="pharmacy-pill-tag" style={{ fontSize: '10px', textTransform: 'uppercase' }}>
                  Demo Data
                </span>
              )}
            </div>
          </div>

          {/* Availability Status & Freshness Badge */}
          <div className="customer-status-strip">
            <AvailabilityStatus status={pharmacy.stockStatus} quantity={pharmacy.quantity} size="md" />
            <FreshnessBadge updatedAt={pharmacy.updatedAt} isStale={pharmacy.isStale} />
            {typeof pharmacy.price === 'number' && Number.isFinite(pharmacy.price) && (
              <span
                className="pharmacy-pill-tag"
                style={{ fontWeight: 700, color: 'var(--color-text-primary)' }}
              >
                ৳{pharmacy.price.toFixed(2)}
              </span>
            )}
          </div>

          {/* Action Row: Direct Call, Get Directions, & Pharmacy Details */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingTop: '10px',
              borderTop: '1px solid #e7edf2',
              flexWrap: 'wrap',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              {sanitizePhoneNumber(pharmacy.phone) ? (
                <button
                  type="button"
                  onClick={() => onCallPharmacy?.(sanitizePhoneNumber(pharmacy.phone)!)}
                  className="btn-secondary touch-target-btn"
                  style={{
                    backgroundColor: 'var(--color-surface-panel)',
                    border: '1px solid var(--color-border-default)',
                    borderRadius: 'var(--radius-md)',
                    color: 'var(--color-action-primary)',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    cursor: 'pointer',
                    padding: '8px 13px',
                    minHeight: '40px',
                  }}
                  aria-label={`Call ${pharmacy.pharmacyName} at ${pharmacy.phone}`}
                >
                  <Phone size={13} aria-hidden="true" />
                  <span>Call</span>
                </button>
              ) : (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '11.5px',
                    color: 'var(--color-text-secondary)',
                    padding: '6px 10px',
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: '#f8fafc',
                    border: '1px dashed var(--color-border-default)',
                  }}
                  title="No direct phone number reported"
                >
                  <PhoneOff size={12} aria-hidden="true" />
                  <span>No phone</span>
                </span>
              )}

              {/* Get Directions button: opens interactive map right here */}
              <button
                type="button"
                onClick={() => {
                  if (onDirections) {
                    onDirections(pharmacy);
                  } else {
                    const route = getDirectionsRoute({
                      latitude: pharmacy.latitude,
                      longitude: pharmacy.longitude,
                      address: pharmacy.address,
                      pharmacyName: pharmacy.pharmacyName,
                    });
                    window.open(route.url, '_blank', 'noopener,noreferrer');
                  }
                }}
                className="btn-secondary touch-target-btn"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  color: 'var(--color-text-secondary)',
                  padding: '8px 13px',
                  minHeight: '40px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-border-default)',
                  backgroundColor: 'var(--color-surface-panel)',
                  cursor: 'pointer',
                }}
                aria-label={`Get directions to ${pharmacy.pharmacyName}`}
              >
                <Navigation size={13} aria-hidden="true" />
                <span>Directions</span>
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => onSelectPharmacy?.(pharmacy.pharmacyId)}
                className="btn-secondary touch-target-btn"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  padding: '8px 14px',
                  minHeight: '40px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid rgba(23, 107, 135, 0.3)',
                  backgroundColor: 'var(--color-action-subtle)',
                  color: 'var(--color-action-primary)',
                  cursor: 'pointer',
                }}
                aria-label={`Reserve for pickup at ${pharmacy.pharmacyName}`}
              >
                <span>Reserve for pickup</span>
                <ChevronRight size={14} aria-hidden="true" />
              </button>

              {onReportDiscrepancy && (
                <button
                  type="button"
                  onClick={() => onReportDiscrepancy(pharmacy)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '12px',
                    color: 'var(--color-text-secondary)',
                    background: 'none',
                    border: 'none',
                    padding: '6px 8px',
                    cursor: 'pointer',
                    textDecoration: 'underline',
                  }}
                  title="Report incorrect availability or stock info"
                  aria-label={`Report availability discrepancy for ${pharmacy.pharmacyName}`}
                >
                  <AlertTriangle size={12} aria-hidden="true" />
                  <span>Report</span>
                </button>
              )}
            </div>
          </div>
        </article>
      ))}
    </div>
  );
};

