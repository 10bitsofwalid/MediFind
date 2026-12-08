// frontend/src/features/pharmacy/PharmacyReservationsPage.tsx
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
import { PharmacyWorkspaceHeader } from './PharmacyWorkspaceHeader';
import { ReservationQueue } from './ReservationQueue';
import { useRealtime } from '../../app/useRealtime';
import {
  AlertTriangle,
  Building2,
  ChevronRight,
  Lock,
  RefreshCw,
} from 'lucide-react';

export const PharmacyReservationsPage: React.FC = () => {
  const [application, setApplication] = useState<PharmacyApplicationResponse | null>(null);
  const [pharmacy, setPharmacy] = useState<Pharmacy | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const { subscribe, subscribeReconnect } = useRealtime();

  const loadContext = useCallback(async () => {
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
            : 'Could not verify your pharmacy workspace status.'
        );
      } else {
        setApplication(appRes);
        setPharmacy(profileRes);
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not verify your pharmacy workspace status.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    document.title = 'Customer Pickup Holds | MediFind Pharmacy';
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
              : 'Could not verify your pharmacy workspace status.'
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
          setError('Could not verify your pharmacy workspace status.');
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
        style={{ maxWidth: '1080px', margin: '0 auto', padding: '48px 16px', textAlign: 'center' }}
      >
        <div className="spinner" style={{ margin: '0 auto 12px' }} aria-hidden="true" />
        <span style={{ fontSize: '14px', color: 'var(--color-text-secondary)' }}>
          Loading customer pickup queue...
        </span>
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ maxWidth: '640px', margin: '48px auto', padding: '0 16px' }}>
        <div
          role="alert"
          className="card"
          style={{
            padding: '24px',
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
          <p style={{ margin: 0, fontSize: '14px', color: 'var(--color-status-problem)' }}>{error}</p>
          <button type="button" onClick={() => void loadContext()} className="btn-secondary">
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
        <div className="card" style={{ padding: '36px 24px' }}>
          <Building2 size={32} color="var(--color-action-primary)" style={{ margin: '0 auto 12px' }} aria-hidden="true" />
          <h1 style={{ fontSize: '22px', fontWeight: 700, margin: '0 0 8px' }}>
            No Pharmacy Registered
          </h1>
          <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)', margin: '0 0 20px' }}>
            Submit your pharmacy application first. Customer pickup holds unlock once your pharmacy is verified.
          </p>
          <Link to="/pharmacy/register" className="btn-primary" style={{ textDecoration: 'none', padding: '10px 20px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span>Start Pharmacy Application</span>
            <ChevronRight size={16} aria-hidden="true" />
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

  return (
    <div className="pharmacy-page-shell">
      <PharmacyWorkspaceHeader
        title="Customer Pickup Holds"
        subtitle="Confirm incoming medicine holds, verify 4-digit customer counter codes, and sync collected inventory."
        pharmacyName={pharmacyName}
        licenseNumber={licenseNumber}
        address={addressString}
        status={currentStatus}
        badgeText={currentStatus === 'verified' ? 'Verified Pharmacy' : `Status: ${currentStatus}`}
      />

      <section className="card pharmacy-section-card" aria-label="Customer pickup reservation queue">
        {currentStatus !== 'verified' ? (
          <div
            style={{
              padding: '38px 20px',
              textAlign: 'center',
              backgroundColor: '#f8fafc',
              borderRadius: 'var(--radius-lg)',
              border: '1px dashed var(--color-border-default)',
            }}
          >
            <div
              className="pharmacy-status-medallion"
              style={{ margin: '0 auto 12px', backgroundColor: '#eef3f7', color: 'var(--color-text-secondary)' }}
              aria-hidden="true"
            >
              <Lock size={22} />
            </div>
            <strong style={{ fontSize: '15px', display: 'block', marginBottom: '6px' }}>
              Pickup Reservations Are Locked
            </strong>
            <p style={{ fontSize: '13.5px', color: 'var(--color-text-secondary)', maxWidth: '480px', margin: '0 auto' }}>
              Only verified pharmacies can accept and fulfill customer medicine pickup holds.
            </p>
          </div>
        ) : resolvedPharmacyId ? (
          <ReservationQueue pharmacyId={resolvedPharmacyId} />
        ) : null}
      </section>
    </div>
  );
};
