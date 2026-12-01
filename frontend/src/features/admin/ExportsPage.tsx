// src/features/admin/ExportsPage.tsx
import React from 'react';
import { AdminLayout } from './components/AdminLayout';

export const ExportsPage: React.FC = () => {
  return (
    <AdminLayout
      title="Admin workspace"
      subtitle="Catalogue, audit evidence, privacy requests, and platform controls."
    >
      <div className="admin-card">
        <h2 className="admin-section-title">Data Exports</h2>
        <p style={{ fontSize: '13.5px', color: 'var(--color-text-secondary)', marginTop: '8px' }}>
          Export pharmacies, reservations, or audit records as CSV.
        </p>
      </div>
    </AdminLayout>
  );
};
