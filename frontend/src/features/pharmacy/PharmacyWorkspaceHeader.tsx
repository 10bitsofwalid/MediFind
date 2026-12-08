// src/features/pharmacy/PharmacyWorkspaceHeader.tsx
import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { VerificationStatus } from '../../types/pharmacy';
import {
  Building2,
  CheckCircle2,
  Clock3,
  ShieldAlert,
  AlertOctagon,
  MapPin,
  FileText,
  LayoutDashboard,
  Pill,
  PlusCircle,
  PackageCheck,
} from 'lucide-react';

interface PharmacyWorkspaceHeaderProps {
  title: string;
  subtitle?: string;
  pharmacyName?: string;
  licenseNumber?: string;
  address?: string;
  status: VerificationStatus;
  badgeText?: string;
  actions?: React.ReactNode;
  showSubNav?: boolean;
}

const WORKSPACE_TABS = [
  { to: '/pharmacy/dashboard', label: 'Overview', icon: LayoutDashboard },
  { to: '/pharmacy/inventory', label: 'Inventory Workbench', icon: Pill },
  { to: '/pharmacy/reservations', label: 'Pickup Holds', icon: PackageCheck },
  { to: '/pharmacy/profile', label: 'Store Profile', icon: Building2 },
  { to: '/pharmacy/register', label: 'Application', icon: PlusCircle },
];

export const PharmacyWorkspaceHeader: React.FC<PharmacyWorkspaceHeaderProps> = ({
  title,
  subtitle,
  pharmacyName,
  licenseNumber,
  address,
  status,
  badgeText,
  actions,
  showSubNav = true,
}) => {
  const location = useLocation();

  const statusConfig = (() => {
    switch (status) {
      case 'verified':
        return {
          pillClass: 'pharmacy-status-pill pharmacy-status-pill--verified',
          icon: CheckCircle2,
          label: badgeText || 'Verified & Publicly Listed',
        };
      case 'pending':
        return {
          pillClass: 'pharmacy-status-pill pharmacy-status-pill--pending',
          icon: Clock3,
          label: badgeText || 'Pending Review',
        };
      case 'suspended':
        return {
          pillClass: 'pharmacy-status-pill pharmacy-status-pill--problem',
          icon: AlertOctagon,
          label: badgeText || 'Suspended',
        };
      case 'rejected':
      default:
        return {
          pillClass: 'pharmacy-status-pill pharmacy-status-pill--problem',
          icon: ShieldAlert,
          label: badgeText || 'Not Approved',
        };
    }
  })();

  const StatusIcon = statusConfig.icon;

  return (
    <header className="pharmacy-hero-card">
      <div className="pharmacy-hero-top">
        <div className="pharmacy-hero-identity">
          <div className="pharmacy-hero-avatar" aria-hidden="true">
            <Building2 size={24} />
          </div>

          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="pharmacy-hero-title-row">
              <h1 className="pharmacy-hero-title">{title}</h1>
              <span className={statusConfig.pillClass} aria-label={`Verification status: ${status}`}>
                <StatusIcon size={13} aria-hidden="true" />
                <span>{statusConfig.label}</span>
              </span>
            </div>

            {subtitle && (
              <p
                style={{
                  margin: '0 0 8px',
                  fontSize: '14px',
                  color: 'var(--color-text-secondary)',
                  lineHeight: 1.45,
                }}
              >
                {subtitle}
              </p>
            )}

            <div className="pharmacy-hero-meta">
              {pharmacyName && pharmacyName !== title && (
                <span className="pharmacy-hero-meta-item" style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>
                  <Building2 size={14} color="var(--color-action-primary)" aria-hidden="true" />
                  <span>{pharmacyName}</span>
                </span>
              )}
              {licenseNumber && (
                <span className="pharmacy-hero-meta-item">
                  <FileText size={14} color="var(--color-action-primary)" aria-hidden="true" />
                  <span>
                    License: <code style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>{licenseNumber}</code>
                  </span>
                </span>
              )}
              {address && (
                <span className="pharmacy-hero-meta-item">
                  <MapPin size={14} color="var(--color-action-primary)" aria-hidden="true" />
                  <span>{address}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {actions && <div className="pharmacy-hero-actions">{actions}</div>}
      </div>

      {showSubNav && (
        <nav className="pharmacy-subnav" aria-label="Pharmacy operations sections">
          {WORKSPACE_TABS.map(({ to, label, icon: Icon }) => {
            const isActive = location.pathname === to;
            return (
              <Link
                key={to}
                to={to}
                className={`pharmacy-subnav-link${isActive ? ' is-active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
              >
                <Icon size={15} aria-hidden="true" />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>
      )}
    </header>
  );
};
