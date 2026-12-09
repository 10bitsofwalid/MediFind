// frontend/src/features/customer/HomePage.tsx
import React, { useState, useEffect, Suspense, lazy } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { CustomerSearchBar } from './components/CustomerSearchBar';
import { MobileResultsPreview } from './components/MobileResultsPreview';
import { DisclaimerBanner } from '../../components/DisclaimerBanner';
import { medicineService } from '../../services/medicineService';
import { isMockApiEnabled } from '../../services/pharmacyService';
import { MapPin, Store, Search, ShieldCheck, Navigation, Compass, Pill, Sparkles, Clock, Trash2 } from 'lucide-react';
import { customerAccountService, type SearchHistoryItem } from './services/customerAccountService';
import { useAuth } from '../../app/useAuth';
import { useRealtime } from '../../app/useRealtime';
import { CUSTOMER_COPY, getSavedLocale, saveLocale, type SupportedLocale } from './utils/i18n';
import type { NearbyPharmacyResult } from './types';

const CustomerMapView = lazy(() =>
  import('./components/CustomerMapView').then((m) => ({ default: m.CustomerMapView }))
);

// Seeded initial preview data matching UI Design Page 2, Page 4 & Page 11
const DEMO_PREVIEW_RESULTS: NearbyPharmacyResult[] = [
  {
    id: 'demo-res-1',
    pharmacyId: 'pharma-1',
    pharmacyName: 'Green Cross Pharmacy',
    isVerified: true,
    address: '14 Lake Road, Dhanmondi, Dhaka',
    phone: '+8801711000001',
    latitude: 23.7461,
    longitude: 90.3742,
    distanceKm: 1.2,
    isOpen: true,
    openingHoursText: 'Open until 10:00 PM',
    stockStatus: 'available',
    quantity: 14,
    updatedAt: new Date(Date.now() - 12 * 60 * 1000).toISOString(), // 12 min ago
    isStale: false,
    medicineId: 'med-paracetamol-500',
    medicineName: 'Paracetamol 500 mg',
    genericName: 'Paracetamol',
    strength: '500 mg',
    form: 'Tablet',
    isDemoData: true,
  },
  {
    id: 'demo-res-2',
    pharmacyId: 'pharma-2',
    pharmacyName: 'CarePoint Pharmacy',
    isVerified: true,
    address: '28 Road 7A, Dhanmondi, Dhaka',
    phone: '+8801711000002',
    latitude: 23.7505,
    longitude: 90.3795,
    distanceKm: 2.4,
    isOpen: true,
    openingHoursText: 'Open until 9:00 PM',
    stockStatus: 'low',
    quantity: 4,
    updatedAt: new Date(Date.now() - 34 * 60 * 1000).toISOString(), // 34 min ago
    isStale: false,
    medicineId: 'med-paracetamol-500',
    medicineName: 'Paracetamol 500 mg',
    genericName: 'Paracetamol',
    strength: '500 mg',
    form: 'Tablet',
    isDemoData: true,
  },
  {
    id: 'demo-res-3',
    pharmacyId: 'pharma-3',
    pharmacyName: 'CityWell Pharmacy',
    isVerified: true,
    address: 'Plot 12, Mirpur Road, Dhaka',
    phone: '+8801711000003',
    latitude: 23.7550,
    longitude: 90.3850,
    distanceKm: 3.1,
    isOpen: true,
    openingHoursText: 'Open until 11:00 PM',
    stockStatus: 'available',
    quantity: 8,
    updatedAt: new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString(), // 26h ago -> Stale
    isStale: true,
    medicineId: 'med-paracetamol-500',
    medicineName: 'Paracetamol 500 mg',
    genericName: 'Paracetamol',
    strength: '500 mg',
    form: 'Tablet',
    isDemoData: true,
  },
];

const QUICK_SEARCH_MEDICINES = [
  'Paracetamol 500 mg',
  'Amoxicillin 500 mg',
  'Omeprazole 20 mg',
  'Cetirizine 10 mg',
];

