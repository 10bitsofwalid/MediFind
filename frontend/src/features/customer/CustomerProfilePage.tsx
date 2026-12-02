// frontend/src/features/customer/CustomerProfilePage.tsx
import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../app/useAuth';
import {
  User as UserIcon,
  Mail,
  Phone,
  Lock,
  CheckCircle2,
  AlertCircle,
  Save,
  ShieldCheck,
} from 'lucide-react';

interface CustomerProfileData {
  id: string;
  email: string;
  name: string;
  phone?: string;
  role: string;
  status?: string;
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
    document.title = 'My Profile | MediFind';
    void fetchProfile();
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
      <div style={{ maxWidth: '820px', margin: '32px auto', padding: '0 20px' }}>
        <div className="card" style={{ padding: '28px', borderRadius: 'var(--radius-lg)' }}>
          <div style={{ fontSize: '14px', color: 'var(--color-text-secondary)' }}>Loading your profile...</div>
        </div>
      </div>
    );
  }

  if (loadError && !profile) {
    return (
      <div style={{ maxWidth: '820px', margin: '32px auto', padding: '0 20px' }}>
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
    <div style={{ maxWidth: '820px', margin: '0 auto', padding: '28px 20px 64px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 style={{ fontSize: '26px', fontWeight: 800, margin: '0 0 4px', color: 'var(--color-text-primary)' }}>
            Customer Profile
          </h1>
          <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)', margin: 0 }}>
            Manage your personal contact information and account security.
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
