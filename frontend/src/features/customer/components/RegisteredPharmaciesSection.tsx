// frontend/src/features/customer/components/RegisteredPharmaciesSection.tsx
import React, { useState, useEffect, useMemo, useRef, Suspense, lazy } from 'react';
import { Link } from 'react-router-dom';
import {
  medicineService,
  type PublicPharmacyProfile,
  type PublicPharmacyProfileDetail,
} from '../../../services/medicineService';
import { AvailabilityStatus } from '../../../components/AvailabilityStatus';
import { FreshnessBadge } from '../../../components/FreshnessBadge';
import { PharmacyReviewsSection } from './PharmacyReviewsSection';
import { useRealtime } from '../../../app/useRealtime';
import { useGeolocation } from '../hooks/useGeolocation';
import { resolveAreaCoordinates } from '../utils/geoUtils';
import { sanitizePhoneNumber } from '../utils/routingUtils';
import {
  Building2,
  CheckCircle2,
  Clock,
  MapPin,
  Phone,
  PhoneOff,
  Navigation,
  Search,
  ShieldCheck,
  FileBadge2,
  Pill,
  X,
  Loader,
} from 'lucide-react';
import type { NearbyPharmacyResult } from '../types';

const CustomerMapView = lazy(() =>
  import('./CustomerMapView').then((m) => ({ default: m.CustomerMapView }))
);

interface RegisteredPharmaciesSectionProps {
  initialPharmacyId?: string | null;
  areaHint?: string;
  originCoords?: { lat: number; lng: number };
  onCallPharmacy: (phone: string) => void;
  onInspectMedicine: (medicineIdOrName: string) => void;
}

const DAY_LABELS: Array<{ key: string; label: string }> = [
  { key: 'monday', label: 'Mon' },
  { key: 'tuesday', label: 'Tue' },
  { key: 'wednesday', label: 'Wed' },
  { key: 'thursday', label: 'Thu' },
  { key: 'friday', label: 'Fri' },
  { key: 'saturday', label: 'Sat' },
  { key: 'sunday', label: 'Sun' },
];

