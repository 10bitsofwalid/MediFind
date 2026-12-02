// frontend/src/features/customer/components/CustomerSearchBar.tsx
import React, { useState, useEffect, useRef } from 'react';
import { Search, MapPin, Navigation, ArrowRight, X, ShieldCheck } from 'lucide-react';
import { MedicineSuggestions } from './MedicineSuggestions';
import { medicineCatalogueService, type MedicineCatalogueItem } from '../services/medicineCatalogueService';

interface CustomerSearchBarProps {
  initialQuery?: string;
  initialArea?: string;
  onSearch: (params: { query: string; area: string; useLocation: boolean }) => void;
  onSelectSuggestion?: (item: MedicineCatalogueItem) => void;
  isLoading?: boolean;
  compact?: boolean;
}

export const CustomerSearchBar: React.FC<CustomerSearchBarProps> = ({
  initialQuery = '',
  initialArea = '',
  onSearch,
  onSelectSuggestion,
  isLoading = false,
  compact = false,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [area, setArea] = useState(initialArea);
  const [useLocation, setUseLocation] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Sync state during render when props change (official React recommended pattern)
  const [prevInitialQuery, setPrevInitialQuery] = useState(initialQuery);
  if (initialQuery !== prevInitialQuery) {
    setPrevInitialQuery(initialQuery);
    setQuery(initialQuery);
  }

  const [prevInitialArea, setPrevInitialArea] = useState(initialArea);
  if (initialArea !== prevInitialArea) {
    setPrevInitialArea(initialArea);
    setArea(initialArea);
  }

  // Suggestions state
  const [suggestions, setSuggestions] = useState<MedicineCatalogueItem[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [isSearchingSuggestions, setIsSearchingSuggestions] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);

  const containerRef = useRef<HTMLDivElement>(null);
  const suggestionReqSeqRef = useRef<number>(0);

  // Debounced suggestion fetching with stale-response guard
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return;
    }

    let active = true;
    const reqSeq = ++suggestionReqSeqRef.current;
    const timer = setTimeout(async () => {
      setIsSearchingSuggestions(true);
      try {
        const matches = await medicineCatalogueService.searchSuggestions(trimmed);
        if (active && reqSeq === suggestionReqSeqRef.current) {
          setSuggestions(matches);
          setHighlightedIndex(-1);
          setShowSuggestions(matches.length > 0);
        }
      } catch {
        if (active && reqSeq === suggestionReqSeqRef.current) {
          setSuggestions([]);
          setHighlightedIndex(-1);
        }
      } finally {
        if (active && reqSeq === suggestionReqSeqRef.current) {
          setIsSearchingSuggestions(false);
        }
      }
    }, 180);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  // Close suggestions when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) {
      setValidationError('Please enter a medicine name, generic name, or strength.');
      return;
    }
    setValidationError(null);
    setShowSuggestions(false);
    onSearch({ query: query.trim(), area: area.trim(), useLocation });
  };

  const handleSelectSuggestion = (item: MedicineCatalogueItem) => {
    setQuery(item.name);
    setShowSuggestions(false);
    setValidationError(null);
    if (onSelectSuggestion) {
      onSelectSuggestion(item);
    }
    onSearch({ query: item.name, area: area.trim(), useLocation });
  };

  const handleUseCurrentLocation = () => {
    setUseLocation(true);
    setArea('Current Location (GPS)');
  };

  const isDropdownOpen = showSuggestions && query.trim().length >= 2;

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isDropdownOpen || suggestions.length === 0) {
      if (e.key === 'Escape') {
        setShowSuggestions(false);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && highlightedIndex >= 0 && suggestions[highlightedIndex]) {
      e.preventDefault();
      handleSelectSuggestion(suggestions[highlightedIndex]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setShowSuggestions(false);
      setHighlightedIndex(-1);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      role="search"
      aria-label="Search medicine and pharmacy availability"
      className={`search-bar-form${compact ? ' search-bar-form--compact' : ''}`}
    >
      <div className={`search-bar-grid${compact ? ' search-bar-grid--compact' : ''}`}>
        {/* Medicine Name / Generic Input with Suggestions Dropdown */}
        <div ref={containerRef} style={{ position: 'relative', minWidth: 0 }}>
          <label
            htmlFor="medicine-search-input"
            style={{
              display: 'block',
              fontSize: '12px',
              fontWeight: 600,
              color: 'var(--color-text-secondary)',
              marginBottom: '6px',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
            }}
          >
            Medicine name
          </label>
          <div style={{ position: 'relative' }}>
            <Search
              size={18}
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
              id="medicine-search-input"
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlightedIndex(-1);
                if (validationError) setValidationError(null);
              }}
              onKeyDown={handleInputKeyDown}
              onFocus={() => {
                if (suggestions.length > 0 && query.trim().length >= 2) {
                  setShowSuggestions(true);
                }
              }}
              placeholder="e.g. Paracetamol 500 mg"
              aria-required="true"
              aria-invalid={!!validationError}
              aria-describedby={validationError ? 'search-validation-error' : undefined}
              aria-autocomplete="list"
              aria-expanded={isDropdownOpen}
              aria-activedescendant={
                isDropdownOpen && highlightedIndex >= 0 && suggestions[highlightedIndex]
                  ? `med-suggestion-${suggestions[highlightedIndex].id}`
                  : undefined
              }
              className={`medifind-input${validationError ? ' is-invalid' : ''}`}
              style={{
                padding: '10px 40px 10px 38px',
                backgroundColor: 'var(--color-surface-canvas)',
              }}
            />
            {query.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSuggestions([]);
                  setHighlightedIndex(-1);
                  setShowSuggestions(false);
                }}
                style={{
                  position: 'absolute',
                  right: '4px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  color: 'var(--color-text-secondary)',
                  cursor: 'pointer',
                  width: '36px',
                  height: '36px',
                  borderRadius: 'var(--radius-full)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                aria-label="Clear medicine search input"
              >
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Autocomplete Suggestions dropdown */}
          {isDropdownOpen && (
            <MedicineSuggestions
              suggestions={suggestions}
              onSelect={handleSelectSuggestion}
              isLoading={isSearchingSuggestions}
              highlightedIndex={highlightedIndex}
              onHighlightChange={setHighlightedIndex}
            />
          )}
        </div>

        {/* Area / Location Fallback Input */}
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', gap: '8px', flexWrap: 'wrap' }}>
            <label
              htmlFor="area-search-input"
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: 'var(--color-text-secondary)',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              Your area
            </label>
            <button
              type="button"
              onClick={handleUseCurrentLocation}
              style={{
                backgroundColor: useLocation ? 'var(--color-action-subtle)' : 'transparent',
                border: useLocation ? '1px solid rgba(23, 107, 135, 0.3)' : '1px solid transparent',
                borderRadius: 'var(--radius-full)',
                color: 'var(--color-action-primary)',
                fontSize: '12px',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                cursor: 'pointer',
                padding: '3px 9px',
              }}
              aria-label="Use current location via browser GPS"
            >
              <Navigation size={12} aria-hidden="true" />
              <span>{useLocation ? 'Using GPS location' : 'Use current location'}</span>
            </button>
          </div>
          <div style={{ position: 'relative' }}>
            <MapPin
              size={18}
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
              id="area-search-input"
              type="text"
              value={area}
              onChange={(e) => {
                setArea(e.target.value);
                setUseLocation(false);
              }}
              placeholder="e.g. Dhanmondi, Dhaka"
              className="medifind-input"
              style={{
                padding: '10px 14px 10px 38px',
                backgroundColor: 'var(--color-surface-canvas)',
              }}
            />
          </div>
        </div>

        {/* Action Button */}
        <div>
          <button
            type="submit"
            className="btn-primary"
            disabled={isLoading}
            style={{
              width: '100%',
              minHeight: '44px',
              padding: '10px 20px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              fontWeight: 600,
              fontSize: '14px',
              borderRadius: 'var(--radius-md)',
              cursor: isLoading ? 'wait' : 'pointer',
              whiteSpace: 'nowrap',
            }}
            aria-label="Search nearby pharmacies reporting this medicine"
          >
            {isLoading ? (
              <span className="spinner-small" aria-hidden="true" />
            ) : null}
            <span>{isLoading ? 'Searching...' : 'Search nearby'}</span>
            {!isLoading && <ArrowRight size={16} aria-hidden="true" />}
          </button>
        </div>
      </div>

      {validationError && (
        <div
          id="search-validation-error"
          role="alert"
          style={{
            marginTop: '10px',
            color: 'var(--color-status-problem)',
            fontSize: '12px',
            fontWeight: 500,
          }}
        >
          {validationError}
        </div>
      )}

      {/* Helper text explaining guest access and role boundary */}
      <div
        style={{
          marginTop: '12px',
          paddingTop: '10px',
          borderTop: '1px solid #e7edf2',
          fontSize: '12px',
          color: 'var(--color-text-secondary)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <ShieldCheck size={14} color="var(--color-action-primary)" aria-hidden="true" />
          <span>Browsing is open to everyone without an account. Sign in only when reserving or setting a restock alert.</span>
        </span>
      </div>
    </form>
  );
};
