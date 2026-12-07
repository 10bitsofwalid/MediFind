// frontend/src/features/customer/MedicineDetailPage.tsx
import React, { useState, useEffect } from 'react';
import { useParams, useSearchParams, Link, useNavigate } from 'react-router-dom';
import { medicineService, type MedicineCatalogueDetails } from '../../services/medicineService';
import { AvailabilityStatus } from '../../components/AvailabilityStatus';
import { FreshnessBadge } from '../../components/FreshnessBadge';
import { SelectedPharmacyPanel } from './components/SelectedPharmacyPanel';
import { PharmacyReviewsSection } from './components/PharmacyReviewsSection';
import { ReportDiscrepancyModal } from './components/ReportDiscrepancyModal';
import { ReservationModal } from './components/ReservationModal';
import { DisclaimerBanner } from '../../components/DisclaimerBanner';
import { getDirectionsRoute, sanitizePhoneNumber } from './utils/routingUtils';
import {
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Building2,
  Bookmark,
} from 'lucide-react';
import { customerAccountService } from './services/customerAccountService';
import { useAuth } from '../../app/useAuth';
import type { NearbyPharmacyResult } from './types';

export const MedicineDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [isSaved, setIsSaved] = useState(false);
  const [isSavingMed, setIsSavingMed] = useState(false);

  const pharmacyIdParam = searchParams.get('pharmacyId');
  const initialQuery = id || searchParams.get('q') || 'med-paracetamol-500';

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

  useEffect(() => {
    let active = true;

    const timer = setTimeout(async () => {
      setIsLoading(true);
      setErrorMessage(null);

      try {
        const med = await medicineService.getMedicineById(initialQuery);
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
          radiusKm: 15,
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
  }, [id, initialQuery, pharmacyIdParam]);

  useEffect(() => {
    if (medicine?.name) {
      document.title = `${medicine.name} - Details & Availability | MediFind`;
    } else {
      document.title = 'Medicine Details | MediFind';
    }
  }, [medicine]);

  const handleCall = (phone: string) => {
    const clean = sanitizePhoneNumber(phone) || phone;
    setActiveCallNumber(clean);
    window.location.href = `tel:${clean}`;
  };

  const handleGetDirections = (targetPharmacy: NearbyPharmacyResult) => {
    const route = getDirectionsRoute({
      latitude: targetPharmacy.latitude,
      longitude: targetPharmacy.longitude,
      address: targetPharmacy.address,
      pharmacyName: targetPharmacy.pharmacyName,
    });
    window.open(route.url, '_blank', 'noopener,noreferrer');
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

  if (isLoading) {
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

  if (errorMessage || !medicine) {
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
        <Link to="/search" className="btn-primary" style={{ display: 'inline-block', padding: '8px 16px', borderRadius: 'var(--radius-md)' }}>
          Back to Search
        </Link>
      </div>
    );
  }

  return (
    <div className="page-container">
      {/* Breadcrumb Navigation (per UI Design Page 5) */}
      <nav aria-label="Breadcrumb" style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', flexWrap: 'wrap' }}>
        <Link
          to="/search"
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
        <span style={{ color: 'var(--color-text-secondary)' }}>Medicine details</span>
        <span style={{ color: 'var(--color-text-muted)' }}>/</span>
        <span style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>{medicine.name}</span>
      </nav>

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

      {/* Main Medicine Details Card */}
      <section
        aria-label="Catalogue medicine reference"
        className="card customer-detail-hero"
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap' }}>
          <div className="customer-rx-emblem" aria-hidden="true">
            Rx
          </div>

          <div style={{ flex: 1, minWidth: 0 }}>
            <span
              style={{
                fontSize: '11.5px',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                color: 'var(--color-action-primary)',
                display: 'block',
                marginBottom: '4px',
              }}
            >
              {medicine.strength}
            </span>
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
                      // Ignore duplicate or network error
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
                    cursor: isSavingMed ? 'not-allowed' : 'pointer',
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

        {/* Reference Information Notice */}
        <div
          role="note"
          style={{
            marginTop: '16px',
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
              Sorted by distance • within 15 km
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
                        onClick={() => setSelectedPharmacy(pharmacy)}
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
          />
        )}
      </div>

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

      {/* Discrepancy Reporting Modal */}
      {reportingPharmacy && (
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
