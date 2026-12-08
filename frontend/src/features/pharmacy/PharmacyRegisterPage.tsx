// src/features/pharmacy/PharmacyRegisterPage.tsx
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../app/useAuth';
import type {
  PharmacyApplicationPayload,
  PharmacyApplicationResponse,
  WeeklyHours,
  LocationGeoJSON,
} from '../../types/pharmacy';
import {
  submitPharmacyApplication,
  updatePharmacyApplication,
  getPharmacyApplication,
  deletePharmacyApplication,
  createDefaultWeeklyHours,
  formatWeeklyHours,
  validateWeeklyHours,
  isMockApiEnabled,
  setMockApiEnabled,
  PharmacyServiceError,
} from '../../services/pharmacyService';
import { LocationPicker } from '../../components/LocationPicker';
import { OpeningHoursBuilder } from '../../components/OpeningHoursBuilder';
import { DeleteApplicationModal } from '../../components/DeleteApplicationModal';
import { DEFAULT_LATITUDE, DEFAULT_LONGITUDE } from '../../config/constants';
import { useRealtime } from '../../app/useRealtime';
import {
  Building2,
  MapPin,
  FileCheck2,
  Clock,
  CheckCircle2,
  AlertCircle,
  Clock3,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  Send,
  Printer,
  ChevronRight,
  Info,
  Trash2,
  ShieldAlert,
} from 'lucide-react';

interface FormErrors {
  [key: string]: string;
}

type FormStep = 'business' | 'address' | 'license' | 'hours' | 'review';

interface FormDraft {
  currentStep?: FormStep;
  maxStepReached?: number;
  name?: string;
  ownerName?: string;
  phone?: string;
  email?: string;
  streetAddress?: string;
  city?: string;
  area?: string;
  postalCode?: string;
  latitude?: number;
  longitude?: number;
  licenseNo?: string;
  issuingAuthority?: string;
  licenseExpiryDate?: string;
  licenseType?: string;
  weeklyHours?: WeeklyHours;
  additionalNotes?: string;
}

const DRAFT_STORAGE_KEY = 'medifind_pharmacy_form_draft';

function getSavedDraft(): FormDraft | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
    if (raw) return JSON.parse(raw) as FormDraft;
  } catch {
    // fallback
  }
  return null;
}

