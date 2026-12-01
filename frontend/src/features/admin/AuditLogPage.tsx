// src/features/admin/AuditLogPage.tsx
import React from 'react';
import { AdminLayout } from './components/AdminLayout';

export const AuditLogPage: React.FC = () => {
  return (
    <AdminLayout
      title="Admin workspace"
      subtitle="Catalogue, audit evidence, privacy requests, and platform controls."
    >
      <div className="admin-card">
        <h2 className="admin-section-title">Append-Only Audit Log</h2>
        <p style={{ fontSize: '13.5px', color: 'var(--color-text-secondary)', marginTop: '8px' }}>
          Immutable history of administrative decisions and moderation actions.
        </p>
      </div>
    </AdminLayout>
  );
};
