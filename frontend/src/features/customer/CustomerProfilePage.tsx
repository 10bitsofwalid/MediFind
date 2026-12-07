// frontend/src/features/customer/CustomerProfilePage.tsx
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import { useAuth } from '../../app/useAuth';
import {
  customerAccountService,
  type SavedMedicineItem,
  type SearchHistoryItem,
} from './services/customerAccountService';
import { reservationService, type ReservationRecord } from './services/reservationService';
import { alertService, type StockAlertSubscription } from './services/alertService';
import {
  User as UserIcon,
  Mail,
  Phone,
  Lock,
  CheckCircle2,
  AlertCircle,
  Save,
  ShieldCheck,
  Bookmark,
  Clock,
  Bell,
  PackageCheck,
  Trash2,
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

export const CustomerProfilePage: React.FC = () => {
  const { user } = useAuth();
  const [profile, setProfile] = useState<CustomerProfileData | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [profileMessage, setProfileMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [savedMedicines, setSavedMedicines] = useState<SavedMedicineItem[]>([]);
  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [alerts, setAlerts] = useState<StockAlertSubscription[]>([]);
  const [searchHistory, setSearchHistory] = useState<SearchHistoryItem[]>([]);
  const [prefs, setPrefs] = useState<NotificationPreferences>({
    emailAlerts: true,
    smsAlerts: false,
    restockAlerts: true,
    reservationReminders: true,
  });
  const [prefsSaved, setPrefsSaved] = useState(false);

  const loadAccountHub = async () => {
    const [saved, resvs, subs, history] = await Promise.all([
      customerAccountService.getSavedMedicines().catch(() => []),
      reservationService.getMyReservations().catch(() => []),
      alertService.getMyAlerts().catch(() => []),
      customerAccountService.getSearchHistory(15).catch(() => []),
    ]);
    setSavedMedicines(saved);
    setReservations(resvs);
    setAlerts(subs);
    setSearchHistory(history);
  };

  const fetchProfile = async () => {
    setIsLoading(true);
    setLoadError(null);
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
    } catch (err: any) {
      const fallback = user
        ? {
            id: user.id,
            email: user.email,
            name: user.name,
            phone: user.phone,
            role: user.role,
            status: user.status,
          }
        : null;
      if (fallback) {
        setProfile(fallback);
        setName(fallback.name || '');
        setPhone(fallback.phone || '');
      } else {
        setLoadError(
          err?.response?.data?.error?.message || 'Unable to load your profile. Please try again.'
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    document.title = 'My Profile & Saved Activity | MediFind';
    void fetchProfile();
    void loadAccountHub();
  }, []);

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
    } catch (err: any) {
      setProfileMessage({
        type: 'error',
        text: err?.response?.data?.error?.message || 'Could not update profile.',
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
      await api.post('/v1/users/change-password', {
        currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordMessage({ type: 'success', text: 'Password changed successfully.' });
    } catch (err: any) {
      setPasswordMessage({
        type: 'error',
        text: err?.response?.data?.error?.message || 'Unable to change password.',
      });
    } finally {
      setIsChangingPassword(false);
    }
  };

  if (isLoading) {
    return (
      <div style={{ maxWidth: '920px', margin: '32px auto', padding: '0 20px' }}>
        <div className="card" style={{ padding: '28px', borderRadius: 'var(--radius-lg)' }}>
          <div style={{ fontSize: '14px', color: 'var(--color-text-secondary)' }}>Loading your profile...</div>
        </div>
      </div>
    );
  }

  if (loadError && !profile) {
    return (
      <div style={{ maxWidth: '920px', margin: '32px auto', padding: '0 20px' }}>
        <div className="card" style={{ padding: '28px', borderRadius: 'var(--radius-lg)' }}>
          <div role="alert" style={{ color: 'var(--color-status-problem)', marginBottom: '12px' }}>
            {loadError}
          </div>
          <button type="button" className="btn-primary" onClick={fetchProfile}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '920px', margin: '0 auto', padding: '28px 20px 64px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 style={{ fontSize: '26px', fontWeight: 800, margin: '0 0 4px', color: 'var(--color-text-primary)' }}>
            Customer Account & Activity
          </h1>
          <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)', margin: 0 }}>
            Manage your saved medicines, pickup reservations, restock alerts, search history, and profile.
          </p>
        </div>
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 12px',
            borderRadius: '999px',
            fontSize: '12px',
            fontWeight: 600,
            backgroundColor: 'var(--color-surface-panel)',
            border: '1px solid var(--color-border-default)',
            color: 'var(--color-text-primary)',
          }}
        >
          <ShieldCheck size={14} aria-hidden="true" />
          <span>Customer Account</span>
        </span>
      </header>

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

      {/* Pickup Reservations Section */}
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
          <PackageCheck size={18} color="var(--color-action-primary)" aria-hidden="true" />
          <h2 style={{ fontSize: '17px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
            My Reservations ({reservations.length})
          </h2>
        </div>

        {reservations.length === 0 ? (
          <p style={{ fontSize: '13.5px', color: 'var(--color-text-secondary)', margin: 0 }}>
            No reservations yet. Reserve available stock at a verified pharmacy for a 2-hour pickup hold.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {reservations.map((r) => {
              const isActive = r.status === 'active' || r.status === 'pending';
              return (
                <div
                  key={r.id}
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
                      {r.medicineName} × {r.quantity} — <span style={{ color: 'var(--color-action-primary)' }}>{r.pharmacyName}</span>
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '3px' }}>
                      Status: <strong style={{ textTransform: 'uppercase' }}>{r.status}</strong> · Pickup Code: <strong>{r.pickupCode}</strong> · Expires {new Date(r.expiresAt).toLocaleTimeString()}
                    </div>
                  </div>
                  {isActive && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={async () => {
                        await reservationService.cancelReservation(r.id, 'Cancelled by customer').catch(() => {});
                        setReservations((prev) =>
                          prev.map((item) => (item.id === r.id ? { ...item, status: 'cancelled' } : item))
                        );
                      }}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', padding: '6px 12px', borderRadius: 'var(--radius-md)' }}
                    >
                      <XCircle size={13} aria-hidden="true" />
                      <span>Cancel Hold</span>
                    </button>
                  )}
                </div>
              );
            })}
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
                  </div>
                </div>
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
    </div>
  );
};
