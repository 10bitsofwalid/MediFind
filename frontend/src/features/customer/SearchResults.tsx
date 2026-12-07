// frontend/src/features/customer/SearchResults.tsx
import React, { useState, useEffect, useCallback, useMemo, useRef, Suspense, lazy } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import { CustomerSearchBar } from './components/CustomerSearchBar';
import { MedicineCatalogueCard } from './components/MedicineCatalogueCard';
import { SearchResultsList } from './components/SearchResultsList';
import { SearchFilterBar, type FilterState } from './components/SearchFilterBar';
import { LocationRequestBanner } from './components/LocationRequestBanner';
import { ReportDiscrepancyModal } from './components/ReportDiscrepancyModal';
import { StockAlertModal } from './components/StockAlertModal';
import { PharmacyComparePanel } from './components/PharmacyComparePanel';
import { DisclaimerBanner } from '../../components/DisclaimerBanner';
import { medicineService, type MedicineCatalogueDetails } from '../../services/medicineService';
import { useGeolocation } from './hooks/useGeolocation';
import { sanitizePhoneNumber } from './utils/routingUtils';
import { ArrowLeft, MapPin, Map, List, X } from 'lucide-react';
import { customerAccountService } from './services/customerAccountService';
import { useAuth } from '../../app/useAuth';
import type { NearbyPharmacyResult, AvailabilityFilter } from './types';

const CustomerMapView = lazy(() =>
  import('./components/CustomerMapView').then((m) => ({ default: m.CustomerMapView }))
);

const INITIAL_FILTERS: FilterState = {
  distanceKm: 15,
  availability: [],
  openNow: false,
  open24Hours: false,
  maxPrice: null,
  sortBy: 'distance',
};

type ViewMode = 'list' | 'map';