export const HomePage: React.FC = () => {
  const navigate = useNavigate();
  const mockMode = isMockApiEnabled();
  const { user } = useAuth();
  const { subscribe, subscribeReconnect, isFallbackActive } = useRealtime();
  const [activeCallNumber, setActiveCallNumber] = useState<string | null>(null);
  const [previewResults, setPreviewResults] = useState<NearbyPharmacyResult[]>(
    mockMode ? DEMO_PREVIEW_RESULTS : []
  );
  const [previewLoading, setPreviewLoading] = useState<boolean>(!mockMode);
  const [recentSearches, setRecentSearches] = useState<SearchHistoryItem[]>([]);
  const [locale, setLocale] = useState<SupportedLocale>(() => getSavedLocale());
  const copy = CUSTOMER_COPY[locale];

  useEffect(() => {
    document.title = 'MediFind - Find Medicine Availability Near You';
  }, []);

  useEffect(() => {
    if (mockMode) return;
    let active = true;
    medicineService
      .searchNearbyPharmacies({ query: 'Paracetamol', area: 'Dhanmondi, Dhaka', radiusKm: 15 })
      .then(({ results }) => {
        if (active) {
          setPreviewResults(results.slice(0, 3));
        }
      })
      .catch(() => {
        if (active) {
          setPreviewResults([]);
        }
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mockMode]);

  useEffect(() => {
    if (user?.role !== 'CUSTOMER') {
      return;
    }
    let active = true;
    customerAccountService
      .getSearchHistory(6)
      .then((items) => {
        if (active) setRecentSearches(items);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.role]);

  useEffect(() => {
    if (mockMode) return;
    const refreshHomeSilently = () => {
      medicineService
        .searchNearbyPharmacies({ query: 'Paracetamol', area: 'Dhanmondi, Dhaka', radiusKm: 15 })
        .then(({ results }) => {
          setPreviewResults(results.slice(0, 3));
        })
        .catch(() => undefined);
      if (user?.role === 'CUSTOMER') {
        customerAccountService
          .getSearchHistory(6)
          .then((items) => setRecentSearches(items))
          .catch(() => undefined);
      }
    };

    const unsub = subscribe(
      [
        'inventory.updated',
        'pharmacy.status_changed',
        'pharmacy.updated',
        'medicine.updated',
        'search_history.updated',
      ],
      refreshHomeSilently
    );
    const unsubReconnect = subscribeReconnect(refreshHomeSilently);
    return () => {
      unsub();
      unsubReconnect();
    };
  }, [mockMode, user?.role, subscribe, subscribeReconnect]);

  useEffect(() => {
    if (!isFallbackActive || mockMode) return;
    const pollId = window.setInterval(() => {
      medicineService
        .searchNearbyPharmacies({ query: 'Paracetamol', area: 'Dhanmondi, Dhaka', radiusKm: 15 })
        .then(({ results }) => setPreviewResults(results.slice(0, 3)))
        .catch(() => undefined);
    }, 20000);
    return () => window.clearInterval(pollId);
  }, [isFallbackActive, mockMode]);

  const handleSearch = ({ query, area, useLocation }: { query: string; area: string; useLocation: boolean }) => {
    const trimmedQ = query.trim();
    const trimmedArea = area.trim();
    const params = new URLSearchParams();
    if (trimmedQ) params.set('q', trimmedQ);
    if (trimmedArea) params.set('area', trimmedArea);
    if (useLocation) params.set('geo', '1');
    navigate(`/search?${params.toString()}`);
  };

  const handleSelectPharmacy = (pharmacyId: string) => {
    navigate(`/search?pharmacyId=${pharmacyId}&q=Paracetamol`);
  };

  const handleCallPharmacy = (phone: string) => {
    setActiveCallNumber(phone);
    window.location.href = `tel:${phone}`;
  };

  return (
    <div className="page-container page-container--home">
      {/* Elevated Discovery Hero Band */}
      <section className="customer-hero-band" aria-label="Medicine search">
        <header
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
            <div className="customer-kicker-pill">
              <MapPin size={13} aria-hidden="true" />
              <span>{copy.badge}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                const next: SupportedLocale = locale === 'en' ? 'bn' : 'en';
                setLocale(next);
                saveLocale(next);
              }}
              className="btn-secondary"
              style={{ fontSize: '12px', padding: '4px 10px', borderRadius: '999px', fontWeight: 600 }}
              aria-label="Switch language between English and Bangla"
            >
              {locale === 'en' ? 'বাংলা' : 'English'}
            </button>
          </div>

          <h1
            style={{
              fontSize: 'clamp(26px, 4.2vw, 38px)',
              fontWeight: 800,
              letterSpacing: '-0.03em',
              lineHeight: 1.13,
              color: 'var(--color-text-primary)',
              margin: 0,
            }}
          >
            {copy.heroLine1}
            <br />
            {copy.heroLine2}
          </h1>

          <p
            style={{
              fontSize: 'clamp(14px, 2vw, 16px)',
              color: 'var(--color-text-secondary)',
              margin: 0,
              maxWidth: '680px',
              lineHeight: 1.55,
            }}
          >
            {copy.heroDesc}
          </p>
        </header>

        {/* Main Search Component */}
        <CustomerSearchBar onSearch={handleSearch} initialQuery="Paracetamol 500 mg" initialArea="Dhanmondi, Dhaka" />

        {/* One-Tap Common Medicine Quick Searches */}
        <div className="customer-quick-chips" aria-label="Common medicine searches">
          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <Sparkles size={13} color="var(--color-action-primary)" aria-hidden="true" />
            <span>Quick search:</span>
          </span>
          {QUICK_SEARCH_MEDICINES.map((med) => (
            <button
              key={med}
              type="button"
              onClick={() => handleSearch({ query: med, area: 'Dhanmondi, Dhaka', useLocation: false })}
              className="customer-quick-chip"
            >
              <Pill size={13} color="var(--color-action-primary)" aria-hidden="true" />
              <span>{med}</span>
            </button>
          ))}
        </div>

        {/* Authenticated Customer Recent Search History */}
        {user?.role === 'CUSTOMER' && recentSearches.length > 0 && (
          <div className="customer-quick-chips" aria-label="Recent searches">
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <Clock size={13} aria-hidden="true" />
              <span>Recent:</span>
            </span>
            {recentSearches.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  handleSearch({
                    query: item.query,
                    area: item.area || 'Dhanmondi, Dhaka',
                    useLocation: false,
                  })
                }
                className="customer-quick-chip"
              >
                <span>{item.query}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={async () => {
                await customerAccountService.clearSearchHistory().catch(() => {});
                setRecentSearches([]);
              }}
              style={{
                background: 'none',
                border: 'none',
                fontSize: '11.5px',
                color: 'var(--color-text-secondary)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
              }}
              aria-label="Clear search history"
            >
              <Trash2 size={12} aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>
        )}
      </section>

      {/* Top Banner Disclaimer */}
      <DisclaimerBanner variant="banner" />

      {/* Discovery Grid: Results Preview & Map Preview */}
      <div className="customer-home-grid">
        {/* Left Column: Nearby Results Preview */}
        <div style={{ minWidth: 0 }}>
          <MobileResultsPreview
            results={previewResults}
            subtitle={mockMode ? 'Sample Paracetamol 500 mg listings' : 'Live Paracetamol listings near Dhaka'}
            isLoading={previewLoading}
            onSelectPharmacy={handleSelectPharmacy}
            onCallPharmacy={handleCallPharmacy}
          />
        </div>

        {/* Right Column: Visual Map Preview Card */}
        <div
          className="card customer-panel-card"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div className="pharmacy-section-icon" aria-hidden="true" style={{ width: '34px', height: '34px', borderRadius: '10px' }}>
                <Compass size={17} />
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
                  Interactive Map Preview
                </h3>
                <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                  {mockMode ? 'Sample Dhanmondi pharmacy pins' : 'Verified nearby pharmacy pins'}
                </span>
              </div>
            </div>
            <span className="pharmacy-pill-tag" style={{ color: 'var(--color-action-primary)', backgroundColor: 'var(--color-action-subtle)', borderColor: 'rgba(23, 107, 135, 0.22)' }}>
              Live in search
            </span>
          </div>

          {/* Interactive Live Map Preview */}
          <Suspense
            fallback={
              <div
                className="skeleton-shimmer responsive-map-frame--preview"
                style={{ width: '100%', borderRadius: 'var(--radius-lg)' }}
                aria-label="Loading map preview"
              />
            }
          >
            <CustomerMapView
              results={previewResults}
              onSelectPharmacy={handleSelectPharmacy}
              onCallPharmacy={handleCallPharmacy}
              centerLatitude={23.7505}
              centerLongitude={90.3795}
              height="clamp(230px, 34vh, 280px)"
            />
          </Suspense>

          <div
            style={{
              fontSize: '12.5px',
              color: 'var(--color-text-secondary)',
              lineHeight: 1.45,
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: '#f8fafc',
              border: '1px solid #e3ebf1',
            }}
          >
            Map and list always show the same verified pharmacies and stock states. GPS location is only used with your permission.
          </div>
        </div>
      </div>

      {/* 3 Step Process Section */}
      <section aria-label="How MediFind works">
        <div style={{ marginBottom: '14px' }}>
          <h2
            style={{
              fontSize: '19px',
              fontWeight: 700,
              letterSpacing: '-0.015em',
              color: 'var(--color-text-primary)',
              margin: '0 0 4px',
            }}
          >
            A clearer way to check local availability
          </h2>
          <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--color-text-secondary)' }}>
            Designed for quick decisions when you or someone you care for needs medicine nearby.
          </p>
        </div>
        <div className="customer-steps-grid">
          <div className="card card-interactive customer-step-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="customer-step-badge">01</span>
              <Search size={17} color="var(--color-action-primary)" aria-hidden="true" />
            </div>
            <h3 style={{ fontSize: '15.5px', fontWeight: 700, margin: '2px 0 0', color: 'var(--color-text-primary)' }}>
              Search your medicine
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', margin: 0, lineHeight: 1.5 }}>
              Brand and generic-name search with useful catalogue alternatives.
            </p>
          </div>

          <div className="card card-interactive customer-step-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="customer-step-badge">02</span>
              <ShieldCheck size={17} color="var(--color-action-primary)" aria-hidden="true" />
            </div>
            <h3 style={{ fontSize: '15.5px', fontWeight: 700, margin: '2px 0 0', color: 'var(--color-text-primary)' }}>
              Compare nearby stock
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', margin: 0, lineHeight: 1.5 }}>
              See availability, freshness timestamp, distance, and operating hours.
            </p>
          </div>

          <div className="card card-interactive customer-step-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="customer-step-badge">03</span>
              <Navigation size={17} color="var(--color-action-primary)" aria-hidden="true" />
            </div>
            <h3 style={{ fontSize: '15.5px', fontWeight: 700, margin: '2px 0 0', color: 'var(--color-text-primary)' }}>
              Choose your next step
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', margin: 0, lineHeight: 1.5 }}>
              Open a route, call to confirm stock, or sign in to reserve a short hold.
            </p>
          </div>
        </div>
      </section>

      {/* For Pharmacy Teams Banner */}
      <aside
        className="customer-panel-card"
        style={{
          marginTop: 'auto',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '14px',
          background: 'linear-gradient(135deg, #f8fbfd 0%, #ffffff 70%)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: '1 1 260px' }}>
          <div className="pharmacy-section-icon" aria-hidden="true">
            <Store size={19} />
          </div>
          <div>
            <strong style={{ fontSize: '14.5px', color: 'var(--color-text-primary)', display: 'block', marginBottom: '2px' }}>
              For pharmacy teams
            </strong>
            <span style={{ fontSize: '13px', color: 'var(--color-text-secondary)' }}>
              Manage a verified pharmacy profile, update stock in one tap, and handle reservation requests.
            </span>
          </div>
        </div>
        <Link
          to="/pharmacy/register"
          className="btn-secondary btn-action btn-action--secondary"
          style={{ color: 'var(--color-action-primary)' }}
        >
          <Store size={15} aria-hidden="true" />
          <span>Explore pharmacy tools</span>
        </Link>
      </aside>

      {/* Screen Reader status alert for telephone triggers */}
      {activeCallNumber && (
        <div role="status" className="sr-only">
          Dialing {activeCallNumber}
        </div>
      )}
    </div>
  );
};

