// frontend/src/features/customer/ReservePickupPage.tsx
import React, { useState, useEffect, useMemo, useRef, Suspense, lazy } from 'react';
import { useParams, useSearchParams, useLocation, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../../app/useAuth';
import { medicineService, type MedicineCatalogueDetails } from '../../services/medicineService';
import { reservationService, type ReservationRecord } from './services/reservationService';
import { AvailabilityStatus } from '../../components/AvailabilityStatus';
import { FreshnessBadge } from '../../components/FreshnessBadge';
import { DisclaimerBanner } from '../../components/DisclaimerBanner';
import { ReportDiscrepancyModal } from './components/ReportDiscrepancyModal';
import { useGeolocation } from './hooks/useGeolocation';
import { resolveAreaCoordinates } from './utils/geoUtils';
import { sanitizePhoneNumber } from './utils/routingUtils';
import { downloadReservationReceipt } from './utils/receiptUtils';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  Lock,
  MapPin,
  Minus,
  Navigation,
  Phone,
  PhoneOff,
  Pill,
  Plus,
  Printer,
  ShieldCheck,
  AlertTriangle,
  Loader,
  X,
} from 'lucide-react';
import type { NearbyPharmacyResult } from './types';

const CustomerMapView = lazy(() =>
  import('./components/CustomerMapView').then((m) => ({ default: m.CustomerMapView }))
);

interface ReserveLocationState {
  pharmacy?: NearbyPharmacyResult;
  medicine?: MedicineCatalogueDetails | null;
}

