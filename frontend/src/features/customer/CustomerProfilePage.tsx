// frontend/src/features/customer/CustomerProfilePage.tsx
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { api } from '../../services/api';
import { isMockApiEnabled } from '../../services/pharmacyService';
import { useAuth } from '../../app/useAuth';
import { useRealtime } from '../../app/useRealtime';
import {
  customerAccountService,
  type SavedMedicineItem,
  type SearchHistoryItem,
  type CustomerPrivacyRequest,
} from './services/customerAccountService';
import {
  reservationService,
  type ReservationRecord,
} from './services/reservationService';
import { alertService, type StockAlertSubscription } from './services/alertService';
import { reportService, type AvailabilityReportRecord } from './services/reportService';
import { downloadReservationReceipt } from './utils/receiptUtils';
import { ReservationReceiptModal } from './components/ReservationReceiptModal';
import { DisclaimerBanner } from '../../components/DisclaimerBanner';
import { sanitizePhoneNumber } from './utils/routingUtils';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bell,
  Bookmark,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Flag,
  Lock,
  Mail,
  MapPin,
  PackageCheck,
  Phone,
  Pill,
  RefreshCw,
  Save,
  Search,
  Shield,
  ShoppingBag,
  Trash2,
  User as UserIcon,
  X,
  XCircle,
} from 'lucide-react';

interface NotificationPreferences {
  emailAlerts: boolean;
  smsAlerts: boolean;
  restockAlerts: boolean;
  reservationReminders: boolean;
}

interface CustomerProfileData {
  id: string;
  email: string;
  name: string;
  phone?: string;
  role: string;
  status?: string;
  notificationPreferences?: NotificationPreferences;
  createdAt?: string;
}

type ProfileFilterTab = 'all' | 'pending' | 'recent' | 'bought' | 'closed';

const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function formatDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Unknown date';
  return dt.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getEffectiveStatus(
  record: ReservationRecord,
  nowMs: number
): 'pending' | 'bought' | 'cancelled' | 'expired' {
  if (record.status === 'completed') return 'bought';
  if (record.status === 'cancelled') return 'cancelled';
  if (record.status === 'expired' || new Date(record.expiresAt).getTime() < nowMs) {
    return 'expired';
  }
  return 'pending';
}

