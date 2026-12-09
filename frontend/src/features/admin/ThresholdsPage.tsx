// src/features/admin/ThresholdsPage.tsx
import React, { useEffect, useState } from 'react';
import { adminService, DEFAULT_THRESHOLDS, validateThresholds } from '../../services/adminService';
import type { AdminThresholds } from '../../types/admin';
import { AdminLayout } from './components/AdminLayout';
import { useRealtime } from '../../app/useRealtime';
import { AlertCircle, CheckCircle2, SlidersHorizontal } from 'lucide-react';

export const ThresholdsPage: React.FC = () => {
  const [form, setForm] = useState<AdminThresholds>(DEFAULT_THRESHOLDS);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const { subscribe, subscribeReconnect } = useRealtime();

  useEffect(() => {
    let mounted = true;
    adminService
      .getThresholds()
      .then((data) => {
        if (mounted) {
          setForm(data);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (mounted) {
          setErrorMsg('Failed to load platform threshold settings.');
          setIsLoading(false);
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const refreshThresholdsSilently = () => {
      if (isSaving) return;
      adminService
        .getThresholds()
        .then((data) => setForm(data))
        .catch(() => undefined);
    };
    const unsub = subscribe('settings.updated', refreshThresholdsSilently);
    const unsubReconnect = subscribeReconnect(refreshThresholdsSilently);
    return () => {
      unsub();
      unsubReconnect();
    };
  }, [isSaving, subscribe, subscribeReconnect]);

  const handleNumberChange = (field: keyof Pick<AdminThresholds, 'staleStockHours' | 'reportThreshold' | 'alertRadiusKm' | 'reservationHoldHours'>, raw: string) => {
    const parsed = Number(raw);
    setForm((prev) => ({
      ...prev,
      [field]: Number.isNaN(parsed) ? 0 : parsed,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const validationError = validateThresholds(form);
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    setIsSaving(true);
    try {
      const saved = await adminService.saveThresholds(form);
      setForm(saved);
      setSuccessMsg('Platform threshold settings saved and logged.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save threshold settings.');
    } finally {
      setIsSaving(false);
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

      <section className="admin-card" style={{ maxWidth: '680px' }} aria-labelledby="thresholds-heading">
        <div className="admin-section-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <SlidersHorizontal size={18} color="#176B87" aria-hidden="true" />
            <h2 id="thresholds-heading" className="admin-section-title">
              Configurable thresholds
            </h2>
          </div>
        </div>

        {isLoading ? (
          <div style={{ padding: '24px 0', color: 'var(--color-text-secondary)', fontSize: '13.5px' }}>
            Loading settings...
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', marginBottom: '20px' }}>
              <div>
                <label htmlFor="thresh-stale-hours" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                  Stale stock period (hours)
                </label>
                <input
                  id="thresh-stale-hours"
                  type="number"
                  min={1}
                  max={168}
                  value={form.staleStockHours}
                  onChange={(e) => handleNumberChange('staleStockHours', e.target.value)}
                  disabled={isSaving}
                  className="admin-input"
                />
                <div style={{ fontSize: '11.5px', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
                  Stock older than {form.staleStockHours || 0} hours is marked stale (1–168).
                </div>
              </div>

              <div>
                <label htmlFor="thresh-report-count" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                  Report threshold (reports)
                </label>
                <input
                  id="thresh-report-count"
                  type="number"
                  min={1}
                  max={50}
                  value={form.reportThreshold}
                  onChange={(e) => handleNumberChange('reportThreshold', e.target.value)}
                  disabled={isSaving}
                  className="admin-input"
                />
                <div style={{ fontSize: '11.5px', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
                  Flags pharmacy after {form.reportThreshold || 0} unresolved reports (1–50).
                </div>
              </div>

              <div>
                <label htmlFor="thresh-alert-radius" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                  Alert radius (km)
                </label>
                <input
                  id="thresh-alert-radius"
                  type="number"
                  min={1}
                  max={50}
                  value={form.alertRadiusKm}
                  onChange={(e) => handleNumberChange('alertRadiusKm', e.target.value)}
                  disabled={isSaving}
                  className="admin-input"
                />
                <div style={{ fontSize: '11.5px', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
                  Default availability alert radius in km (1–50).
                </div>
              </div>

              <div>
                <label htmlFor="thresh-hold-hours" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                  Reservation hold (hours)
                </label>
                <input
                  id="thresh-hold-hours"
                  type="number"
                  min={1}
                  max={24}
                  value={form.reservationHoldHours}
                  onChange={(e) => handleNumberChange('reservationHoldHours', e.target.value)}
                  disabled={isSaving}
                  className="admin-input"
                />
                <div style={{ fontSize: '11.5px', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
                  Maximum pickup hold duration in hours (1–24).
                </div>
              </div>
            </div>

            {form.updatedAt && (
              <p style={{ margin: '0 0 14px', fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                Last updated {new Date(form.updatedAt).toLocaleString()}
                {form.updatedBy ? ` by ${form.updatedBy}` : ''}.
              </p>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" disabled={isSaving} className="admin-btn-primary">
                {isSaving ? 'Saving...' : 'Save settings'}
              </button>
            </div>
          </form>
        )}
      </section>
    </AdminLayout>
  );
};
