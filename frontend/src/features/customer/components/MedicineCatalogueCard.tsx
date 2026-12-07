// frontend/src/features/customer/components/MedicineCatalogueCard.tsx
import React from 'react';
import { Pill, CheckCircle2, AlertCircle } from 'lucide-react';
import type { MedicineCatalogueItem } from '../services/medicineCatalogueService';

interface MedicineCatalogueCardProps {
  medicine: MedicineCatalogueItem;
  onSelectAlternative?: (altName: string) => void;
}

export const MedicineCatalogueCard: React.FC<MedicineCatalogueCardProps> = ({
  medicine,
  onSelectAlternative,
}) => {
  return (
    <section
      id="medicine-details-section"
      aria-label={`Medicine reference details and alternatives for ${medicine.name}`}
      className="customer-detail-hero"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      <div
        style={{
          fontSize: '11px',
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
          color: 'var(--color-action-primary)',
        }}
      >
        Medicine details &amp; alternatives
      </div>

      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '14px', minWidth: 0, flex: '1 1 260px' }}>
          <div
            className="pharmacy-hero-avatar"
            style={{ width: '46px', height: '46px', borderRadius: '13px' }}
            aria-hidden="true"
          >
            <Pill size={22} />
          </div>

          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h2
                style={{
                  fontSize: 'clamp(18px, 2.5vw, 22px)',
                  fontWeight: 700,
                  color: 'var(--color-text-primary)',
                  margin: 0,
                  lineHeight: 1.2,
                }}
              >
                {medicine.name}
              </h2>

              {medicine.isCatalogueVerified && (
                <span
                  className="customer-trust-badge"
                  title="Verified in official DGDA / MediFind medicine catalogue"
                >
                  <CheckCircle2 size={12} aria-hidden="true" />
                  <span>Catalogue Verified</span>
                </span>
              )}
            </div>

            {medicine.description && (
              <p
                style={{
                  margin: '6px 0 0',
                  fontSize: '13px',
                  color: 'var(--color-text-secondary)',
                  lineHeight: 1.45,
                }}
              >
                {medicine.description}
              </p>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
              <span className="pharmacy-pill-tag">Generic: {medicine.genericName}</span>
              <span className="pharmacy-pill-tag">{medicine.form}</span>
              <span className="pharmacy-pill-tag">{medicine.strength}</span>
              {medicine.manufacturer && (
                <span className="pharmacy-pill-tag">{medicine.manufacturer}</span>
              )}
            </div>
          </div>
        </div>

        {medicine.prescriptionRequired && (
          <span
            className="pharmacy-status-pill pharmacy-status-pill--pending"
            style={{ alignSelf: 'flex-start' }}
          >
            Prescription Required (Rx)
          </span>
        )}
      </div>

      {/* Same-generic brand alternatives */}
      {medicine.sameGenericAlternatives && medicine.sameGenericAlternatives.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
            paddingTop: '12px',
            borderTop: '1px solid rgba(207, 224, 232, 0.8)',
            fontSize: '12px',
          }}
        >
          <span style={{ color: 'var(--color-text-secondary)', fontWeight: 600 }}>
            Same-generic alternatives:
          </span>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {medicine.sameGenericAlternatives.map((alt) => (
              <button
                key={alt}
                type="button"
                onClick={() => onSelectAlternative?.(alt)}
                className="customer-quick-chip"
                style={{ minHeight: '32px', padding: '4px 11px', fontSize: '12px' }}
                aria-label={`Search alternative brand: ${alt}`}
              >
                {alt}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Mandatory Clinical Disclaimer: No Diagnosis or Dosage Advice */}
      <div
        role="note"
        aria-label="Clinical advice disclaimer"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '10px 13px',
          backgroundColor: 'rgba(255, 255, 255, 0.8)',
          border: '1px solid #d5e2ea',
          borderRadius: 'var(--radius-md)',
          fontSize: '12px',
          color: 'var(--color-text-secondary)',
          lineHeight: 1.45,
        }}
      >
        <AlertCircle size={15} color="var(--color-action-primary)" style={{ flexShrink: 0 }} aria-hidden="true" />
        <span>
          <strong>Reference information only:</strong> MediFind does not provide medical or dosage advice. Follow a clinician’s prescription or official product label guidance.
        </span>
      </div>
    </section>
  );
};

