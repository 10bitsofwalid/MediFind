// src/features/pharmacy/PharmacyInventoryPage.tsx
import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import type {
  Pharmacy,
  PharmacyApplicationResponse,
  VerificationStatus,
} from '../../types/pharmacy';
import {
  getPharmacyApplication,
  getPharmacyProfile,
} from '../../services/pharmacyService';
import { OneTapStockControl } from './OneTapStockControl';
import { PharmacyWorkspaceHeader } from './PharmacyWorkspaceHeader';
import { useRealtime } from '../../app/useRealtime';
import {
  Building2,
  Lock,
  RefreshCw,
  AlertTriangle,
  ChevronRight,
} from 'lucide-react';

export const PharmacyInventoryPage: React.FC = () => {
  const [application, setApplication] = useState<PharmacyApplicationResponse | null>(null);
  const [pharmacy, setPharmacy] = useState<Pharmacy | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const { subscribe, subscribeReconnect } = useRealtime();

  const loadPharmacyContext = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [appResult, profileResult] = await Promise.allSettled([
        getPharmacyApplication(),
        getPharmacyProfile(),
      ]);

      const appRes = appResult.status === 'fulfilled' ? appResult.value : null;
      const profileRes = profileResult.status === 'fulfilled' ? profileResult.value : null;
      const rejectedReason =
        profileResult.status === 'rejected'
          ? profileResult.reason
          : appResult.status === 'rejected'
          ? appResult.reason
          : null;

      if (rejectedReason && !appRes && !profileRes) {
        setError(
          rejectedReason instanceof Error
            ? rejectedReason.message
            : 'Could not verify your pharmacy workspace status. Please try again.'
        );
      } else {
        setApplication(appRes);
        setPharmacy(profileRes);
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not verify your pharmacy workspace status. Please try again.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    Promise.allSettled([getPharmacyApplication(), getPharmacyProfile()])
      .then(([appResult, profileResult]) => {
        if (!mounted) return;
        const appRes = appResult.status === 'fulfilled' ? appResult.value : null;
        const profileRes = profileResult.status === 'fulfilled' ? profileResult.value : null;
        const rejectedReason =
          profileResult.status === 'rejected'
            ? profileResult.reason
            : appResult.status === 'rejected'
            ? appResult.reason
            : null;

        if (rejectedReason && !appRes && !profileRes) {
          setError(
            rejectedReason instanceof Error
              ? rejectedReason.message
              : 'Could not verify your pharmacy workspace status. Please try again.'
          );
        } else {
          setApplication(appRes);
          setPharmacy(profileRes);
          setError(null);
        }
        setIsLoading(false);
      })
      .catch(() => {
        if (mounted) {
          setError('Could not verify your pharmacy workspace status. Please try again.');
          setIsLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const refreshSilently = () => {
      Promise.allSettled([getPharmacyApplication(), getPharmacyProfile()])
        .then(([appResult, profileResult]) => {
          const appRes = appResult.status === 'fulfilled' ? appResult.value : null;
          const profileRes = profileResult.status === 'fulfilled' ? profileResult.value : null;
          if (appRes || profileRes) {
            setApplication(appRes);
            setPharmacy(profileRes);
          }
        })
        .catch(() => undefined);
    };
    const unsub = subscribe(
      ['pharmacy_application.status_changed', 'pharmacy.status_changed', 'pharmacy.updated'],
      refreshSilently
    );
    const unsubReconnect = subscribeReconnect(refreshSilently);
    return () => {
      unsub();
      unsubReconnect();
    };
  }, [subscribe, subscribeReconnect]);

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        style={{ maxWidth: '1080px', margin: '0 auto', padding: '24px 16px 80px' }}
      >
        <span className="sr-only">Loading inventory workbench...</span>
        <div className="skeleton-shimmer" style={{ width: '170px', height: '18px', marginBottom: '18px' }} />
        <div
          style={{
            paddingBottom: '18px',
            marginBottom: '22px',
            borderBottom: '1px solid var(--color-border-default)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div className="skeleton-shimmer" style={{ width: '250px', maxWidth: '100%', height: '30px' }} />
          <div className="skeleton-shimmer" style={{ width: '340px', maxWidth: '100%', height: '16px' }} />
        </div>
        <div className="pharmacy-section-card" aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div className="inventory-summary-grid">
            {[1, 2, 3, 4].map((idx) => (
              <div key={idx} className="skeleton-shimmer" style={{ height: '62px', borderRadius: 'var(--radius-md)' }} />
            ))}
          </div>
          <div className="skeleton-shimmer" style={{ height: '84px', borderRadius: 'var(--radius-lg)' }} />
          <div className="skeleton-shimmer" style={{ height: '120px', borderRadius: 'var(--radius-lg)' }} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ maxWidth: '640px', margin: '48px auto', padding: '0 16px' }}>
        <div
          role="alert"
          style={{
            padding: '24px',
            borderRadius: 'var(--radius-xl)',
            backgroundColor: 'var(--color-status-problem-bg)',
            border: '1px solid rgba(180, 35, 47, 0.3)',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <AlertTriangle size={28} color="var(--color-status-problem)" aria-hidden="true" />
          <p style={{ margin: 0, fontSize: '14px', color: 'var(--color-status-problem)' }}>
            {error}
          </p>
          <button
            type="button"
            onClick={loadPharmacyContext}
            className="btn-secondary"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '10px 16px',
              minHeight: '44px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid rgba(180, 35, 47, 0.35)',
              backgroundColor: 'var(--color-surface-panel)',
              color: 'var(--color-status-problem)',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      </div>
    );
  }

  if (!application && !pharmacy) {
    return (
      <div style={{ maxWidth: '640px', margin: '48px auto', padding: '0 16px', textAlign: 'center' }}>
        <div
          className="card"
          style={{
            backgroundColor: 'var(--color-surface-panel)',
            border: '1px solid var(--color-border-default)',
            borderRadius: 'var(--radius-xl)',
            padding: '40px 24px',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '50%',
              backgroundColor: 'var(--color-action-subtle)',
              color: 'var(--color-action-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px',
            }}
            aria-hidden="true"
          >
            <Building2 size={28} />
          </div>
          <h1 style={{ fontSize: '24px', fontWeight: 700, color: 'var(--color-text-primary)', margin: '0 0 8px' }}>
            No Pharmacy Registered
          </h1>
          <p style={{ fontSize: '15px', color: 'var(--color-text-secondary)', lineHeight: 1.5, margin: '0 0 24px' }}>
            Submit your pharmacy onboarding application first. Inventory management unlocks once your pharmacy is verified.
          </p>
          <Link
            to="/pharmacy/register"
            className="btn-primary"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '12px 24px',
              fontSize: '15px',
              borderRadius: 'var(--radius-md)',
              textDecoration: 'none',
            }}
          >
            <span>Start Pharmacy Application</span>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
        </div>
      </div>
    );
  }

  const currentStatus: VerificationStatus = application?.status || pharmacy?.status || 'pending';
  const resolvedPharmacyId = pharmacy?._id || pharmacy?.id || application?.pharmacyId || '';
  const pharmacyName = pharmacy?.name || application?.data?.name || 'Your Pharmacy';
  const addressString =
    pharmacy?.formattedAddress ||
    pharmacy?.address ||
    application?.data?.formattedAddress ||
    application?.data?.streetAddress ||
    'Address on file';
  const licenseNumber =
    pharmacy?.licenseNo || application?.data?.licenseNo || 'Documentation on file';
  const decisionReason =
    application?.decisionReason ||
    application?.verificationReason ||
    pharmacy?.decisionReason ||
    pharmacy?.verificationReason;
  const nextStep = application?.nextStep || pharmacy?.nextStep;

  return (
    <div className="pharmacy-page-shell">
      {/* Pharmacy Identity Hero & Sub-Navigation */}
      <PharmacyWorkspaceHeader
        title="Inventory Workbench"
        subtitle="Manage medicine listings, stock status, optional unit counts, and audit history."
        pharmacyName={pharmacyName}
        licenseNumber={licenseNumber}
        address={addressString}
        status={currentStatus}
        badgeText={currentStatus === 'verified' ? 'Verified Pharmacy' : `Status: ${currentStatus}`}
      />

      {/* Main Content */}
      <section
        className="card pharmacy-section-card"
        aria-label="Pharmacy inventory management"
      >
        {currentStatus !== 'verified' ? (
          <div
            role="region"
            aria-label="Inventory locked until verified"
            style={{
              padding: '40px 20px',
              textAlign: 'center',
              backgroundColor: '#f8fafc',
              borderRadius: 'var(--radius-lg)',
              border: '1px dashed var(--color-border-default)',
            }}
          >
            <div
              className="pharmacy-status-medallion"
              style={{
                margin: '0 auto 14px',
                backgroundColor: '#eef3f7',
                color: 'var(--color-text-secondary)',
              }}
              aria-hidden="true"
            >
              <Lock size={22} />
            </div>
            <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--color-text-primary)', margin: '0 0 8px' }}>
              Inventory Management Locked ({currentStatus.charAt(0).toUpperCase() + currentStatus.slice(1)})
            </h2>
            <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)', maxWidth: '520px', margin: '0 auto 12px', lineHeight: 1.55 }}>
              Only verified pharmacies can publish or update medicine availability. Stock reporting unlocks once administrator verification is approved.
            </p>
            {decisionReason && (
              <p style={{ fontSize: '13px', color: 'var(--color-status-problem)', maxWidth: '520px', margin: '0 auto 10px' }}>
                <strong>Reason:</strong> {decisionReason}
              </p>
            )}
            {nextStep && (
              <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', maxWidth: '520px', margin: '0 auto 16px' }}>
                <strong>Next step:</strong> {nextStep}
              </p>
            )}
            <Link
              to="/pharmacy/dashboard"
              className="btn-primary btn-action"
            >
              <span>Review Verification Status</span>
              <ChevronRight size={16} aria-hidden="true" />
            </Link>
          </div>
        ) : !resolvedPharmacyId ? (
          <div
            role="alert"
            style={{
              padding: '24px',
              borderRadius: 'var(--radius-lg)',
              backgroundColor: 'var(--color-status-problem-bg)',
              color: 'var(--color-status-problem)',
              fontSize: '14px',
              textAlign: 'center',
            }}
          >
            Pharmacy identifier could not be resolved from your session. Please refresh or sign in again.
          </div>
        ) : (
          <OneTapStockControl pharmacyId={resolvedPharmacyId} pharmacyName={pharmacyName} />
        )}
      </section>
    </div>
  );
};