export const ReservePickupPage: React.FC = () => {
  const { pharmacyId } = useParams<{ pharmacyId: string }>();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const geo = useGeolocation();

  const routeState = (location.state as ReserveLocationState | null) || null;
  const queryParam = searchParams.get('q') || routeState?.pharmacy?.medicineName || 'Paracetamol 500 mg';
  const medicineIdParam = searchParams.get('medicineId') || routeState?.pharmacy?.medicineId || '';
  const areaParam = searchParams.get('area') || 'Dhanmondi, Dhaka';
  const latRaw = searchParams.get('lat');
  const lngRaw = searchParams.get('lng');
  const parsedLat = latRaw !== null ? Number(latRaw) : Number.NaN;
  const parsedLng = lngRaw !== null ? Number(lngRaw) : Number.NaN;
  const latParam = Number.isFinite(parsedLat) ? parsedLat : undefined;
  const lngParam = Number.isFinite(parsedLng) ? parsedLng : undefined;

  const [pharmacy, setPharmacy] = useState<NearbyPharmacyResult | null>(
    routeState?.pharmacy || null
  );
  const [allNearbyPharmacies, setAllNearbyPharmacies] = useState<NearbyPharmacyResult[]>(
    routeState?.pharmacy ? [routeState.pharmacy] : []
  );
  const [medicine, setMedicine] = useState<MedicineCatalogueDetails | null>(
    routeState?.medicine || null
  );
  const [isLoading, setIsLoading] = useState<boolean>(!routeState?.pharmacy);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Reservation form state
  const [quantity, setQuantity] = useState<number>(1);
  const [customerName, setCustomerName] = useState<string>(user?.name || '');
  const [prevUserName, setPrevUserName] = useState<string>(user?.name || '');
  if ((user?.name || '') !== prevUserName) {
    setPrevUserName(user?.name || '');
    if (!customerName && user?.name) {
      setCustomerName(user.name);
    }
  }
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdReservation, setCreatedReservation] = useState<ReservationRecord | null>(null);

  // Aux UI state
  const [showDirectionsMap, setShowDirectionsMap] = useState<boolean>(false);
  const [reportingOpen, setReportingOpen] = useState<boolean>(false);
  const [activeCallNumber, setActiveCallNumber] = useState<string | null>(null);
  const mapSectionRef = useRef<HTMLElement>(null);

  const isCustomerLoggedIn = Boolean(user && user.role === 'CUSTOMER');

  useEffect(() => {
    if (routeState?.pharmacy) {
      return;
    }

    let active = true;
    const timer = setTimeout(async () => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const { medicine: med, results } = await medicineService.searchNearbyPharmacies({
          query: queryParam,
          area: areaParam,
          latitude: latParam,
          longitude: lngParam,
          radiusKm: 25,
        });
        if (!active) return;

        setMedicine(med);
        setAllNearbyPharmacies(results);

        let matched = pharmacyId
          ? results.find((p) => p.pharmacyId === pharmacyId || p.id === pharmacyId) || null
          : results[0] || null;

        if (!matched && pharmacyId) {
          const profileDetail = await medicineService.getRegisteredPharmacyProfile(pharmacyId);
          if (!active) return;
          if (profileDetail) {
            const p = profileDetail.pharmacy;
            const matchedInv = profileDetail.inventory.find(
              (item) =>
                (medicineIdParam && item.medicineId === medicineIdParam) ||
                item.medicineName.toLowerCase().includes(queryParam.toLowerCase()) ||
                item.genericName.toLowerCase().includes(queryParam.toLowerCase())
            );
            matched = {
              id: `res_${p.id}_${medicineIdParam || med?.id || 'med'}`,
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
              stockStatus: matchedInv?.stockStatus || (p.isVerified ? 'available' : 'unverified'),
              quantity: matchedInv?.quantity,
              updatedAt: matchedInv?.updatedAt || new Date().toISOString(),
              isStale: matchedInv?.isStale || !p.isVerified,
              medicineId: matchedInv?.medicineId || medicineIdParam || med?.id || 'med-custom',
              medicineName: matchedInv?.medicineName || med?.name || queryParam,
              genericName: matchedInv?.genericName || med?.genericName || '',
              strength: matchedInv?.strength || med?.strength || '',
              form: matchedInv?.form || med?.form || '',
              isDemoData: p.isDemoData,
            };
          }
        }

        if (!matched) {
          setLoadError('The requested pharmacy could not be found.');
        } else {
          setPharmacy(matched);
        }
      } catch (err: unknown) {
        if (!active) return;
        setLoadError(
          err instanceof Error ? err.message : 'Unable to load pharmacy reservation gateway.'
        );
      } finally {
        if (active) setIsLoading(false);
      }
    }, 0);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [routeState?.pharmacy, pharmacyId, queryParam, medicineIdParam, areaParam, latParam, lngParam]);

  useEffect(() => {
    if (pharmacy) {
      document.title = `Reserve Pickup at ${pharmacy.pharmacyName} | MediFind`;
    } else {
      document.title = 'Reserve Medicine Pickup | MediFind';
    }
  }, [pharmacy]);

  const hasGps = geo.latitude !== null && geo.longitude !== null;
  const routeOrigin = useMemo<{ lat: number; lng: number }>(() => {
    if (hasGps && geo.latitude !== null && geo.longitude !== null) {
      return { lat: geo.latitude, lng: geo.longitude };
    }
    if (latParam !== undefined && lngParam !== undefined) {
      return { lat: latParam, lng: lngParam };
    }
    return resolveAreaCoordinates(areaParam);
  }, [hasGps, geo.latitude, geo.longitude, latParam, lngParam, areaParam]);

  const originDisplayLabel = hasGps
    ? geo.locationName || (geo.isResolvingName ? 'Detecting your location...' : 'Current Location (GPS)')
    : areaParam;

  const backToSearchUrl = useMemo(() => {
    const params = new URLSearchParams();
    if (queryParam) params.set('q', queryParam);
    if (areaParam) params.set('area', areaParam);
    return `/search?${params.toString()}`;
  }, [queryParam, areaParam]);

  const currentReturnPath = `${location.pathname}${location.search}`;
  const loginRedirectUrl = `/login?reason=reservation_required&returnTo=${encodeURIComponent(
    currentReturnPath
  )}`;

  const maxQuantity =
    pharmacy?.quantity && pharmacy.quantity > 0 ? Math.min(pharmacy.quantity, 20) : 10;
  const isOutOfStock = pharmacy?.stockStatus === 'out';
  const cleanPhone = pharmacy ? sanitizePhoneNumber(pharmacy.phone) : null;
  const displayMedicineName = medicine?.name || pharmacy?.medicineName || queryParam;
  const displayGeneric = medicine?.genericName || pharmacy?.genericName;
  const displayStrength = medicine?.strength || pharmacy?.strength;
  const displayForm = medicine?.form || pharmacy?.form;
  const resolvedMedicineId = medicine?.id || pharmacy?.medicineId || medicineIdParam || 'med-custom';

  const handleCall = (phone: string) => {
    const clean = sanitizePhoneNumber(phone) || phone;
    setActiveCallNumber(clean);
    window.location.href = `tel:${clean}`;
  };

  const handleSubmitReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pharmacy) return;

    if (!isCustomerLoggedIn) {
      navigate(loginRedirectUrl);
      return;
    }

    if (quantity < 1) {
      setSubmitError('Hold quantity must be at least 1.');
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const record = await reservationService.createReservation({
        pharmacyId: pharmacy.pharmacyId,
        pharmacyName: pharmacy.pharmacyName,
        pharmacyPhone: pharmacy.phone,
        pharmacyAddress: pharmacy.address,
        medicineId: resolvedMedicineId,
        medicineName: displayMedicineName,
        genericName: displayGeneric,
        strength: displayStrength,
        quantity,
        customerName: customerName.trim() || user?.name || 'Valued Customer',
        customerPhone: customerPhone.trim() || undefined,
        notes: notes.trim() || undefined,
      });

      setCreatedReservation(record);
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to create reservation.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        style={{
          maxWidth: '960px',
          margin: '40px auto',
          padding: '24px',
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '14px',
        }}
      >
        <div className="spinner" aria-hidden="true" style={{ width: '36px', height: '36px' }} />
        <span style={{ fontSize: '15px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
          Loading pharmacy pickup reservation gateway...
        </span>
      </div>
    );
  }

  if (loadError || !pharmacy) {
    return (
      <div
        role="alert"
        style={{
          maxWidth: '640px',
          margin: '40px auto',
          padding: '24px',
          backgroundColor: 'var(--color-surface-panel)',
          borderRadius: 'var(--radius-xl)',
          border: '1px solid rgba(180, 35, 47, 0.3)',
          textAlign: 'center',
        }}
      >
        <h2 style={{ fontSize: '18px', color: 'var(--color-status-problem)', margin: '0 0 8px 0' }}>
          Pharmacy Reservation Unavailable
        </h2>
        <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)', margin: '0 0 16px 0' }}>
          {loadError || 'Unable to locate the selected pharmacy.'}
        </p>
        <Link
          to={backToSearchUrl}
          className="btn-primary"
          style={{ display: 'inline-block', padding: '8px 18px', borderRadius: 'var(--radius-md)' }}
        >
          Back to Search Results
        </Link>
      </div>
    );
  }

  return (
    <div className="page-container">
      {/* Breadcrumb Navigation */}
      <nav
        aria-label="Breadcrumb"
        style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', flexWrap: 'wrap' }}
      >
        <Link
          to={backToSearchUrl}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            color: 'var(--color-action-primary)',
            textDecoration: 'none',
            fontWeight: 600,
          }}
        >
          <ArrowLeft size={14} aria-hidden="true" />
          <span>Back to Search Results</span>
        </Link>
        <span style={{ color: 'var(--color-text-muted)' }}>/</span>
        <span style={{ color: 'var(--color-text-secondary)' }}>Reserve Pickup</span>
        <span style={{ color: 'var(--color-text-muted)' }}>/</span>
        <span style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>
          {pharmacy.pharmacyName}
        </span>
      </nav>

      {/* Main 2-Column Gateway Layout */}
      <div className="detail-columns-layout">
        {/* Left Column: Pharmacy & Medicine Stock Overview + In-App Directions */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
          {/* Pharmacy Summary Card */}
          <section
            aria-label="Pharmacy pickup location details"
            className="card customer-detail-hero"
            style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '14px', minWidth: 0, flex: '1 1 240px' }}>
                <div
                  className="pharmacy-hero-avatar"
                  style={{ width: '48px', height: '48px', borderRadius: '14px' }}
                  aria-hidden="true"
                >
                  <Building2 size={22} />
                </div>

                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <h1 style={{ fontSize: 'clamp(19px, 2.5vw, 24px)', fontWeight: 800, color: 'var(--color-text-primary)', margin: 0 }}>
                      {pharmacy.pharmacyName}
                    </h1>
                    {pharmacy.isVerified ? (
                      <span className="customer-trust-badge">
                        <CheckCircle2 size={12} aria-hidden="true" />
                        <span>Verified</span>
                      </span>
                    ) : (
                      <span className="pharmacy-status-pill pharmacy-status-pill--neutral" style={{ fontSize: '11px', padding: '2px 8px' }}>
                        Pending Verification
                      </span>
                    )}
                  </div>

                  <div style={{ fontSize: '13.5px', color: 'var(--color-text-secondary)', marginTop: '5px', display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                    <MapPin size={14} color="var(--color-action-primary)" aria-hidden="true" />
                    <span>{pharmacy.address}</span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '8px', fontSize: '12.5px' }}>
                    {pharmacy.distanceKm > 0 && (
                      <span className="customer-distance-pill">{pharmacy.distanceKm} km away</span>
                    )}
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontWeight: 600,
                        color: pharmacy.isOpen
                          ? 'var(--color-status-available)'
                          : 'var(--color-status-problem)',
                      }}
                    >
                      <Clock size={13} aria-hidden="true" />
                      <span>
                        {pharmacy.isOpen ? 'Open Now' : 'Closed'}
                        {pharmacy.openingHoursText ? ` (${pharmacy.openingHoursText})` : ''}
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              {pharmacy.isDemoData && (
                <span className="pharmacy-pill-tag" style={{ fontSize: '10px', textTransform: 'uppercase' }}>
                  Demo Data
                </span>
              )}
            </div>

            {/* Quick Pharmacy Actions */}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', paddingTop: '10px', borderTop: '1px solid #dce8ef' }}>
              <button
                type="button"
                onClick={() => {
                  setShowDirectionsMap((prev) => !prev);
                  if (!showDirectionsMap) {
                    window.setTimeout(() => {
                      mapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }, 80);
                  }
                }}
                className="btn-secondary"
                style={{
                  padding: '8px 14px',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '13px',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: 'pointer',
                }}
              >
                <Navigation size={14} aria-hidden="true" />
                <span>{showDirectionsMap ? 'Hide route map' : 'Show route & directions'}</span>
              </button>

              {cleanPhone ? (
                <button
                  type="button"
                  onClick={() => handleCall(cleanPhone)}
                  className="btn-secondary"
                  style={{
                    padding: '8px 14px',
                    borderRadius: 'var(--radius-md)',
                    fontSize: '13px',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                  }}
                >
                  <Phone size={14} aria-hidden="true" />
                  <span>Call ({cleanPhone})</span>
                </button>
              ) : (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    fontSize: '12px',
                    color: 'var(--color-text-muted)',
                    padding: '8px 12px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px dashed var(--color-border-default)',
                  }}
                >
                  <PhoneOff size={13} aria-hidden="true" />
                  <span>No phone listed</span>
                </span>
              )}

              <button
                type="button"
                onClick={() => setReportingOpen(true)}
                style={{
                  marginLeft: 'auto',
                  background: 'none',
                  border: 'none',
                  color: 'var(--color-text-secondary)',
                  fontSize: '12px',
                  textDecoration: 'underline',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <AlertTriangle size={12} aria-hidden="true" />
                <span>Report stock discrepancy</span>
              </button>
            </div>
          </section>

          {/* Medicine Being Reserved Summary Card */}
          <section
            aria-label="Reserved medicine stock status"
            className="card customer-panel-card"
            style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-action-primary)' }}>
                  Medicine to Reserve
                </span>
                <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--color-text-primary)', margin: '2px 0 0' }}>
                  {displayMedicineName}
                </h2>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
                  {displayGeneric && <span className="pharmacy-pill-tag">Generic: {displayGeneric}</span>}
                  {displayForm && <span className="pharmacy-pill-tag">{displayForm}</span>}
                  {displayStrength && <span className="pharmacy-pill-tag">{displayStrength}</span>}
                </div>
              </div>

              <Link
                to={`/medicine/${encodeURIComponent(resolvedMedicineId)}`}
                className="customer-quick-chip"
                style={{ minHeight: '34px', padding: '5px 11px', fontSize: '12px', textDecoration: 'none' }}
              >
                <Pill size={12} aria-hidden="true" />
                <span>View drug info</span>
              </Link>
            </div>

            <div className="customer-status-strip">
              <AvailabilityStatus status={pharmacy.stockStatus} quantity={pharmacy.quantity} size="md" />
              <FreshnessBadge updatedAt={pharmacy.updatedAt} isStale={pharmacy.isStale} />
            </div>
          </section>

          {/* In-App Directions Map (when toggled) */}
          {showDirectionsMap && (
            <section
              ref={mapSectionRef}
              aria-label={`In-app route directions to ${pharmacy.pharmacyName}`}
              className="card customer-panel-card animate-drawer-in"
              style={{ display: 'flex', flexDirection: 'column', gap: '12px', border: '1.5px solid var(--color-action-primary)' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                    Directions to {pharmacy.pharmacyName}
                  </h3>
                  <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                    Starting from: {originDisplayLabel}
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
                        minHeight: '34px',
                        borderRadius: 'var(--radius-md)',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: geo.isLoading ? 'wait' : 'pointer',
                      }}
                    >
                      {geo.isLoading ? (
                        <>
                          <Loader size={12} className="spin" aria-hidden="true" />
                          <span>Locating...</span>
                        </>
                      ) : (
                        <>
                          <Navigation size={12} aria-hidden="true" />
                          <span>Use my GPS</span>
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowDirectionsMap(false)}
                    className="btn-secondary"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '6px 10px',
                      minHeight: '34px',
                      borderRadius: 'var(--radius-md)',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <X size={13} aria-hidden="true" />
                    <span>Close</span>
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
                  results={allNearbyPharmacies.length > 0 ? allNearbyPharmacies : [pharmacy]}
                  selectedPharmacyId={pharmacy.pharmacyId}
                  onSelectPharmacy={() => undefined}
                  onViewPharmacyDetails={() => undefined}
                  onCallPharmacy={handleCall}
                  centerLatitude={routeOrigin.lat}
                  centerLongitude={routeOrigin.lng}
                  userLocation={routeOrigin}
                  originLabel={originDisplayLabel}
                  activeRouteDestination={pharmacy}
                  onClearRoute={() => setShowDirectionsMap(false)}
                  height="clamp(320px, 48vh, 420px)"
                />
              </Suspense>
            </section>
          )}

          <DisclaimerBanner variant="banner" pharmacyPhone={pharmacy.phone} />
        </div>

        {/* Right Column: Pickup Reservation Gateway / Confirmation Receipt */}
        <aside
          aria-label="Pharmacy pickup reservation gateway"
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
          {createdReservation ? (
            <div
              role="status"
              aria-live="polite"
              style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              {/* Printable & Downloadable Receipt Portion Only */}
              <div
                id="reservation-receipt-printable"
                className="reservation-receipt-printable"
                style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div
                    style={{
                      width: '42px',
                      height: '42px',
                      borderRadius: '50%',
                      backgroundColor: 'rgba(10, 126, 81, 0.14)',
                      color: 'var(--color-status-available)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <CheckCircle2 size={22} aria-hidden="true" />
                  </div>
                  <div>
                    <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-status-available)' }}>
                      Pickup Hold Confirmed
                    </span>
                    <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: 'var(--color-text-primary)' }}>
                      Reservation Receipt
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
                  <span style={{ fontSize: '11px', textTransform: 'uppercase', fontWeight: 700, color: 'var(--color-text-muted)', display: 'block' }}>
                    Pickup Confirmation Code
                  </span>
                  <span style={{ fontSize: '30px', fontWeight: 800, letterSpacing: '5px', color: 'var(--color-action-primary)' }}>
                    {createdReservation.pickupCode}
                  </span>
                  <div style={{ fontSize: '11.5px', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
                    Hold valid until {new Date(createdReservation.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} (2 hours)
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
                      {createdReservation.id}
                    </strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                    <span style={{ color: 'var(--color-text-secondary)' }}>Pharmacy:</span>
                    <strong style={{ color: 'var(--color-text-primary)', textAlign: 'right' }}>
                      {createdReservation.pharmacyName}
                    </strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                    <span style={{ color: 'var(--color-text-secondary)' }}>Medicine:</span>
                    <strong style={{ color: 'var(--color-text-primary)', textAlign: 'right' }}>
                      {createdReservation.medicineName}
                    </strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                    <span style={{ color: 'var(--color-text-secondary)' }}>Quantity:</span>
                    <strong style={{ color: 'var(--color-text-primary)' }}>
                      {createdReservation.quantity} unit(s)
                    </strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                    <span style={{ color: 'var(--color-text-secondary)' }}>Pickup Name:</span>
                    <strong style={{ color: 'var(--color-text-primary)' }}>
                      {createdReservation.customerName || 'Valued Customer'}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Download & Print Receipt Actions */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => downloadReservationReceipt(createdReservation)}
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
                  <span>Download Receipt</span>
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

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '6px', borderTop: '1px solid #e1ebf1', fontSize: '12px' }}>
                <button
                  type="button"
                  onClick={() => setCreatedReservation(null)}
                  style={{ background: 'none', border: 'none', color: 'var(--color-action-primary)', fontWeight: 600, cursor: 'pointer', padding: 0 }}
                >
                  Make another hold
                </button>
                <Link to={backToSearchUrl} style={{ color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                  Back to search
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmitReservation} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ borderBottom: '1px solid #e1ebf1', paddingBottom: '10px' }}>
                <span className="customer-kicker-pill" style={{ padding: '3px 10px', fontSize: '11px' }}>
                  Pickup Reservation Gateway
                </span>
                <h3 style={{ margin: '8px 0 2px', fontSize: '18px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                  Reserve for Pickup
                </h3>
                <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
                  Hold this medicine at {pharmacy.pharmacyName} for up to 2 hours and get a downloadable receipt.
                </p>
              </div>

              {!isCustomerLoggedIn && (
                <div
                  role="alert"
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'rgba(180, 83, 9, 0.08)',
                    border: '1px solid var(--color-status-caution-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    fontSize: '12px',
                    color: 'var(--color-status-caution)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}>
                    <Lock size={14} aria-hidden="true" />
                    <span>Customer sign-in required to confirm a pickup hold.</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(loginRedirectUrl)}
                    className="btn-primary"
                    style={{
                      padding: '8px 12px',
                      borderRadius: 'var(--radius-md)',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Sign in as Customer to Reserve
                  </button>
                </div>
              )}

              {submitError && (
                <div
                  role="alert"
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-status-problem-bg)',
                    border: '1px solid var(--color-status-problem-border)',
                    fontSize: '12px',
                    color: 'var(--color-status-problem)',
                  }}
                >
                  {submitError}
                </div>
              )}

              {/* Quantity Stepper */}
              <div>
                <label
                  htmlFor="gateway-qty-selector"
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
                  Hold Quantity
                </label>
                <div id="gateway-qty-selector" className="inventory-qty-group">
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    disabled={quantity <= 1 || isOutOfStock}
                    className="inventory-stepper-btn"
                    style={{
                      border: 'none',
                      backgroundColor: 'transparent',
                      cursor: quantity <= 1 || isOutOfStock ? 'not-allowed' : 'pointer',
                    }}
                    aria-label="Decrease hold quantity"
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
                    onClick={() => setQuantity((q) => Math.min(maxQuantity, q + 1))}
                    disabled={quantity >= maxQuantity || isOutOfStock}
                    className="inventory-stepper-btn"
                    style={{
                      border: 'none',
                      backgroundColor: 'transparent',
                      cursor: quantity >= maxQuantity || isOutOfStock ? 'not-allowed' : 'pointer',
                    }}
                    aria-label="Increase hold quantity"
                  >
                    <Plus size={14} />
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="gateway-customer-name"
                  style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '5px' }}
                >
                  Full Name for Pickup
                </label>
                <input
                  id="gateway-customer-name"
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Enter your full name"
                  required
                  className="medifind-input"
                />
              </div>

              <div>
                <label
                  htmlFor="gateway-customer-phone"
                  style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '5px' }}
                >
                  Contact Phone (optional)
                </label>
                <input
                  id="gateway-customer-phone"
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="medifind-input"
                />
              </div>

              <div>
                <label
                  htmlFor="gateway-notes"
                  style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '5px' }}
                >
                  Notes for Pharmacist (optional)
                </label>
                <input
                  id="gateway-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="E.g. Arriving within 30 minutes"
                  className="medifind-input"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting || isOutOfStock}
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
                  cursor: isSubmitting || isOutOfStock ? 'not-allowed' : 'pointer',
                }}
              >
                {isSubmitting ? (
                  <>
                    <Loader size={15} className="spin" aria-hidden="true" />
                    <span>Reserving medicine...</span>
                  </>
                ) : (
                  <>
                    {!isCustomerLoggedIn ? (
                      <Lock size={15} aria-hidden="true" />
                    ) : (
                      <ShieldCheck size={15} aria-hidden="true" />
                    )}
                    <span>
                      {isOutOfStock
                        ? 'Currently Out of Stock'
                        : isCustomerLoggedIn
                          ? 'Confirm Pickup Reservation'
                          : 'Sign in & Reserve Pickup'}
                    </span>
                  </>
                )}
              </button>
            </form>
          )}
        </aside>
      </div>

      {/* Discrepancy Reporting Modal */}
      {reportingOpen && (
        <ReportDiscrepancyModal
          pharmacy={pharmacy}
          medicineName={displayMedicineName}
          medicineId={resolvedMedicineId}
          isOpen={true}
          onClose={() => setReportingOpen(false)}
        />
      )}

      {activeCallNumber && (
        <div role="status" className="sr-only">
          Dialing {activeCallNumber}
        </div>
      )}
    </div>
  );
};
