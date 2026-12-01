// src/features/admin/ExportsPage.tsx
import React, { useState } from 'react';
import { adminService } from '../../services/adminService';
import type { ExportDatasetType } from '../../types/admin';
import { AdminLayout } from './components/AdminLayout';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet } from 'lucide-react';

const DATASET_OPTIONS: { value: ExportDatasetType; label: string; description: string }[] = [
  {
    value: 'pharmacies',
    label: 'Pharmacies',
    description: 'Pharmacy applications, verification status, licence numbers, and locations.',
  },
  {
    value: 'reservations',
    label: 'Reservations',
    description: 'Customer pickup hold records, quantities, statuses, and expiry timestamps.',
  },
  {
    value: 'audit_logs',
    label: 'Audit records',
    description: 'Append-only moderation and administrative decision history.',
  },
];

export const ExportsPage: React.FC = () => {
  const [selectedDataset, setSelectedDataset] = useState<ExportDatasetType>('pharmacies');
  const [isPreparing, setIsPreparing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [lastExport, setLastExport] = useState<{ filename: string; csv: string; rowCount: number } | null>(null);

  const triggerDownload = (filename: string, csv: string) => {
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handlePrepareExport = async () => {
    setIsPreparing(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const result = await adminService.prepareCsvExport(selectedDataset);
      setLastExport(result);
      if (result.rowCount === 0) {
        setSuccessMsg(`Prepared ${result.filename} (0 records currently available for this dataset).`);
      } else {
        triggerDownload(result.filename, result.csv);
        setSuccessMsg(`Prepared and downloaded ${result.filename} (${result.rowCount} records).`);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to prepare CSV export.');
    } finally {
      setIsPreparing(false);
    }
  };

  return (
    <AdminLayout
      title="Admin workspace"
      subtitle="Catalogue, audit evidence, privacy requests, and platform controls."
    >
      {errorMsg && (
        <div role="alert" className="admin-alert admin-alert--error">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div role="status" aria-live="polite" className="admin-alert admin-alert--success">
          <CheckCircle2 size={16} aria-hidden="true" />
          <span>{successMsg}</span>
        </div>
      )}

      <section className="admin-card admin-card--tinted" style={{ maxWidth: '720px' }} aria-labelledby="exports-heading">
        <div className="admin-section-header">
          <div>
            <h2 id="exports-heading" className="admin-section-title">
              Data export
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--color-text-secondary)' }}>
              Export pharmacies, reservations, or audit records as CSV. Only supported fields are included.
            </p>
          </div>
          <FileSpreadsheet size={20} color="#176B87" aria-hidden="true" />
        </div>

        <fieldset style={{ border: 'none', padding: 0, margin: '0 0 18px' }}>
          <legend style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '10px' }}>
            Select dataset
          </legend>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {DATASET_OPTIONS.map((opt) => {
              const checked = selectedDataset === opt.value;
              return (
                <label
                  key={opt.value}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '10px',
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: '#ffffff',
                    border: checked ? '1.5px solid #1F6E9C' : '1px solid var(--color-border-default)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="radio"
                    name="export-dataset"
                    value={opt.value}
                    checked={checked}
                    onChange={() => setSelectedDataset(opt.value)}
                    disabled={isPreparing}
                    style={{ marginTop: '3px', accentColor: '#1F6E9C' }}
                  />
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '13.5px', color: 'var(--color-text-primary)' }}>
                      {opt.label}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                      {opt.description}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handlePrepareExport}
            disabled={isPreparing}
            className="admin-btn-primary"
          >
            <Download size={14} aria-hidden="true" />
            <span>{isPreparing ? 'Preparing export...' : 'Prepare export'}</span>
          </button>

          {lastExport && lastExport.rowCount > 0 && (
            <button
              type="button"
              onClick={() => triggerDownload(lastExport.filename, lastExport.csv)}
              className="admin-btn-outline"
            >
              Download {lastExport.filename}
            </button>
          )}
        </div>
      </section>
    </AdminLayout>
  );
};
