// frontend/src/features/customer/MedicineDetailPage.tsx
import React, { useState, useEffect, useMemo, useRef, Suspense, lazy } from 'react';
import { useParams, useSearchParams, Link, useNavigate } from 'react-router-dom';
import { medicineService, type MedicineCatalogueDetails } from '../../services/medicineService';
import { AvailabilityStatus } from '../../components/AvailabilityStatus';
import { FreshnessBadge } from '../../components/FreshnessBadge';
import { SelectedPharmacyPanel } from './components/SelectedPharmacyPanel';
import { PharmacyReviewsSection } from './components/PharmacyReviewsSection';
import { RegisteredPharmaciesSection } from './components/RegisteredPharmaciesSection';
import { ReportDiscrepancyModal } from './components/ReportDiscrepancyModal';
import { ReservationModal } from './components/ReservationModal';
import { DisclaimerBanner } from '../../components/DisclaimerBanner';
import { useGeolocation } from './hooks/useGeolocation';
import { resolveAreaCoordinates } from './utils/geoUtils';
import { sanitizePhoneNumber } from './utils/routingUtils';
import {
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Building2,
  Bookmark,
  Navigation,
  MapPin,
  X,
  Loader,
  Pill,
  Search,
  Info,
  PackageCheck,
  Shuffle,
} from 'lucide-react';
import { customerAccountService } from './services/customerAccountService';
import { useAuth } from '../../app/useAuth';
import type { NearbyPharmacyResult } from './types';

const FEATURED_MEDICINE_COUNT = 7; // Shows a random sample of 5-10 medicines initially

