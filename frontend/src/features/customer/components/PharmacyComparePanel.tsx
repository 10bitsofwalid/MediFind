// frontend/src/features/customer/components/PharmacyComparePanel.tsx
import React from 'react';
import { X, CheckCircle2, Clock, MapPin } from 'lucide-react';
import type { NearbyPharmacyResult } from '../types';

interface PharmacyComparePanelProps {
  pharmacies: NearbyPharmacyResult[];
  onRemove: (id: string) => void;
  onClear: () => void;
  onSelectPharmacy?: (pharmacyId: string) => void;
}

export const PharmacyComparePanel: React.FC<PharmacyComparePanelProps> = ({
  pharmacies,
  onRemove,
  onClear,
  onSelectPharmacy,
}) => {
  if (pharmacies.length === 0) return null;

  return (
    <section
      aria-label="Pharmacy comparison"
      className="card"
      style={{
        padding: '16px 18px',
        borderRadius: 'var(--radius-xl)',
        backgroundColor: 'var(--color-surface-panel)',
        border: '1px solid var(--color-action-primary)',
        marginBottom: '14px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '8px', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: '14px', color: 'var(--color-text-primary)' }}>
          Compare Pharmacies ({pharmacies.length}/3)
        </strong>
        <button
          type="button"
          onClick={onClear}
          className="btn-secondary"
          style={{ fontSize: '12px', padding: '4px 10px', borderRadius: 'var(--radius-md)' }}
        >
          Clear Comparison
        </button>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--color-border-default)', textAlign: 'left' }}>
              <th style={{ padding: '6px 8px', color: 'var(--color-text-secondary)' }}>Pharmacy</th>
              <th style={{ padding: '6px 8px', color: 'var(--color-text-secondary)' }}>Status</th>
              <th style={{ padding: '6px 8px', color: 'var(--color-text-secondary)' }}>Price</th>
              <th style={{ padding: '6px 8px', color: 'var(--color-text-secondary)' }}>Distance</th>
              <th style={{ padding: '6px 8px', color: 'var(--color-text-secondary)' }}>Hours</th>
              <th style={{ padding: '6px 8px', color: 'var(--color-text-secondary)' }}>Freshness</th>
              <th style={{ padding: '6px 8px' }}></th>
            </tr>
          </thead>
          <tbody>
            {pharmacies.map((p) => (
              <tr key={p.id} style={{ borderBottom: '1px solid var(--color-border-default)' }}>
                <td style={{ padding: '8px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                  <button
                    type="button"
                    onClick={() => onSelectPharmacy?.(p.pharmacyId)}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      color: 'var(--color-action-primary)',
                      fontWeight: 700,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    {p.pharmacyName}
                  </button>
                  {p.isVerified && (
                    <CheckCircle2 size={12} style={{ marginLeft: '4px', verticalAlign: 'middle' }} aria-label="Verified" />
                  )}
                </td>
                <td style={{ padding: '8px', textTransform: 'capitalize', fontWeight: 600 }}>{p.stockStatus}</td>
                <td style={{ padding: '8px', fontWeight: 600 }}>
                  {typeof p.price === 'number' ? `৳${p.price.toFixed(2)}` : '—'}
                </td>
                <td style={{ padding: '8px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                    <MapPin size={12} aria-hidden="true" />
                    {p.distanceKm.toFixed(1)} km
                  </span>
                </td>
                <td style={{ padding: '8px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <Clock size={12} aria-hidden="true" />
                    {p.is24Hours ? '24/7' : p.isOpen ? 'Open' : 'Closed'}
                  </span>
                </td>
                <td style={{ padding: '8px' }}>{p.isStale ? 'Stale (>24h)' : 'Fresh'}</td>
                <td style={{ padding: '8px', textAlign: 'right' }}>
                  <button
                    type="button"
                    onClick={() => onRemove(p.id)}
                    aria-label={`Remove ${p.pharmacyName} from comparison`}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-secondary)' }}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
