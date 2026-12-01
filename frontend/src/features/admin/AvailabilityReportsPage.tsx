// src/features/admin/AvailabilityReportsPage.tsx
import React from 'react';
import { AdminLayout } from './components/AdminLayout';

export const AvailabilityReportsPage: React.FC = () => {
  return (
    <AdminLayout
      title="Admin workspace"
      subtitle="Catalogue, audit evidence, privacy requests, and platform controls."
    >
      <div className="admin-card">
        <h2 className="admin-section-title">Availability Reports</h2>
        <p style={{ fontSize: '13.5px', color: 'var(--color-text-secondary)', marginTop: '8px' }}>
          Customer-submitted incorrect-stock reports queue.
        </p>
      </div>
    </AdminLayout>
  );
};