function pickRandomSample<T>(items: T[], count: number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

const CustomerMapView = lazy(() =>
  import('./components/CustomerMapView').then((m) => ({ default: m.CustomerMapView }))
);

export const MedicineDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [isSaved, setIsSaved] = useState(false);
  const [isSavingMed, setIsSavingMed] = useState(false);

  const tabParam = searchParams.get('tab');
  const activeSection: 'medicines' | 'pharmacies' =
    tabParam === 'pharmacies' ? 'pharmacies' : 'medicines';

  const pharmacyIdParam = searchParams.get('pharmacyId');
  const queryParam = searchParams.get('q');
  const areaParam = searchParams.get('area') || undefined;
  const latRaw = searchParams.get('lat');
  const lngRaw = searchParams.get('lng');
  const parsedLat = latRaw !== null ? Number(latRaw) : Number.NaN;
  const parsedLng = lngRaw !== null ? Number(lngRaw) : Number.NaN;
  const latParam = Number.isFinite(parsedLat) ? parsedLat : undefined;
  const lngParam = Number.isFinite(parsedLng) ? parsedLng : undefined;
  const initialQuery = queryParam || id || 'med-paracetamol-500';

  const [catalogueMedicines, setCatalogueMedicines] = useState<MedicineCatalogueDetails[]>([]);
  const [featuredMedicines, setFeaturedMedicines] = useState<MedicineCatalogueDetails[]>([]);
  const [medicineSearchQuery, setMedicineSearchQuery] = useState('');
  const [searchResultsMeds, setSearchResultsMeds] = useState<MedicineCatalogueDetails[]>([]);
  const [isSearchingMeds, setIsSearchingMeds] = useState(false);
  const [medSearchFeedback, setMedSearchFeedback] = useState<string | null>(null);
  const [medicine, setMedicine] = useState<MedicineCatalogueDetails | null>(null);
  const [pharmacies, setPharmacies] = useState<NearbyPharmacyResult[]>([]);
  const [selectedPharmacy, setSelectedPharmacy] = useState<NearbyPharmacyResult | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeCallNumber, setActiveCallNumber] = useState<string | null>(null);
  const [reservationFeedback, setReservationFeedback] = useState<string | null>(null);
  const [reportingPharmacy, setReportingPharmacy] = useState<NearbyPharmacyResult | null>(null);
  const [reservingPharmacy, setReservingPharmacy] = useState<NearbyPharmacyResult | null>(null);
  const [reserveQuantity, setReserveQuantity] = useState<number>(1);
  const [activeDirectionsPharmacy, setActiveDirectionsPharmacy] =
    useState<NearbyPharmacyResult | null>(null);
  const directionsSectionRef = useRef<HTMLElement>(null);
  const geo = useGeolocation();

  const setActiveSection = (section: 'medicines' | 'pharmacies') => {
    const next = new URLSearchParams(searchParams);
    if (section === 'pharmacies') {
      next.set('tab', 'pharmacies');
    } else {
      next.delete('tab');
    }
    setSearchParams(next);
  };

  useEffect(() => {
    let active = true;
    void medicineService
      .listAllMedicines()
      .then((list) => {
        if (!active) return;
        setCatalogueMedicines(list);
        setFeaturedMedicines(pickRandomSample(list, FEATURED_MEDICINE_COUNT));
      })
      .catch(() => {
        // Ignore directory preload error; primary medicine fetch handles error reporting
      });
    return () => {
      active = false;
    };
  }, []);

  // Search catalogue medicines when user enters a query
  useEffect(() => {
    const trimmed = medicineSearchQuery.trim();
    if (!trimmed) {
      return;
    }

    let active = true;
    const timer = setTimeout(async () => {
      setIsSearchingMeds(true);
      try {
        const matches = await medicineService.listAllMedicines(trimmed);
        if (active) {
          setSearchResultsMeds(matches.slice(0, 10));
        }
      } catch {
        if (active) {
          setSearchResultsMeds([]);
        }
      } finally {
        if (active) setIsSearchingMeds(false);
      }
    }, 180);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [medicineSearchQuery]);

  const isFilteringMedicines = medicineSearchQuery.trim().length > 0;
  const displayedCatalogueMedicines = isFilteringMedicines
    ? searchResultsMeds
    : featuredMedicines;

  const handleSearchSingleMedicine = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = medicineSearchQuery.trim();
    if (!trimmed) {
      setMedSearchFeedback('Enter a medicine name, generic name, or strength to search.');
      return;
    }
    setMedSearchFeedback(null);
    setIsSearchingMeds(true);
    try {
      const matches = await medicineService.listAllMedicines(trimmed);
      setSearchResultsMeds(matches.slice(0, 10));
      if (matches.length === 0) {
        setMedSearchFeedback(`No medicine found matching "${trimmed}".`);
        return;
      }
      const lower = trimmed.toLowerCase();
      const exact =
        matches.find((m) => m.name.toLowerCase() === lower) ||
        matches.find((m) => m.genericName.toLowerCase() === lower) ||
        matches[0];
      setActiveDirectionsPharmacy(null);
      navigate(`/medicine/${encodeURIComponent(exact.id)}`);
    } catch {
      setMedSearchFeedback('Unable to search medicines right now. Please try again.');
    } finally {
      setIsSearchingMeds(false);
    }
  };

  useEffect(() => {
    let active = true;

    const timer = setTimeout(async () => {
      setIsLoading(true);
      setErrorMessage(null);

      try {
        const med = await medicineService.getMedicineById(id || initialQuery);
        if (!active) return;
        setMedicine(med);

        if (med && user?.role === 'CUSTOMER') {
          customerAccountService
            .getSavedMedicines()
            .then((savedList) => {
              if (active) {
                setIsSaved(savedList.some((s) => s.medicineId === med.id));
              }
            })
            .catch(() => {});
        }

        const { results } = await medicineService.searchNearbyPharmacies({
          query: med?.name || initialQuery,
          area: areaParam,
          latitude: latParam,
          longitude: lngParam,
          radiusKm: 25,
        });

        if (!active) return;
        setPharmacies(results);

        if (results.length > 0) {
          const match = pharmacyIdParam
            ? results.find((p) => p.pharmacyId === pharmacyIdParam)
            : null;
          setSelectedPharmacy(match || results[0]);
        }
      } catch (err: unknown) {
        if (!active) return;
        const msg = err instanceof Error ? err.message : 'Unable to load medicine and pharmacy details.';
        setErrorMessage(msg);
      } finally {
        if (active) setIsLoading(false);
      }
    }, 0);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id, initialQuery, pharmacyIdParam, areaParam, latParam, lngParam]);

  useEffect(() => {
    if (activeSection === 'pharmacies') {
      document.title = 'Registered Pharmacies & Profiles | MediFind';
    } else if (medicine?.name) {
      document.title = `${medicine.name} - Medicine Information & Availability | MediFind`;
    } else {
      document.title = 'Medicine Information & Pharmacies | MediFind';
    }
  }, [activeSection, medicine]);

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
    : areaParam || 'Dhanmondi, Dhaka';

  const handleCall = (phone: string) => {
    const clean = sanitizePhoneNumber(phone) || phone;
    setActiveCallNumber(clean);
    window.location.href = `tel:${clean}`;
  };

  const handleGetDirections = (targetPharmacy: NearbyPharmacyResult) => {
    setSelectedPharmacy(targetPharmacy);
    setActiveDirectionsPharmacy(targetPharmacy);
    window.setTimeout(() => {
      directionsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 80);
  };

  const handleReserveClick = (targetPharmacy: NearbyPharmacyResult, quantity: number) => {
    // If not signed in as customer, navigate to login with return path
    const rawUser = localStorage.getItem('user');
    const user = rawUser ? JSON.parse(rawUser) : null;

    if (!user || user.role !== 'CUSTOMER') {
      navigate('/login?reason=reservation_required');
      return;
    }

    setReserveQuantity(quantity);
    setReservingPharmacy(targetPharmacy);
  };

  if (activeSection === 'medicines' && isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        style={{
          maxWidth: '1100px',
          margin: '40px auto',
          padding: '24px',
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '16px',
          boxSizing: 'border-box',
          width: '100%',
        }}
      >
        <div className="spinner" aria-hidden="true" style={{ width: '36px', height: '36px' }} />
        <span style={{ fontSize: '15px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
          Loading medicine specifications and verified pharmacy availability...
        </span>

        {/* Skeleton Detail Placeholder */}
        <div
          style={{
            width: '100%',
            maxWidth: '720px',
            padding: '20px',
            backgroundColor: 'var(--color-surface-panel)',
            borderRadius: 'var(--radius-xl)',
            border: '1px solid var(--color-border-default)',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            marginTop: '8px',
          }}
        >
          <div className="skeleton-shimmer" style={{ width: '240px', height: '22px' }} />
          <div className="skeleton-shimmer" style={{ width: '180px', height: '14px' }} />
          <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
            <div className="skeleton-shimmer" style={{ width: '100px', height: '28px', borderRadius: 'var(--radius-full)' }} />
            <div className="skeleton-shimmer" style={{ width: '140px', height: '28px', borderRadius: 'var(--radius-full)' }} />
          </div>
        </div>
      </div>
    );
  }

  if (activeSection === 'medicines' && (errorMessage || !medicine)) {
    return (
      <div
        role="alert"
        style={{
          maxWidth: '680px',
          margin: '40px auto',
          padding: '24px',
          backgroundColor: 'var(--color-surface-panel)',
          borderRadius: 'var(--radius-xl)',
          border: '1px solid rgba(180, 35, 47, 0.3)',
          textAlign: 'center',
        }}
      >
        <h2 style={{ fontSize: '18px', color: 'var(--color-status-problem)', margin: '0 0 8px 0' }}>
          Medicine Details Unavailable
        </h2>
        <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)', margin: '0 0 16px 0' }}>
          {errorMessage || 'The requested medicine could not be found in the directory.'}
        </p>
        <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <Link to="/search" className="btn-primary" style={{ display: 'inline-block', padding: '8px 16px', borderRadius: 'var(--radius-md)' }}>
            Back to Search
          </Link>
          <button
            type="button"
            onClick={() => setActiveSection('pharmacies')}
            className="btn-secondary"
            style={{ padding: '8px 16px', borderRadius: 'var(--radius-md)', cursor: 'pointer' }}
          >
            Browse Registered Pharmacies
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      {/* Breadcrumb Navigation */}
      <nav aria-label="Breadcrumb" style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', flexWrap: 'wrap' }}>
        <Link
          to={(() => {
            const params = new URLSearchParams();
            if (queryParam || medicine?.name) params.set('q', queryParam || medicine?.name || '');
            if (areaParam) params.set('area', areaParam);
            const qs = params.toString();
            return qs ? `/search?${qs}` : '/search';
          })()}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            color: 'var(--color-action-primary)',
            textDecoration: 'none',
            fontWeight: 500,
          }}
        >
          <ArrowLeft size={14} aria-hidden="true" />
          <span>Search</span>
        </Link>
        <span style={{ color: 'var(--color-text-muted)' }}>/</span>
        <span style={{ color: 'var(--color-text-secondary)' }}>
          {activeSection === 'pharmacies' ? 'Registered pharmacies' : 'Medicine information'}
        </span>
        {activeSection === 'medicines' && medicine && (
          <>
            <span style={{ color: 'var(--color-text-muted)' }}>/</span>
            <span style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>{medicine.name}</span>
          </>
        )}
      </nav>

      {/* Two-Section Directory Switcher: Medicine Information vs Registered Pharmacies */}
      <section
        aria-label="Browse medicine information or registered pharmacies"
        className="card customer-panel-card"
        style={{
          padding: '14px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
            Medicine &amp; Pharmacy Directory
          </h2>
          <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
            Explore medicine reference details &amp; usage, or browse pharmacies registered on MediFind.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Directory sections"
          className="customer-segmented-toggle"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'medicines'}
            onClick={() => setActiveSection('medicines')}
            className={`customer-segmented-btn touch-target-btn${
              activeSection === 'medicines' ? ' is-active' : ''
            }`}
          >
            <Pill size={15} aria-hidden="true" />
            <span>Medicine Information</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'pharmacies'}
            onClick={() => setActiveSection('pharmacies')}
            className={`customer-segmented-btn touch-target-btn${
              activeSection === 'pharmacies' ? ' is-active' : ''
            }`}
          >
            <Building2 size={15} aria-hidden="true" />
            <span>Registered Pharmacies</span>
          </button>
        </div>
      </section>

      {activeSection === 'pharmacies' ? (
        <RegisteredPharmaciesSection
          initialPharmacyId={pharmacyIdParam}
          areaHint={areaParam}
          originCoords={routeOrigin}
          onCallPharmacy={handleCall}
          onInspectMedicine={(medIdOrName) => {
            setActiveDirectionsPharmacy(null);
            navigate(`/medicine/${encodeURIComponent(medIdOrName)}`);
          }}
        />
      ) : medicine ? (
        <>
          {/* Browse Random Featured Medicines or Search a Single Medicine */}
          {catalogueMedicines.length > 0 && (
            <section
              aria-label="Search or select a medicine"
              className="card customer-panel-card"
              style={{
                padding: '14px 18px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    {isFilteringMedicines
                      ? `Matching medicines (${displayedCatalogueMedicines.length})`
                      : `Featured medicines (${featuredMedicines.length} random)`}
                  </span>
                  {!isFilteringMedicines && catalogueMedicines.length > FEATURED_MEDICINE_COUNT && (
                    <button
                      type="button"
                      onClick={() =>
                        setFeaturedMedicines(
                          pickRandomSample(catalogueMedicines, FEATURED_MEDICINE_COUNT)
                        )
                      }
                      className="customer-quick-chip"
                      style={{ minHeight: '28px', padding: '2px 9px', fontSize: '11.5px' }}
                      aria-label="Show another random set of medicines"
                    >
                      <Shuffle size={11} aria-hidden="true" />
                      <span>Shuffle</span>
                    </button>
                  )}
                </div>

                <form
                  onSubmit={handleSearchSingleMedicine}
                  role="search"
                  aria-label="Search for a single medicine"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    flex: '1 1 280px',
                    maxWidth: '420px',
                    minWidth: 0,
                  }}
                >
                  <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                    <Search
                      size={14}
                      style={{
                        position: 'absolute',
                        left: '10px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        color: 'var(--color-text-secondary)',
                        pointerEvents: 'none',
                      }}
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={medicineSearchQuery}
                      onChange={(e) => {
                        setMedicineSearchQuery(e.target.value);
                        if (medSearchFeedback) setMedSearchFeedback(null);
                        if (!e.target.value.trim()) {
                          setSearchResultsMeds([]);
                        }
                      }}
                      placeholder="Search a medicine (e.g. Amoxicillin)..."
                      aria-label="Search for a single medicine by name, generic, or strength"
                      className="medifind-input"
                      style={{
                        padding: '7px 30px 7px 30px',
                        fontSize: '12.5px',
                        backgroundColor: 'var(--color-surface-canvas)',
                      }}
                    />
                    {medicineSearchQuery.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setMedicineSearchQuery('');
                          setSearchResultsMeds([]);
                          setMedSearchFeedback(null);
                        }}
                        aria-label="Clear medicine search"
                        style={{
                          position: 'absolute',
                          right: '4px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          background: 'none',
                          border: 'none',
                          color: 'var(--color-text-secondary)',
                          cursor: 'pointer',
                          width: '24px',
                          height: '24px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <X size={13} aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={isSearchingMeds}
                    className="btn-primary"
                    style={{
                      padding: '7px 14px',
                      minHeight: '34px',
                      borderRadius: 'var(--radius-md)',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      cursor: isSearchingMeds ? 'wait' : 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {isSearchingMeds ? 'Searching...' : 'Search'}
                  </button>
                </form>
              </div>

              {medSearchFeedback && (
                <div
                  role="status"
                  style={{ fontSize: '12px', color: 'var(--color-status-problem)' }}
                >
                  {medSearchFeedback}
                </div>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px' }}>
                {isFilteringMedicines && isSearchingMeds && displayedCatalogueMedicines.length === 0 ? (
                  <span style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
                    Searching medicine catalogue...
                  </span>
                ) : displayedCatalogueMedicines.length === 0 ? (
                  <span style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
                    {isFilteringMedicines
                      ? `No catalogue medicines match "${medicineSearchQuery}".`
                      : 'No medicines available in catalogue.'}
                  </span>
                ) : (
                  displayedCatalogueMedicines.map((item) => {
                    const isCurrent = item.id === medicine.id || item.name === medicine.name;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveDirectionsPharmacy(null);
                          navigate(`/medicine/${encodeURIComponent(item.id)}`);
                        }}
                        className="customer-quick-chip"
                        aria-pressed={isCurrent}
                        style={{
                          minHeight: '34px',
                          padding: '5px 11px',
                          fontSize: '12px',
                          borderColor: isCurrent ? 'var(--color-action-primary)' : undefined,
                          backgroundColor: isCurrent ? 'var(--color-action-subtle)' : undefined,
                          color: isCurrent ? 'var(--color-action-primary)' : undefined,
                        }}
                      >
                        <Pill size={12} aria-hidden="true" />
                        <span>{item.name}</span>
                      </button>
                    );
                  })
                )}
              </div>
            </section>
          )}

          {/* Reservation feedback notification */}
          {reservationFeedback && (
            <div
              role="status"
              style={{
                padding: '12px 16px',
                backgroundColor: 'var(--color-status-available-bg)',
                border: '1px solid rgba(24, 115, 75, 0.3)',
                borderRadius: 'var(--radius-lg)',
                color: 'var(--color-status-available)',
                fontSize: '13px',
                fontWeight: 500,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <span>{reservationFeedback}</span>
              <button
                type="button"
                onClick={() => setReservationFeedback(null)}
                style={{ background: 'none', border: 'none', color: 'inherit', fontWeight: 700, cursor: 'pointer' }}
              >
                &times;
              </button>
            </div>
          )}

          {/* Main Medicine Details & Drug Information Card */}
          <section
            aria-label="Catalogue medicine reference and usage information"
            className="card customer-detail-hero"
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap' }}>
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

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <h1 style={{ fontSize: 'clamp(21px, 3vw, 27px)', fontWeight: 800, color: 'var(--color-text-primary)', margin: 0, letterSpacing: '-0.02em' }}>
                      {medicine.name}
                    </h1>
                    {medicine.isCatalogueVerified && (
                      <span className="customer-trust-badge">
                        <CheckCircle2 size={12} aria-hidden="true" />
                        <span>Catalogue Verified</span>
                      </span>
                    )}
                  </div>

                  {user?.role === 'CUSTOMER' && (
                    <button
                      type="button"
                      disabled={isSavingMed}
                      onClick={async () => {
                        if (!medicine || isSavingMed) return;
                        setIsSavingMed(true);
                        try {
                          if (isSaved) {
                            await customerAccountService.removeSavedMedicine(medicine.id);
                            setIsSaved(false);
                          } else {
                            await customerAccountService.saveMedicine({
                              medicineId: medicine.id,
                              medicineName: medicine.name,
                              genericName: medicine.genericName,
                              strength: medicine.strength,
                              form: medicine.form,
                            });
                            setIsSaved(true);
                          }
                        } catch {
                          // Ignore
                        } finally {
                          setIsSavingMed(false);
                        }
                      }}
                      className={isSaved ? 'btn-primary' : 'btn-secondary'}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '7px 14px',
                        borderRadius: 'var(--radius-md)',
                        fontSize: '13px',
                        fontWeight: 600,
                      }}
                    >
                      <Bookmark size={14} aria-hidden="true" />
                      <span>{isSaved ? 'Saved' : 'Save Medicine'}</span>
                    </button>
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

            {/* Drug Overview, Usage & Storage Info */}
            {(medicine.usageInfo || medicine.description || medicine.storageInfo) && (
              <div
                style={{
                  marginTop: '16px',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))',
                  gap: '12px',
                }}
              >
                {(medicine.usageInfo || medicine.description) && (
                  <div
                    style={{
                      padding: '12px 14px',
                      backgroundColor: '#ffffff',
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
                      backgroundColor: '#ffffff',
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

            {/* Reference Information Notice */}
            <div
              role="note"
              style={{
                marginTop: '14px',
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
          </section>

      {/* Two Column Layout: Pharmacy Availability List (Left) + Selected Pharmacy Action Panel (Right) */}
      <div className="detail-columns-layout">
        {/* Left Column: Nearby Pharmacy List */}
        <section aria-label="Nearby pharmacy stock availability" style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '6px' }}>
            <h2 style={{ fontSize: '17px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
              Nearby pharmacy availability
            </h2>
            <span className="pharmacy-pill-tag" style={{ borderRadius: 'var(--radius-full)' }}>
              Sorted by distance • within 25 km
            </span>
          </div>

          {pharmacies.length === 0 ? (
            <div
              className="customer-panel-card"
              style={{
                padding: '36px 16px',
                textAlign: 'center',
              }}
            >
              <Building2 size={32} color="var(--color-text-secondary)" style={{ margin: '0 auto 8px auto' }} />
              <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)', margin: 0 }}>
                No nearby pharmacies currently reporting stock for this medicine.
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {pharmacies.map((pharmacy) => {
                const isSelected = selectedPharmacy?.pharmacyId === pharmacy.pharmacyId;
                return (
                  <article
                    key={pharmacy.id}
                    className={`card customer-result-card${isSelected ? ' is-selected' : ''}`}
                    style={{
                      padding: '15px 17px',
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ minWidth: '200px', flex: '1 1 240px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '15.5px', color: 'var(--color-text-primary)' }}>
                          {pharmacy.pharmacyName}
                        </strong>
                        {pharmacy.isVerified && (
                          <span className="customer-trust-badge">
                            <CheckCircle2 size={11} aria-hidden="true" />
                            <span>Verified</span>
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px', flexWrap: 'wrap' }}>
                        <AvailabilityStatus status={pharmacy.stockStatus} quantity={pharmacy.quantity} size="sm" />
                        <span className="customer-distance-pill">{pharmacy.distanceKm} km</span>
                        <FreshnessBadge updatedAt={pharmacy.updatedAt} isStale={pharmacy.isStale} />
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPharmacy(pharmacy);
                          if (activeDirectionsPharmacy) {
                            setActiveDirectionsPharmacy(pharmacy);
                          }
                        }}
                        className={isSelected ? 'btn-primary' : 'btn-secondary'}
                        style={{
                          padding: '8px 14px',
                          minHeight: '40px',
                          borderRadius: 'var(--radius-md)',
                          border: isSelected ? 'none' : '1px solid var(--color-border-default)',
                          backgroundColor: isSelected ? 'var(--color-action-primary)' : 'var(--color-surface-panel)',
                          color: isSelected ? '#ffffff' : 'var(--color-text-primary)',
                          fontSize: '12.5px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                        aria-label={`View selected pharmacy details for ${pharmacy.pharmacyName}`}
                      >
                        {isSelected ? 'Selected' : 'View details'}
                      </button>

                      <button
                        type="button"
                        onClick={() => setReportingPharmacy(pharmacy)}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'var(--color-text-secondary)',
                          fontSize: '12px',
                          textDecoration: 'underline',
                          cursor: 'pointer',
                          padding: '6px',
                        }}
                        aria-label={`Report incorrect stock for ${pharmacy.pharmacyName}`}
                      >
                        Report
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Column: Selected Pharmacy Action Panel */}
        {selectedPharmacy && (
          <SelectedPharmacyPanel
            key={selectedPharmacy.pharmacyId}
            pharmacy={selectedPharmacy}
            onCall={handleCall}
            onGetDirections={handleGetDirections}
            onReserveClick={handleReserveClick}
            isDirectionsActive={
              activeDirectionsPharmacy?.pharmacyId === selectedPharmacy.pharmacyId
            }
          />
        )}
      </div>

      {/* In-App Interactive Route & Directions Section */}
      {activeDirectionsPharmacy && (
        <section
          ref={directionsSectionRef}
          id="in-app-directions-section"
          aria-label={`In-app map directions to ${activeDirectionsPharmacy.pharmacyName}`}
          className="card customer-panel-card animate-drawer-in"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            border: '1.5px solid var(--color-action-primary)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
              paddingBottom: '10px',
              borderBottom: '1px solid #e1ebf1',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
              <div
                className="pharmacy-section-icon"
                style={{ width: '36px', height: '36px', borderRadius: '10px' }}
                aria-hidden="true"
              >
                <Navigation size={18} />
              </div>
              <div style={{ minWidth: 0 }}>
                <h2
                  style={{
                    fontSize: '16px',
                    fontWeight: 700,
                    color: 'var(--color-text-primary)',
                    margin: 0,
                  }}
                >
                  Directions to {activeDirectionsPharmacy.pharmacyName}
                </h2>
                <div
                  style={{
                    fontSize: '12.5px',
                    color: 'var(--color-text-secondary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px',
                    marginTop: '2px',
                    flexWrap: 'wrap',
                  }}
                >
                  <MapPin size={12} color="var(--color-action-primary)" aria-hidden="true" />
                  <span>Starting from: {originDisplayLabel}</span>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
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
                onClick={() => setActiveDirectionsPharmacy(null)}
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
                aria-label="Close in-app directions map"
              >
                <X size={14} aria-hidden="true" />
                <span>Close map</span>
              </button>
            </div>
          </div>

          {geo.error && (
            <div
              role="status"
              style={{
                fontSize: '12px',
                color: 'var(--color-status-caution)',
                backgroundColor: 'var(--color-status-caution-bg)',
                border: '1px solid var(--color-status-caution-border)',
                borderRadius: 'var(--radius-md)',
                padding: '8px 12px',
              }}
            >
              {geo.error}
            </div>
          )}

          <Suspense
            fallback={
              <div
                className="skeleton-shimmer responsive-map-frame"
                style={{ width: '100%', borderRadius: 'var(--radius-lg)' }}
                aria-label="Loading in-app route map"
              />
            }
          >
            <CustomerMapView
              results={pharmacies}
              selectedPharmacyId={activeDirectionsPharmacy.pharmacyId}
              onSelectPharmacy={(id) => {
                const match = pharmacies.find((p) => p.pharmacyId === id);
                if (match) {
                  setSelectedPharmacy(match);
                  setActiveDirectionsPharmacy(match);
                }
              }}
              onViewPharmacyDetails={(id) => {
                const match = pharmacies.find((p) => p.pharmacyId === id);
                if (match) {
                  setSelectedPharmacy(match);
                }
              }}
              onGetDirections={(pharmacy) => {
                setSelectedPharmacy(pharmacy);
                setActiveDirectionsPharmacy(pharmacy);
              }}
              onCallPharmacy={handleCall}
              centerLatitude={routeOrigin.lat}
              centerLongitude={routeOrigin.lng}
              userLocation={routeOrigin}
              originLabel={originDisplayLabel}
              activeRouteDestination={activeDirectionsPharmacy}
              onClearRoute={() => setActiveDirectionsPharmacy(null)}
              height="clamp(340px, 52vh, 460px)"
            />
          </Suspense>
        </section>
      )}

      {/* Same-generic Alternatives Section (per UI Design Page 5) */}
      {medicine.sameGenericAlternatives && medicine.sameGenericAlternatives.length > 0 && (
        <section aria-label="Same-generic medicine alternatives" style={{ marginTop: '12px' }}>
          <h2 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 12px 0', color: 'var(--color-text-primary)' }}>
            Same-generic alternatives
          </h2>
          <div className="customer-alt-grid">
            {medicine.sameGenericAlternatives.map((alt) => (
              <div
                key={alt}
                className="card card-interactive customer-panel-card"
                style={{
                  padding: '15px 17px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div>
                  <div style={{ fontSize: '14.5px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                    {alt}
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                    Same generic active ingredient
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => navigate(`/search?q=${encodeURIComponent(alt)}`)}
                  className="btn-secondary"
                  style={{
                    padding: '7px 13px',
                    minHeight: '38px',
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
                  aria-label={`Compare availability for alternative medicine ${alt}`}
                >
                  <span>Compare &rarr;</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Selected Pharmacy Reviews */}
      {selectedPharmacy && (
        <PharmacyReviewsSection
          pharmacyId={selectedPharmacy.pharmacyId}
          pharmacyName={selectedPharmacy.pharmacyName}
        />
      )}

      {/* Stock disclaimer notice */}
      <DisclaimerBanner variant="banner" pharmacyPhone={selectedPharmacy?.phone} />
        </>
      ) : null}

      {/* Discrepancy Reporting Modal */}
      {reportingPharmacy && medicine && (
        <ReportDiscrepancyModal
          pharmacy={reportingPharmacy}
          medicineName={medicine.name}
          medicineId={medicine.id}
          isOpen={true}
          onClose={() => setReportingPharmacy(null)}
        />
      )}

      {/* Reservation Hold Modal */}
      {reservingPharmacy && medicine && (
        <ReservationModal
          pharmacy={reservingPharmacy}
          medicineName={medicine.name}
          genericName={medicine.genericName}
          strength={medicine.strength}
          initialQuantity={reserveQuantity}
          isOpen={true}
          onClose={() => setReservingPharmacy(null)}
          onSuccess={(record) => {
            setReservationFeedback(
              `Hold request confirmed! Pickup code is ${record.pickupCode} at ${record.pharmacyName}.`
            );
          }}
        />
      )}

      {/* Accessibility announcer */}
      {activeCallNumber && (
        <div role="status" className="sr-only">
          Dialing {activeCallNumber}
        </div>
      )}
    </div>
  );
};
