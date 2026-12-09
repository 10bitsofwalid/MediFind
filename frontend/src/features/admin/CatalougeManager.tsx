// src/features/admin/CatalougeManager.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { adminService } from '../../services/adminService';
import type { Medicine } from '../../types/medicine';
import { AdminLayout } from './components/AdminLayout';
import { ConfirmDialog } from './components/ConfirmDialog';
import { MedicineFormModal, type MedicineFormValues } from './components/MedicineFormModal';
import { useRealtime } from '../../app/useRealtime';
import { Search, Plus, CheckCircle2, AlertCircle, Pill } from 'lucide-react';

type ActiveFilter = 'all' | 'active' | 'inactive';

export const CatalougeManager: React.FC = () => {
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>('all');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [modalState, setModalState] = useState<{
    isOpen: boolean;
    mode: 'create' | 'edit' | 'view';
    medicine: Medicine | null;
  }>({ isOpen: false, mode: 'create', medicine: null });

  const [toggleTarget, setToggleTarget] = useState<Medicine | null>(null);
  const { subscribe, subscribeReconnect, isFallbackActive } = useRealtime();

  const refreshMedicinesSilently = useCallback(async () => {
    try {
      const list = await adminService.getCatalogueMedicines();
      setMedicines(list);
    } catch {
      // Keep current list on background refresh failure
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    adminService
      .getCatalogueMedicines()
      .then((list) => {
        if (isMounted) {
          setMedicines(list);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (isMounted) {
          setErrorMsg('Failed to load medicine catalogue.');
          setIsLoading(false);
        }
      });
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    const unsub = subscribe('medicine.updated', () => {
      void refreshMedicinesSilently();
    });
    const unsubReconnect = subscribeReconnect(() => {
      void refreshMedicinesSilently();
    });
    return () => {
      unsub();
      unsubReconnect();
    };
  }, [subscribe, subscribeReconnect, refreshMedicinesSilently]);

  useEffect(() => {
    if (!isFallbackActive) return;
    const pollId = window.setInterval(() => {
      void refreshMedicinesSilently();
    }, 15000);
    return () => window.clearInterval(pollId);
  }, [isFallbackActive, refreshMedicinesSilently]);

  const filteredMedicines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return medicines.filter((m) => {
      if (activeFilter === 'active' && !m.active) return false;
      if (activeFilter === 'inactive' && m.active) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.genericName.toLowerCase().includes(q) ||
        (m.manufacturer ? m.manufacturer.toLowerCase().includes(q) : false) ||
        m.strength.toLowerCase().includes(q)
      );
    });
  }, [medicines, searchQuery, activeFilter]);

  const handleModalSubmit = async (values: MedicineFormValues) => {
    setIsSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      if (modalState.mode === 'edit' && modalState.medicine) {
        const updated = await adminService.updateCatalogueMedicine(modalState.medicine.id, values);
        setMedicines((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        setSuccessMsg(`Updated "${updated.name}" (${updated.strength}) in curated catalogue.`);
      } else {
        const created = await adminService.createCatalogueMedicine(values);
        setMedicines((prev) => [created, ...prev]);
        setSuccessMsg(`Added "${created.name}" (${created.strength}) to curated catalogue.`);
      }
      setModalState({ isOpen: false, mode: 'create', medicine: null });
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmToggleActive = async () => {
    if (!toggleTarget) return;
    setIsSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await adminService.toggleMedicineActive(toggleTarget.id, !toggleTarget.active);
      setMedicines((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setSuccessMsg(
        `"${updated.name}" is now ${updated.active ? 'Active' : 'Inactive'}. ${
          updated.active ? 'Included in customer search.' : 'Excluded from customer search.'
        }`
      );
      setToggleTarget(null);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update medicine state.');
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

      {/* Medicine Catalogue Card (Page 10 Reference) */}
      <section className="admin-card" aria-labelledby="catalogue-card-title">
        <div className="admin-section-header">
          <h2 id="catalogue-card-title" className="admin-section-title">
            Medicine catalogue
          </h2>
          <button
            type="button"
            onClick={() => setModalState({ isOpen: true, mode: 'create', medicine: null })}
            className="admin-btn-primary"
          >
            <Plus size={15} aria-hidden="true" />
            <span>Add medicine</span>
          </button>
        </div>

        {/* Search & Filter Controls */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '12px',
            alignItems: 'flex-end',
            marginBottom: '18px',
          }}
        >
          <div style={{ flex: '1 1 280px', maxWidth: '420px' }}>
            <label
              htmlFor="catalogue-search-input"
              style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '5px' }}
            >
              Search catalogue
            </label>
            <div style={{ position: 'relative' }}>
              <Search
                size={15}
                color="var(--color-text-secondary)"
                style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
                aria-hidden="true"
              />
              <input
                id="catalogue-search-input"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Name, generic, manufacturer"
                className="admin-input"
                style={{ paddingLeft: '34px' }}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="catalogue-active-filter"
              style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '5px' }}
            >
              State filter
            </label>
            <select
              id="catalogue-active-filter"
              value={activeFilter}
              onChange={(e) => setActiveFilter(e.target.value as ActiveFilter)}
              className="admin-btn-outline"
              style={{ minWidth: '150px', padding: '9px 12px' }}
            >
              <option value="all">Filter active: All</option>
              <option value="active">Active only</option>
              <option value="inactive">Inactive only</option>
            </select>
          </div>
        </div>

        {/* Medicine Table */}
        {isLoading ? (
          <div style={{ textAlign: 'center', padding: '36px 0', color: 'var(--color-text-secondary)' }}>
            <div className="spinner" style={{ margin: '0 auto 12px' }} aria-hidden="true" />
            <span>Loading catalogue...</span>
          </div>
        ) : filteredMedicines.length === 0 ? (
          <div
            style={{
              padding: '36px 20px',
              textAlign: 'center',
              border: '1px dashed var(--color-border-default)',
              borderRadius: 'var(--radius-md)',
              color: 'var(--color-text-secondary)',
            }}
          >
            <Pill size={28} style={{ margin: '0 auto 8px' }} aria-hidden="true" />
            <div style={{ fontSize: '14.5px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '4px' }}>
              {medicines.length === 0 ? 'No Catalogue Medicines Added Yet' : 'No Matching Medicines'}
            </div>
            <div style={{ fontSize: '13px' }}>
              {medicines.length === 0
                ? 'Click "Add medicine" to create the first curated catalogue entry.'
                : 'Try adjusting your search term or state filter.'}
            </div>
          </div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Medicine</th>
                  <th>Source</th>
                  <th>State</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredMedicines.map((med) => (
                  <tr key={med.id}>
                    <td>
                      <div style={{ fontWeight: 700, color: 'var(--color-text-primary)' }}>{med.name}</div>
                      <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                        {med.genericName} · {med.strength} · {med.form}
                        {med.manufacturer ? ` · ${med.manufacturer}` : ''}
                      </div>
                    </td>
                    <td style={{ color: 'var(--color-text-secondary)', fontSize: '13px' }}>
                      {med.active ? 'Verified' : 'Needs review'}
                    </td>
                    <td>
                      <span className={`admin-pill ${med.active ? 'admin-pill--available' : 'admin-pill--neutral'}`}>
                        {med.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button
                        type="button"
                        onClick={() => setModalState({ isOpen: true, mode: 'view', medicine: med })}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'var(--color-text-secondary)',
                          fontWeight: 600,
                          fontSize: '13px',
                          cursor: 'pointer',
                          padding: '4px 6px',
                        }}
                      >
                        View
                      </button>
                      <span style={{ color: 'var(--color-border-default)' }}>·</span>
                      <button
                        type="button"
                        onClick={() => setModalState({ isOpen: true, mode: 'edit', medicine: med })}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: '#1F6E9C',
                          fontWeight: 600,
                          fontSize: '13px',
                          cursor: 'pointer',
                          padding: '4px 6px',
                        }}
                      >
                        Edit
                      </button>
                      <span style={{ color: 'var(--color-border-default)' }}>·</span>
                      <button
                        type="button"
                        onClick={() => setToggleTarget(med)}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: med.active ? 'var(--color-status-problem)' : 'var(--color-status-available)',
                          fontWeight: 600,
                          fontSize: '13px',
                          cursor: 'pointer',
                          padding: '4px 6px',
                        }}
                      >
                        {med.active ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p style={{ margin: '18px 0 0', fontSize: '12px', color: 'var(--color-text-secondary)' }}>
          Source and active state are preserved for history; inactive entries are excluded from customer search.
        </p>
      </section>

      <MedicineFormModal
        isOpen={modalState.isOpen}
        mode={modalState.mode}
        initialMedicine={modalState.medicine}
        isSaving={isSaving}
        onSubmit={handleModalSubmit}
        onClose={() => setModalState({ isOpen: false, mode: 'create', medicine: null })}
      />

      <ConfirmDialog
        isOpen={Boolean(toggleTarget)}
        title={toggleTarget?.active ? 'Deactivate medicine entry' : 'Activate medicine entry'}
        description={
          toggleTarget?.active
            ? `Deactivating "${toggleTarget.name}" will exclude it from customer search results while preserving historical inventory records.`
            : `Activating "${toggleTarget?.name ?? ''}" will make it eligible to appear in customer search results.`
        }
        confirmLabel={toggleTarget?.active ? 'Deactivate' : 'Activate'}
        tone={toggleTarget?.active ? 'warning' : 'primary'}
        isSubmitting={isSaving}
        onConfirm={handleConfirmToggleActive}
        onCancel={() => setToggleTarget(null)}
      />
    </AdminLayout>
  );
};
