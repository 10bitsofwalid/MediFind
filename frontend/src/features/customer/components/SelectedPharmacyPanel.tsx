// frontend/src/features/customer/components/SelectedPharmacyPanel.tsx
import React, { useState } from 'react';
import { AvailabilityStatus } from '../../../components/AvailabilityStatus';
import { FreshnessBadge } from '../../../components/FreshnessBadge';
import { useAuth } from '../../../app/useAuth';
import { isValidCoordinate, sanitizePhoneNumber } from '../utils/routingUtils';
import {
  Clock,
  Phone,
  Navigation,
  CheckCircle2,
  Lock,
  Minus,
  Plus,
  AlertCircle,
  PhoneOff,
  ExternalLink,
} from 'lucide-react';
import type { NearbyPharmacyResult } from '../types';

interface SelectedPharmacyPanelProps {
  pharmacy: NearbyPharmacyResult;
  onCall: (phone: string) => void;
  onGetDirections: (pharmacy: NearbyPharmacyResult) => void;
  onReserveClick: (pharmacy: NearbyPharmacyResult, quantity: number) => void;
  isDirectionsActive?: boolean;
}

export const SelectedPharmacyPanel: React.FC<SelectedPharmacyPanelProps> = ({
  pharmacy,
  onCall,
  onGetDirections,
  onReserveClick,
  isDirectionsActive = false,
}) => {
  const { user } = useAuth();
  const [quantity, setQuantity] = useState(1);
  const [showHoursModal, setShowHoursModal] = useState(false);
  const [routingError, setRoutingError] = useState<string | null>(null);

  const isCustomerLoggedIn = user && user.role === 'CUSTOMER';
  const cleanPhone = sanitizePhoneNumber(pharmacy.phone);

  const handleDecrement = () => {
    if (quantity > 1) setQuantity(quantity - 1);
  };

  const handleIncrement = () => {
    const max = pharmacy.quantity && pharmacy.quantity > 0 ? pharmacy.quantity : 10;
    if (quantity < max) setQuantity(quantity + 1);
  };

  const isOutOfStock = pharmacy.stockStatus === 'out';
  const canReserve = pharmacy.isVerified && !isOutOfStock;

  const handleDirectionsClick = () => {
    setRoutingError(null);
    if (!isValidCoordinate(pharmacy.latitude, pharmacy.longitude)) {
      setRoutingError('Exact GPS coordinates not on file; showing approximate area on the map.');
    }
    onGetDirections(pharmacy);
  };

  return (
    <aside
      aria-label={`Selected pharmacy details for ${pharmacy.pharmacyName}`}
      className="selected-pharmacy-sticky customer-panel-card"
      style={{
        border: '1.5px solid var(--color-action-primary)',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        boxShadow: 'var(--shadow-md)',
        background: 'linear-gradient(180deg, #f5fafc 0%, #ffffff 28%)',
      }}
    >
      {/* Panel Top Label */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #e1ebf1', paddingBottom: '10px' }}>
        <span
          className="customer-kicker-pill"
          style={{ padding: '3px 10px', fontSize: '11px' }}
        >
          Selected Pharmacy
        </span>
        {pharmacy.isDemoData && (
          <span className="pharmacy-pill-tag" style={{ fontSize: '10px', textTransform: 'uppercase' }}>
            Demo Data
          </span>
        )}
      </div>

      {/* Pharmacy Header Info */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <h3
            style={{
              fontSize: '19px',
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
              title="Verified by MediFind inspection"
            >
              <CheckCircle2 size={12} aria-hidden="true" />
              <span>Verified</span>
            </span>
          ) : (
            <span className="pharmacy-status-pill pharmacy-status-pill--neutral" style={{ fontSize: '11px', padding: '2px 8px' }}>
              Unverified
            </span>
          )}
        </div>

        <div style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginTop: '5px', lineHeight: 1.45 }}>
          {pharmacy.address}
        </div>
      </div>

      {/* Availability Status & Distance */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
        <AvailabilityStatus status={pharmacy.stockStatus} quantity={pharmacy.quantity} size="md" />
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {typeof pharmacy.price === 'number' && Number.isFinite(pharmacy.price) && (
            <span className="pharmacy-pill-tag" style={{ fontWeight: 700, color: 'var(--color-text-primary)' }}>
              ৳{pharmacy.price.toFixed(2)}
            </span>
          )}
          <span className="customer-distance-pill">
            {pharmacy.distanceKm} km away
          </span>
        </div>
      </div>

      {/* Freshness & Operating Hours */}
      <div
        className="customer-status-strip"
        style={{
          flexDirection: 'column',
          alignItems: 'stretch',
          fontSize: '12.5px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--color-text-secondary)', fontWeight: 500 }}>Data freshness:</span>
          <FreshnessBadge updatedAt={pharmacy.updatedAt} isStale={pharmacy.isStale} />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--color-text-secondary)', fontWeight: 500 }}>Operating schedule:</span>
          <span style={{ fontWeight: 600, color: pharmacy.isOpen ? 'var(--color-status-available)' : 'var(--color-status-problem)' }}>
            {pharmacy.isOpen ? 'Open Now' : 'Closed'}
            {pharmacy.openingHoursText ? ` (${pharmacy.openingHoursText})` : ''}
          </span>
        </div>
      </div>

      {/* Quantity Selector */}
      <div>
        <label
          htmlFor="reserve-qty-selector"
          style={{
            display: 'block',
            fontSize: '11.5px',
            fontWeight: 700,
            color: 'var(--color-text-secondary)',
            marginBottom: '6px',
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
          }}
        >
          Quantity
        </label>
        <div
          id="reserve-qty-selector"
          className="inventory-qty-group"
        >
          <button
            type="button"
            onClick={handleDecrement}
            disabled={quantity <= 1 || isOutOfStock}
            className="inventory-stepper-btn"
            style={{
              border: 'none',
              backgroundColor: 'transparent',
              cursor: quantity <= 1 || isOutOfStock ? 'not-allowed' : 'pointer',
            }}
            aria-label="Decrease medicine hold quantity"
          >
            <Minus size={14} />
          </button>
          <span
            style={{
              padding: '0 16px',
              fontSize: '15px',
              fontWeight: 700,
              fontVariantNumeric: 'tabular-nums',
              color: 'var(--color-text-primary)',
            }}
          >
            {quantity}
          </span>
          <button
            type="button"
            onClick={handleIncrement}
            disabled={isOutOfStock}
            className="inventory-stepper-btn"
            style={{
              border: 'none',
              backgroundColor: 'transparent',
              cursor: isOutOfStock ? 'not-allowed' : 'pointer',
            }}
            aria-label="Increase medicine hold quantity"
          >
            <Plus size={14} />
          </button>
        </div>
      </div>

      {/* Reserve for Pickup Button (Sign-in & Verified Pharmacy gated) */}
      <div>
        <button
          type="button"
          onClick={() => onReserveClick(pharmacy, quantity)}
          disabled={!canReserve}
          className="btn-primary"
          style={{
            width: '100%',
            padding: '12px 18px',
            borderRadius: 'var(--radius-md)',
            fontSize: '14px',
            fontWeight: 600,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            cursor: !canReserve ? 'not-allowed' : 'pointer',
          }}
          aria-label={`Reserve ${quantity} units for pickup at ${pharmacy.pharmacyName}`}
        >
          {!isCustomerLoggedIn && canReserve && <Lock size={15} aria-hidden="true" />}
          <span>
            {!pharmacy.isVerified
              ? 'Verification Pending'
              : isOutOfStock
              ? 'Out of Stock'
              : 'Reserve for pickup'}
          </span>
        </button>

        {!pharmacy.isVerified ? (
          <span
            style={{
              display: 'block',
              marginTop: '6px',
              fontSize: '11px',
              color: 'var(--color-text-secondary)',
              textAlign: 'center',
            }}
          >
            Pickup holds are only available at verified pharmacies.
          </span>
        ) : !isCustomerLoggedIn ? (
          <span
            style={{
              display: 'block',
              marginTop: '6px',
              fontSize: '11px',
              color: 'var(--color-text-secondary)',
              textAlign: 'center',
            }}
          >
            Sign in is required to create a short hold.
          </span>
        ) : null}
      </div>

      {/* Action Buttons: Get Directions & Call (with graceful fallback) */}
      <div style={{ display: 'flex', gap: '8px', paddingTop: '4px', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={handleDirectionsClick}
          className="btn-secondary"
          aria-pressed={isDirectionsActive}
          style={{
            flex: 1,
            minWidth: '120px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            padding: '10px 14px',
            borderRadius: 'var(--radius-md)',
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer',
            borderColor: isDirectionsActive ? 'var(--color-action-primary)' : undefined,
            backgroundColor: isDirectionsActive ? 'var(--color-action-subtle)' : undefined,
            color: isDirectionsActive ? 'var(--color-action-primary)' : undefined,
          }}
          aria-label={`Show in-app map directions to ${pharmacy.pharmacyName}`}
        >
          <Navigation size={14} aria-hidden="true" />
          <span>{isDirectionsActive ? 'View route map' : 'Get directions'}</span>
        </button>

        {cleanPhone ? (
          <button
            type="button"
            onClick={() => onCall(cleanPhone)}
            className="btn-secondary"
            style={{
              flex: 1,
              minWidth: '120px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              padding: '10px 14px',
              borderRadius: 'var(--radius-md)',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
            aria-label={`Call ${pharmacy.pharmacyName} at ${cleanPhone}`}
          >
            <Phone size={14} aria-hidden="true" />
            <span>Call pharmacy</span>
          </button>
        ) : (
          <div
            style={{
              flex: 1,
              minWidth: '120px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              fontSize: '12px',
              color: 'var(--color-text-muted)',
              backgroundColor: 'var(--color-surface-canvas)',
              border: '1px dashed var(--color-border-default)',
            }}
            aria-label="Phone number not listed for this pharmacy"
          >
            <PhoneOff size={14} aria-hidden="true" />
            <span>No phone listed</span>
          </div>
        )}
      </div>

      {/* Routing notification / fallback banner if coordinates missing */}
      {routingError && (
        <div
          role="status"
          style={{
            fontSize: '11px',
            color: 'var(--color-status-caution, #b45309)',
            backgroundColor: 'var(--color-surface-warning, #fffbeb)',
            padding: '8px 10px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--color-status-caution, #f59e0b)',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <ExternalLink size={12} aria-hidden="true" />
          <span>{routingError}</span>
        </div>
      )}

      {/* Quick link to view hours breakdown */}
      <div style={{ textAlign: 'center', fontSize: '12px' }}>
        <button
          type="button"
          onClick={() => setShowHoursModal(!showHoursModal)}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--color-action-primary)',
            fontSize: '12px',
            cursor: 'pointer',
            textDecoration: 'underline',
            padding: '4px',
          }}
          aria-expanded={showHoursModal}
        >
          {showHoursModal ? 'Hide operating hours' : 'View weekly schedule'}
        </button>
      </div>

      {/* Inline schedule breakdown toggle */}
      {showHoursModal && (
        <div
          style={{
            padding: '12px',
            backgroundColor: 'var(--color-surface-canvas)',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border-default)',
            fontSize: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
          role="region"
          aria-label="Weekly operating schedule"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}>
            <Clock size={14} aria-hidden="true" />
            <span>Operating Schedule</span>
          </div>
          <div style={{ color: 'var(--color-text-secondary)', lineHeight: 1.4 }}>
            {pharmacy.openingHoursText || 'Standard daily hours: 09:00 AM - 10:00 PM'}
          </div>
        </div>
      )}

      {/* Clinical Disclaimer */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: '8px',
          fontSize: '11px',
          color: 'var(--color-text-muted)',
          backgroundColor: 'var(--color-surface-canvas)',
          padding: '10px 12px',
          borderRadius: 'var(--radius-md)',
          lineHeight: '1.4',
        }}
      >
        <AlertCircle size={14} style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
        <span>
          MediFind facilitates availability verification. Prices, prescriptions, and exact dispense decisions are governed strictly by the dispensing pharmacy.
        </span>
      </div>
    </aside>
  );
};
