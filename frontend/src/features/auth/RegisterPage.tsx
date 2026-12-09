// src/features/auth/RegisterPage.tsx
import React, { useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../app/useAuth';
import { AuthServiceError } from '../../services/authService';
import { isSafeReturnPath } from '../../services/api';
import type { Role } from '../../types/pharmacy';
import {
  Building2,
  Lock,
  Mail,
  User,
  Phone,
  AlertCircle,
  ArrowRight,
  ShieldAlert,
  RefreshCw,
} from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo';

function isReturnPathAllowedForRole(path: string, role: Role): boolean {
  if (role === 'PHARMACY') return path.startsWith('/pharmacy');
  if (role === 'ADMIN') return path.startsWith('/admin');
  return (
    path === '/' ||
    path.startsWith('/search') ||
    path.startsWith('/medicine') ||
    path.startsWith('/reserve') ||
    path.startsWith('/profile')
  );
}

export const RegisterPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { register, selectedUserType, openWelcomeModal } = useAuth();

  const rawReturnTo = searchParams.get('returnTo');
  const safeReturnTo = isSafeReturnPath(rawReturnTo) ? rawReturnTo : null;
  const loginPath = safeReturnTo
    ? `/login?returnTo=${encodeURIComponent(safeReturnTo)}`
    : '/login';

  const fixedRole: 'PHARMACY' | 'CUSTOMER' | null =
    selectedUserType === 'PHARMACY' || selectedUserType === 'CUSTOMER' ? selectedUserType : null;

  const [name, setName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [roleChoice, setRoleChoice] = useState<'PHARMACY' | 'CUSTOMER'>(fixedRole || 'CUSTOMER');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const isSubmittingRef = useRef<boolean>(false);

  const effectiveRole: Role = fixedRole || roleChoice;

  // Administrators cannot self-register via public registration (BR-03)
  if (selectedUserType === 'ADMIN') {
    return (
      <div style={{ maxWidth: '480px', margin: '48px auto', padding: '0 16px 64px' }}>
        <div
          className="card"
          style={{
            backgroundColor: 'var(--color-surface-panel)',
            border: '1px solid var(--color-border-default)',
            borderRadius: 'var(--radius-xl)',
            padding: '36px 28px',
            boxShadow: 'var(--shadow-md)',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '50%',
              backgroundColor: 'var(--color-status-caution-bg)',
              color: 'var(--color-status-caution)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 14px',
            }}
            aria-hidden="true"
          >
            <ShieldAlert size={26} />
          </div>
          <h1 style={{ fontSize: '22px', fontWeight: 700, color: 'var(--color-text-primary)', margin: '0 0 8px' }}>
            Administrator Registration Unavailable
          </h1>
          <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)', lineHeight: 1.5, margin: '0 0 24px' }}>
            Administrator accounts cannot be created through public registration. Please sign in with an administrator
            account or switch your user type.
          </p>

          <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <Link
              to="/login"
              className="btn-primary"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '10px 18px',
                borderRadius: 'var(--radius-md)',
                textDecoration: 'none',
                fontSize: '14px',
              }}
            >
              <span>Go to Administrator Sign In</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>

            <button
              type="button"
              onClick={openWelcomeModal}
              className="btn-secondary"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '10px 16px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border-default)',
                backgroundColor: 'var(--color-surface-canvas)',
                color: 'var(--color-text-primary)',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={14} aria-hidden="true" />
              <span>Switch User Type</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;

    setErrorMessage(null);
    const nextFieldErrors: Record<string, string> = {};

    if (!name.trim()) {
      nextFieldErrors.name = 'Full name is required.';
    } else if (name.trim().length < 2) {
      nextFieldErrors.name = 'Full name must be at least 2 characters.';
    }
    if (!email.trim()) {
      nextFieldErrors.email = 'Email address is required.';
    } else {
      const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
      if (!emailRegex.test(email.trim())) {
        nextFieldErrors.email = 'Please enter a valid email address.';
      }
    }
    if (phone.trim()) {
      const digitsOnly = phone.replace(/\D/g, '');
      if (digitsOnly.length < 10 || digitsOnly.length > 15) {
        nextFieldErrors.phone = 'Phone number should be 10 to 15 digits.';
      }
    }
    if (password.length < 6) {
      nextFieldErrors.password = 'Password must be at least 6 characters.';
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setErrorMessage(Object.values(nextFieldErrors)[0]);
      return;
    }

    setFieldErrors({});
    isSubmittingRef.current = true;
    setIsLoading(true);
    try {
      const createdUser = await register({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim() || undefined,
        password,
        role: effectiveRole,
      });

      if (safeReturnTo && isReturnPathAllowedForRole(safeReturnTo, createdUser.role)) {
        navigate(safeReturnTo, { replace: true });
      } else if (createdUser.role === 'PHARMACY') {
        navigate('/pharmacy/register');
      } else {
        navigate('/');
      }
    } catch (err: unknown) {
      if (err instanceof AuthServiceError && err.fields) {
        setFieldErrors(err.fields);
      }
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to create account. Please try again.'
      );
    } finally {
      isSubmittingRef.current = false;
      setIsLoading(false);
    }
  };

  return (
    <div style={{ maxWidth: '520px', margin: '48px auto', padding: '0 16px 64px' }}>
      <div className="card pharmacy-auth-card">
        <div style={{ textAlign: 'center', marginBottom: '24px' }}>
          <BrandLogo size={52} style={{ margin: '0 auto 14px' }} />
          <h1 style={{ fontSize: '24px', fontWeight: 700, color: 'var(--color-text-primary)', margin: '0 0 6px' }}>
            {effectiveRole === 'PHARMACY' ? 'Create Pharmacy Owner Account' : 'Create Customer Account'}
          </h1>
          <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)', margin: 0 }}>
            {effectiveRole === 'PHARMACY'
              ? 'Create your owner account to submit a pharmacy onboarding application'
              : 'Create a customer account to manage alerts and medicine holds'}
          </p>
        </div>

        {errorMessage && (
          <div
            role="alert"
            style={{
              padding: '12px 16px',
              backgroundColor: 'var(--color-status-problem-bg)',
              border: '1px solid rgba(180, 35, 47, 0.3)',
              borderRadius: 'var(--radius-md)',
              color: 'var(--color-status-problem)',
              fontSize: '13px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              marginBottom: '20px',
            }}
          >
            <AlertCircle size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Role Selection only if no user type was locked via Welcome modal */}
            {!fixedRole && (
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '13px',
                    fontWeight: 600,
                    color: 'var(--color-text-primary)',
                    marginBottom: '6px',
                  }}
                >
                  I am registering as:
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))', gap: '10px' }} role="group" aria-label="Account role">
                  <button
                    type="button"
                    aria-pressed={roleChoice === 'PHARMACY'}
                    onClick={() => setRoleChoice('PHARMACY')}
                    style={{
                      padding: '12px 14px',
                      minHeight: '44px',
                      borderRadius: 'var(--radius-md)',
                      border: roleChoice === 'PHARMACY' ? '2px solid var(--color-action-primary)' : '1px solid var(--color-border-default)',
                      backgroundColor: roleChoice === 'PHARMACY' ? 'var(--color-action-subtle)' : 'var(--color-surface-panel)',
                      color: roleChoice === 'PHARMACY' ? 'var(--color-action-primary)' : 'var(--color-text-primary)',
                      fontWeight: 600,
                      fontSize: '13px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                    }}
                  >
                    <Building2 size={16} aria-hidden="true" />
                    <span>Pharmacy Owner</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={roleChoice === 'CUSTOMER'}
                    onClick={() => setRoleChoice('CUSTOMER')}
                    style={{
                      padding: '12px 14px',
                      minHeight: '44px',
                      borderRadius: 'var(--radius-md)',
                      border: roleChoice === 'CUSTOMER' ? '2px solid var(--color-action-primary)' : '1px solid var(--color-border-default)',
                      backgroundColor: roleChoice === 'CUSTOMER' ? 'var(--color-action-subtle)' : 'var(--color-surface-panel)',
                      color: roleChoice === 'CUSTOMER' ? 'var(--color-action-primary)' : 'var(--color-text-primary)',
                      fontWeight: 600,
                      fontSize: '13px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                    }}
                  >
                    <User size={16} aria-hidden="true" />
                    <span>Customer / Patient</span>
                  </button>
                </div>
              </div>
            )}

            {/* Name Field */}
            <div>
              <label
                htmlFor="register-name"
                style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '6px' }}
              >
                Full Name
              </label>
              <div style={{ position: 'relative' }}>
                <User
                  size={16}
                  color="var(--color-text-secondary)"
                  style={{ position: 'absolute', left: '12px', top: '13px', pointerEvents: 'none' }}
                  aria-hidden="true"
                />
                <input
                  id="register-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (fieldErrors.name) setFieldErrors((prev) => ({ ...prev, name: '' }));
                  }}
                  placeholder="e.g. Dr. Kazi Nazrul"
                  disabled={isLoading}
                  aria-invalid={Boolean(fieldErrors.name)}
                  aria-describedby={fieldErrors.name ? 'register-name-error' : undefined}
                  className={`medifind-input${fieldErrors.name ? ' is-invalid' : ''}`}
                  style={{
                    padding: '10px 14px 10px 38px',
                  }}
                />
              </div>
              {fieldErrors.name && (
                <div id="register-name-error" role="alert" style={{ fontSize: '12px', color: 'var(--color-status-problem)', marginTop: '4px' }}>
                  {fieldErrors.name}
                </div>
              )}
            </div>

            {/* Email Field */}
            <div>
              <label
                htmlFor="register-email"
                style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '6px' }}
              >
                Email Address
              </label>
              <div style={{ position: 'relative' }}>
                <Mail
                  size={16}
                  color="var(--color-text-secondary)"
                  style={{ position: 'absolute', left: '12px', top: '13px', pointerEvents: 'none' }}
                  aria-hidden="true"
                />
                <input
                  id="register-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: '' }));
                  }}
                  placeholder="name@domain.com"
                  disabled={isLoading}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? 'register-email-error' : undefined}
                  className={`medifind-input${fieldErrors.email ? ' is-invalid' : ''}`}
                  style={{
                    padding: '10px 14px 10px 38px',
                  }}
                />
              </div>
              {fieldErrors.email && (
                <div id="register-email-error" role="alert" style={{ fontSize: '12px', color: 'var(--color-status-problem)', marginTop: '4px' }}>
                  {fieldErrors.email}
                </div>
              )}
            </div>

            {/* Phone Field */}
            <div>
              <label
                htmlFor="register-phone"
                style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '6px' }}
              >
                Mobile Phone Number
              </label>
              <div style={{ position: 'relative' }}>
                <Phone
                  size={16}
                  color="var(--color-text-secondary)"
                  style={{ position: 'absolute', left: '12px', top: '13px', pointerEvents: 'none' }}
                  aria-hidden="true"
                />
                <input
                  id="register-phone"
                  type="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    if (fieldErrors.phone) setFieldErrors((prev) => ({ ...prev, phone: '' }));
                  }}
                  placeholder="e.g. +8801712345678"
                  disabled={isLoading}
                  aria-invalid={Boolean(fieldErrors.phone)}
                  aria-describedby={fieldErrors.phone ? 'register-phone-error' : undefined}
                  className={`medifind-input${fieldErrors.phone ? ' is-invalid' : ''}`}
                  style={{
                    padding: '10px 14px 10px 38px',
                  }}
                />
              </div>
              {fieldErrors.phone && (
                <div id="register-phone-error" role="alert" style={{ fontSize: '12px', color: 'var(--color-status-problem)', marginTop: '4px' }}>
                  {fieldErrors.phone}
                </div>
              )}
            </div>

            {/* Password Field */}
            <div>
              <label
                htmlFor="register-password"
                style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '6px' }}
              >
                Create Password <span style={{ fontSize: '12px', fontWeight: 400, color: 'var(--color-text-secondary)' }}>(min 6 chars)</span>
              </label>
              <div style={{ position: 'relative' }}>
                <Lock
                  size={16}
                  color="var(--color-text-secondary)"
                  style={{ position: 'absolute', left: '12px', top: '13px', pointerEvents: 'none' }}
                  aria-hidden="true"
                />
                <input
                  id="register-password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: '' }));
                  }}
                  placeholder="••••••••"
                  disabled={isLoading}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={fieldErrors.password ? 'register-password-error' : undefined}
                  className={`medifind-input${fieldErrors.password ? ' is-invalid' : ''}`}
                  style={{
                    padding: '10px 14px 10px 38px',
                  }}
                />
              </div>
              {fieldErrors.password && (
                <div id="register-password-error" role="alert" style={{ fontSize: '12px', color: 'var(--color-status-problem)', marginTop: '4px' }}>
                  {fieldErrors.password}
                </div>
              )}
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isLoading}
              className="btn-primary"
              style={{
                width: '100%',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                padding: '12px 20px',
                borderRadius: 'var(--radius-md)',
                fontSize: '15px',
                fontWeight: 600,
                cursor: isLoading ? 'not-allowed' : 'pointer',
                marginTop: '6px',
              }}
            >
              {isLoading ? (
                <>
                  <span className="spinner-small" aria-hidden="true" />
                  <span>Creating Account...</span>
                </>
              ) : (
                <>
                  <span>Create Account & Continue</span>
                  <ArrowRight size={16} aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </form>

        <div style={{ marginTop: '20px', textAlign: 'center', fontSize: '13px', color: 'var(--color-text-secondary)' }}>
          Already have an account?{' '}
          <Link to={loginPath} style={{ color: 'var(--color-action-primary)', fontWeight: 600, textDecoration: 'none' }}>
            Sign In
          </Link>
        </div>

        <div style={{ marginTop: '14px', textAlign: 'center' }}>
          <button
            type="button"
            onClick={openWelcomeModal}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--color-text-secondary)',
              fontSize: '12px',
              fontWeight: 500,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
            }}
          >
            <RefreshCw size={12} aria-hidden="true" />
            <span>Switch User Type</span>
          </button>
        </div>

        {(selectedUserType === 'CUSTOMER' || !selectedUserType) && (
          <div style={{ marginTop: '12px', textAlign: 'center', fontSize: '13px' }}>
            <Link to="/" style={{ color: 'var(--color-text-secondary)', textDecoration: 'none' }}>
              Browse medicines without signing in
            </Link>
          </div>
        )}
      </div>
    </div>
  );
};
