// src/features/admin/components/MedicineFormModal.tsx
import React, { useEffect, useState } from 'react';
import type { Medicine } from '../../../types/medicine';
import { X, AlertCircle } from 'lucide-react';

export interface MedicineFormValues {
  name: string;
  genericName: string;
  form: string;
  strength: string;
  manufacturer: string;
  description: string;
  prescriptionRequired: boolean;
}

interface MedicineFormModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit' | 'view';
  initialMedicine?: Medicine | null;
  isSaving?: boolean;
  onSubmit: (values: MedicineFormValues) => Promise<void>;
  onClose: () => void;
}

const DOSAGE_FORMS = ['Tablet', 'Capsule', 'Syrup', 'Injection', 'Inhaler', 'Drops', 'Ointment', 'Suspension'];

const MedicineFormModalContent: React.FC<Omit<MedicineFormModalProps, 'isOpen'>> = ({
  mode,
  initialMedicine,
  isSaving = false,
  onSubmit,
  onClose,
}) => {
  const isEditOrView = Boolean(initialMedicine && (mode === 'edit' || mode === 'view'));
  const [name, setName] = useState(isEditOrView && initialMedicine ? initialMedicine.name : '');
  const [genericName, setGenericName] = useState(
    isEditOrView && initialMedicine ? initialMedicine.genericName : ''
  );
  const [form, setForm] = useState(
    isEditOrView && initialMedicine ? initialMedicine.form || 'Tablet' : 'Tablet'
  );
  const [strength, setStrength] = useState(
    isEditOrView && initialMedicine ? initialMedicine.strength : ''
  );
  const [manufacturer, setManufacturer] = useState(
    isEditOrView && initialMedicine ? initialMedicine.manufacturer || '' : ''
  );
  const [description, setDescription] = useState(
    isEditOrView && initialMedicine ? initialMedicine.description || '' : ''
  );
  const [prescriptionRequired, setPrescriptionRequired] = useState(
    isEditOrView && initialMedicine ? Boolean(initialMedicine.prescriptionRequired) : false
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSaving, onClose]);

  const isReadOnly = mode === 'view';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) {
      onClose();
      return;
    }
    if (!name.trim() || !genericName.trim() || !strength.trim() || !form.trim()) {
      setError('Medicine name, generic name, dosage form, and strength are required.');
      return;
    }
    setError(null);
    try {
      await onSubmit({
        name: name.trim(),
        genericName: genericName.trim(),
        form: form.trim(),
        strength: strength.trim(),
        manufacturer: manufacturer.trim(),
        description: description.trim(),
        prescriptionRequired,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save medicine entry.');
    }
  };

  const title =
    mode === 'create'
      ? 'Add curated medicine'
      : mode === 'edit'
      ? 'Edit medicine entry'
      : 'Medicine details';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="medicine-form-modal-title"
      className="admin-modal-backdrop"
    >
      <div className="admin-modal-card" style={{ maxWidth: '560px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <h2 id="medicine-form-modal-title" style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close medicine dialog"
            style={{ border: 'none', background: 'transparent', color: 'var(--color-text-secondary)', cursor: 'pointer', padding: '4px' }}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        {error && (
          <div role="alert" className="admin-alert admin-alert--error" style={{ marginBottom: '14px' }}>
            <AlertCircle size={16} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', marginBottom: '14px' }}>
            <div>
              <label htmlFor="med-modal-name" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '5px' }}>
                Medicine / Brand Name *
              </label>
              <input
                id="med-modal-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={isReadOnly || isSaving}
                placeholder="e.g. Paracetamol 500 mg"
                className="admin-input"
              />
            </div>

            <div>
              <label htmlFor="med-modal-generic" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '5px' }}>
                Generic Name *
              </label>
              <input
                id="med-modal-generic"
                type="text"
                value={genericName}
                onChange={(e) => setGenericName(e.target.value)}
                disabled={isReadOnly || isSaving}
                placeholder="e.g. Paracetamol"
                className="admin-input"
              />
            </div>

            <div>
              <label htmlFor="med-modal-form" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '5px' }}>
                Dosage Form *
              </label>
              <select
                id="med-modal-form"
                value={form}
                onChange={(e) => setForm(e.target.value)}
                disabled={isReadOnly || isSaving}
                className="admin-input"
              >
                {DOSAGE_FORMS.map((df) => (
                  <option key={df} value={df}>
                    {df}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="med-modal-strength" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '5px' }}>
                Strength *
              </label>
              <input
                id="med-modal-strength"
                type="text"
                value={strength}
                onChange={(e) => setStrength(e.target.value)}
                disabled={isReadOnly || isSaving}
                placeholder="e.g. 500 mg"
                className="admin-input"
              />
            </div>

            <div style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="med-modal-manufacturer" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '5px' }}>
                Manufacturer
              </label>
              <input
                id="med-modal-manufacturer"
                type="text"
                value={manufacturer}
                onChange={(e) => setManufacturer(e.target.value)}
                disabled={isReadOnly || isSaving}
                placeholder="e.g. Square Pharmaceuticals"
                className="admin-input"
              />
            </div>

            <div style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="med-modal-description" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '5px' }}>
                Reference Description
              </label>
              <textarea
                id="med-modal-description"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={isReadOnly || isSaving}
                placeholder="Non-diagnostic reference summary"
                className="admin-input"
                style={{ resize: 'vertical' }}
              />
            </div>
          </div>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '13px', marginBottom: '18px', cursor: isReadOnly ? 'default' : 'pointer' }}>
            <input
              type="checkbox"
              checked={prescriptionRequired}
              onChange={(e) => setPrescriptionRequired(e.target.checked)}
              disabled={isReadOnly || isSaving}
              style={{ accentColor: 'var(--color-action-primary)' }}
            />
            <span>Prescription required</span>
          </label>

          {initialMedicine && (
            <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginBottom: '16px' }}>
              State: <strong>{initialMedicine.active ? 'Active' : 'Inactive'}</strong> · Inactive entries are excluded from customer search.
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', paddingTop: '10px', borderTop: '1px solid #E9EFF4' }}>
            <button type="button" onClick={onClose} disabled={isSaving} className="admin-btn-outline">
              {isReadOnly ? 'Close' : 'Cancel'}
            </button>
            {!isReadOnly && (
              <button type="submit" disabled={isSaving} className="admin-btn-primary">
                {isSaving ? 'Saving...' : mode === 'create' ? 'Add medicine' : 'Save changes'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};

export const MedicineFormModal: React.FC<MedicineFormModalProps> = ({ isOpen, ...rest }) => {
  if (!isOpen) return null;
  return (
    <MedicineFormModalContent
      key={`${rest.mode}-${rest.initialMedicine?.id ?? 'new'}`}
      {...rest}
    />
  );
};
