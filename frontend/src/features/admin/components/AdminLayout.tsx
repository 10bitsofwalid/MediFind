// src/features/admin/components/AdminLayout.tsx
import React, { type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';

export interface AdminTabItem {
  to: string;
  label: string;
  end?: boolean;
}

export const ADMIN_WORKSPACE_TABS: AdminTabItem[] = [
  { to: '/admin/dashboard', label: 'Overview', end: true },
  { to: '/admin/verification', label: 'Pharmacy Verification' },
  { to: '/admin/catalogue', label: 'Medicine Catalogue' },
  { to: '/admin/reports', label: 'Availability Reports' },
  { to: '/admin/audit-log', label: 'Audit Log' },
  { to: '/admin/thresholds', label: 'Thresholds' },
  { to: '/admin/exports', label: 'Exports' },
  { to: '/admin/privacy-requests', label: 'Privacy Requests' },
];

interface AdminLayoutProps {
  title: string;
  subtitle: string;
  badgeText?: string;
  headerActions?: ReactNode;
  children: ReactNode;
}

export const AdminLayout: React.FC<AdminLayoutProps> = ({
  title,
  subtitle,
  badgeText = 'ADMINISTRATOR',
  headerActions,
  children,
}) => {
  return (
    <div className="admin-shell">
      {/* Page Header */}
      <header className="admin-page-header">
        <div className="admin-page-header-text">
          <h1 className="admin-page-title">{title}</h1>
          <p className="admin-page-subtitle">{subtitle}</p>
        </div>

        <div className="admin-page-header-right">
          {headerActions}
          <span className="admin-role-badge" aria-label={`Role: ${badgeText}`}>
            {badgeText}
          </span>
        </div>
      </header>

      {/* Horizontal Workspace Tabs (Page 10 reference) */}
      <nav className="admin-tabs-nav" aria-label="Administration workspace sections">
        <div className="admin-tabs-list">
          {ADMIN_WORKSPACE_TABS.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.end}
              className={({ isActive }) =>
                `admin-tab-link${isActive ? ' admin-tab-link--active' : ''}`
              }
            >
              {tab.label}
            </NavLink>
          ))}
        </div>
      </nav>

      {/* Workspace Content */}
      <div className="admin-workspace-body">{children}</div>
    </div>
  );
};
