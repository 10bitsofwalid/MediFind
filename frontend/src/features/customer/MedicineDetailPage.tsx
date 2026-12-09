// frontend/src/features/customer/MedicineDetailPage.tsx
import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useSearchParams, Link, useNavigate } from 'react-router-dom';
import { medicineService, type MedicineCatalogueDetails } from '../../services/medicineService';
import { RegisteredPharmaciesSection } from './components/RegisteredPharmaciesSection';
import { MedicineInfoModal } from './components/MedicineInfoModal';
import { DisclaimerBanner } from '../../components/DisclaimerBanner';
import { useRealtime } from '../../app/useRealtime';
import { resolveAreaCoordinates } from './utils/geoUtils';
import { sanitizePhoneNumber } from './utils/routingUtils';
import {
  ArrowLeft,
  Building2,
  X,
  Pill,
  Search,
} from 'lucide-react';

export const MedicineDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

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
  const requestedMedicine = queryParam || id || null;

  const [catalogueMedicines, setCatalogueMedicines] = useState<MedicineCatalogueDetails[]>([]);
  const [groupByMode, setGroupByMode] = useState<'category' | 'form'>('category');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('ALL');
  const [medicineSearchQuery, setMedicineSearchQuery] = useState('');
  const [searchResultsMeds, setSearchResultsMeds] = useState<MedicineCatalogueDetails[]>([]);
  const [isSearchingMeds, setIsSearchingMeds] = useState(false);
  const [medSearchFeedback, setMedSearchFeedback] = useState<string | null>(null);
  const [medicine, setMedicine] = useState<MedicineCatalogueDetails | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState<boolean>(Boolean(requestedMedicine));
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(requestedMedicine));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeCallNumber, setActiveCallNumber] = useState<string | null>(null);
  const { subscribe, subscribeReconnect, isFallbackActive } = useRealtime();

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
          setSearchResultsMeds(matches);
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

  const getMedicineGroupLabel = (item: MedicineCatalogueDetails, mode: 'category' | 'form'): string => {
    if (mode === 'form') {
      return item.form?.trim() || 'Other Forms';
    }
    return item.category?.trim() || item.form?.trim() || 'General Medicines';
  };

  const availableGroupLabels = useMemo(() => {
    const baseList = isFilteringMedicines ? searchResultsMeds : catalogueMedicines;
    const set = new Set<string>();
    for (const item of baseList) {
      set.add(getMedicineGroupLabel(item, groupByMode));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [catalogueMedicines, searchResultsMeds, isFilteringMedicines, groupByMode]);

  const activeCategoryFilter =
    selectedCategoryFilter === 'ALL' || availableGroupLabels.includes(selectedCategoryFilter)
      ? selectedCategoryFilter
      : 'ALL';

  const groupedMedicines = useMemo(() => {
    const source = isFilteringMedicines ? searchResultsMeds : catalogueMedicines;
    const sorted = [...source].sort((a, b) => {
      const groupA = getMedicineGroupLabel(a, groupByMode);
      const groupB = getMedicineGroupLabel(b, groupByMode);
      const cmp = groupA.localeCompare(groupB);
      return cmp !== 0 ? cmp : a.name.localeCompare(b.name);
    });

    const groups = new Map<string, MedicineCatalogueDetails[]>();
    for (const item of sorted) {
      const label = getMedicineGroupLabel(item, groupByMode);
      if (activeCategoryFilter !== 'ALL' && label !== activeCategoryFilter) {
        continue;
      }
      const bucket = groups.get(label);
      if (bucket) {
        bucket.push(item);
      } else {
        groups.set(label, [item]);
      }
    }
    return Array.from(groups.entries());
  }, [catalogueMedicines, searchResultsMeds, isFilteringMedicines, groupByMode, activeCategoryFilter]);

  const displayedCatalogueCount = useMemo(
    () => groupedMedicines.reduce((sum, [, items]) => sum + items.length, 0),
    [groupedMedicines]
  );

  const openMedicinePopup = (selected: MedicineCatalogueDetails) => {
    setErrorMessage(null);
    setIsLoading(false);
    setMedicine(selected);
    setIsDetailModalOpen(true);
  };

  const inspectMedicineByIdOrName = async (medIdOrName: string) => {
    const trimmed = medIdOrName.trim();
    if (!trimmed) return;
    const lower = trimmed.toLowerCase();
    const cached = catalogueMedicines.find(
      (item) =>
        item.id.toLowerCase() === lower ||
        item.name.toLowerCase() === lower
    );
    if (cached) {
      openMedicinePopup(cached);
      return;
    }

    setIsDetailModalOpen(true);
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const med = await medicineService.getMedicineById(trimmed);
      setMedicine(med);
    } catch (err: unknown) {
      setMedicine(null);
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load medicine information.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCloseMedicineModal = () => {
    setIsDetailModalOpen(false);
    setMedicine(null);
    setErrorMessage(null);
    setIsLoading(false);
    if (id || queryParam) {
      navigate(activeSection === 'pharmacies' ? '/medicine?tab=pharmacies' : '/medicine', {
        replace: true,
      });
    }
  };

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
      setSearchResultsMeds(matches);
      if (matches.length === 0) {
        setMedSearchFeedback(`No medicine found matching "${trimmed}".`);
        return;
      }
      const lower = trimmed.toLowerCase();
      const exact =
        matches.find((m) => m.name.toLowerCase() === lower) ||
        matches.find((m) => m.genericName.toLowerCase() === lower) ||
        matches[0];
      openMedicinePopup(exact);
    } catch {
      setMedSearchFeedback('Unable to search medicines right now. Please try again.');
    } finally {
      setIsSearchingMeds(false);
    }
  };

  useEffect(() => {
    let active = true;

    if (!requestedMedicine) {
      const resetTimer = setTimeout(() => {
        if (!active) return;
        setMedicine(null);
        setErrorMessage(null);
        setIsLoading(false);
        setIsDetailModalOpen(false);
      }, 0);

      return () => {
        active = false;
        clearTimeout(resetTimer);
      };
    }

    const timer = setTimeout(async () => {
      setIsDetailModalOpen(true);
      setIsLoading(true);
      setErrorMessage(null);

      try {
        const med = await medicineService.getMedicineById(requestedMedicine);
        if (!active) return;
        setMedicine(med);
      } catch (err: unknown) {
        if (!active) return;
        const msg = err instanceof Error ? err.message : 'Unable to load medicine information.';
        setErrorMessage(msg);
      } finally {
        if (active) setIsLoading(false);
      }
    }, 0);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [requestedMedicine]);

  useEffect(() => {
    const refreshCatalogueSilently = () => {
      void medicineService
        .listAllMedicines()
        .then((list) => setCatalogueMedicines(list))
        .catch(() => undefined);

      const trimmedQuery = medicineSearchQuery.trim();
      if (trimmedQuery) {
        void medicineService
          .listAllMedicines(trimmedQuery)
          .then((matches) => setSearchResultsMeds(matches))
          .catch(() => undefined);
      }

      const activeTarget = requestedMedicine || medicine?.id;
      if (isDetailModalOpen && activeTarget) {
        void medicineService
          .getMedicineById(activeTarget)
          .then((med) => {
            if (med) setMedicine(med);
          })
          .catch(() => undefined);
      }
    };

    const unsub = subscribe(
      ['medicine.updated', 'inventory.updated', 'pharmacy.status_changed', 'pharmacy.updated'],
      refreshCatalogueSilently
    );
    const unsubReconnect = subscribeReconnect(refreshCatalogueSilently);
    return () => {
      unsub();
      unsubReconnect();
    };
  }, [
    subscribe,
    subscribeReconnect,
    medicineSearchQuery,
    requestedMedicine,
    isDetailModalOpen,
    medicine?.id,
  ]);

  useEffect(() => {
    if (!isFallbackActive) return;
    const pollId = window.setInterval(() => {
      void medicineService
        .listAllMedicines()
        .then((list) => setCatalogueMedicines(list))
        .catch(() => undefined);
    }, 20000);
    return () => window.clearInterval(pollId);
  }, [isFallbackActive]);

  useEffect(() => {
    if (isDetailModalOpen && medicine?.name) {
      document.title = `${medicine.name} - Medicine Details | MediFind`;
    } else if (activeSection === 'pharmacies') {
      document.title = 'Registered Pharmacies & Profiles | MediFind';
    } else {
      document.title = 'Medicine Details & Pharmacies | MediFind';
    }
  }, [activeSection, medicine, isDetailModalOpen]);

  const originCoords = useMemo<{ lat: number; lng: number }>(() => {
    if (latParam !== undefined && lngParam !== undefined) {
      return { lat: latParam, lng: lngParam };
    }
    return resolveAreaCoordinates(areaParam);
  }, [latParam, lngParam, areaParam]);

  const handleCall = (phone: string) => {
    const clean = sanitizePhoneNumber(phone) || phone;
    setActiveCallNumber(clean);
    window.location.href = `tel:${clean}`;
  };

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
        {activeSection === 'pharmacies' ? (
          <span style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>Registered pharmacies</span>
        ) : medicine ? (
          <>
            <Link
              to="/medicine"
              onClick={handleCloseMedicineModal}
              style={{
                color: 'var(--color-action-primary)',
                textDecoration: 'none',
                fontWeight: 500,
              }}
            >
              Medicine details
            </Link>
            <span style={{ color: 'var(--color-text-muted)' }}>/</span>
            <span style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>{medicine.name}</span>
          </>
        ) : (
          <span style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>Medicine details</span>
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
            Gather reference details about medicines and their usage, or explore registered pharmacy profiles.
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
          originCoords={originCoords}
          onCallPharmacy={handleCall}
          onInspectMedicine={(medIdOrName) => {
            void inspectMedicineByIdOrName(medIdOrName);
          }}
        />
      ) : (
        <>
          {/* All Registered Medicines Sorted by Category / Type + Single-Medicine Search */}
          {catalogueMedicines.length > 0 && (
            <section
              aria-label="All registered medicines sorted by category"
              className="card customer-panel-card"
              style={{
                padding: '16px 18px',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    {isFilteringMedicines
                      ? `Matching medicines (${displayedCatalogueCount})`
                      : `All Registered Medicines (${displayedCatalogueCount})`}
                  </span>

                  {/* Sort / Group Toggle: By Category vs By Medicine Type (Form) */}
                  <div
                    role="group"
                    aria-label="Sort medicines by category or type"
                    className="customer-segmented-toggle"
                    style={{ padding: '2px' }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setGroupByMode('category');
                        setSelectedCategoryFilter('ALL');
                      }}
                      aria-pressed={groupByMode === 'category'}
                      className={`customer-segmented-btn${groupByMode === 'category' ? ' is-active' : ''}`}
                      style={{ minHeight: '28px', padding: '3px 10px', fontSize: '11.5px' }}
                    >
                      By Category
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setGroupByMode('form');
                        setSelectedCategoryFilter('ALL');
                      }}
                      aria-pressed={groupByMode === 'form'}
                      className={`customer-segmented-btn${groupByMode === 'form' ? ' is-active' : ''}`}
                      style={{ minHeight: '28px', padding: '3px 10px', fontSize: '11.5px' }}
                    >
                      By Type (Form)
                    </button>
                  </div>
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

              {/* Category / Type Quick Filter Pills */}
              {availableGroupLabels.length > 1 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryFilter('ALL')}
                    className="customer-quick-chip"
                    aria-pressed={activeCategoryFilter === 'ALL'}
                    style={{
                      minHeight: '30px',
                      padding: '3px 10px',
                      fontSize: '11.5px',
                      borderColor: activeCategoryFilter === 'ALL' ? 'var(--color-action-primary)' : undefined,
                      backgroundColor: activeCategoryFilter === 'ALL' ? 'var(--color-action-subtle)' : undefined,
                      color: activeCategoryFilter === 'ALL' ? 'var(--color-action-primary)' : undefined,
                    }}
                  >
                    All ({(isFilteringMedicines ? searchResultsMeds : catalogueMedicines).length})
                  </button>
                  {availableGroupLabels.map((label) => {
                    const isSelected = activeCategoryFilter === label;
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() => setSelectedCategoryFilter(label)}
                        className="customer-quick-chip"
                        aria-pressed={isSelected}
                        style={{
                          minHeight: '30px',
                          padding: '3px 10px',
                          fontSize: '11.5px',
                          borderColor: isSelected ? 'var(--color-action-primary)' : undefined,
                          backgroundColor: isSelected ? 'var(--color-action-subtle)' : undefined,
                          color: isSelected ? 'var(--color-action-primary)' : undefined,
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}

              {medSearchFeedback && (
                <div
                  role="status"
                  style={{ fontSize: '12px', color: 'var(--color-status-problem)' }}
                >
                  {medSearchFeedback}
                </div>
              )}

              {/* Grouped Medicine List by Category / Type */}
              {isFilteringMedicines && isSearchingMeds && groupedMedicines.length === 0 ? (
                <span style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
                  Searching medicine catalogue...
                </span>
              ) : groupedMedicines.length === 0 ? (
                <span style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
                  {isFilteringMedicines
                    ? `No catalogue medicines match "${medicineSearchQuery}".`
                    : 'No medicines available in catalogue.'}
                </span>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {groupedMedicines.map(([groupLabel, items]) => (
                    <div
                      key={groupLabel}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 'var(--radius-md)',
                        backgroundColor: 'var(--color-surface-canvas)',
                        border: '1px solid #e2ecf2',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                        <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-action-primary)' }}>
                          {groupLabel}
                        </span>
                        <span style={{ fontSize: '11px', color: 'var(--color-text-muted)', fontWeight: 600 }}>
                          {items.length} {items.length === 1 ? 'medicine' : 'medicines'}
                        </span>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px' }}>
                        {items.map((item) => {
                          const isCurrent = Boolean(
                            isDetailModalOpen &&
                              medicine &&
                              (item.id === medicine.id || item.name === medicine.name)
                          );
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => openMedicinePopup(item)}
                              className="customer-quick-chip"
                              aria-pressed={isCurrent}
                              style={{
                                minHeight: '34px',
                                padding: '5px 11px',
                                fontSize: '12px',
                                borderColor: isCurrent ? 'var(--color-action-primary)' : undefined,
                                backgroundColor: isCurrent ? 'var(--color-action-subtle)' : '#ffffff',
                                color: isCurrent ? 'var(--color-action-primary)' : undefined,
                              }}
                            >
                              <Pill size={12} aria-hidden="true" />
                              <span>{item.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          <section
            aria-label="Select a medicine to inspect"
            className="card customer-panel-card"
            style={{
              padding: '18px 20px',
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              backgroundColor: 'var(--color-surface-subtle)',
            }}
          >
            <Pill size={18} style={{ color: 'var(--color-action-primary)', flexShrink: 0 }} aria-hidden="true" />
            <div style={{ fontSize: '13.5px', color: 'var(--color-text-secondary)' }}>
              Select any medicine from the directory above or search by medicine name to open a pop-up with its drug overview, usage details, storage guidelines, and same-generic alternatives.
            </div>
          </section>

          {/* Reference disclaimer banner */}
          <DisclaimerBanner variant="banner" />
        </>
      )}

      {/* Pop-up modal for selected medicine details */}
      <MedicineInfoModal
        isOpen={isDetailModalOpen}
        medicine={medicine}
        isLoading={isLoading}
        errorMessage={errorMessage}
        onClose={handleCloseMedicineModal}
        onCheckNearbyStock={(medName) => {
          navigate(`/search?q=${encodeURIComponent(medName)}`);
        }}
        onCheckAlternativeStock={(altName) => {
          navigate(`/search?q=${encodeURIComponent(altName)}`);
        }}
      />

      {activeCallNumber && (
        <div role="status" className="sr-only">
          Dialing {activeCallNumber}
        </div>
      )}
    </div>
  );
};