export const CustomerProfilePage: React.FC = () => {
  const { user } = useAuth();
  const [profile, setProfile] = useState<CustomerProfileData | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [profileMessage, setProfileMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [savedMedicines, setSavedMedicines] = useState<SavedMedicineItem[]>([]);
  const [alerts, setAlerts] = useState<StockAlertSubscription[]>([]);
  const [searchHistory, setSearchHistory] = useState<SearchHistoryItem[]>([]);
  const [myReports, setMyReports] = useState<AvailabilityReportRecord[]>([]);
  const [privacyRequests, setPrivacyRequests] = useState<CustomerPrivacyRequest[]>([]);
  const [privacyType, setPrivacyType] = useState<'data_export' | 'account_deletion' | 'data_correction'>('data_export');
  const [privacyNotes, setPrivacyNotes] = useState('');
  const [isSubmittingPrivacy, setIsSubmittingPrivacy] = useState(false);
  const [privacyMessage, setPrivacyMessage] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<NotificationPreferences>({
    emailAlerts: true,
    smsAlerts: false,
    restockAlerts: true,
    reservationReminders: true,
  });
  const [prefsSaved, setPrefsSaved] = useState(false);

  const loadAccountHub = useCallback(async () => {
    const [saved, subs, history, reports, privs] = await Promise.all([
      customerAccountService.getSavedMedicines().catch(() => []),
      alertService.getMyAlerts().catch(() => []),
      customerAccountService.getSearchHistory(15).catch(() => []),
      reportService.getMyReports().catch(() => []),
      customerAccountService.getMyPrivacyRequests().catch(() => []),
    ]);
    setSavedMedicines(saved);
    setAlerts(subs);
    setSearchHistory(history);
    setMyReports(reports);
    setPrivacyRequests(privs);
  }, []);

  const fetchProfile = useCallback(async () => {
    if (isMockApiEnabled()) {
      if (user) {
        let savedPrefs: NotificationPreferences | undefined;
        try {
          const rawPrefs = localStorage.getItem(`medifind_mock_customer_prefs_${user.id}`);
          if (rawPrefs) {
            savedPrefs = JSON.parse(rawPrefs) as NotificationPreferences;
          }
        } catch {
          // ignore
        }
        setProfile({
          id: user.id,
          email: user.email,
          name: user.name,
          phone: user.phone,
          role: user.role,
          status: user.status,
          notificationPreferences: savedPrefs,
        });
        setName(user.name || '');
        setPhone(user.phone || '');
        if (savedPrefs) {
          setPrefs(savedPrefs);
        }
      }
      return;
    }

    try {
      const res = await api.get('/v1/users/me');
      const data = res.data?.data as CustomerProfileData | undefined;
      if (data) {
        setProfile(data);
        setName(data.name || '');
        setPhone(data.phone || '');
        if (data.notificationPreferences) {
          setPrefs(data.notificationPreferences);
        }
      }
    } catch {
      if (user) {
        setProfile({
          id: user.id,
          email: user.email,
          name: user.name,
          phone: user.phone,
          role: user.role,
          status: user.status,
        });
        setName(user.name || '');
        setPhone(user.phone || '');
      }
    }
  }, [user]);

  useEffect(() => {
    if (user?.role !== 'CUSTOMER') return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      void fetchProfile();
      void loadAccountHub();
    });
    return () => {
      active = false;
    };
  }, [user?.role, fetchProfile, loadAccountHub]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMessage(null);
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setProfileMessage({ type: 'error', text: 'Full name must be at least 2 characters.' });
      return;
    }

    setIsSaving(true);
    try {
      if (isMockApiEnabled()) {
        const nextPhone = phone.trim() || undefined;
        setProfile((prev) => (prev ? { ...prev, name: trimmedName, phone: nextPhone } : prev));
        try {
          const rawStored = localStorage.getItem('user');
          if (rawStored) {
            const parsed = JSON.parse(rawStored);
            localStorage.setItem(
              'user',
              JSON.stringify({ ...parsed, name: trimmedName, phone: nextPhone })
            );
          }
          const rawMockUsers = localStorage.getItem('medifind_mock_users');
          if (rawMockUsers && user) {
            const parsedUsers = JSON.parse(rawMockUsers);
            if (Array.isArray(parsedUsers)) {
              localStorage.setItem(
                'medifind_mock_users',
                JSON.stringify(
                  parsedUsers.map((u) =>
                    u?.id === user.id || u?.email?.toLowerCase() === user.email.toLowerCase()
                      ? { ...u, name: trimmedName, phone: nextPhone }
                      : u
                  )
                )
              );
            }
          }
        } catch {
          // ignore localStorage sync issue
        }
        setProfileMessage({ type: 'success', text: 'Profile updated successfully.' });
        return;
      }

      const res = await api.patch('/v1/users/me', {
        name: trimmedName,
        phone: phone.trim(),
      });
      const updated = res.data?.data;
      if (updated) {
        setProfile((prev) => (prev ? { ...prev, ...updated } : updated));
        try {
          const rawStored = localStorage.getItem('user');
          if (rawStored) {
            const parsed = JSON.parse(rawStored);
            localStorage.setItem(
              'user',
              JSON.stringify({ ...parsed, name: updated.name, phone: updated.phone })
            );
          }
        } catch {
          // ignore localStorage sync issue
        }
      }
      setProfileMessage({ type: 'success', text: 'Profile updated successfully.' });
    } catch (err: unknown) {
      const serverMsg = axios.isAxiosError(err) ? err.response?.data?.error?.message : undefined;
      setProfileMessage({
        type: 'error',
        text: typeof serverMsg === 'string' && serverMsg ? serverMsg : 'Could not update profile.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMessage(null);

    if (!currentPassword || !newPassword) {
      setPasswordMessage({ type: 'error', text: 'Enter both your current and new password.' });
      return;
    }
    if (newPassword.length < 6) {
      setPasswordMessage({ type: 'error', text: 'New password must be at least 6 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordMessage({ type: 'error', text: 'New password and confirmation do not match.' });
      return;
    }

    setIsChangingPassword(true);
    try {
      if (isMockApiEnabled()) {
        const rawMockUsers = localStorage.getItem('medifind_mock_users');
        const parsedUsers = rawMockUsers ? JSON.parse(rawMockUsers) : [];
        const matched = Array.isArray(parsedUsers)
          ? parsedUsers.find(
              (u) =>
                user &&
                (u?.id === user.id || u?.email?.toLowerCase() === user.email.toLowerCase())
            )
          : null;
        if (!matched || matched.password !== currentPassword) {
          setPasswordMessage({ type: 'error', text: 'Current password provided is incorrect.' });
          return;
        }
        localStorage.setItem(
          'medifind_mock_users',
          JSON.stringify(
            parsedUsers.map((u: Record<string, unknown>) =>
              u?.id === matched.id ? { ...u, password: newPassword } : u
            )
          )
        );
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setPasswordMessage({ type: 'success', text: 'Password changed successfully.' });
        return;
      }

      await api.post('/v1/users/change-password', {
        currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordMessage({ type: 'success', text: 'Password changed successfully.' });
    } catch (err: unknown) {
      const serverMsg = axios.isAxiosError(err) ? err.response?.data?.error?.message : undefined;
      setPasswordMessage({
        type: 'error',
        text: typeof serverMsg === 'string' && serverMsg ? serverMsg : 'Unable to change password.',
      });
    } finally {
      setIsChangingPassword(false);
    }
  };

  const navigate = useNavigate();

  const isCustomerSignedIn = Boolean(user && user.role === 'CUSTOMER');

  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ProfileFilterTab>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [busyRecordId, setBusyRecordId] = useState<string | null>(null);
  const [receiptRecord, setReceiptRecord] = useState<ReservationRecord | null>(null);
  const { subscribe, subscribeReconnect, isFallbackActive } = useRealtime();

  const loadReservations = useCallback(async () => {
    if (!user || user.role !== 'CUSTOMER') {
      setReservations([]);
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    try {
      const list = await reservationService.getCustomerReservations(user.id, user.name);
      setReservations(list);
      setNowMs(Date.now());
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to load your reservation history.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    document.title = 'My Profile & Medicine Receipts | MediFind';
  }, []);

  useEffect(() => {
    const initTimer = window.setTimeout(() => {
      void loadReservations();
    }, 0);

    const handleChange = () => {
      void loadReservations();
    };
    window.addEventListener('medifind:reservation_created', handleChange);
    window.addEventListener('medifind:reservation_updated', handleChange);
    const unsubReports = subscribe(
      [
        'stock_report.created',
        'stock_report.updated',
        'restock_alert.triggered',
        'restock_alert.updated',
        'privacy_request.updated',
        'saved_medicine.updated',
        'search_history.updated',
      ],
      () => {
        if (isCustomerSignedIn) {
          void loadAccountHub();
        }
      }
    );
    const unsubProfile = subscribe('user_profile.updated', () => {
      if (isCustomerSignedIn) {
        void fetchProfile();
      }
    });
    const unsubReconnect = subscribeReconnect(() => {
      void loadReservations();
      if (isCustomerSignedIn) {
        void fetchProfile();
        void loadAccountHub();
      }
    });
    return () => {
      window.clearTimeout(initTimer);
      window.removeEventListener('medifind:reservation_created', handleChange);
      window.removeEventListener('medifind:reservation_updated', handleChange);
      unsubReports();
      unsubProfile();
      unsubReconnect();
    };
  }, [loadReservations, loadAccountHub, fetchProfile, isCustomerSignedIn, subscribe, subscribeReconnect]);

  useEffect(() => {
    if (!isFallbackActive || !isCustomerSignedIn) return;
    const pollId = window.setInterval(() => {
      void loadReservations();
      void loadAccountHub();
    }, 15000);
    return () => window.clearInterval(pollId);
  }, [isFallbackActive, isCustomerSignedIn, loadReservations, loadAccountHub]);

  const counts = useMemo(() => {
    let pending = 0;
    let recent = 0;
    let bought = 0;
    let closed = 0;

    for (const item of reservations) {
      const effective = getEffectiveStatus(item, nowMs);
      if (effective === 'pending') pending += 1;
      else if (effective === 'bought') bought += 1;
      else closed += 1;

      const createdMs = new Date(item.createdAt).getTime();
      if (Number.isFinite(createdMs) && nowMs - createdMs <= RECENT_WINDOW_MS) {
        recent += 1;
      }
    }

    return {
      all: reservations.length,
      pending,
      recent,
      bought,
      closed,
    };
  }, [reservations, nowMs]);

  const previouslyBoughtMedicines = useMemo(() => {
    const summaryMap = new Map<
      string,
      {
        medicineId: string;
        medicineName: string;
        genericName?: string;
        totalUnits: number;
        purchaseCount: number;
        lastPharmacyName: string;
        lastPurchasedAt: string;
        latestRecord: ReservationRecord;
      }
    >();

    for (const item of reservations) {
      if (getEffectiveStatus(item, nowMs) !== 'bought') continue;
      const key = item.medicineName.toLowerCase();
      const purchasedAt = item.collectedAt || item.createdAt;
      const existing = summaryMap.get(key);
      if (!existing) {
        summaryMap.set(key, {
          medicineId: item.medicineId,
          medicineName: item.medicineName,
          genericName: item.genericName,
          totalUnits: item.quantity,
          purchaseCount: 1,
          lastPharmacyName: item.pharmacyName,
          lastPurchasedAt: purchasedAt,
          latestRecord: item,
        });
      } else {
        existing.totalUnits += item.quantity;
        existing.purchaseCount += 1;
        if (new Date(purchasedAt).getTime() > new Date(existing.lastPurchasedAt).getTime()) {
          existing.lastPurchasedAt = purchasedAt;
          existing.lastPharmacyName = item.pharmacyName;
          existing.latestRecord = item;
        }
      }
    }

    return Array.from(summaryMap.values()).sort(
      (a, b) => new Date(b.lastPurchasedAt).getTime() - new Date(a.lastPurchasedAt).getTime()
    );
  }, [reservations, nowMs]);

  const filteredReservations = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();

    return reservations.filter((item) => {
      const effective = getEffectiveStatus(item, nowMs);
      if (activeTab === 'pending' && effective !== 'pending') return false;
      if (activeTab === 'bought' && effective !== 'bought') return false;
      if (activeTab === 'closed' && effective !== 'cancelled' && effective !== 'expired') {
        return false;
      }
      if (activeTab === 'recent') {
        const createdMs = new Date(item.createdAt).getTime();
        if (!Number.isFinite(createdMs) || nowMs - createdMs > RECENT_WINDOW_MS) {
          return false;
        }
      }

      if (!query) return true;
      return (
        item.medicineName.toLowerCase().includes(query) ||
        (item.genericName || '').toLowerCase().includes(query) ||
        item.pharmacyName.toLowerCase().includes(query) ||
        item.pickupCode.toLowerCase().includes(query) ||
        item.id.toLowerCase().includes(query)
      );
    });
  }, [reservations, activeTab, searchTerm, nowMs]);

  const handleMarkPickedUp = async (record: ReservationRecord) => {
    if (!user) return;
    setBusyRecordId(record.id);
    setActionFeedback(null);
    setErrorMessage(null);
    try {
      await reservationService.collectReservation(record.id, user.id);
      await loadReservations();
      setActionFeedback(
        `Marked "${record.medicineName}" (${record.pickupCode}) as picked up. Moved to Previously Bought.`
      );
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not update pickup status.');
    } finally {
      setBusyRecordId(null);
    }
  };

  const handleCancelHold = async (record: ReservationRecord) => {
    if (!user) return;
    setBusyRecordId(record.id);
    setActionFeedback(null);
    setErrorMessage(null);
    try {
      await reservationService.cancelReservation(record.id, 'Cancelled by customer', user.id);
      await loadReservations();
      setActionFeedback(`Cancelled pickup hold for "${record.medicineName}".`);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not cancel reservation.');
    } finally {
      setBusyRecordId(null);
    }
  };

  if (!isCustomerSignedIn || !user) {
    return (
      <div className="page-container">
        <nav aria-label="Breadcrumb" style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
          <Link
            to="/"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              color: 'var(--color-action-primary)',
              textDecoration: 'none',
              fontWeight: 500,
            }}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Find Medicine</span>
          </Link>
          <span style={{ color: 'var(--color-text-muted)' }}>/</span>
          <span style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>Customer Profile</span>
        </nav>

        <section
          aria-label="Customer sign-in required"
          className="card customer-panel-card"
          style={{
            maxWidth: '580px',
            margin: '24px auto',
            padding: '28px 24px',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '14px',
          }}
        >
          <div
            style={{
              width: '54px',
              height: '54px',
              borderRadius: '50%',
              backgroundColor: 'var(--color-action-subtle)',
              color: 'var(--color-action-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            aria-hidden="true"
          >
            <Lock size={24} />
          </div>
          <h1 style={{ margin: 0, fontSize: '21px', fontWeight: 800, color: 'var(--color-text-primary)' }}>
            Sign in to view your Customer Profile
          </h1>
          <p style={{ margin: 0, fontSize: '14px', color: 'var(--color-text-secondary)', lineHeight: 1.55 }}>
            Access your current &amp; pending medicine reservations, review medicines you bought previously, and show or download pickup receipts at participating pharmacies.
          </p>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center', marginTop: '4px' }}>
            <Link
              to="/login?returnTo=%2Fprofile"
              className="btn-primary"
              style={{
                padding: '10px 20px',
                borderRadius: 'var(--radius-md)',
                textDecoration: 'none',
                fontWeight: 700,
                fontSize: '14px',
              }}
            >
              Sign in as Customer
            </Link>
            <Link
              to="/register"
              className="btn-secondary"
              style={{
                padding: '10px 18px',
                borderRadius: 'var(--radius-md)',
                textDecoration: 'none',
                fontWeight: 600,
                fontSize: '14px',
              }}
            >
              Create Account
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="page-container">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', flexWrap: 'wrap' }}>
        <Link
          to="/"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            color: 'var(--color-action-primary)',
            textDecoration: 'none',
            fontWeight: 500,
          }}
        >
          <ArrowLeft size={14} aria-hidden="true" />
          <span>Find Medicine</span>
        </Link>
        <span style={{ color: 'var(--color-text-muted)' }}>/</span>
        <span style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>My Profile</span>
      </nav>

      {/* Customer Identity & Activity Overview Card */}
      <section
        aria-label="Customer profile summary"
        className="card customer-detail-hero"
        style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flex: '1 1 280px', minWidth: 0 }}>
            <div
              className="pharmacy-hero-avatar"
              style={{ width: '58px', height: '58px', borderRadius: '16px' }}
              aria-hidden="true"
            >
              <UserIcon size={26} />
            </div>

            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h1 style={{ margin: 0, fontSize: 'clamp(20px, 2.8vw, 26px)', fontWeight: 800, color: 'var(--color-text-primary)', letterSpacing: '-0.02em' }}>
                  {user.name}
                </h1>
                <span className="customer-trust-badge">
                  <CheckCircle2 size={12} aria-hidden="true" />
                  <span>Customer Account</span>
                </span>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', marginTop: '6px', fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <Mail size={14} color="var(--color-action-primary)" aria-hidden="true" />
                  <span>{user.email}</span>
                </span>
                {user.phone && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                    <Phone size={14} color="var(--color-action-primary)" aria-hidden="true" />
                    <span>{user.phone}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => void loadReservations()}
              disabled={isLoading}
              className="btn-secondary"
              style={{
                padding: '9px 14px',
                borderRadius: 'var(--radius-md)',
                fontSize: '13px',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                cursor: isLoading ? 'wait' : 'pointer',
              }}
            >
              <RefreshCw size={14} aria-hidden="true" />
              <span>{isLoading ? 'Refreshing...' : 'Refresh'}</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/search')}
              className="btn-primary"
              style={{
                padding: '9px 16px',
                borderRadius: 'var(--radius-md)',
                fontSize: '13px',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer',
              }}
            >
              <span>Search &amp; Reserve Medicine</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))',
            gap: '12px',
          }}
        >
          <div
            style={{
              padding: '12px 15px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-surface-canvas)',
              border: '1px solid #d5e2ea',
            }}
          >
            <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Current / Pending Holds
            </div>
            <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--color-action-primary)', marginTop: '4px' }}>
              {counts.pending}
            </div>
          </div>

          <div
            style={{
              padding: '12px 15px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-surface-canvas)',
              border: '1px solid #d5e2ea',
            }}
          >
            <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Bought Previously
            </div>
            <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--color-status-available)', marginTop: '4px' }}>
              {counts.bought}
            </div>
          </div>

          <div
            style={{
              padding: '12px 15px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-surface-canvas)',
              border: '1px solid #d5e2ea',
            }}
          >
            <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Recent (Last 7 Days)
            </div>
            <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--color-text-primary)', marginTop: '4px' }}>
              {counts.recent}
            </div>
          </div>
        </div>
      </section>

      {actionFeedback && (
        <div
          role="status"
          aria-live="polite"
          style={{
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'rgba(10, 126, 81, 0.1)',
            border: '1px solid rgba(10, 126, 81, 0.25)',
            color: 'var(--color-status-available)',
            fontSize: '13.5px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
          }}
        >
          <span>{actionFeedback}</span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            aria-label="Dismiss notification"
            style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: '2px' }}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      )}

      {errorMessage && (
        <div role="alert" className="customer-panel-card" style={{ color: 'var(--color-status-problem)' }}>
          {errorMessage}
        </div>
      )}

      {/* Previously Bought Medicines Quick Overview */}
      <section
        aria-label="Medicines bought previously"
        className="card customer-panel-card"
        style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '14px' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ShoppingBag size={18} color="var(--color-status-available)" aria-hidden="true" />
            <div>
              <h2 style={{ margin: 0, fontSize: '16.5px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                Medicines Bought Previously
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
                Completed medicine pickups and repeat stock shortcuts.
              </p>
            </div>
          </div>

          <span className="pharmacy-pill-tag">
            {previouslyBoughtMedicines.length}{' '}
            {previouslyBoughtMedicines.length === 1 ? 'medicine' : 'medicines'}
          </span>
        </div>

        {previouslyBoughtMedicines.length === 0 ? (
          <div
            style={{
              padding: '16px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-surface-canvas)',
              border: '1px dashed var(--color-border-default)',
              fontSize: '13.5px',
              color: 'var(--color-text-secondary)',
            }}
          >
            No completed medicine purchases recorded yet. When you pick up a reserved hold at a pharmacy (or click <strong>Mark Picked Up</strong> on a current hold below), it will appear here.
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(min(270px, 100%), 1fr))',
              gap: '12px',
            }}
          >
            {previouslyBoughtMedicines.map((entry) => (
              <div
                key={entry.medicineName}
                style={{
                  padding: '13px 15px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--color-surface-canvas)',
                  border: '1px solid #d5e2ea',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '14.5px', fontWeight: 700, color: 'var(--color-text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Pill size={14} color="var(--color-action-primary)" aria-hidden="true" />
                      <span>{entry.medicineName}</span>
                    </div>
                    {entry.genericName && (
                      <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                        Generic: {entry.genericName}
                      </div>
                    )}
                  </div>
                  {entry.latestRecord.isDemoData && (
                    <span className="pharmacy-pill-tag" style={{ fontSize: '10.5px', padding: '1px 7px' }}>
                      Demo history
                    </span>
                  )}
                </div>

                <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <span>
                    Last bought at <strong>{entry.lastPharmacyName}</strong>
                  </span>
                  <span>
                    {entry.totalUnits} unit(s) across {entry.purchaseCount}{' '}
                    {entry.purchaseCount === 1 ? 'pickup' : 'pickups'} •{' '}
                    {new Date(entry.lastPurchasedAt).toLocaleDateString()}
                  </span>
                </div>

                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '2px' }}>
                  <button
                    type="button"
                    onClick={() => setReceiptRecord(entry.latestRecord)}
                    className="customer-quick-chip"
                    style={{ minHeight: '32px', padding: '4px 10px', fontSize: '11.5px' }}
                  >
                    <Eye size={13} aria-hidden="true" />
                    <span>Show Receipt</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadReservationReceipt(entry.latestRecord)}
                    className="customer-quick-chip"
                    style={{ minHeight: '32px', padding: '4px 10px', fontSize: '11.5px' }}
                  >
                    <Download size={13} aria-hidden="true" />
                    <span>Download</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/search?q=${encodeURIComponent(entry.medicineName)}`)}
                    className="customer-quick-chip"
                    style={{
                      minHeight: '32px',
                      padding: '4px 10px',
                      fontSize: '11.5px',
                      color: 'var(--color-action-primary)',
                      borderColor: 'rgba(23, 107, 135, 0.35)',
                    }}
                  >
                    <span>Buy Again →</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Reserve List & Recent / Pending / Current Holds */}
      <section
        aria-label="Reservation list and pickup receipts"
        className="card customer-panel-card"
        style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '16px' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
              Reserve List &amp; Pharmacy Receipts
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
              Check current, pending, or recent reservations and show or download receipts for pharmacy counter pickup.
            </p>
          </div>

          {/* Search reservations */}
          <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: '340px', minWidth: 0 }}>
            <Search
              size={14}
              style={{
                position: 'absolute',
                left: '10px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--color-text-secondary)',
                pointerEvents: 'none',
              }}
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter by medicine, pharmacy, or code..."
              aria-label="Filter reservations by medicine, pharmacy, or code"
              className="medifind-input"
              style={{ padding: '7px 12px 7px 32px', fontSize: '12.5px' }}
            />
          </div>
        </div>

        {/* Status Tabs */}
        <div
          role="tablist"
          aria-label="Filter reservations by status"
          className="customer-segmented-toggle"
          style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}
        >
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'pending', label: `Current / Pending (${counts.pending})` },
              { id: 'recent', label: `Recent (${counts.recent})` },
              { id: 'bought', label: `Bought Previously (${counts.bought})` },
              { id: 'closed', label: `Expired / Cancelled (${counts.closed})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`customer-segmented-btn${activeTab === tab.id ? ' is-active' : ''}`}
              style={{ minHeight: '34px', padding: '5px 12px', fontSize: '12.5px' }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Reservations List */}
        {isLoading && reservations.length === 0 ? (
          <div style={{ padding: '28px', textAlign: 'center', color: 'var(--color-text-secondary)' }}>
            <div className="spinner" style={{ margin: '0 auto 10px' }} aria-hidden="true" />
            <span>Loading your reservations and receipts...</span>
          </div>
        ) : filteredReservations.length === 0 ? (
          <div
            style={{
              padding: '24px 18px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-surface-canvas)',
              border: '1px dashed var(--color-border-default)',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <Clock size={22} color="var(--color-text-muted)" aria-hidden="true" />
            <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
              No reservations in this view
            </div>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-secondary)', maxWidth: '420px' }}>
              {activeTab === 'pending'
                ? 'You have no active pickup holds right now. Search for a medicine in stock and reserve it for counter pickup.'
                : 'Try switching tabs or searching nearby pharmacies to reserve a medicine.'}
            </p>
            <Link
              to="/search"
              className="btn-primary"
              style={{
                padding: '8px 16px',
                borderRadius: 'var(--radius-md)',
                textDecoration: 'none',
                fontSize: '13px',
                fontWeight: 600,
              }}
            >
              Browse Medicine Stock
            </Link>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {filteredReservations.map((record) => {
              const effective = getEffectiveStatus(record, nowMs);
              const isBusy = busyRecordId === record.id;
              const cleanPhone = sanitizePhoneNumber(record.pharmacyPhone);

              return (
                <article
                  key={record.id}
                  style={{
                    padding: '15px 17px',
                    borderRadius: 'var(--radius-lg)',
                    backgroundColor: 'var(--color-surface-canvas)',
                    border:
                      effective === 'pending'
                        ? '1.5px solid var(--color-action-primary)'
                        : '1px solid #d5e2ea',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                    <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                        {effective === 'pending' ? (
                          record.status === 'ready_for_pickup' ? (
                            <span
                              className="customer-trust-badge"
                              style={{
                                color: 'var(--color-status-available)',
                                borderColor: 'rgba(10, 126, 81, 0.3)',
                                backgroundColor: 'rgba(10, 126, 81, 0.08)',
                              }}
                            >
                              <CheckCircle2 size={11} aria-hidden="true" />
                              <span>Confirmed &amp; Ready for Pickup</span>
                            </span>
                          ) : (
                            <span className="pharmacy-status-pill pharmacy-status-pill--pending" style={{ fontSize: '11px', padding: '2px 9px' }}>
                              <Clock size={11} aria-hidden="true" />
                              <span>Current / Pending Hold</span>
                            </span>
                          )
                        ) : effective === 'bought' ? (
                          <span className="customer-trust-badge" style={{ color: 'var(--color-status-available)', borderColor: 'rgba(10, 126, 81, 0.3)', backgroundColor: 'rgba(10, 126, 81, 0.08)' }}>
                            <PackageCheck size={11} aria-hidden="true" />
                            <span>Picked Up / Bought</span>
                          </span>
                        ) : effective === 'cancelled' ? (
                          <span className="pharmacy-status-pill pharmacy-status-pill--neutral" style={{ fontSize: '11px', padding: '2px 9px' }}>
                            <XCircle size={11} aria-hidden="true" />
                            <span>Cancelled</span>
                          </span>
                        ) : (
                          <span className="pharmacy-status-pill pharmacy-status-pill--neutral" style={{ fontSize: '11px', padding: '2px 9px' }}>
                            <Clock size={11} aria-hidden="true" />
                            <span>Expired Hold</span>
                          </span>
                        )}

                        {record.isDemoData && (
                          <span className="pharmacy-pill-tag" style={{ fontSize: '10.5px', padding: '1px 7px' }}>
                            Demo history
                          </span>
                        )}

                        <span style={{ fontSize: '11.5px', color: 'var(--color-text-muted)' }}>
                          Reserved {formatDateTime(record.createdAt)}
                        </span>
                      </div>

                      <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: 'var(--color-text-primary)' }}>
                        {record.medicineName}{' '}
                        <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
                          × {record.quantity} unit(s)
                        </span>
                      </h3>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginTop: '5px', fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                          <Building2 size={13} color="var(--color-action-primary)" aria-hidden="true" />
                          <span>{record.pharmacyName}</span>
                        </span>
                        {record.pharmacyAddress && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <MapPin size={13} aria-hidden="true" />
                            <span>{record.pharmacyAddress}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Prominent Pickup Code Badge */}
                    <div
                      style={{
                        padding: '8px 14px',
                        borderRadius: 'var(--radius-md)',
                        backgroundColor: '#ffffff',
                        border: '1.5px dashed var(--color-action-primary)',
                        textAlign: 'center',
                        minWidth: '126px',
                      }}
                    >
                      <span style={{ display: 'block', fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-text-muted)' }}>
                        Pickup Code
                      </span>
                      <strong style={{ fontSize: '20px', letterSpacing: '3px', color: 'var(--color-action-primary)' }}>
                        {record.pickupCode}
                      </strong>
                    </div>
                  </div>

                  {/* Action Row */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '8px',
                      paddingTop: '10px',
                      borderTop: '1px solid #e1ebf1',
                    }}
                  >
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => setReceiptRecord(record)}
                        className="btn-primary"
                        style={{
                          padding: '7px 13px',
                          minHeight: '36px',
                          borderRadius: 'var(--radius-md)',
                          fontSize: '12.5px',
                          fontWeight: 600,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          cursor: 'pointer',
                        }}
                      >
                        <Eye size={14} aria-hidden="true" />
                        <span>Show Receipt to Pharmacy</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => downloadReservationReceipt(record)}
                        className="btn-secondary"
                        style={{
                          padding: '7px 13px',
                          minHeight: '36px',
                          borderRadius: 'var(--radius-md)',
                          fontSize: '12.5px',
                          fontWeight: 600,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          cursor: 'pointer',
                        }}
                      >
                        <Download size={14} aria-hidden="true" />
                        <span>Download Receipt</span>
                      </button>

                      {cleanPhone && (
                        <a
                          href={`tel:${cleanPhone}`}
                          className="customer-quick-chip"
                          style={{
                            minHeight: '36px',
                            padding: '6px 12px',
                            fontSize: '12px',
                            textDecoration: 'none',
                          }}
                        >
                          <Phone size={13} aria-hidden="true" />
                          <span>Call Pharmacy</span>
                        </a>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      {effective === 'pending' && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleMarkPickedUp(record)}
                            className="customer-quick-chip"
                            style={{
                              minHeight: '36px',
                              padding: '6px 12px',
                              fontSize: '12px',
                              color: 'var(--color-status-available)',
                              borderColor: 'rgba(10, 126, 81, 0.35)',
                              cursor: isBusy ? 'wait' : 'pointer',
                            }}
                          >
                            <CheckCircle2 size={13} aria-hidden="true" />
                            <span>Mark Picked Up</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleCancelHold(record)}
                            className="customer-quick-chip"
                            style={{
                              minHeight: '36px',
                              padding: '6px 12px',
                              fontSize: '12px',
                              color: 'var(--color-status-problem)',
                              borderColor: 'rgba(180, 35, 47, 0.3)',
                              cursor: isBusy ? 'wait' : 'pointer',
                            }}
                          >
                            <XCircle size={13} aria-hidden="true" />
                            <span>Cancel Hold</span>
                          </button>
                        </>
                      )}

                      {effective !== 'pending' && (
                        <button
                          type="button"
                          onClick={() =>
                            navigate(`/search?q=${encodeURIComponent(record.medicineName)}`)
                          }
                          className="customer-quick-chip"
                          style={{
                            minHeight: '36px',
                            padding: '6px 12px',
                            fontSize: '12px',
                            color: 'var(--color-action-primary)',
                          }}
                        >
                          <span>Check Stock Again →</span>
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Saved Medicines Section */}
      <section
        className="card"
        style={{
          padding: '22px',
          borderRadius: 'var(--radius-lg)',
          backgroundColor: 'var(--color-surface-panel)',
          border: '1px solid var(--color-border-default)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
          <Bookmark size={18} color="var(--color-action-primary)" aria-hidden="true" />
          <h2 style={{ fontSize: '17px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
            Saved Medicines ({savedMedicines.length})
          </h2>
        </div>

        {savedMedicines.length === 0 ? (
          <p style={{ fontSize: '13.5px', color: 'var(--color-text-secondary)', margin: 0 }}>
            No saved medicines yet. Open any medicine detail page and click <strong>Save Medicine</strong> to bookmark it here.
          </p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '10px' }}>
            {savedMedicines.map((item) => (
              <div
                key={item.id}
                style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-border-default)',
                  backgroundColor: 'var(--color-surface-canvas)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: '8px',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <Link
                    to={`/search?q=${encodeURIComponent(item.medicineName)}`}
                    style={{ fontSize: '14px', fontWeight: 700, color: 'var(--color-action-primary)', textDecoration: 'none' }}
                  >
                    {item.medicineName}
                  </Link>
                  <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                    {item.genericName} {item.strength ? `· ${item.strength}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await customerAccountService.removeSavedMedicine(item.medicineId).catch(() => {});
                    setSavedMedicines((prev) => prev.filter((s) => s.medicineId !== item.medicineId));
                  }}
                  aria-label={`Remove ${item.medicineName} from saved medicines`}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-secondary)', padding: '4px' }}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Availability Alerts Section */}
      <section
        className="card"
        style={{
          padding: '22px',
          borderRadius: 'var(--radius-lg)',
          backgroundColor: 'var(--color-surface-panel)',
          border: '1px solid var(--color-border-default)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
          <Bell size={18} color="var(--color-action-primary)" aria-hidden="true" />
          <h2 style={{ fontSize: '17px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
            Availability Alerts ({alerts.length})
          </h2>
        </div>

        {alerts.length === 0 ? (
          <p style={{ fontSize: '13.5px', color: 'var(--color-text-secondary)', margin: 0 }}>
            No active restock alerts. Subscribe to restock notifications when a medicine is out of stock.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {alerts.map((a) => (
              <div
                key={a.id}
                style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-border-default)',
                  backgroundColor: 'var(--color-surface-canvas)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '10px',
                }}
              >
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                    {a.medicineName} ({a.area})
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                    Notify via: {a.emailOrPhone} · Status: <strong style={{ textTransform: 'uppercase' }}>{a.status}</strong>
                    {a.status === 'notified' && a.notifiedPharmacyName && (
                      <span style={{ color: 'var(--color-status-available)', fontWeight: 600 }}>
                        {' '}· Restocked at {a.notifiedPharmacyName}
                      </span>
                    )}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  {a.status === 'notified' && (
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => navigate(`/search?q=${encodeURIComponent(a.medicineName)}&area=${encodeURIComponent(a.area)}`)}
                      style={{ fontSize: '12px', padding: '6px 12px', borderRadius: 'var(--radius-md)' }}
                    >
                      Check Stock &amp; Reserve
                    </button>
                  )}
                  {a.status === 'active' && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={async () => {
                        await alertService.cancelAlert(a.id).catch(() => {});
                        setAlerts((prev) => prev.filter((item) => item.id !== a.id));
                      }}
                      style={{ fontSize: '12px', padding: '6px 12px', borderRadius: 'var(--radius-md)' }}
                    >
                      Cancel Alert
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Search History Section */}
      <section
        className="card"
        style={{
          padding: '22px',
          borderRadius: 'var(--radius-lg)',
          backgroundColor: 'var(--color-surface-panel)',
          border: '1px solid var(--color-border-default)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Clock size={18} color="var(--color-action-primary)" aria-hidden="true" />
            <h2 style={{ fontSize: '17px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
              Search History ({searchHistory.length})
            </h2>
          </div>
          {searchHistory.length > 0 && (
            <button
              type="button"
              className="btn-secondary"
              onClick={async () => {
                await customerAccountService.clearSearchHistory().catch(() => {});
                setSearchHistory([]);
              }}
              style={{ fontSize: '12px', padding: '5px 10px', borderRadius: 'var(--radius-md)' }}
            >
              Clear All
            </button>
          )}
        </div>

        {searchHistory.length === 0 ? (
          <p style={{ fontSize: '13.5px', color: 'var(--color-text-secondary)', margin: 0 }}>
            Your recent medicine searches will appear here for quick re-search.
          </p>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {searchHistory.map((item) => (
              <div
                key={item.id}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 10px',
                  borderRadius: '999px',
                  border: '1px solid var(--color-border-default)',
                  backgroundColor: 'var(--color-surface-canvas)',
                  fontSize: '12.5px',
                }}
              >
                <Link
                  to={`/search?q=${encodeURIComponent(item.query)}${item.area ? `&area=${encodeURIComponent(item.area)}` : ''}`}
                  style={{ color: 'var(--color-action-primary)', fontWeight: 600, textDecoration: 'none' }}
                >
                  {item.query}
                </Link>
                <button
                  type="button"
                  onClick={async () => {
                    await customerAccountService.deleteSearchEntry(item.id).catch(() => {});
                    setSearchHistory((prev) => prev.filter((s) => s.id !== item.id));
                  }}
                  aria-label={`Delete search ${item.query}`}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-secondary)', padding: 0 }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Notification Preferences Card */}
      <section
        className="card"
        style={{
          padding: '24px',
          borderRadius: 'var(--radius-lg)',
          backgroundColor: 'var(--color-surface-panel)',
          border: '1px solid var(--color-border-default)',
        }}
      >
        <h2 style={{ fontSize: '17px', fontWeight: 700, margin: '0 0 12px', color: 'var(--color-text-primary)' }}>
          Notification Preferences
        </h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13.5px' }}>
          {(
            [
              ['emailAlerts', 'Email restock and account notifications'],
              ['smsAlerts', 'SMS alerts for urgent medicine restocks'],
              ['restockAlerts', 'Automatic restock alerts for subscribed medicines'],
              ['reservationReminders', 'Pickup reservation expiry reminders'],
            ] as [keyof NotificationPreferences, string][]
          ).map(([key, label]) => (
            <label key={key} style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={prefs[key]}
                onChange={(e) => {
                  setPrefsSaved(false);
                  setPrefs((prev) => ({ ...prev, [key]: e.target.checked }));
                }}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
        <div style={{ marginTop: '14px', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            type="button"
            className="btn-secondary"
            onClick={async () => {
              if (isMockApiEnabled()) {
                if (user) {
                  try {
                    localStorage.setItem(
                      `medifind_mock_customer_prefs_${user.id}`,
                      JSON.stringify(prefs)
                    );
                  } catch {
                    // ignore storage errors
                  }
                }
                setPrefsSaved(true);
                return;
              }
              await api.patch('/v1/users/me', { notificationPreferences: prefs }).catch(() => {});
              setPrefsSaved(true);
            }}
            style={{ padding: '8px 16px', borderRadius: 'var(--radius-md)', fontWeight: 600 }}
          >
            Save Preferences
          </button>
          {prefsSaved && (
            <span role="status" style={{ fontSize: '12.5px', color: 'var(--color-status-available)' }}>
              Preferences saved.
            </span>
          )}
        </div>
      </section>

      {/* Personal Information Card */}
      <section
        className="card"
        style={{
          padding: '24px',
          borderRadius: 'var(--radius-lg)',
          backgroundColor: 'var(--color-surface-panel)',
          border: '1px solid var(--color-border-default)',
        }}
      >
        <h2 style={{ fontSize: '17px', fontWeight: 700, margin: '0 0 16px', color: 'var(--color-text-primary)' }}>
          Account Details
        </h2>

        {profileMessage && (
          <div
            role={profileMessage.type === 'error' ? 'alert' : 'status'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 14px',
              borderRadius: 'var(--radius-md)',
              marginBottom: '16px',
              fontSize: '13px',
              backgroundColor:
                profileMessage.type === 'success'
                  ? 'rgba(34, 197, 94, 0.1)'
                  : 'var(--color-status-problem-bg)',
              color:
                profileMessage.type === 'success'
                  ? 'var(--color-status-available, #15803d)'
                  : 'var(--color-status-problem)',
            }}
          >
            {profileMessage.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{profileMessage.text}</span>
          </div>
        )}

        <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <label htmlFor="profile-email" style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
              Email Address
            </label>
            <div style={{ position: 'relative' }}>
              <Mail size={15} style={{ position: 'absolute', left: '12px', top: '12px', color: 'var(--color-text-secondary)' }} aria-hidden="true" />
              <input
                id="profile-email"
                type="email"
                value={profile?.email || ''}
                disabled
                className="medifind-input"
                style={{ padding: '10px 12px 10px 36px', opacity: 0.75, cursor: 'not-allowed' }}
              />
            </div>
          </div>

          <div>
            <label htmlFor="profile-name" style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
              Full Name
            </label>
            <div style={{ position: 'relative' }}>
              <UserIcon size={15} style={{ position: 'absolute', left: '12px', top: '12px', color: 'var(--color-text-secondary)' }} aria-hidden="true" />
              <input
                id="profile-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                minLength={2}
                className="medifind-input"
                style={{ padding: '10px 12px 10px 36px' }}
              />
            </div>
          </div>

          <div>
            <label htmlFor="profile-phone" style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
              Phone Number
            </label>
            <div style={{ position: 'relative' }}>
              <Phone size={15} style={{ position: 'absolute', left: '12px', top: '12px', color: 'var(--color-text-secondary)' }} aria-hidden="true" />
              <input
                id="profile-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+88017..."
                className="medifind-input"
                style={{ padding: '10px 12px 10px 36px' }}
              />
            </div>
          </div>

          <div>
            <button
              type="submit"
              disabled={isSaving}
              className="btn-primary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '10px 18px', borderRadius: 'var(--radius-md)' }}
            >
              <Save size={15} aria-hidden="true" />
              <span>{isSaving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Security / Change Password Card */}
      <section
        className="card"
        style={{
          padding: '24px',
          borderRadius: 'var(--radius-lg)',
          backgroundColor: 'var(--color-surface-panel)',
          border: '1px solid var(--color-border-default)',
        }}
      >
        <h2 style={{ fontSize: '17px', fontWeight: 700, margin: '0 0 16px', color: 'var(--color-text-primary)' }}>
          Change Password
        </h2>

        {passwordMessage && (
          <div
            role={passwordMessage.type === 'error' ? 'alert' : 'status'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 14px',
              borderRadius: 'var(--radius-md)',
              marginBottom: '16px',
              fontSize: '13px',
              backgroundColor:
                passwordMessage.type === 'success'
                  ? 'rgba(34, 197, 94, 0.1)'
                  : 'var(--color-status-problem-bg)',
              color:
                passwordMessage.type === 'success'
                  ? 'var(--color-status-available, #15803d)'
                  : 'var(--color-status-problem)',
            }}
          >
            {passwordMessage.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{passwordMessage.text}</span>
          </div>
        )}

        <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div>
            <label htmlFor="current-password" style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
              Current Password
            </label>
            <div style={{ position: 'relative' }}>
              <Lock size={15} style={{ position: 'absolute', left: '12px', top: '12px', color: 'var(--color-text-secondary)' }} aria-hidden="true" />
              <input
                id="current-password"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                className="medifind-input"
                style={{ padding: '10px 12px 10px 36px' }}
              />
            </div>
          </div>

          <div>
            <label htmlFor="new-password" style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
              New Password
            </label>
            <input
              id="new-password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              minLength={6}
              className="medifind-input"
              style={{ padding: '10px 12px' }}
            />
          </div>

          <div>
            <label htmlFor="confirm-password" style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
              Confirm New Password
            </label>
            <input
              id="confirm-password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              minLength={6}
              className="medifind-input"
              style={{ padding: '10px 12px' }}
            />
          </div>

          <div>
            <button
              type="submit"
              disabled={isChangingPassword}
              className="btn-secondary"
              style={{ padding: '10px 18px', borderRadius: 'var(--radius-md)', fontWeight: 600 }}
            >
              {isChangingPassword ? 'Updating...' : 'Update Password'}
            </button>
          </div>
        </form>
      </section>

      {/* Submitted Stock Discrepancy Reports */}
      <section
        className="card"
        style={{
          padding: '22px',
          borderRadius: 'var(--radius-lg)',
          backgroundColor: 'var(--color-surface-panel)',
          border: '1px solid var(--color-border-default)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
          <Flag size={18} color="var(--color-action-primary)" aria-hidden="true" />
          <h2 style={{ fontSize: '17px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
            My Discrepancy Reports ({myReports.length})
          </h2>
        </div>

        {myReports.length === 0 ? (
          <p style={{ fontSize: '13.5px', color: 'var(--color-text-secondary)', margin: 0 }}>
            No discrepancy reports submitted yet. You can report inaccurate pharmacy stock directly from search results.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {myReports.map((rep) => (
              <div
                key={rep.id}
                style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-border-default)',
                  backgroundColor: 'var(--color-surface-canvas)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '13.5px', color: 'var(--color-text-primary)' }}>
                    {rep.pharmacyName} · {rep.medicineName}
                  </strong>
                  <span
                    className="pharmacy-pill-tag"
                    style={{ fontSize: '11px', textTransform: 'uppercase' }}
                  >
                    {rep.status.replace('_', ' ')}
                  </span>
                </div>
                <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                  Issue: {rep.issueType.replace(/_/g, ' ')} · Reported {new Date(rep.createdAt).toLocaleDateString()}
                </div>
                {(rep as AvailabilityReportRecord & { resolutionOutcome?: string }).resolutionOutcome && (
                  <div style={{ fontSize: '12px', color: 'var(--color-status-available)', fontWeight: 600 }}>
                    Outcome: {(rep as AvailabilityReportRecord & { resolutionOutcome?: string }).resolutionOutcome}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Privacy & Data Governance Requests */}
      <section
        className="card"
        style={{
          padding: '22px',
          borderRadius: 'var(--radius-lg)',
          backgroundColor: 'var(--color-surface-panel)',
          border: '1px solid var(--color-border-default)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
          <Shield size={18} color="var(--color-action-primary)" aria-hidden="true" />
          <h2 style={{ fontSize: '17px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
            Privacy &amp; Data Requests
          </h2>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setIsSubmittingPrivacy(true);
            setPrivacyMessage(null);
            try {
              const created = await customerAccountService.submitPrivacyRequest({
                requestType: privacyType,
                notes: privacyNotes.trim() || undefined,
              });
              if (created) {
                setPrivacyRequests((prev) => [created, ...prev]);
              }
              setPrivacyNotes('');
              setPrivacyMessage('Privacy request submitted for administrator review.');
            } catch {
              setPrivacyMessage('Unable to submit privacy request right now.');
            } finally {
              setIsSubmittingPrivacy(false);
            }
          }}
          style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'flex-end', marginBottom: '14px' }}
        >
          <div style={{ flex: '1 1 200px' }}>
            <label htmlFor="privacy-req-type" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '4px' }}>
              Request Type
            </label>
            <select
              id="privacy-req-type"
              value={privacyType}
              onChange={(e) => setPrivacyType(e.target.value as 'data_export' | 'account_deletion' | 'data_correction')}
              className="medifind-input"
              style={{ padding: '8px 10px' }}
            >
              <option value="data_export">Data Export (Copy of my data)</option>
              <option value="data_correction">Data Correction</option>
              <option value="account_deletion">Account Deletion Request</option>
            </select>
          </div>
          <div style={{ flex: '2 1 260px' }}>
            <label htmlFor="privacy-req-notes" style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '4px' }}>
              Details (optional)
            </label>
            <input
              id="privacy-req-notes"
              type="text"
              value={privacyNotes}
              onChange={(e) => setPrivacyNotes(e.target.value)}
              placeholder="Specify details for our compliance team..."
              className="medifind-input"
              style={{ padding: '8px 10px' }}
            />
          </div>
          <button
            type="submit"
            disabled={isSubmittingPrivacy}
            className="btn-secondary"
            style={{ padding: '9px 16px', borderRadius: 'var(--radius-md)', fontWeight: 600 }}
          >
            {isSubmittingPrivacy ? 'Submitting...' : 'Submit Request'}
          </button>
        </form>

        {privacyMessage && (
          <div role="status" style={{ fontSize: '12.5px', color: 'var(--color-action-primary)', marginBottom: '10px' }}>
            {privacyMessage}
          </div>
        )}

        {privacyRequests.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {privacyRequests.map((reqItem) => (
              <div
                key={reqItem.id}
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-border-default)',
                  backgroundColor: 'var(--color-surface-canvas)',
                  fontSize: '12.5px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px',
                }}
              >
                <div>
                  <strong>{reqItem.requestType.replace(/_/g, ' ')}</strong>
                  {reqItem.reviewNotes && (
                    <div style={{ color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                      Review note: {reqItem.reviewNotes}
                    </div>
                  )}
                </div>
                <span className="pharmacy-pill-tag" style={{ fontSize: '11px', textTransform: 'uppercase' }}>
                  {reqItem.status.replace(/_/g, ' ')}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <DisclaimerBanner variant="banner" />

      <ReservationReceiptModal
        record={receiptRecord}
        isOpen={Boolean(receiptRecord)}
        onClose={() => setReceiptRecord(null)}
      />
    </div>
  );
};
