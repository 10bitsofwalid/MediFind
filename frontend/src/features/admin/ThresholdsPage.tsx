// src/features/admin/ThresholdsPage.tsx
import React from 'react';
import { AdminLayout } from './components/AdminLayout';

export const ThresholdsPage: React.FC = () => {
  return (
    <AdminLayout
      title="Admin workspace"
      subtitle="Catalogue, audit evidence, privacy requests, and platform controls."
    >
      <div className="admin-card">
        <h2 className="admin-section-title">Configurable Thresholds</h2>
        <p style={{ fontSize: '13.5px', color: 'var(--color-text-secondary)', marginTop: '8px' }}>
          Platform freshness, report flagging, alert radius, and reservation hold parameters.
        </p>
      </div>
    </AdminLayout>
  );
};