export const SearchResults: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const rawQ = searchParams.get('q');
  const queryParam = rawQ && rawQ.trim() ? rawQ.trim() : 'Paracetamol 500 mg';
  const rawArea = searchParams.get('area');
  const areaParam = rawArea && rawArea.trim() ? rawArea.trim() : 'Dhanmondi, Dhaka';
  const viewParam = (searchParams.get('view') as ViewMode) || 'list';

  const [currentMedicine, setCurrentMedicine] = useState<MedicineCatalogueDetails | null>(null);
  const [results, setResults] = useState<NearbyPharmacyResult[]>([]);
  const [filters, setFilters] = useState<FilterState>(INITIAL_FILTERS);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeCallNumber, setActiveCallNumber] = useState<string | null>(null);
  const [selectedPharmacyId, setSelectedPharmacyId] = useState<string | undefined>(undefined);
  const [bannerDismissed, setBannerDismissed] = useState<boolean>(false);
  const [reportingPharmacy, setReportingPharmacy] = useState<NearbyPharmacyResult | null>(null);
  const [alertTargetMedicine, setAlertTargetMedicine] = useState<string | null>(null);
  const [activeRoutingTarget, setActiveRoutingTarget] = useState<NearbyPharmacyResult | null>(null);
  const [comparedIds, setComparedIds] = useState<string[]>([]);

  const handleToggleCompare = (pharmacy: NearbyPharmacyResult) => {
    setComparedIds((prev) => {
      if (prev.includes(pharmacy.id)) {
        return prev.filter((id) => id !== pharmacy.id);
      }
      if (prev.length >= 3) {
        return [...prev.slice(1), pharmacy.id];
      }
      return [...prev, pharmacy.id];
    });
  };

  const comparedPharmacies = useMemo(
    () => results.filter((r) => comparedIds.includes(r.id)),
    [results, comparedIds]
  );

  // Synchronize view mode with URL search param
  const viewMode: ViewMode = viewParam === 'map' ? 'map' : 'list';

  useEffect(() => {
    document.title = `${queryParam} - Pharmacy Stock Search | MediFind`;
  }, [queryParam]);

  const setViewMode = (mode: ViewMode) => {
    const nextParams = new URLSearchParams(searchParams);
    if (mode === 'map') {
      nextParams.set('view', 'map');
    } else {
      nextParams.delete('view');
    }
    setSearchParams(nextParams);
  };

  // GPS hook
  const geo = useGeolocation();
  const { user } = useAuth();
  const fetchSeqRef = useRef<number>(0);

  const fetchResults = useCallback(
    async (medicineQuery: string, searchArea: string, lat?: number, lng?: number) => {
      const seq = ++fetchSeqRef.current;
      setIsLoading(true);
      setErrorMessage(null);

      try {
        const { medicine, results: searchResults } = await medicineService.searchNearbyPharmacies({
          query: medicineQuery,
          area: searchArea,
          latitude: lat,
          longitude: lng,
        });

        if (seq !== fetchSeqRef.current) return;
        setCurrentMedicine(medicine);
        setResults(searchResults);

        if (user?.role === 'CUSTOMER' && medicineQuery.trim()) {
          void customerAccountService
            .recordSearch({
              query: medicineQuery.trim(),
              area: searchArea,
              medicineId: medicine?.id,
            })
            .catch(() => {});
        }
      } catch (err: unknown) {
        if (seq !== fetchSeqRef.current) return;
        const message =
          err instanceof Error ? err.message : 'Failed to retrieve nearby pharmacy stock data.';
        setErrorMessage(message);
        setResults([]);
      } finally {
        if (seq === fetchSeqRef.current) {
          setIsLoading(false);
        }
      }
    },
    []
  );

  // Trigger fetch whenever route params or GPS coordinates change (single consolidated effect)
  useEffect(() => {
    const hasGps = Boolean(geo.latitude && geo.longitude);
    const effectiveArea = hasGps ? 'Current Location (GPS)' : areaParam;
    let isCancelled = false;
    const timer = setTimeout(() => {
      if (!isCancelled) {
        void fetchResults(
          queryParam,
          effectiveArea,
          geo.latitude ?? undefined,
          geo.longitude ?? undefined
        );
      }
    }, 0);

    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [queryParam, areaParam, geo.latitude, geo.longitude, fetchResults]);

  // Client-side filtering & sorting
  const filteredAndSortedResults = useMemo(() => {
    let list = [...results];

    // Distance filter
    list = list.filter((p) => p.distanceKm <= filters.distanceKm);

    // Availability multi-select
    if (filters.availability.length > 0) {
      list = list.filter((p) =>
        filters.availability.includes(p.stockStatus as AvailabilityFilter)
      );
    }

    // Open now
    if (filters.openNow) {
      list = list.filter((p) => p.isOpen);
    }

    // 24/7 only
    if (filters.open24Hours) {
      list = list.filter((p) => Boolean(p.is24Hours));
    }

    // Max price
    if (filters.maxPrice !== null && Number.isFinite(filters.maxPrice)) {
      list = list.filter((p) => p.price === undefined || p.price <= filters.maxPrice!);
    }

    // Sorting
    if (filters.sortBy === 'distance') {
      list.sort((a, b) => a.distanceKm - b.distanceKm);
    } else if (filters.sortBy === 'price') {
      list.sort((a, b) => (a.price ?? Number.POSITIVE_INFINITY) - (b.price ?? Number.POSITIVE_INFINITY));
    } else if (filters.sortBy === 'freshness') {
      list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    } else if (filters.sortBy === 'availability') {
      const rank: Record<string, number> = { available: 1, low: 2, out: 3, unverified: 4 };
      list.sort((a, b) => (rank[a.stockStatus] || 5) - (rank[b.stockStatus] || 5));
    }

    return list;
  }, [results, filters]);

  const handleSearchSubmit = ({ query: newQuery, area: newArea }: { query: string; area: string }) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('q', newQuery);
    if (newArea) nextParams.set('area', newArea);
    setSearchParams(nextParams);
  };

  const handleSelectAlternative = (altQuery: string) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('q', altQuery);
    setSearchParams(nextParams);
  };

  const handleSelectPharmacy = (pharmacyId: string) => {
    setSelectedPharmacyId(pharmacyId);
    navigate(`/medicine/${currentMedicine?.id || 'med-paracetamol-500'}?pharmacyId=${pharmacyId}`);
  };

  const handleMapSelectPharmacy = (pharmacyId: string) => {
    setSelectedPharmacyId(pharmacyId);
  };

  const handleDirections = (pharmacy: NearbyPharmacyResult) => {
    setSelectedPharmacyId(pharmacy.pharmacyId);
    setActiveRoutingTarget(pharmacy);
    setViewMode('map');
  };

  const handleCallPharmacy = (phone: string) => {
    const cleanPhone = sanitizePhoneNumber(phone) || phone;
    setActiveCallNumber(cleanPhone);
    window.location.href = `tel:${cleanPhone}`;
  };

  const handleRequestLocation = () => {
    geo.requestLocation();
  };

  const handleDismissBanner = () => {
    setBannerDismissed(true);
    geo.clearLocationError();
  };

  // Show banner if: not dismissed, no GPS fix yet, and not currently loading GPS
  const showLocationBanner =
    !bannerDismissed && !geo.latitude && !geo.longitude && !geo.isLoading;

  // Effective area label for breadcrumb
  const effectiveAreaLabel =
    geo.latitude && geo.longitude ? 'Current Location (GPS)' : areaParam;

  const hasActiveFilters =
    filters.distanceKm !== 15 ||
    filters.availability.length > 0 ||
    filters.openNow ||
    filters.open24Hours ||
    filters.maxPrice !== null ||
    filters.sortBy !== 'distance';

  return (
    <div className="page-container">
      {/* Top Breadcrumb Navigation */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
        <Link
          to="/"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            color: 'var(--color-action-primary)',
            fontSize: '13.5px',
            fontWeight: 600,
            textDecoration: 'none',
            minHeight: '36px',
          }}
          aria-label="Back to home page"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Back to Home</span>
        </Link>

        <div className="pharmacy-pill-tag" style={{ padding: '4px 11px', borderRadius: 'var(--radius-full)' }}>
          <MapPin size={13} color="var(--color-action-primary)" aria-hidden="true" />
          <span>Area: {effectiveAreaLabel}</span>
        </div>
      </div>

      {/* Main Search Bar */}
      <CustomerSearchBar
        initialQuery={queryParam}
        initialArea={areaParam}
        onSearch={handleSearchSubmit}
        onSelectSuggestion={(item) => setCurrentMedicine(item)}
        isLoading={isLoading}
        compact
      />

      {/* GPS Location Request Banner */}
      {showLocationBanner && (
        <LocationRequestBanner
          isLoading={geo.isLoading}
          permissionDenied={geo.permissionDenied}
          error={geo.error}
          onRequestLocation={handleRequestLocation}
          onDismiss={handleDismissBanner}
          onSelectArea={(ward) => handleSearchSubmit({ query: queryParam, area: ward })}
        />
      )}

      {/* Show banner again if GPS errored after user clicked "Use my location" */}
      {!bannerDismissed && geo.isLoading && (
        <LocationRequestBanner
          isLoading={true}
          permissionDenied={false}
          error={null}
          onRequestLocation={handleRequestLocation}
          onDismiss={handleDismissBanner}
          onSelectArea={(ward) => handleSearchSubmit({ query: queryParam, area: ward })}
        />
      )}

      {/* Show error/denied banner if GPS failed */}
      {!bannerDismissed && (geo.error || geo.permissionDenied) && !geo.isLoading && (
        <LocationRequestBanner
          isLoading={false}
          permissionDenied={geo.permissionDenied}
          error={geo.error}
          onRequestLocation={handleRequestLocation}
          onDismiss={handleDismissBanner}
          onSelectArea={(ward) => handleSearchSubmit({ query: queryParam, area: ward })}
        />
      )}

      {/* Medicine Catalogue Card */}
      {currentMedicine && (
        <MedicineCatalogueCard
          medicine={currentMedicine}
          onSelectAlternative={handleSelectAlternative}
        />
      )}

      {/* Mandatory Patient Safety Notice */}
      <DisclaimerBanner variant="inline" />

      {/* Main Content Layout */}
      <div className="search-results-layout">
        {/* Filters Sidebar */}
        <div className="search-sidebar-col">
          <SearchFilterBar
            filters={filters}
            onChange={setFilters}
            onReset={() => setFilters(INITIAL_FILTERS)}
            totalResultsCount={filteredAndSortedResults.length}
          />
        </div>

        {/* Results: Map / List toggle + active filter chips + content */}
        <div className="search-results-col">
          {/* View Mode Header Bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
            }}
          >
            <div
              role="group"
              aria-label="Switch between map and list view"
              className="customer-segmented-toggle"
            >
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-pressed={viewMode === 'list'}
                aria-label="List view"
                className={`customer-segmented-btn touch-target-btn${viewMode === 'list' ? ' is-active' : ''}`}
              >
                <List size={15} aria-hidden="true" />
                <span>List</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('map')}
                aria-pressed={viewMode === 'map'}
                aria-label="Map view"
                className={`customer-segmented-btn touch-target-btn${viewMode === 'map' ? ' is-active' : ''}`}
              >
                <Map size={15} aria-hidden="true" />
                <span>Map</span>
              </button>
            </div>

            {!isLoading && (
              <span className="pharmacy-pill-tag" style={{ borderRadius: 'var(--radius-full)', padding: '5px 11px' }}>
                {filteredAndSortedResults.length}{' '}
                {filteredAndSortedResults.length === 1 ? 'pharmacy' : 'pharmacies'} shown
              </span>
            )}
          </div>

          {/* Active Removable Filter Chips */}
          {hasActiveFilters && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              {filters.distanceKm !== 15 && (
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, distanceKm: 15 }))}
                  className="customer-quick-chip"
                  style={{ minHeight: '32px', padding: '4px 10px', fontSize: '12px' }}
                >
                  <span>Within {filters.distanceKm} km</span>
                  <X size={12} aria-hidden="true" />
                </button>
              )}
              {filters.availability.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() =>
                    setFilters((prev) => ({
                      ...prev,
                      availability: prev.availability.filter((item) => item !== st),
                    }))
                  }
                  className="customer-quick-chip"
                  style={{ minHeight: '32px', padding: '4px 10px', fontSize: '12px', textTransform: 'capitalize' }}
                >
                  <span>Status: {st}</span>
                  <X size={12} aria-hidden="true" />
                </button>
              ))}
              {filters.openNow && (
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, openNow: false }))}
                  className="customer-quick-chip"
                  style={{ minHeight: '32px', padding: '4px 10px', fontSize: '12px' }}
                >
                  <span>Open now</span>
                  <X size={12} aria-hidden="true" />
                </button>
              )}
              {filters.open24Hours && (
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, open24Hours: false }))}
                  className="customer-quick-chip"
                  style={{ minHeight: '32px', padding: '4px 10px', fontSize: '12px' }}
                >
                  <span>24/7 Open</span>
                  <X size={12} aria-hidden="true" />
                </button>
              )}
              {filters.maxPrice !== null && (
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, maxPrice: null }))}
                  className="customer-quick-chip"
                  style={{ minHeight: '32px', padding: '4px 10px', fontSize: '12px' }}
                >
                  <span>Max ৳{filters.maxPrice}</span>
                  <X size={12} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setFilters(INITIAL_FILTERS)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--color-action-primary)',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  padding: '4px 6px',
                }}
              >
                Clear all
              </button>
            </div>
          )}

          {/* Pharmacy Comparison Panel */}
          <PharmacyComparePanel
            pharmacies={comparedPharmacies}
            onRemove={(id) => setComparedIds((prev) => prev.filter((item) => item !== id))}
            onClear={() => setComparedIds([])}
            onSelectPharmacy={handleSelectPharmacy}
          />

          {/* Content: either List or Map — same filteredAndSortedResults feed */}
          {viewMode === 'list' ? (
            <SearchResultsList
              results={filteredAndSortedResults}
              isLoading={isLoading}
              errorMessage={errorMessage}
              searchQuery={queryParam}
              onRetry={() =>
                fetchResults(
                  queryParam,
                  effectiveAreaLabel,
                  geo.latitude ?? undefined,
                  geo.longitude ?? undefined
                )
              }
              onSelectPharmacy={handleSelectPharmacy}
              onCallPharmacy={handleCallPharmacy}
              onDirections={handleDirections}
              onSelectAlternative={handleSelectAlternative}
              onReportDiscrepancy={(pharmacy) => setReportingPharmacy(pharmacy)}
              onSubscribeAlert={(query) => setAlertTargetMedicine(query)}
              comparedIds={comparedIds}
              onToggleCompare={handleToggleCompare}
            />
          ) : (
            <Suspense
              fallback={
                <div
                  className="skeleton-shimmer responsive-map-frame"
                  style={{ width: '100%', borderRadius: 'var(--radius-lg)' }}
                  aria-label="Loading interactive pharmacy map"
                />
              }
            >
              <CustomerMapView
                results={filteredAndSortedResults}
                selectedPharmacyId={selectedPharmacyId}
                onSelectPharmacy={handleMapSelectPharmacy}
                onCallPharmacy={handleCallPharmacy}
                centerLatitude={geo.latitude ?? undefined}
                centerLongitude={geo.longitude ?? undefined}
                userLocation={
                  geo.latitude && geo.longitude
                    ? { lat: geo.latitude, lng: geo.longitude }
                    : undefined
                }
                activeRouteDestination={activeRoutingTarget}
                onClearRoute={() => setActiveRoutingTarget(null)}
              />
            </Suspense>
          )}
        </div>
      </div>

      {/* Discrepancy Reporting Modal */}
      {reportingPharmacy && (
        <ReportDiscrepancyModal
          pharmacy={reportingPharmacy}
          medicineName={currentMedicine?.name || queryParam}
          medicineId={currentMedicine?.id || 'unknown'}
          isOpen={true}
          onClose={() => setReportingPharmacy(null)}
        />
      )}

      {/* Stock Restock Alert Modal */}
      {alertTargetMedicine && (
        <StockAlertModal
          medicineName={currentMedicine?.name || alertTargetMedicine}
          genericName={currentMedicine?.genericName}
          strength={currentMedicine?.strength}
          area={areaParam}
          isOpen={true}
          onClose={() => setAlertTargetMedicine(null)}
        />
      )}

      {/* Accessibility screen-reader announcement */}
      {activeCallNumber && (
        <div role="status" className="sr-only">
          Calling pharmacy at {activeCallNumber}
        </div>
      )}
    </div>
  );
};
