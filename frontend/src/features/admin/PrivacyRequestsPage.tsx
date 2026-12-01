// src/features/admin/PrivacyRequestsPage.tsx
import React from 'react';
import { AdminLayout } from './components/AdminLayout';

export const PrivacyRequestsPage: React.FC = () => {
  return (
    <AdminLayout
      title="Admin workspace"
      subtitle="Catalogue, audit evidence, privacy requests, and platform controls."
    >
      <div className="admin-card">
        <h2 className="admin-section-title">Privacy Requests</h2>
        <p style={{ fontSize: '13.5px', color: 'var(--color-text-secondary)', marginTop: '8px' }}>
          Review account data export and deletion requests following retention policy.
        </p>
      </div>
    </AdminLayout>
  );
};
