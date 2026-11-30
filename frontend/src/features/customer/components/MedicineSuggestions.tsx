// frontend/src/features/customer/components/MedicineSuggestions.tsx
import React from 'react';
import { Pill, CheckCircle2 } from 'lucide-react';
import type { MedicineCatalogueItem } from '../services/medicineCatalogueService';

interface MedicineSuggestionsProps {
  suggestions: MedicineCatalogueItem[];
  onSelect: (item: MedicineCatalogueItem) => void;
  isLoading?: boolean;
  highlightedIndex?: number;
  onHighlightChange?: (index: number) => void;
}

export const MedicineSuggestions: React.FC<MedicineSuggestionsProps> = ({
  suggestions,
  onSelect,
  isLoading = false,
  highlightedIndex = -1,
  onHighlightChange,
}) => {
  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="animate-drawer-in"
        style={{
          position: 'absolute',
          top: '100%',
          left: 0,
          right: 0,
          zIndex: 50,
          padding: '10px 14px',
          fontSize: '12px',
          color: 'var(--color-text-secondary)',
          backgroundColor: 'var(--color-surface-panel)',
          border: '1px solid var(--color-border-default)',
          borderRadius: 'var(--radius-md)',
          boxShadow: 'var(--shadow-md)',
          marginTop: '6px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
        }}
      >
        <span className="spinner-small" aria-hidden="true" />
        <span>Finding medicine matches in catalogue...</span>
      </div>
    );
  }

  if (suggestions.length === 0) return null;

  return (
    <ul
      role="listbox"
      aria-label="Medicine catalogue suggestions"
      className="animate-drawer-in"
      style={{
        position: 'absolute',
        top: '100%',
        left: 0,
        right: 0,
        zIndex: 50,
        backgroundColor: 'var(--color-surface-panel)',
        border: '1px solid var(--color-border-default)',
        borderRadius: 'var(--radius-lg)',
        boxShadow: 'var(--shadow-lg)',
        marginTop: '6px',
        padding: '6px',
        listStyle: 'none',
        maxHeight: '260px',
        overflowY: 'auto',
      }}
    >
      {suggestions.map((item, idx) => {
        const isHighlighted = idx === highlightedIndex;
        return (
          <li
            key={item.id}
            id={`med-suggestion-${item.id}`}
            role="option"
            aria-selected={isHighlighted}
            tabIndex={0}
            onClick={() => onSelect(item)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelect(item);
              }
            }}
            onMouseEnter={() => onHighlightChange?.(idx)}
            onFocus={() => onHighlightChange?.(idx)}
            style={{
              padding: '10px 12px',
              minHeight: '44px',
              borderRadius: 'var(--radius-md)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              backgroundColor: isHighlighted ? 'var(--color-action-subtle)' : 'transparent',
              transition: 'background-color 0.14s ease',
              outline: 'none',
            }}
          >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--color-surface-canvas)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Pill size={16} color="var(--color-action-primary)" aria-hidden="true" />
            </div>
            <div>
              <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                {item.name}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                Generic: {item.genericName} &bull; {item.form} &bull; {item.strength}
              </div>
            </div>
          </div>

          {item.isCatalogueVerified && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                fontSize: '11px',
                fontWeight: 600,
                color: 'var(--color-trust-primary, #0B6BCB)',
                backgroundColor: 'var(--color-trust-subtle, #EBF5FF)',
                padding: '2px 6px',
                borderRadius: 'var(--radius-full)',
                flexShrink: 0,
              }}
            >
              <CheckCircle2 size={11} aria-hidden="true" />
              <span>Verified</span>
            </span>
          )}
          </li>
        );
      })}
    </ul>
  );
};