export const PharmacyRegisterPage: React.FC = () => {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const initialDraft = useMemo(() => getSavedDraft(), []);

  // Active step & highest step reached for flexible navigation
  const [currentStep, setCurrentStep] = useState<FormStep>(() => {
    if (initialDraft?.currentStep && ['business', 'address', 'license', 'hours', 'review'].includes(initialDraft.currentStep)) {
      return initialDraft.currentStep as FormStep;
    }
    return 'business';
  });
  const [maxStepReached, setMaxStepReached] = useState<number>(() => {
    return typeof initialDraft?.maxStepReached === 'number' ? initialDraft.maxStepReached : 0;
  });

  // Form Field State
  const [name, setName] = useState<string>(() => initialDraft?.name || '');
  const [ownerName, setOwnerName] = useState<string>(() => initialDraft?.ownerName || '');
  const [phone, setPhone] = useState<string>(() => initialDraft?.phone || '');
  const [email, setEmail] = useState<string>(() => initialDraft?.email || '');

  const [streetAddress, setStreetAddress] = useState<string>(() => initialDraft?.streetAddress || '');
  const [city, setCity] = useState<string>(() => initialDraft?.city || '');
  const [area, setArea] = useState<string>(() => initialDraft?.area || '');
  const [postalCode, setPostalCode] = useState<string>(() => initialDraft?.postalCode || '');

  const [latitude, setLatitude] = useState<number>(() => initialDraft?.latitude ?? DEFAULT_LATITUDE);
  const [longitude, setLongitude] = useState<number>(() => initialDraft?.longitude ?? DEFAULT_LONGITUDE);

  const [licenseNo, setLicenseNo] = useState<string>(() => initialDraft?.licenseNo || '');
  const [issuingAuthority, setIssuingAuthority] = useState<string>(
    () => initialDraft?.issuingAuthority || ''
  );
  const [licenseExpiryDate, setLicenseExpiryDate] = useState<string>(() => initialDraft?.licenseExpiryDate || '');
  const [licenseType, setLicenseType] = useState<string>(() => initialDraft?.licenseType || 'Retail Pharmacy');

  const [weeklyHours, setWeeklyHours] = useState<WeeklyHours>(() => initialDraft?.weeklyHours || createDefaultWeeklyHours());
  const [declarationConfirmed, setDeclarationConfirmed] = useState(false);
  const [additionalNotes, setAdditionalNotes] = useState<string>(() => initialDraft?.additionalNotes || '');

  // UI feedback state
  const [errors, setErrors] = useState<FormErrors>({});
  const [touched, setTouched] = useState<{ [key: string]: boolean }>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [serverErrorDetails, setServerErrorDetails] = useState<{ code?: string; fields?: Record<string, string> } | null>(null);
  const [useDevAdapter, setUseDevAdapter] = useState(isMockApiEnabled());

  // Successful submission result from server
  const [submittedApplication, setSubmittedApplication] = useState<PharmacyApplicationResponse | null>(null);
  const [isLoadingExisting, setIsLoadingExisting] = useState<boolean>(
    () => isMockApiEnabled() || isAuthenticated
  );
  const [existingLoadError, setExistingLoadError] = useState<string | null>(null);
  const [isResubmittingExisting, setIsResubmittingExisting] = useState<boolean>(false);
  const [showDeleteModal, setShowDeleteModal] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteSuccessMessage, setDeleteSuccessMessage] = useState<string | null>(null);

  const isSubmittingRef = useRef<boolean>(false);
  const isDeletingRef = useRef<boolean>(false);
  const { subscribe, subscribeReconnect, isFallbackActive } = useRealtime();

  const hydrateFromExisting = useCallback((existing: PharmacyApplicationResponse) => {
    setSubmittedApplication(existing);
    const d = existing.data;
    setName(d.name || '');
    setOwnerName(d.ownerName || '');
    setPhone(d.phone || '');
    setEmail(d.email || '');
    setStreetAddress(d.streetAddress || '');
    setCity(d.city || '');
    setArea(d.area || '');
    setPostalCode(d.postalCode || '');
    if (d.latitude) setLatitude(d.latitude);
    if (d.longitude) setLongitude(d.longitude);
    setLicenseNo(d.licenseNo || '');
    setIssuingAuthority(d.issuingAuthority || '');
    setLicenseExpiryDate(d.licenseExpiryDate || '');
    setLicenseType(d.licenseType || 'Retail Pharmacy');
    if (d.structuredHours) setWeeklyHours(d.structuredHours);
    if (d.notes) setAdditionalNotes(d.notes);
    setMaxStepReached(4);
  }, []);

  const loadExistingApplication = useCallback(async () => {
    if (!isMockApiEnabled() && !isAuthenticated) {
      setIsLoadingExisting(false);
      setExistingLoadError(null);
      return;
    }
    setIsLoadingExisting(true);
    setExistingLoadError(null);
    try {
      const existing = await getPharmacyApplication();
      if (existing && existing.data) {
        hydrateFromExisting(existing);
      }
    } catch (err: unknown) {
      setExistingLoadError(
        err instanceof Error
          ? err.message
          : 'Could not check your existing pharmacy application status.'
      );
    } finally {
      setIsLoadingExisting(false);
    }
  }, [hydrateFromExisting, isAuthenticated]);

  // Check for existing pending application on initial mount
  useEffect(() => {
    let isMounted = true;

    if (!isMockApiEnabled() && !isAuthenticated) {
      return;
    }

    getPharmacyApplication()
      .then((existing) => {
        if (!isMounted) return;
        if (existing && existing.data) {
          hydrateFromExisting(existing);
        }
        setExistingLoadError(null);
        setIsLoadingExisting(false);
      })
      .catch((err: unknown) => {
        if (!isMounted) return;
        setExistingLoadError(
          err instanceof Error
            ? err.message
            : 'Could not check your existing pharmacy application status.'
        );
        setIsLoadingExisting(false);
      });

    return () => {
      isMounted = false;
    };
  }, [hydrateFromExisting, isAuthenticated]);

  useEffect(() => {
    if (!submittedApplication || isResubmittingExisting) return;

    const refreshSubmittedStatus = () => {
      getPharmacyApplication()
        .then((latest) => {
          if (latest && latest.data) {
            hydrateFromExisting(latest);
          }
        })
        .catch(() => undefined);
    };

    const unsub = subscribe(
      ['pharmacy_application.status_changed', 'pharmacy.status_changed'],
      refreshSubmittedStatus
    );
    const unsubReconnect = subscribeReconnect(refreshSubmittedStatus);
    return () => {
      unsub();
      unsubReconnect();
    };
  }, [submittedApplication, isResubmittingExisting, subscribe, subscribeReconnect, hydrateFromExisting]);

  useEffect(() => {
    if (!isFallbackActive || !submittedApplication || isResubmittingExisting) return;
    if (submittedApplication.status !== 'pending') return;
    const pollId = window.setInterval(() => {
      getPharmacyApplication()
        .then((latest) => {
          if (latest && latest.data && latest.status !== submittedApplication.status) {
            hydrateFromExisting(latest);
          }
        })
        .catch(() => undefined);
    }, 15000);
    return () => window.clearInterval(pollId);
  }, [isFallbackActive, submittedApplication, isResubmittingExisting, hydrateFromExisting]);

  // Auto-save form draft to sessionStorage on changes
  useEffect(() => {
    if (!submittedApplication) {
      try {
        const draft = {
          currentStep,
          maxStepReached,
          name,
          ownerName,
          phone,
          email,
          streetAddress,
          city,
          area,
          postalCode,
          latitude,
          longitude,
          licenseNo,
          issuingAuthority,
          licenseExpiryDate,
          licenseType,
          weeklyHours,
          additionalNotes,
        };
        sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
      } catch {
        // storage quota exceeded or disabled
      }
    }
  }, [
    currentStep,
    maxStepReached,
    name,
    ownerName,
    phone,
    email,
    streetAddress,
    city,
    area,
    postalCode,
    latitude,
    longitude,
    licenseNo,
    issuingAuthority,
    licenseExpiryDate,
    licenseType,
    weeklyHours,
    additionalNotes,
    submittedApplication,
  ]);

  const handleDevAdapterToggle = (enabled: boolean) => {
    setUseDevAdapter(enabled);
    setMockApiEnabled(enabled);
  };

  // Validation rules
  const validateField = (field: string, value: string | number): string => {
    const stringVal = String(value);
    switch (field) {
      case 'name':
        if (!stringVal || !stringVal.trim()) return 'Pharmacy trade name is required.';
        if (stringVal.trim().length < 3) return 'Pharmacy name must be at least 3 characters.';
        return '';
      case 'ownerName':
        if (!stringVal || !stringVal.trim()) return 'Owner / authorized applicant name is required.';
        return '';
      case 'phone': {
        if (!stringVal || !stringVal.trim()) return 'Contact phone number is required.';
        const digitsOnly = stringVal.replace(/\D/g, '');
        if (digitsOnly.length < 10 || digitsOnly.length > 15) {
          return 'Enter a valid phone number (at least 10 digits).';
        }
        return '';
      }
      case 'email': {
        if (!stringVal || !stringVal.trim()) return 'Official business email is required.';
        const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
        if (!emailRegex.test(stringVal.trim())) {
          return 'Enter a valid email address (e.g. name@pharmacy.com).';
        }
        return '';
      }
      case 'streetAddress':
        if (!stringVal || !stringVal.trim()) return 'Street address and building details are required.';
        return '';
      case 'city':
        if (!stringVal || !stringVal.trim()) return 'City or district is required.';
        return '';
      case 'area':
        if (!stringVal || !stringVal.trim()) return 'Area / locality name is required.';
        return '';
      case 'postalCode':
        if (!stringVal || !stringVal.trim()) return '';
        if (!/^\d{4,6}$/.test(stringVal.trim())) {
          return 'Postal code should be a 4-6 digit number.';
        }
        return '';
      case 'latitude': {
        const num = Number(value);
        if (isNaN(num) || num < -90 || num > 90) return 'Latitude must be between -90 and 90.';
        return '';
      }
      case 'longitude': {
        const num = Number(value);
        if (isNaN(num) || num < -180 || num > 180) return 'Longitude must be between -180 and 180.';
        return '';
      }
      case 'licenseNo':
        if (!stringVal || !stringVal.trim()) return 'Pharmacy Drug / Trade License number is required.';
        if (stringVal.trim().length < 4) return 'License number must be at least 4 characters.';
        return '';
      case 'issuingAuthority':
        if (!stringVal || !stringVal.trim()) return 'Issuing regulatory authority is required.';
        return '';
      case 'licenseExpiryDate': {
        if (!stringVal) return '';
        const expiry = new Date(stringVal);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        if (expiry < today) {
          return 'License expiry date cannot be in the past for an active pharmacy application.';
        }
        return '';
      }
      default:
        return '';
    }
  };

  const handleBlur = (field: string, value: string | number) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    const errorMsg = validateField(field, value);
    setErrors((prev) => ({ ...prev, [field]: errorMsg }));
  };

  // Step-level validation
  const validateStep = (step: FormStep): boolean => {
    const stepErrors: FormErrors = {};

    if (step === 'business') {
      const nameErr = validateField('name', name);
      const ownerErr = validateField('ownerName', ownerName);
      const phoneErr = validateField('phone', phone);
      const emailErr = validateField('email', email);
      if (nameErr) stepErrors.name = nameErr;
      if (ownerErr) stepErrors.ownerName = ownerErr;
      if (phoneErr) stepErrors.phone = phoneErr;
      if (emailErr) stepErrors.email = emailErr;
    } else if (step === 'address') {
      const streetErr = validateField('streetAddress', streetAddress);
      const cityErr = validateField('city', city);
      const areaErr = validateField('area', area);
      const postalErr = validateField('postalCode', postalCode);
      const latErr = validateField('latitude', latitude);
      const lngErr = validateField('longitude', longitude);
      if (streetErr) stepErrors.streetAddress = streetErr;
      if (cityErr) stepErrors.city = cityErr;
      if (areaErr) stepErrors.area = areaErr;
      if (postalErr) stepErrors.postalCode = postalErr;
      if (latErr) stepErrors.latitude = latErr;
      if (lngErr) stepErrors.longitude = lngErr;
    } else if (step === 'license') {
      const licenseErr = validateField('licenseNo', licenseNo);
      const authErr = validateField('issuingAuthority', issuingAuthority);
      const expiryErr = validateField('licenseExpiryDate', licenseExpiryDate);
      if (licenseErr) stepErrors.licenseNo = licenseErr;
      if (authErr) stepErrors.issuingAuthority = authErr;
      if (expiryErr) stepErrors.licenseExpiryDate = expiryErr;
    } else if (step === 'hours') {
      const hoursErr = validateWeeklyHours(weeklyHours);
      if (hoursErr) stepErrors.hours = hoursErr;
    }

    setErrors(stepErrors);
    if (Object.keys(stepErrors).length > 0) {
      setTouched((prev) => {
        const next = { ...prev };
        Object.keys(stepErrors).forEach((key) => {
          next[key] = true;
        });
        return next;
      });
    }
    return Object.keys(stepErrors).length === 0;
  };

  const advanceToStep = (nextStep: FormStep, nextIdx: number) => {
    setCurrentStep(nextStep);
    setMaxStepReached((prev) => Math.max(prev, nextIdx));
    window.scrollTo({ top: 120, behavior: 'smooth' });
  };

  const handleNextStep = () => {
    if (currentStep === 'business') {
      if (validateStep('business')) advanceToStep('address', 1);
    } else if (currentStep === 'address') {
      if (validateStep('address')) advanceToStep('license', 2);
    } else if (currentStep === 'license') {
      if (validateStep('license')) advanceToStep('hours', 3);
    } else if (currentStep === 'hours') {
      if (validateStep('hours')) advanceToStep('review', 4);
    }
  };

  const handlePrevStep = () => {
    if (currentStep === 'address') setCurrentStep('business');
    else if (currentStep === 'license') setCurrentStep('address');
    else if (currentStep === 'hours') setCurrentStep('license');
    else if (currentStep === 'review') setCurrentStep('hours');
    window.scrollTo({ top: 120, behavior: 'smooth' });
  };

  // Submit Handler
  const handleSubmitApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;

    setSubmitError(null);
    setServerErrorDetails(null);

    if (!isMockApiEnabled() && !isAuthenticated) {
      setSubmitError(
        'Please sign in to your Pharmacy Owner account before submitting your application. Your draft has been saved in this browser session.'
      );
      return;
    }

    // Validate all steps sequentially so errors for the first failing step are preserved
    if (!validateStep('business')) {
      setCurrentStep('business');
      return;
    }
    if (!validateStep('address')) {
      setCurrentStep('address');
      return;
    }
    if (!validateStep('license')) {
      setCurrentStep('license');
      return;
    }
    if (!validateStep('hours')) {
      setCurrentStep('hours');
      return;
    }

    if (!declarationConfirmed) {
      setSubmitError('Please review and check the legal accuracy declaration before submitting.');
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);

    const formattedAddress = `${streetAddress.trim()}, ${area.trim()}, ${city.trim()}${
      postalCode.trim() ? ' - ' + postalCode.trim() : ''
    }`;

    const locationGeoJSON: LocationGeoJSON = {
      type: 'Point',
      coordinates: [longitude, latitude],
    };

    const payload: PharmacyApplicationPayload = {
      name: name.trim(),
      ownerName: ownerName.trim(),
      phone: phone.trim(),
      email: email.trim().toLowerCase(),
      streetAddress: streetAddress.trim(),
      city: city.trim(),
      area: area.trim(),
      postalCode: postalCode.trim() || undefined,
      formattedAddress,
      licenseNo: licenseNo.trim(),
      issuingAuthority: issuingAuthority.trim(),
      licenseExpiryDate: licenseExpiryDate || undefined,
      licenseType,
      latitude,
      longitude,
      location: locationGeoJSON,
      openingHours: formatWeeklyHours(weeklyHours),
      structuredHours: weeklyHours,
      notes: additionalNotes.trim() || undefined,
    };

    try {
      const response = isResubmittingExisting
        ? await updatePharmacyApplication(payload)
        : await submitPharmacyApplication(payload);
      // Server returned confirmation with authoritative status
      setDeleteSuccessMessage(null);
      setIsResubmittingExisting(false);
      setSubmittedApplication(response);
      sessionStorage.removeItem(DRAFT_STORAGE_KEY);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: unknown) {
      let msg = 'Failed to submit pharmacy application. ';
      let errCode: string | undefined;
      let errFields: Record<string, string> | undefined;

      if (err instanceof PharmacyServiceError) {
        errCode = err.code;
        errFields = err.fields;
        if (err.code === 'DUPLICATE_LICENSE' || err.status === 409) {
          msg = err.message || 'This Drug License Number is already registered or currently under review.';
        } else if (err.code === 'VALIDATION_ERROR' || err.status === 422 || err.status === 400) {
          msg = err.message || 'Please review highlighted fields according to validation requirements.';
        } else if (err.status === 404) {
          msg =
            'Backend endpoint POST /owner/pharmacy-applications not found on server (404). Please confirm endpoint routing with the API owner.';
        } else {
          msg = err.message || msg;
        }
      } else if (err instanceof Error) {
        if (err.message.includes('Network Error')) {
          msg =
            'Network error: Backend server is offline or unreachable at the configured API base URL. Please ensure your backend service is running or enable the local development adapter.';
        } else {
          msg += err.message;
        }
      } else {
        msg += 'An unexpected error occurred. Your entered data has been preserved.';
      }

      setSubmitError(msg);
      if (errFields) {
        setServerErrorDetails({ code: errCode, fields: errFields });
        setErrors((prev) => ({ ...prev, ...errFields }));
      }
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const resetFormToInitial = () => {
    setName('');
    setOwnerName('');
    setPhone('');
    setEmail('');
    setStreetAddress('');
    setCity('');
    setArea('');
    setPostalCode('');
    setLatitude(DEFAULT_LATITUDE);
    setLongitude(DEFAULT_LONGITUDE);
    setLicenseNo('');
    setIssuingAuthority('');
    setLicenseExpiryDate('');
    setLicenseType('Retail Pharmacy');
    setWeeklyHours(createDefaultWeeklyHours());
    setDeclarationConfirmed(false);
    setAdditionalNotes('');
    setErrors({});
    setTouched({});
    setCurrentStep('business');
    setMaxStepReached(0);
    sessionStorage.removeItem(DRAFT_STORAGE_KEY);
  };

  const handleDeleteApplication = async () => {
    if (!submittedApplication || isDeletingRef.current) return;
    isDeletingRef.current = true;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await deletePharmacyApplication(submittedApplication.applicationId);
      setSubmittedApplication(null);
      setIsResubmittingExisting(false);
      setShowDeleteModal(false);
      resetFormToInitial();
      setDeleteSuccessMessage('Your submitted pharmacy application has been deleted.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: unknown) {
      setDeleteError(
        err instanceof Error ? err.message : 'Failed to delete pharmacy application.'
      );
    } finally {
      isDeletingRef.current = false;
      setIsDeleting(false);
    }
  };

  if (isLoadingExisting) {
    return (
      <div
        role="status"
        aria-live="polite"
        style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          minHeight: '50vh',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div className="spinner" aria-hidden="true" />
        <span style={{ color: 'var(--color-text-secondary)', fontSize: '15px' }}>
          Checking existing pharmacy application status...
        </span>
      </div>
    );
  }

  // -------------------------------------------------------------
  // RENDER: SUBMITTED APPLICATION STATUS & SUMMARY
  // -------------------------------------------------------------
  if (submittedApplication && submittedApplication.data) {
    const appData = submittedApplication.data;
    const appStatus = submittedApplication.status;
    const canDeleteApplication = appStatus === 'pending' || appStatus === 'rejected';
    const isApproved = appStatus === 'verified';

    return (
      <div className="onboarding-confirmation-page pharmacy-page-shell pharmacy-page-shell--narrow">
        {/* Authoritative Application Status Header Card */}
        <div
          className={`card pharmacy-status-banner ${
            isApproved
              ? 'pharmacy-status-banner--verified'
              : appStatus === 'pending'
              ? 'pharmacy-status-banner--pending'
              : 'pharmacy-status-banner--problem'
          }`}
          style={{
            padding: '32px 26px',
            textAlign: 'center',
          }}
        >
          {/* Status Icon Badge */}
          <div
            className="pharmacy-status-medallion"
            style={{
              width: '64px',
              height: '64px',
              borderRadius: '20px',
              backgroundColor: isApproved
                ? 'var(--color-status-available-bg)'
                : appStatus === 'pending'
                ? 'var(--color-status-caution-bg)'
                : 'var(--color-status-problem-bg)',
              color: isApproved
                ? 'var(--color-status-available)'
                : appStatus === 'pending'
                ? 'var(--color-status-caution)'
                : 'var(--color-status-problem)',
              border: isApproved
                ? '1px solid var(--color-status-available-border)'
                : appStatus === 'pending'
                ? '1px solid var(--color-status-caution-border)'
                : '1px solid var(--color-status-problem-border)',
              margin: '0 auto 16px',
            }}
            aria-hidden="true"
          >
            {isApproved ? (
              <CheckCircle2 size={32} />
            ) : appStatus === 'pending' ? (
              <Clock3 size={32} />
            ) : (
              <ShieldAlert size={32} />
            )}
          </div>

          <div
            className={`pharmacy-status-pill ${
              isApproved
                ? 'pharmacy-status-pill--verified'
                : appStatus === 'pending'
                ? 'pharmacy-status-pill--pending'
                : 'pharmacy-status-pill--problem'
            }`}
            style={{ marginBottom: '12px' }}
          >
            {isApproved ? (
              <CheckCircle2 size={14} aria-hidden="true" />
            ) : appStatus === 'pending' ? (
              <Clock size={14} aria-hidden="true" />
            ) : (
              <AlertCircle size={14} aria-hidden="true" />
            )}
            <span>
              APPLICATION STATUS:{' '}
              {isApproved
                ? 'APPROVED & VERIFIED'
                : appStatus === 'rejected'
                ? 'NOT APPROVED (REJECTED)'
                : appStatus === 'suspended'
                ? 'SUSPENDED'
                : 'PENDING REVIEW'}
            </span>
          </div>

          <h1
            style={{
              fontSize: '28px',
              fontWeight: 700,
              color: 'var(--color-text-primary)',
              lineHeight: 1.25,
              marginBottom: '12px',
            }}
          >
            {isApproved
              ? 'Pharmacy Application Approved'
              : appStatus === 'rejected'
              ? 'Pharmacy Application Not Approved'
              : appStatus === 'suspended'
              ? 'Pharmacy Application Suspended'
              : 'Pharmacy Application Submitted'}
          </h1>

          <p
            style={{
              fontSize: '16px',
              color: 'var(--color-text-secondary)',
              maxWidth: '600px',
              margin: '0 auto 20px',
              lineHeight: 1.5,
            }}
          >
            {isApproved ? (
              <>
                Your application for <strong>{appData.name}</strong> has been approved and verified by an administrator.
              </>
            ) : appStatus === 'rejected' ? (
              <>
                Your application for <strong>{appData.name}</strong> was not approved. You can delete this submission and
                reapply or correct it.
              </>
            ) : appStatus === 'suspended' ? (
              <>
                Your listing for <strong>{appData.name}</strong> is currently suspended pending compliance review.
              </>
            ) : (
              <>
                Your application for <strong>{appData.name}</strong> has been received by MediFind and is currently
                queued for administrator regulatory verification.
              </>
            )}
          </p>

          {/* Trust and Non-Publication Guarantee Notice */}
          <div
            style={{
              padding: '16px 20px',
              backgroundColor: 'var(--color-surface-canvas)',
              border: '1px solid var(--color-border-default)',
              borderRadius: 'var(--radius-lg)',
              textAlign: 'left',
              fontSize: '14px',
              color: 'var(--color-text-secondary)',
              lineHeight: 1.5,
              display: 'flex',
              alignItems: 'flex-start',
              gap: '12px',
              marginBottom: '24px',
            }}
          >
            <Info size={20} color="var(--color-action-primary)" style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
            <div>
              <strong style={{ color: 'var(--color-text-primary)', display: 'block', marginBottom: '2px' }}>
                {isApproved ? 'Approved Record Policy' : 'Important Listing Notice'}
              </strong>
              {isApproved ? (
                <>
                  Approved pharmacy listings cannot be deleted from onboarding. Manage your pharmacy profile and
                  medicine stock from your Owner Workspace.
                </>
              ) : (
                <>
                  In accordance with MediFind safety standards and healthcare integrity rules, your pharmacy is{' '}
                  <strong>not publicly listed or verified</strong> yet. Medicine stock reporting and reservations remain
                  locked until an administrator verifies your drug trade licence with official registries. You may delete
                  this application at any time before it is approved.
                </>
              )}
            </div>
          </div>

          {/* Reference Meta */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'center',
              gap: '24px',
              padding: '14px',
              backgroundColor: 'var(--color-surface-canvas)',
              borderRadius: 'var(--radius-md)',
              fontSize: '13px',
              color: 'var(--color-text-secondary)',
            }}
          >
            <div>
              <span style={{ fontWeight: 500 }}>Application Reference: </span>
              <code style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>
                {submittedApplication.applicationId}
              </code>
            </div>
            <div>
              <span style={{ fontWeight: 500 }}>Submitted: </span>
              <span style={{ color: 'var(--color-text-primary)' }}>
                {new Date(submittedApplication.submittedAt).toLocaleString()}
              </span>
            </div>
          </div>
        </div>

        {/* Verification Next Steps Card (only while pending) */}
        {appStatus === 'pending' && (
          <div
            className="card"
            style={{
              backgroundColor: 'var(--color-surface-panel)',
              border: '1px solid var(--color-border-default)',
              borderRadius: 'var(--radius-xl)',
              padding: '24px 28px',
              boxShadow: 'var(--shadow-sm)',
              marginBottom: '28px',
            }}
          >
            <h2
              style={{
                fontSize: '18px',
                fontWeight: 600,
                color: 'var(--color-text-primary)',
                marginBottom: '16px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <ShieldCheck size={20} color="var(--color-action-primary)" aria-hidden="true" />
              <span>Verification Process &amp; Timeline</span>
            </h2>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', gap: '14px', alignItems: 'flex-start' }}>
                <div
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '50%',
                    backgroundColor: 'var(--color-action-subtle)',
                    color: 'var(--color-action-primary)',
                    fontWeight: 600,
                    fontSize: '13px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  1
                </div>
                <div>
                  <strong style={{ fontSize: '14px', color: 'var(--color-text-primary)', display: 'block' }}>
                    Document &amp; Licence Validation
                  </strong>
                  <span style={{ fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                    Our compliance team cross-checks your Drug License ({appData.licenseNo}) with the{' '}
                    {appData.issuingAuthority} regulatory registry.
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '14px', alignItems: 'flex-start' }}>
                <div
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '50%',
                    backgroundColor: 'var(--color-action-subtle)',
                    color: 'var(--color-action-primary)',
                    fontWeight: 600,
                    fontSize: '13px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  2
                </div>
                <div>
                  <strong style={{ fontSize: '14px', color: 'var(--color-text-primary)', display: 'block' }}>
                    Physical &amp; Geolocation Verification
                  </strong>
                  <span style={{ fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                    We verify your pharmacy address and entrance coordinates so nearby patients receive reliable routing.
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '14px', alignItems: 'flex-start' }}>
                <div
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '50%',
                    backgroundColor: 'var(--color-action-subtle)',
                    color: 'var(--color-action-primary)',
                    fontWeight: 600,
                    fontSize: '13px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  3
                </div>
                <div>
                  <strong style={{ fontSize: '14px', color: 'var(--color-text-primary)', display: 'block' }}>
                    Activation &amp; Public Listing
                  </strong>
                  <span style={{ fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                    Average review time is <strong>1 to 2 business days</strong>. You will be notified when your status transitions
                    to Verified.
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Application Summary Record Card */}
        <div className="card pharmacy-section-card">
          <div className="pharmacy-section-header">
            <div className="pharmacy-section-title-group">
              <div className="pharmacy-section-icon" aria-hidden="true">
                <FileCheck2 size={19} />
              </div>
              <div>
                <h2 className="pharmacy-section-title">Submitted Application Record</h2>
                <p className="pharmacy-section-subtitle">
                  Official details queued for regulatory verification.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="btn-secondary btn-action btn-action--secondary"
              style={{
                fontSize: '13px',
                padding: '8px 14px',
                color: 'var(--color-text-secondary)',
              }}
            >
              <Printer size={14} aria-hidden="true" />
              <span>Print Summary</span>
            </button>
          </div>

          <div className="pharmacy-grid-2">
            <div className="pharmacy-info-tile">
              <div style={{ minWidth: 0 }}>
                <span className="pharmacy-info-tile-label">Pharmacy Name</span>
                <strong className="pharmacy-info-tile-value">{appData.name}</strong>
              </div>
            </div>

            <div className="pharmacy-info-tile">
              <div style={{ minWidth: 0 }}>
                <span className="pharmacy-info-tile-label">Applicant / Owner Name</span>
                <strong className="pharmacy-info-tile-value">{appData.ownerName}</strong>
              </div>
            </div>

            <div className="pharmacy-info-tile">
              <div style={{ minWidth: 0 }}>
                <span className="pharmacy-info-tile-label">Contact Phone &amp; Email</span>
                <span className="pharmacy-info-tile-value" style={{ fontWeight: 500 }}>
                  {appData.phone} • {appData.email}
                </span>
              </div>
            </div>

            <div className="pharmacy-info-tile">
              <div style={{ minWidth: 0 }}>
                <span className="pharmacy-info-tile-label">Drug License Number</span>
                <code className="pharmacy-info-tile-value" style={{ fontFamily: 'var(--font-mono)' }}>
                  {appData.licenseNo}
                </code>
              </div>
            </div>

            <div className="pharmacy-info-tile">
              <div style={{ minWidth: 0 }}>
                <span className="pharmacy-info-tile-label">Regulatory Authority</span>
                <span className="pharmacy-info-tile-value" style={{ fontWeight: 500 }}>
                  {appData.issuingAuthority}
                </span>
              </div>
            </div>

            <div className="pharmacy-info-tile">
              <div style={{ minWidth: 0 }}>
                <span className="pharmacy-info-tile-label">Pharmacy Category</span>
                <span className="pharmacy-info-tile-value" style={{ fontWeight: 500 }}>
                  {appData.licenseType || 'Retail Pharmacy'}
                </span>
              </div>
            </div>

            <div className="pharmacy-info-tile" style={{ gridColumn: '1 / -1' }}>
              <div style={{ minWidth: 0 }}>
                <span className="pharmacy-info-tile-label">Physical Address</span>
                <span className="pharmacy-info-tile-value" style={{ fontWeight: 500 }}>
                  {appData.formattedAddress}
                </span>
              </div>
            </div>

            <div className="pharmacy-info-tile">
              <div style={{ minWidth: 0 }}>
                <span className="pharmacy-info-tile-label">Coordinates (Lat, Lng)</span>
                <code className="pharmacy-info-tile-value" style={{ fontFamily: 'var(--font-mono)', fontSize: '13px' }}>
                  {appData.latitude.toFixed(6)}, {appData.longitude.toFixed(6)}
                </code>
              </div>
            </div>

            <div className="pharmacy-info-tile" style={{ gridColumn: '1 / -1' }}>
              <div style={{ minWidth: 0 }}>
                <span className="pharmacy-info-tile-label">Weekly Operating Hours</span>
                <span className="pharmacy-info-tile-value" style={{ fontWeight: 500, fontSize: '13px' }}>
                  {appData.openingHours}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '12px',
            justifyContent: 'center',
          }}
        >
          <button
            type="button"
            onClick={() => navigate('/pharmacy/dashboard')}
            className="btn-primary btn-action"
            style={{
              padding: '12px 28px',
              fontSize: '15px',
              minHeight: '48px',
            }}
          >
            <span>Go to Pharmacy Workspace</span>
            <ChevronRight size={18} aria-hidden="true" />
          </button>

          {canDeleteApplication && (
            <button
              type="button"
              onClick={() => {
                setDeleteError(null);
                setShowDeleteModal(true);
              }}
              className="btn-secondary btn-action btn-action--danger"
              style={{
                padding: '12px 22px',
                fontSize: '14px',
                minHeight: '48px',
              }}
            >
              <Trash2 size={16} aria-hidden="true" />
              <span>Delete Application</span>
            </button>
          )}

          {!isApproved && (
            <button
              type="button"
              onClick={() => {
                setIsResubmittingExisting(true);
                setSubmittedApplication(null);
                setCurrentStep('business');
              }}
              className="btn-secondary btn-action btn-action--secondary"
              style={{
                padding: '12px 24px',
                fontSize: '14px',
                minHeight: '48px',
                color: 'var(--color-text-secondary)',
              }}
            >
              Edit &amp; Resubmit
            </button>
          )}
        </div>

        <DeleteApplicationModal
          isOpen={showDeleteModal}
          pharmacyName={appData.name}
          isDeleting={isDeleting}
          error={deleteError}
          onCancel={() => setShowDeleteModal(false)}
          onConfirm={handleDeleteApplication}
          titleId="delete-app-modal-title"
        />
      </div>
    );
  }

  // -------------------------------------------------------------
  // RENDER: APPLICATION FORM (Step-by-Step Flow)
  // -------------------------------------------------------------
  const stepConfig = [
    { id: 'business', short: 'Business', label: 'Business Info', icon: Building2 },
    { id: 'address', short: 'Location', label: 'Address & Map', icon: MapPin },
    { id: 'license', short: 'License', label: 'License Details', icon: FileCheck2 },
    { id: 'hours', short: 'Hours', label: 'Opening Hours', icon: Clock },
    { id: 'review', short: 'Review', label: 'Review & Submit', icon: ShieldCheck },
  ];

  return (
    <div className="pharmacy-onboarding-container pharmacy-page-shell pharmacy-page-shell--narrow">
      {/* Sign-In Notice in Live API Mode when Unauthenticated */}
      {!useDevAdapter && !isAuthenticated && (
        <div
          role="note"
          style={{
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-status-caution-bg)',
            border: '1px solid var(--color-status-caution-border)',
            color: 'var(--color-status-caution)',
            fontSize: '13px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
          }}
        >
          <span>
            <strong>Sign-in required to submit:</strong> You can draft your pharmacy details here, then sign in as a Pharmacy Owner before final submission.
          </span>
          <Link
            to="/login?returnTo=%2Fpharmacy%2Fregister"
            className="btn-primary btn-action"
            style={{
              padding: '7px 14px',
              minHeight: '38px',
              fontSize: '12.5px',
            }}
          >
            Sign In to Submit
          </Link>
        </div>
      )}

      {/* Existing Application Load Error Banner */}
      {existingLoadError && (
        <div
          role="alert"
          style={{
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-status-problem-bg)',
            border: '1px solid var(--color-status-problem-border)',
            color: 'var(--color-status-problem)',
            fontSize: '13px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
          }}
        >
          <span>{existingLoadError}</span>
          <button
            type="button"
            onClick={() => void loadExistingApplication()}
            className="btn-secondary"
            style={{
              padding: '6px 12px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-status-problem-border)',
              backgroundColor: 'var(--color-surface-panel)',
              color: 'var(--color-status-problem)',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Retry Status Check
          </button>
        </div>
      )}

      {/* Elevated Onboarding Hero Header */}
      <header className="pharmacy-hero-card">
        <div className="pharmacy-hero-top">
          <div className="pharmacy-hero-identity">
            <div className="pharmacy-hero-avatar" aria-hidden="true">
              <Building2 size={24} />
            </div>

            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="pharmacy-hero-title-row">
                <h1 className="pharmacy-hero-title">Register Your Pharmacy</h1>
                <span className="pharmacy-status-pill pharmacy-status-pill--neutral" style={{ color: 'var(--color-action-primary)', backgroundColor: 'var(--color-action-subtle)', borderColor: 'rgba(23, 107, 135, 0.25)' }}>
                  PHARMACY OWNER ONBOARDING
                </span>
              </div>
              <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)', margin: 0, lineHeight: 1.5, maxWidth: '620px' }}>
                Submit your official pharmacy identity, licensing details, and entrance coordinates to join the MediFind healthcare discovery network.
              </p>
            </div>
          </div>

          {/* Development Environment Mock API Toggle (disabled in staging/production builds or when VITE_USE_MOCK_API=false) */}
          {!import.meta.env?.PROD && import.meta.env?.VITE_USE_MOCK_API !== 'false' && (
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '10px',
                padding: '8px 14px',
                backgroundColor: 'var(--color-surface-panel)',
                border: '1px solid var(--color-border-default)',
                borderRadius: 'var(--radius-full)',
                fontSize: '12px',
                color: 'var(--color-text-secondary)',
              }}
            >
              <span>API Mode:</span>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer', color: 'var(--color-text-primary)' }}>
                <input
                  type="checkbox"
                  checked={useDevAdapter}
                  onChange={(e) => handleDevAdapterToggle(e.target.checked)}
                  style={{ accentColor: 'var(--color-action-primary)' }}
                />
                <span style={{ fontWeight: 600 }}>
                  {useDevAdapter ? 'Mock Adapter' : 'Live API (/api)'}
                </span>
              </label>
            </div>
          )}
        </div>
      </header>

      {/* Connected Stepper Navigation Bar */}
      <nav aria-label="Application Progress" className="onboarding-stepper">
        {stepConfig.map((s, idx) => {
          const isActive = currentStep === s.id;
          const isUnlocked = idx <= maxStepReached;
          const isCompleted = idx < maxStepReached;

          return (
            <button
              key={s.id}
              type="button"
              disabled={!isUnlocked}
              onClick={() => {
                if (isUnlocked) {
                  setCurrentStep(s.id as FormStep);
                  window.scrollTo({ top: 120, behavior: 'smooth' });
                }
              }}
              className={`onboarding-step-btn${isActive ? ' is-active' : isCompleted ? ' is-completed' : ''}`}
              aria-current={isActive ? 'step' : undefined}
            >
              <span className="onboarding-step-badge" aria-hidden="true">
                {isCompleted ? <CheckCircle2 size={15} /> : idx + 1}
              </span>
              <span className="onboarding-step-text">
                <span className="onboarding-step-kicker">Step {idx + 1}</span>
                <span className="onboarding-step-label">{s.label}</span>
              </span>
            </button>
          );
        })}
      </nav>

      {/* Deletion Success Alert Banner */}
      {deleteSuccessMessage && (
        <div
          role="status"
          aria-live="polite"
          style={{
            padding: '14px 18px',
            backgroundColor: 'var(--color-status-available-bg)',
            border: '1px solid rgba(24, 115, 75, 0.3)',
            borderRadius: 'var(--radius-lg)',
            color: 'var(--color-status-available)',
            marginBottom: '20px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '14px',
            fontWeight: 500,
          }}
        >
          <CheckCircle2 size={18} aria-hidden="true" />
          <span>{deleteSuccessMessage}</span>
        </div>
      )}

      {/* Server Error Alert Banner */}
      {submitError && (
        <div
          role="alert"
          style={{
            padding: '16px 20px',
            backgroundColor: 'var(--color-status-problem-bg)',
            border: '1px solid rgba(180, 35, 47, 0.3)',
            borderRadius: 'var(--radius-lg)',
            color: 'var(--color-status-problem)',
            marginBottom: '24px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '12px',
          }}
        >
          <AlertCircle size={22} style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
          <div style={{ flex: 1, fontSize: '14px', lineHeight: 1.5 }}>
            <strong style={{ display: 'block', marginBottom: '4px' }}>Submission Unsuccessful</strong>
            <p style={{ margin: 0 }}>{submitError}</p>
            {serverErrorDetails?.code && (
              <span style={{ fontSize: '12px', opacity: 0.85, marginTop: '4px', display: 'block' }}>
                Error Code: <code>{serverErrorDetails.code}</code>
              </span>
            )}
          </div>
        </div>
      )}

      {/* Main Application Form Container */}
      <form onSubmit={handleSubmitApplication} noValidate>
        <div
          className="card form-panel pharmacy-section-card"
          style={{
            marginBottom: '24px',
          }}
        >
          {/* ========================================================= */}
          {/* STEP 1: BUSINESS & CONTACT INFORMATION                    */}
          {/* ========================================================= */}
          {currentStep === 'business' && (
            <section aria-labelledby="step-1-title" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div>
                <h2
                  id="step-1-title"
                  style={{ fontSize: '20px', fontWeight: 600, color: 'var(--color-text-primary)', margin: '0 0 6px' }}
                >
                  1. Business and Contact Information
                </h2>
                <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)', margin: 0 }}>
                  Enter your registered trade name and official contact channels for verification and patient inquiries.
                </p>
              </div>

              {/* Pharmacy Trade Name */}
              <div>
                <label
                  htmlFor="pharmacy-name"
                  style={{ display: 'block', fontSize: '14px', fontWeight: 500, color: 'var(--color-text-primary)', marginBottom: '6px' }}
                >
                  Pharmacy Name <span style={{ color: 'var(--color-status-problem)' }}>*</span>
                </label>
                <input
                  id="pharmacy-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (touched.name) handleBlur('name', e.target.value);
                  }}
                  onBlur={(e) => handleBlur('name', e.target.value)}
                  placeholder="e.g. HealthFirst Pharmacy & Diagnostic"
                  aria-invalid={!!errors.name}
                  aria-describedby={errors.name ? 'name-error' : 'name-hint'}
                  className={`medifind-input${errors.name ? ' is-invalid' : ''}`}
                />
                {errors.name ? (
                  <span id="name-error" role="alert" style={{ fontSize: '12px', color: 'var(--color-status-problem)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <AlertCircle size={14} aria-hidden="true" /> {errors.name}
                  </span>
                ) : (
                  <span id="name-hint" style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '4px', display: 'block' }}>
                    As registered on your Drug Trade Licence.
                  </span>
                )}
              </div>

              {/* Owner / Representative Name */}
              <div>
                <label
                  htmlFor="owner-name"
                  style={{ display: 'block', fontSize: '14px', fontWeight: 500, color: 'var(--color-text-primary)', marginBottom: '6px' }}
                >
                  Authorized Owner / Pharmacist Name <span style={{ color: 'var(--color-status-problem)' }}>*</span>
                </label>
                <input
                  id="owner-name"
                  type="text"
                  required
                  value={ownerName}
                  onChange={(e) => {
                    setOwnerName(e.target.value);
                    if (touched.ownerName) handleBlur('ownerName', e.target.value);
                  }}
                  onBlur={(e) => handleBlur('ownerName', e.target.value)}
                  placeholder="e.g. Dr. Mohammad Aminul Islam"
                  aria-invalid={!!errors.ownerName}
                  aria-describedby={errors.ownerName ? 'owner-error' : undefined}
                  className={`medifind-input${errors.ownerName ? ' is-invalid' : ''}`}
                />
                {errors.ownerName && (
                  <span id="owner-error" role="alert" style={{ fontSize: '12px', color: 'var(--color-status-problem)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <AlertCircle size={14} aria-hidden="true" /> {errors.ownerName}
                  </span>
                )}
              </div>

              {/* Phone & Email Row */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: '16px' }}>
                <div>
                  <label
                    htmlFor="contact-phone"
                    style={{ display: 'block', fontSize: '14px', fontWeight: 500, color: 'var(--color-text-primary)', marginBottom: '6px' }}
                  >
                    Public Contact Phone <span style={{ color: 'var(--color-status-problem)' }}>*</span>
                  </label>
                  <input
                    id="contact-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      if (touched.phone) handleBlur('phone', e.target.value);
                    }}
                    onBlur={(e) => handleBlur('phone', e.target.value)}
                    placeholder="e.g. +8801712345678"
                    aria-invalid={!!errors.phone}
                    aria-describedby={errors.phone ? 'phone-error' : 'phone-hint'}
                    className={`medifind-input${errors.phone ? ' is-invalid' : ''}`}
                  />
                  {errors.phone ? (
                    <span id="phone-error" role="alert" style={{ fontSize: '12px', color: 'var(--color-status-problem)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <AlertCircle size={14} aria-hidden="true" /> {errors.phone}
                    </span>
                  ) : (
                    <span id="phone-hint" style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '4px', display: 'block' }}>
                      Used by customers to call and verify stock.
                    </span>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="contact-email"
                    style={{ display: 'block', fontSize: '14px', fontWeight: 500, color: 'var(--color-text-primary)', marginBottom: '6px' }}
                  >
                    Official Email Address <span style={{ color: 'var(--color-status-problem)' }}>*</span>
                  </label>
                  <input
                    id="contact-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (touched.email) handleBlur('email', e.target.value);
                    }}
                    onBlur={(e) => handleBlur('email', e.target.value)}
                    placeholder="e.g. pharmacy@healthfirst.bd"
                    aria-invalid={!!errors.email}
                    aria-describedby={errors.email ? 'email-error' : 'email-hint'}
                    className={`medifind-input${errors.email ? ' is-invalid' : ''}`}
                  />
                  {errors.email ? (
                    <span id="email-error" role="alert" style={{ fontSize: '12px', color: 'var(--color-status-problem)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <AlertCircle size={14} aria-hidden="true" /> {errors.email}
                    </span>
                  ) : (
                    <span id="email-hint" style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '4px', display: 'block' }}>
                      For verification notifications and account recovery.
                    </span>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* ========================================================= */}
          {/* STEP 2: PHARMACY ADDRESS & LOCATION                       */}
          {/* ========================================================= */}
          {currentStep === 'address' && (
            <section aria-labelledby="step-2-title" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div>
                <h2
                  id="step-2-title"
                  style={{ fontSize: '20px', fontWeight: 600, color: 'var(--color-text-primary)', margin: '0 0 6px' }}
                >
                  2. Pharmacy Physical Address & Coordinates
                </h2>
                <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)', margin: 0 }}>
                  Accurate physical address and coordinates ensure patients in urgent need find your door easily.
                </p>
              </div>

              {/* Street Address */}
              <div>
                <label
                  htmlFor="street-address"
                  style={{ display: 'block', fontSize: '14px', fontWeight: 500, color: 'var(--color-text-primary)', marginBottom: '6px' }}
                >
                  Street Address & Building <span style={{ color: 'var(--color-status-problem)' }}>*</span>
                </label>
                <input
                  id="street-address"
                  type="text"
                  required
                  value={streetAddress}
                  onChange={(e) => {
                    setStreetAddress(e.target.value);
                    if (touched.streetAddress) handleBlur('streetAddress', e.target.value);
                  }}
                  onBlur={(e) => handleBlur('streetAddress', e.target.value)}
                  placeholder="e.g. House 42, Road 7, Sector 3"
                  aria-invalid={!!errors.streetAddress}
                  aria-describedby={errors.streetAddress ? 'street-error' : undefined}
                  className={`medifind-input${errors.streetAddress ? ' is-invalid' : ''}`}
                />
                {errors.streetAddress && (
                  <span id="street-error" role="alert" style={{ fontSize: '12px', color: 'var(--color-status-problem)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <AlertCircle size={14} aria-hidden="true" /> {errors.streetAddress}
                  </span>
                )}
              </div>

              {/* City, Area, Postal Code */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))', gap: '16px' }}>
                <div>
                  <label
                    htmlFor="pharmacy-city"
                    style={{ display: 'block', fontSize: '14px', fontWeight: 500, color: 'var(--color-text-primary)', marginBottom: '6px' }}
                  >
                    City / District <span style={{ color: 'var(--color-status-problem)' }}>*</span>
                  </label>
                  <input
                    id="pharmacy-city"
                    type="text"
                    required
                    value={city}
                    onChange={(e) => {
                      setCity(e.target.value);
                      if (touched.city) handleBlur('city', e.target.value);
                    }}
                    onBlur={(e) => handleBlur('city', e.target.value)}
                    placeholder="e.g. Dhaka"
                    aria-invalid={!!errors.city}
                    aria-describedby={errors.city ? 'city-error' : undefined}
                    className={`medifind-input${errors.city ? ' is-invalid' : ''}`}
                  />
                  {errors.city && (
                    <span id="city-error" role="alert" style={{ fontSize: '12px', color: 'var(--color-status-problem)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <AlertCircle size={14} aria-hidden="true" /> {errors.city}
                    </span>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="pharmacy-area"
                    style={{ display: 'block', fontSize: '14px', fontWeight: 500, color: 'var(--color-text-primary)', marginBottom: '6px' }}
                  >
                    Area / Thana <span style={{ color: 'var(--color-status-problem)' }}>*</span>
                  </label>
                  <input
                    id="pharmacy-area"
                    type="text"
                    required
                    value={area}
                    onChange={(e) => {
                      setArea(e.target.value);
                      if (touched.area) handleBlur('area', e.target.value);
                    }}
                    onBlur={(e) => handleBlur('area', e.target.value)}
                    placeholder="e.g. Uttara / Dhanmondi"
                    aria-invalid={!!errors.area}
                    aria-describedby={errors.area ? 'area-error' : undefined}
                    className={`medifind-input${errors.area ? ' is-invalid' : ''}`}
                  />
                  {errors.area && (
                    <span id="area-error" role="alert" style={{ fontSize: '12px', color: 'var(--color-status-problem)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <AlertCircle size={14} aria-hidden="true" /> {errors.area}
                    </span>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="pharmacy-postal"
                    style={{ display: 'block', fontSize: '14px', fontWeight: 500, color: 'var(--color-text-primary)', marginBottom: '6px' }}
                  >
                    Postal Code <span style={{ color: 'var(--color-text-secondary)', fontSize: '12px' }}>(Optional)</span>
                  </label>
                  <input
                    id="pharmacy-postal"
                    type="text"
                    inputMode="numeric"
                    value={postalCode}
                    onChange={(e) => {
                      setPostalCode(e.target.value);
                      if (touched.postalCode) handleBlur('postalCode', e.target.value);
                    }}
                    onBlur={(e) => handleBlur('postalCode', e.target.value)}
                    placeholder="e.g. 1230"
                    aria-invalid={!!errors.postalCode}
                    aria-describedby={errors.postalCode ? 'postal-error' : undefined}
                    className={`medifind-input${errors.postalCode ? ' is-invalid' : ''}`}
                  />
                  {errors.postalCode && (
                    <span id="postal-error" role="alert" style={{ fontSize: '12px', color: 'var(--color-status-problem)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <AlertCircle size={14} aria-hidden="true" /> {errors.postalCode}
                    </span>
                  )}
                </div>
              </div>

              {/* Interactive Location Picker & Map */}
              <div style={{ marginTop: '8px' }}>
                <label
                  style={{ display: 'block', fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '6px' }}
                >
                  Map Coordinates & Entrance Pin <span style={{ color: 'var(--color-status-problem)' }}>*</span>
                </label>
                <LocationPicker
                  latitude={latitude}
                  longitude={longitude}
                  onChange={(lat, lng) => {
                    setLatitude(lat);
                    setLongitude(lng);
                    setErrors((prev) => ({ ...prev, latitude: '', longitude: '' }));
                  }}
                  error={errors.latitude || errors.longitude}
                />
              </div>
            </section>
          )}

          {/* ========================================================= */}
          {/* STEP 3: LICENSE DETAILS                                   */}
          {/* ========================================================= */}
          {currentStep === 'license' && (
            <section aria-labelledby="step-3-title" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div>
                <h2
                  id="step-3-title"
                  style={{ fontSize: '20px', fontWeight: 600, color: 'var(--color-text-primary)', margin: '0 0 6px' }}
                >
                  3. Legal & Drug Trade License Details
                </h2>
                <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)', margin: 0 }}>
                  MediFind enforces official regulatory licensing to safeguard medicine discovery and prevent illicit distribution.
                </p>
              </div>

              {/* License Number */}
              <div>
                <label
                  htmlFor="license-no"
                  style={{ display: 'block', fontSize: '14px', fontWeight: 500, color: 'var(--color-text-primary)', marginBottom: '6px' }}
                >
                  Drug License Number <span style={{ color: 'var(--color-status-problem)' }}>*</span>
                </label>
                <input
                  id="license-no"
                  type="text"
                  required
                  value={licenseNo}
                  onChange={(e) => {
                    setLicenseNo(e.target.value);
                    if (touched.licenseNo) handleBlur('licenseNo', e.target.value);
                  }}
                  onBlur={(e) => handleBlur('licenseNo', e.target.value)}
                  placeholder="e.g. DL-DHK-2024-98412"
                  aria-invalid={!!errors.licenseNo}
                  aria-describedby={errors.licenseNo ? 'license-error' : 'license-hint'}
                  className={`medifind-input${errors.licenseNo ? ' is-invalid' : ''}`}
                  style={{ fontFamily: 'var(--font-mono)' }}
                />
                {errors.licenseNo ? (
                  <span id="license-error" role="alert" style={{ fontSize: '12px', color: 'var(--color-status-problem)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <AlertCircle size={14} aria-hidden="true" /> {errors.licenseNo}
                  </span>
                ) : (
                  <span id="license-hint" style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '4px', display: 'block' }}>
                    Enter the unique identifier on your Drug Trade Licence issued by DGDA.
                  </span>
                )}
              </div>

              {/* Issuing Authority & Category */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: '16px' }}>
                <div>
                  <label
                    htmlFor="issuing-authority"
                    style={{ display: 'block', fontSize: '14px', fontWeight: 500, color: 'var(--color-text-primary)', marginBottom: '6px' }}
                  >
                    Issuing Authority <span style={{ color: 'var(--color-status-problem)' }}>*</span>
                  </label>
                  <input
                    id="issuing-authority"
                    type="text"
                    required
                    value={issuingAuthority}
                    onChange={(e) => {
                      setIssuingAuthority(e.target.value);
                      if (touched.issuingAuthority) handleBlur('issuingAuthority', e.target.value);
                    }}
                    onBlur={(e) => handleBlur('issuingAuthority', e.target.value)}
                    placeholder="e.g. Directorate General of Drug Administration (DGDA)"
                    aria-invalid={!!errors.issuingAuthority}
                    aria-describedby={errors.issuingAuthority ? 'issuing-authority-error' : undefined}
                    className={`medifind-input${errors.issuingAuthority ? ' is-invalid' : ''}`}
                  />
                  {errors.issuingAuthority && (
                    <span id="issuing-authority-error" role="alert" style={{ fontSize: '12px', color: 'var(--color-status-problem)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <AlertCircle size={14} aria-hidden="true" /> {errors.issuingAuthority}
                    </span>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="license-type"
                    style={{ display: 'block', fontSize: '14px', fontWeight: 500, color: 'var(--color-text-primary)', marginBottom: '6px' }}
                  >
                    Pharmacy License Category
                  </label>
                  <select
                    id="license-type"
                    value={licenseType}
                    onChange={(e) => setLicenseType(e.target.value)}
                    className="medifind-select"
                  >
                    <option value="Retail Pharmacy">Retail Pharmacy (Model Pharmacy / Grade A)</option>
                    <option value="General Retail Pharmacy">General Retail Pharmacy</option>
                    <option value="Hospital In-House Pharmacy">Hospital In-House Pharmacy</option>
                    <option value="Community Healthcare Dispensary">Community Healthcare Dispensary</option>
                  </select>
                </div>
              </div>

              {/* Expiry Date */}
              <div>
                <label
                  htmlFor="license-expiry"
                  style={{ display: 'block', fontSize: '14px', fontWeight: 500, color: 'var(--color-text-primary)', marginBottom: '6px' }}
                >
                  License Expiry Date <span style={{ color: 'var(--color-text-secondary)', fontSize: '12px' }}>(Optional)</span>
                </label>
                <input
                  id="license-expiry"
                  type="date"
                  value={licenseExpiryDate}
                  onChange={(e) => {
                    setLicenseExpiryDate(e.target.value);
                    if (touched.licenseExpiryDate) handleBlur('licenseExpiryDate', e.target.value);
                  }}
                  onBlur={(e) => handleBlur('licenseExpiryDate', e.target.value)}
                  aria-invalid={!!errors.licenseExpiryDate}
                  aria-describedby={errors.licenseExpiryDate ? 'license-expiry-error' : undefined}
                  className={`medifind-input${errors.licenseExpiryDate ? ' is-invalid' : ''}`}
                  style={{
                    maxWidth: '320px',
                  }}
                />
                {errors.licenseExpiryDate && (
                  <span id="license-expiry-error" role="alert" style={{ fontSize: '12px', color: 'var(--color-status-problem)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <AlertCircle size={14} aria-hidden="true" /> {errors.licenseExpiryDate}
                  </span>
                )}
              </div>

              {/* Regulatory Assurance Callout */}
              <div
                style={{
                  padding: '14px 18px',
                  backgroundColor: 'var(--color-surface-canvas)',
                  border: '1px solid var(--color-border-default)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '13px',
                  color: 'var(--color-text-secondary)',
                  lineHeight: 1.5,
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                }}
              >
                <ShieldCheck size={18} color="var(--color-action-primary)" style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
                <span>
                  MediFind maintains an append-only audit trail for verification records. Your license credentials will only be inspected
                  by authorized administrators and are never publicly disclosed.
                </span>
              </div>
            </section>
          )}

          {/* ========================================================= */}
          {/* STEP 4: OPENING HOURS SCHEDULE                            */}
          {/* ========================================================= */}
          {currentStep === 'hours' && (
            <section aria-labelledby="step-4-title" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div>
                <h2
                  id="step-4-title"
                  style={{ fontSize: '20px', fontWeight: 600, color: 'var(--color-text-primary)', margin: '0 0 6px' }}
                >
                  4. Weekly Operating Hours
                </h2>
                <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)', margin: 0 }}>
                  Configure your weekly operating times. Patients rely on accurate hours when seeking urgent medicines.
                </p>
              </div>

              <OpeningHoursBuilder
                hours={weeklyHours}
                onChange={(updated) => {
                  setWeeklyHours(updated);
                  if (errors.hours) setErrors((prev) => ({ ...prev, hours: '' }));
                }}
                error={errors.hours}
              />
            </section>
          )}

          {/* ========================================================= */}
          {/* STEP 5: REVIEW & FINAL SUBMISSION                         */}
          {/* ========================================================= */}
          {currentStep === 'review' && (
            <section aria-labelledby="step-5-title" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              <div>
                <h2
                  id="step-5-title"
                  style={{ fontSize: '20px', fontWeight: 600, color: 'var(--color-text-primary)', margin: '0 0 6px' }}
                >
                  5. Review Application and Submit
                </h2>
                <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)', margin: 0 }}>
                  Please confirm that all details are accurate before submitting to the administrator review queue.
                </p>
              </div>

              {/* Review Cards Grid */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))',
                  gap: '16px',
                  overflowWrap: 'anywhere',
                }}
              >
                {/* Business Info Card */}
                <div
                  style={{
                    padding: '16px',
                    backgroundColor: 'var(--color-surface-canvas)',
                    borderRadius: 'var(--radius-lg)',
                    border: '1px solid var(--color-border-default)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <strong style={{ fontSize: '14px', color: 'var(--color-text-primary)' }}>Business & Contact</strong>
                    <button
                      type="button"
                      onClick={() => setCurrentStep('business')}
                      style={{ fontSize: '12px', color: 'var(--color-action-primary)', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}
                    >
                      Edit
                    </button>
                  </div>
                  <div style={{ fontSize: '13px', color: 'var(--color-text-secondary)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div><span style={{ fontWeight: 500 }}>Name:</span> {name}</div>
                    <div><span style={{ fontWeight: 500 }}>Applicant:</span> {ownerName}</div>
                    <div><span style={{ fontWeight: 500 }}>Phone:</span> {phone}</div>
                    <div><span style={{ fontWeight: 500 }}>Email:</span> {email}</div>
                  </div>
                </div>

                {/* Address & Location Card */}
                <div
                  style={{
                    padding: '16px',
                    backgroundColor: 'var(--color-surface-canvas)',
                    borderRadius: 'var(--radius-lg)',
                    border: '1px solid var(--color-border-default)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <strong style={{ fontSize: '14px', color: 'var(--color-text-primary)' }}>Address & Coordinates</strong>
                    <button
                      type="button"
                      onClick={() => setCurrentStep('address')}
                      style={{ fontSize: '12px', color: 'var(--color-action-primary)', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}
                    >
                      Edit
                    </button>
                  </div>
                  <div style={{ fontSize: '13px', color: 'var(--color-text-secondary)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div><span style={{ fontWeight: 500 }}>Address:</span> {streetAddress}, {area}, {city}</div>
                    <div><span style={{ fontWeight: 500 }}>Coordinates:</span> {latitude.toFixed(6)}, {longitude.toFixed(6)}</div>
                  </div>
                </div>

                {/* License Card */}
                <div
                  style={{
                    padding: '16px',
                    backgroundColor: 'var(--color-surface-canvas)',
                    borderRadius: 'var(--radius-lg)',
                    border: '1px solid var(--color-border-default)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <strong style={{ fontSize: '14px', color: 'var(--color-text-primary)' }}>Licensing Evidence</strong>
                    <button
                      type="button"
                      onClick={() => setCurrentStep('license')}
                      style={{ fontSize: '12px', color: 'var(--color-action-primary)', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}
                    >
                      Edit
                    </button>
                  </div>
                  <div style={{ fontSize: '13px', color: 'var(--color-text-secondary)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div><span style={{ fontWeight: 500 }}>License No:</span> {licenseNo}</div>
                    <div><span style={{ fontWeight: 500 }}>Authority:</span> {issuingAuthority}</div>
                    <div><span style={{ fontWeight: 500 }}>Category:</span> {licenseType}</div>
                  </div>
                </div>

                {/* Hours Card */}
                <div
                  style={{
                    padding: '16px',
                    backgroundColor: 'var(--color-surface-canvas)',
                    borderRadius: 'var(--radius-lg)',
                    border: '1px solid var(--color-border-default)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <strong style={{ fontSize: '14px', color: 'var(--color-text-primary)' }}>Opening Hours</strong>
                    <button
                      type="button"
                      onClick={() => setCurrentStep('hours')}
                      style={{ fontSize: '12px', color: 'var(--color-action-primary)', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}
                    >
                      Edit
                    </button>
                  </div>
                  <div style={{ fontSize: '13px', color: 'var(--color-text-secondary)', lineHeight: 1.4 }}>
                    {formatWeeklyHours(weeklyHours)}
                  </div>
                </div>
              </div>

              {/* Additional notes for review team */}
              <div>
                <label
                  htmlFor="additional-notes"
                  style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: 'var(--color-text-primary)', marginBottom: '6px' }}
                >
                  Optional Notes for Verification Administrator
                </label>
                <textarea
                  id="additional-notes"
                  rows={2}
                  value={additionalNotes}
                  onChange={(e) => setAdditionalNotes(e.target.value)}
                  placeholder="e.g. Located on ground floor opposite the general hospital emergency gate."
                  className="medifind-textarea"
                />
              </div>

              {/* Legal Declaration Checkbox */}
              <div
                style={{
                  padding: '16px 20px',
                  backgroundColor: 'var(--color-surface-canvas)',
                  border: '1px solid var(--color-border-default)',
                  borderRadius: 'var(--radius-lg)',
                }}
              >
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '12px',
                    cursor: 'pointer',
                    fontSize: '14px',
                    color: 'var(--color-text-primary)',
                    lineHeight: 1.4,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={declarationConfirmed}
                    onChange={(e) => setDeclarationConfirmed(e.target.checked)}
                    required
                    style={{
                      width: '18px',
                      height: '18px',
                      accentColor: 'var(--color-action-primary)',
                      marginTop: '2px',
                      flexShrink: 0,
                    }}
                  />
                  <span>
                    <strong>Legal Declaration:</strong> I certify that I am the authorized owner or licensed pharmacist for{' '}
                    <strong>{name || 'this pharmacy'}</strong>, the drug trade license details provided are genuine and unexpired,
                    and I understand that submission creates a <strong>Pending</strong> record awaiting administrative verification
                    before public stock publishing is permitted.
                  </span>
                </label>
              </div>
            </section>
          )}

          {/* Form Step Buttons */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px',
              marginTop: '32px',
              paddingTop: '20px',
              borderTop: '1px solid var(--color-border-default)',
            }}
          >
            {currentStep !== 'business' ? (
              <button
                type="button"
                onClick={handlePrevStep}
                disabled={isSubmitting}
                className="btn-secondary"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 20px',
                  fontSize: '14px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-border-default)',
                  backgroundColor: 'var(--color-surface-panel)',
                  color: 'var(--color-text-secondary)',
                  cursor: isSubmitting ? 'not-allowed' : 'pointer',
                  minHeight: '44px',
                  fontWeight: 500,
                }}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                <span>Back</span>
              </button>
            ) : (
              <div />
            )}

            {currentStep !== 'review' ? (
              <button
                type="button"
                onClick={handleNextStep}
                className="btn-primary"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 24px',
                  fontSize: '14px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--color-action-primary)',
                  color: '#ffffff',
                  border: 'none',
                  cursor: 'pointer',
                  minHeight: '44px',
                  fontWeight: 600,
                }}
              >
                <span>Continue</span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px' }}>
                {!declarationConfirmed && (
                  <span
                    role="note"
                    style={{
                      fontSize: '12px',
                      color: 'var(--color-status-caution)',
                      fontWeight: 500,
                    }}
                  >
                    Please confirm the legal declaration above to enable submission.
                  </span>
                )}
                <button
                  type="submit"
                  disabled={isSubmitting || !declarationConfirmed}
                  className="btn-primary"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '12px 28px',
                    fontSize: '15px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: isSubmitting || !declarationConfirmed ? 'var(--color-border-default)' : 'var(--color-action-primary)',
                    color: isSubmitting || !declarationConfirmed ? 'var(--color-text-secondary)' : '#ffffff',
                    border: 'none',
                    cursor: isSubmitting || !declarationConfirmed ? 'not-allowed' : 'pointer',
                    minHeight: '48px',
                    fontWeight: 600,
                    boxShadow: 'var(--shadow-sm)',
                  }}
                  aria-busy={isSubmitting}
                >
                  {isSubmitting ? (
                    <>
                      <div className="spinner-small" aria-hidden="true" />
                      <span>Submitting to Verification Queue...</span>
                    </>
                  ) : (
                    <>
                      <Send size={16} aria-hidden="true" />
                      <span>Submit Pharmacy Application</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      </form>
    </div>
  );
};