export const RegisteredPharmaciesSection: React.FC<RegisteredPharmaciesSectionProps> = ({
  initialPharmacyId,
  areaHint,
  originCoords,
  onCallPharmacy,
  onInspectMedicine,
}) => {
  const [pharmacies, setPharmacies] = useState<PublicPharmacyProfile[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [selectedPharmacyId, setSelectedPharmacyId] = useState<string | null>(
    initialPharmacyId || null
  );
  const [profileDetail, setProfileDetail] = useState<PublicPharmacyProfileDetail | null>(null);
  const [isListLoading, setIsListLoading] = useState(true);
  const [isProfileLoading, setIsProfileLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showProfileMap, setShowProfileMap] = useState(false);
  const mapSectionRef = useRef<HTMLDivElement>(null);
  const geo = useGeolocation();
  const { subscribe, subscribeReconnect } = useRealtime();

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setIsListLoading(true);
      setErrorMessage(null);
      try {
        const list = await medicineService.listRegisteredPharmacies();
        if (!active) return;
        setPharmacies(list);
        if (list.length > 0) {
          setSelectedPharmacyId((prev) => {
            if (prev && list.some((p) => p.id === prev)) return prev;
            if (initialPharmacyId && list.some((p) => p.id === initialPharmacyId)) {
              return initialPharmacyId;
            }
            return list[0].id;
          });
        }
      } catch (err: unknown) {
        if (!active) return;
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to load registered pharmacies.'
        );
      } finally {
        if (active) setIsListLoading(false);
      }
    }, 0);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [initialPharmacyId]);

  useEffect(() => {
    if (!selectedPharmacyId) return;
    let active = true;
    const timer = setTimeout(async () => {
      setIsProfileLoading(true);
      try {
        const detail = await medicineService.getRegisteredPharmacyProfile(selectedPharmacyId);
        if (active) {
          setProfileDetail(detail);
        }
      } catch {
        if (active) {
          setProfileDetail(null);
        }
      } finally {
        if (active) setIsProfileLoading(false);
      }
    }, 0);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [selectedPharmacyId]);

  useEffect(() => {
    const refreshRegisteredSilently = () => {
      void medicineService
        .listRegisteredPharmacies()
        .then((list) => setPharmacies(list))
        .catch(() => undefined);
      if (selectedPharmacyId) {
        void medicineService
          .getRegisteredPharmacyProfile(selectedPharmacyId)
          .then((detail) => setProfileDetail(detail))
          .catch(() => undefined);
      }
    };

    const unsub = subscribe(
      ['pharmacy.status_changed', 'pharmacy.updated', 'inventory.updated', 'review.updated'],
      refreshRegisteredSilently
    );
    const unsubReconnect = subscribeReconnect(refreshRegisteredSilently);
    return () => {
      unsub();
      unsubReconnect();
    };
  }, [selectedPharmacyId, subscribe, subscribeReconnect]);

  const filteredPharmacies = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return pharmacies.filter((p) => {
      if (verifiedOnly && !p.isVerified) return false;
      if (!q) return true;
      return `${p.name} ${p.address} ${p.formattedAddress} ${p.area || ''} ${p.city || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [pharmacies, searchTerm, verifiedOnly]);

  const activeProfile =
    profileDetail?.pharmacy ||
    pharmacies.find((p) => p.id === selectedPharmacyId) ||
    null;

  const hasGps = geo.latitude !== null && geo.longitude !== null;
  const routeOrigin = useMemo(() => {
    if (hasGps && geo.latitude !== null && geo.longitude !== null) {
      return { lat: geo.latitude, lng: geo.longitude };
    }
    if (originCoords) return originCoords;
    return resolveAreaCoordinates(areaHint);
  }, [hasGps, geo.latitude, geo.longitude, originCoords, areaHint]);

  const originLabel = hasGps
    ? geo.locationName || (geo.isResolvingName ? 'Detecting your location...' : 'Current Location (GPS)')
    : areaHint || 'Dhanmondi, Dhaka';

  const mapPharmacies: NearbyPharmacyResult[] = useMemo(
    () =>
      pharmacies.map((p) => ({
        id: p.id,
        pharmacyId: p.id,
        pharmacyName: p.name,
        isVerified: p.isVerified,
        address: p.formattedAddress || p.address,
        phone: p.phone,
        latitude: p.latitude,
        longitude: p.longitude,
        distanceKm: 0,
        isOpen: p.isOpen,
        openingHoursText: p.openingHoursText,
        stockStatus: p.isVerified ? 'available' : 'unverified',
        updatedAt: new Date().toISOString(),
        isStale: false,
        medicineId: '',
        medicineName: 'Registered Pharmacy',
        genericName: '',
        strength: '',
        form: '',
        isDemoData: p.isDemoData,
      })),
    [pharmacies]
  );

  const activeMapDestination = useMemo(
    () =>
      activeProfile
        ? mapPharmacies.find((m) => m.pharmacyId === activeProfile.id) || null
        : null,
    [activeProfile, mapPharmacies]
  );

  const cleanPhone = activeProfile ? sanitizePhoneNumber(activeProfile.phone) : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Directory Filter & Search Header */}
      <section
        aria-label="Search registered pharmacies"
        className="card customer-panel-card"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
          padding: '16px 18px',
        }}
      >
        <div style={{ position: 'relative', flex: '1 1 260px', minWidth: 0 }}>
          <Search
            size={16}
            style={{
              position: 'absolute',
              left: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--color-text-secondary)',
              pointerEvents: 'none',
            }}
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search registered pharmacies by name or area..."
            aria-label="Search registered pharmacies by name or area"
            className="medifind-input"
            style={{
              padding: '9px 14px 9px 36px',
              backgroundColor: 'var(--color-surface-canvas)',
            }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setVerifiedOnly((v) => !v)}
            aria-pressed={verifiedOnly}
            className={`customer-quick-chip${verifiedOnly ? ' is-active' : ''}`}
            style={{
              minHeight: '38px',
              padding: '6px 12px',
              borderColor: verifiedOnly ? 'var(--color-action-primary)' : undefined,
              backgroundColor: verifiedOnly ? 'var(--color-action-subtle)' : undefined,
            }}
          >
            <ShieldCheck size={14} color="var(--color-action-primary)" aria-hidden="true" />
            <span>Verified only</span>
          </button>

          <span className="pharmacy-pill-tag" style={{ borderRadius: 'var(--radius-full)' }}>
            {filteredPharmacies.length}{' '}
            {filteredPharmacies.length === 1 ? 'pharmacy' : 'pharmacies'} registered
          </span>
        </div>
      </section>

      {errorMessage && (
        <div role="alert" className="customer-panel-card" style={{ color: 'var(--color-status-problem)' }}>
          {errorMessage}
        </div>
      )}

      {/* 2-Column Layout: Registered Pharmacies List + Selected Pharmacy Profile */}
      <div className="detail-columns-layout">
        {/* Left Column: Registered Pharmacies List */}
        <section aria-label="Registered pharmacies list" style={{ minWidth: 0 }}>
          {isListLoading ? (
            <div className="customer-panel-card" style={{ padding: '28px', textAlign: 'center' }}>
              <div className="spinner" style={{ margin: '0 auto 10px' }} aria-hidden="true" />
              <span style={{ fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                Loading registered pharmacies...
              </span>
            </div>
          ) : filteredPharmacies.length === 0 ? (
            <div className="customer-panel-card" style={{ padding: '32px 18px', textAlign: 'center' }}>
              <Building2 size={28} color="var(--color-text-secondary)" style={{ margin: '0 auto 8px' }} />
              <p style={{ margin: 0, fontSize: '14px', color: 'var(--color-text-secondary)' }}>
                No registered pharmacies match "{searchTerm}".
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {filteredPharmacies.map((pharmacy) => {
                const isSelected = activeProfile?.id === pharmacy.id;
                return (
                  <article
                    key={pharmacy.id}
                    className={`card customer-result-card${isSelected ? ' is-selected' : ''}`}
                    style={{
                      padding: '16px 18px',
                      display: 'flex',
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ flex: '1 1 230px', minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '15.5px', color: 'var(--color-text-primary)' }}>
                          {pharmacy.name}
                        </strong>
                        {pharmacy.isVerified ? (
                          <span className="customer-trust-badge">
                            <CheckCircle2 size={11} aria-hidden="true" />
                            <span>Verified</span>
                          </span>
                        ) : (
                          <span
                            className="pharmacy-status-pill pharmacy-status-pill--neutral"
                            style={{ fontSize: '11px', padding: '2px 8px' }}
                          >
                            Pending Verification
                          </span>
                        )}
                      </div>

                      <div
                        style={{
                          fontSize: '13px',
                          color: 'var(--color-text-secondary)',
                          marginTop: '5px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '5px',
                        }}
                      >
                        <MapPin size={13} color="var(--color-action-primary)" aria-hidden="true" />
                        <span>{pharmacy.formattedAddress || pharmacy.address}</span>
                      </div>

                      <div
                        style={{
                          fontSize: '12px',
                          marginTop: '6px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          color: pharmacy.isOpen
                            ? 'var(--color-status-available)'
                            : 'var(--color-status-problem)',
                          fontWeight: 600,
                        }}
                      >
                        <Clock size={12} aria-hidden="true" />
                        <span>
                          {pharmacy.isOpen ? 'Open Now' : 'Closed'} • {pharmacy.openingHoursText}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPharmacyId(pharmacy.id);
                      }}
                      className={isSelected ? 'btn-primary' : 'btn-secondary'}
                      style={{
                        padding: '8px 14px',
                        minHeight: '40px',
                        borderRadius: 'var(--radius-md)',
                        border: isSelected ? 'none' : '1px solid var(--color-border-default)',
                        backgroundColor: isSelected
                          ? 'var(--color-action-primary)'
                          : 'var(--color-surface-panel)',
                        color: isSelected ? '#ffffff' : 'var(--color-text-primary)',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {isSelected ? 'Viewing Profile' : 'View Profile'}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Column: Selected Pharmacy Profile */}
        {activeProfile && (
          <aside
            aria-label={`Pharmacy profile for ${activeProfile.name}`}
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
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottom: '1px solid #e1ebf1',
                paddingBottom: '10px',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              <span className="customer-kicker-pill" style={{ padding: '3px 10px', fontSize: '11px' }}>
                Pharmacy Profile
              </span>
              {activeProfile.isDemoData && (
                <span className="pharmacy-pill-tag" style={{ fontSize: '10px', textTransform: 'uppercase' }}>
                  Demo Data
                </span>
              )}
            </div>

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
                  {activeProfile.name}
                </h3>
                {activeProfile.isVerified ? (
                  <span className="customer-trust-badge">
                    <CheckCircle2 size={12} aria-hidden="true" />
                    <span>Verified Licensed Pharmacy</span>
                  </span>
                ) : (
                  <span
                    className="pharmacy-status-pill pharmacy-status-pill--neutral"
                    style={{ fontSize: '11px', padding: '2px 8px' }}
                  >
                    Pending Verification
                  </span>
                )}
              </div>

              <p style={{ margin: '6px 0 0', fontSize: '13px', color: 'var(--color-text-secondary)', lineHeight: 1.45 }}>
                {activeProfile.formattedAddress || activeProfile.address}
              </p>
              {(activeProfile.area || activeProfile.city) && (
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '8px' }}>
                  {activeProfile.area && (
                    <span className="pharmacy-pill-tag">Area: {activeProfile.area}</span>
                  )}
                  {activeProfile.city && (
                    <span className="pharmacy-pill-tag">City: {activeProfile.city}</span>
                  )}
                </div>
              )}
            </div>

            {/* Regulatory & Operating Schedule Info */}
            <div
              className="customer-status-strip"
              style={{ flexDirection: 'column', alignItems: 'stretch', gap: '8px', fontSize: '12.5px' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ color: 'var(--color-text-secondary)', fontWeight: 500 }}>Status:</span>
                <span
                  style={{
                    fontWeight: 600,
                    color: activeProfile.isOpen
                      ? 'var(--color-status-available)'
                      : 'var(--color-status-problem)',
                  }}
                >
                  {activeProfile.isOpen ? 'Open Now' : 'Closed'} ({activeProfile.openingHoursText})
                </span>
              </div>

              {activeProfile.isVerified && activeProfile.licenseNo && (
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                  <span
                    style={{
                      color: 'var(--color-text-secondary)',
                      fontWeight: 500,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                    }}
                  >
                    <FileBadge2 size={13} aria-hidden="true" />
                    <span>License:</span>
                  </span>
                  <span style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>
                    {activeProfile.licenseNo}
                    {activeProfile.issuingAuthority ? ` (${activeProfile.issuingAuthority})` : ''}
                  </span>
                </div>
              )}
            </div>

            {/* Structured Weekly Opening Hours if present */}
            {activeProfile.structuredHours && (
              <div
                style={{
                  backgroundColor: 'var(--color-surface-canvas)',
                  borderRadius: 'var(--radius-md)',
                  padding: '10px 12px',
                  border: '1px solid var(--color-border-default)',
                  fontSize: '12px',
                }}
              >
                <div style={{ fontWeight: 700, color: 'var(--color-text-primary)', marginBottom: '6px' }}>
                  Weekly Schedule
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '4px 12px' }}>
                  {DAY_LABELS.map(({ key, label }) => {
                    const slot = activeProfile.structuredHours?.[key];
                    const isClosed =
                      slot?.closed === true ||
                      (typeof slot?.isOpen === 'boolean' && slot.isOpen === false);
                    const text = !slot
                      ? '—'
                      : isClosed
                        ? 'Closed'
                        : slot.is24Hours
                          ? '24 Hours'
                          : `${slot.openTime || slot.open || '09:00'} – ${slot.closeTime || slot.close || '21:00'}`;
                    return (
                      <div key={key} style={{ display: 'flex', justifyContent: 'space-between', gap: '6px' }}>
                        <span style={{ color: 'var(--color-text-secondary)', fontWeight: 600 }}>{label}:</span>
                        <span style={{ color: 'var(--color-text-primary)' }}>{text}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Profile Actions: In-app Map Directions & Call */}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => {
                  setShowProfileMap(true);
                  window.setTimeout(() => {
                    mapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                  }, 80);
                }}
                className="btn-primary"
                style={{
                  flex: 1,
                  minWidth: '140px',
                  padding: '10px 14px',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '13px',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  cursor: 'pointer',
                }}
              >
                <Navigation size={14} aria-hidden="true" />
                <span>Map &amp; Directions</span>
              </button>

              {cleanPhone ? (
                <button
                  type="button"
                  onClick={() => onCallPharmacy(cleanPhone)}
                  className="btn-secondary"
                  style={{
                    flex: 1,
                    minWidth: '130px',
                    padding: '10px 14px',
                    borderRadius: 'var(--radius-md)',
                    fontSize: '13px',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                  }}
                >
                  <Phone size={14} aria-hidden="true" />
                  <span>Call ({cleanPhone})</span>
                </button>
              ) : (
                <div
                  style={{
                    flex: 1,
                    minWidth: '130px',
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
                >
                  <PhoneOff size={14} aria-hidden="true" />
                  <span>No phone listed</span>
                </div>
              )}
            </div>

            {/* Pharmacy Reported Medicines Inventory */}
            <div style={{ borderTop: '1px solid #e1ebf1', paddingTop: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                <strong style={{ fontSize: '13px', color: 'var(--color-text-primary)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <Pill size={14} color="var(--color-action-primary)" aria-hidden="true" />
                  <span>Reported Medicines Stock</span>
                </strong>
                {isProfileLoading && (
                  <span style={{ fontSize: '11px', color: 'var(--color-text-secondary)' }}>Updating...</span>
                )}
              </div>

              {!profileDetail || profileDetail.inventory.length === 0 ? (
                <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
                  No stock reports posted by this pharmacy yet.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '280px', overflowY: 'auto' }}>
                  {profileDetail.inventory.map((item) => (
                    <div
                      key={`${item.medicineId}-${item.medicineName}`}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 'var(--radius-md)',
                        backgroundColor: 'var(--color-surface-canvas)',
                        border: '1px solid var(--color-border-default)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ minWidth: 0, flex: '1 1 160px' }}>
                        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                          {item.medicineName}
                        </div>
                        <div style={{ fontSize: '11.5px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                          {item.genericName}
                          {item.strength ? ` • ${item.strength}` : ''}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '6px', flexWrap: 'wrap' }}>
                          <AvailabilityStatus status={item.stockStatus} quantity={item.quantity} size="sm" />
                          <FreshnessBadge updatedAt={item.updatedAt} isStale={item.isStale} />
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => onInspectMedicine(item.medicineId || item.medicineName)}
                          className="customer-quick-chip"
                          style={{ minHeight: '32px', padding: '4px 10px', fontSize: '11.5px' }}
                        >
                          Medicine info
                        </button>
                        {item.stockStatus !== 'out' && (
                          <Link
                            to={`/reserve/${encodeURIComponent(activeProfile.id)}?q=${encodeURIComponent(
                              item.medicineName
                            )}&medicineId=${encodeURIComponent(item.medicineId)}`}
                            className="btn-primary"
                            style={{
                              minHeight: '32px',
                              padding: '4px 10px',
                              fontSize: '11.5px',
                              fontWeight: 600,
                              borderRadius: 'var(--radius-full)',
                              textDecoration: 'none',
                              display: 'inline-flex',
                              alignItems: 'center',
                            }}
                          >
                            Reserve pickup
                          </Link>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <PharmacyReviewsSection
                pharmacyId={activeProfile.id}
                pharmacyName={activeProfile.name}
              />
            </div>
          </aside>
        )}
      </div>

      {/* In-App Pharmacy Location & Route Map */}
      {showProfileMap && activeMapDestination && (
        <section
          ref={mapSectionRef}
          aria-label={`Location and directions map for ${activeMapDestination.pharmacyName}`}
          className="card customer-panel-card animate-drawer-in"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            border: '1.5px solid var(--color-action-primary)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                Directions to {activeMapDestination.pharmacyName}
              </h3>
              <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                Starting from: {originLabel}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {!hasGps && (
                <button
                  type="button"
                  onClick={() => geo.requestLocation()}
                  disabled={geo.isLoading}
                  className="btn-secondary"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 12px',
                    minHeight: '36px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--color-border-default)',
                    backgroundColor: 'var(--color-surface-panel)',
                    color: 'var(--color-action-primary)',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: geo.isLoading ? 'wait' : 'pointer',
                  }}
                >
                  {geo.isLoading ? (
                    <>
                      <Loader size={13} className="spin" aria-hidden="true" />
                      <span>Locating...</span>
                    </>
                  ) : (
                    <>
                      <Navigation size={13} aria-hidden="true" />
                      <span>Use my GPS</span>
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowProfileMap(false)}
                className="btn-secondary"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '6px 12px',
                  minHeight: '36px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-border-default)',
                  backgroundColor: 'var(--color-surface-panel)',
                  color: 'var(--color-text-secondary)',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <X size={14} aria-hidden="true" />
                <span>Close map</span>
              </button>
            </div>
          </div>

          <Suspense
            fallback={
              <div
                className="skeleton-shimmer responsive-map-frame"
                style={{ width: '100%', borderRadius: 'var(--radius-lg)' }}
              />
            }
          >
            <CustomerMapView
              results={mapPharmacies}
              selectedPharmacyId={activeMapDestination.pharmacyId}
              onSelectPharmacy={(id) => setSelectedPharmacyId(id)}
              onViewPharmacyDetails={(id) => setSelectedPharmacyId(id)}
              onGetDirections={(p) => setSelectedPharmacyId(p.pharmacyId)}
              onCallPharmacy={onCallPharmacy}
              centerLatitude={routeOrigin.lat}
              centerLongitude={routeOrigin.lng}
              userLocation={routeOrigin}
              originLabel={originLabel}
              activeRouteDestination={activeMapDestination}
              onClearRoute={() => setShowProfileMap(false)}
              height="clamp(340px, 52vh, 460px)"
            />
          </Suspense>
        </section>
      )}
    </div>
  );
};
