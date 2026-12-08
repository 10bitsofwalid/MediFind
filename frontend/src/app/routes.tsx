// src/app/routes.tsx
import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { ProtectedRoute } from '../components/ProtectedRoute';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { useAuth } from './useAuth';

// Lazy-loaded routes for code splitting and optimized bundle size (resolves TECH-06)
const PharmacyRegisterPage = lazy(() =>
  import('../features/pharmacy/PharmacyRegisterPage').then((m) => ({ default: m.PharmacyRegisterPage }))
);
const PharmacyDashboard = lazy(() =>
  import('../features/pharmacy/PharmacyDashboard').then((m) => ({ default: m.PharmacyDashboard }))
);
const PharmacyInventoryPage = lazy(() =>
  import('../features/pharmacy/PharmacyInventoryPage').then((m) => ({ default: m.PharmacyInventoryPage }))
);
const PharmacyReservationsPage = lazy(() =>
  import('../features/pharmacy/PharmacyReservationsPage').then((m) => ({ default: m.PharmacyReservationsPage }))
);
const PharmacyProfilePage = lazy(() =>
  import('../features/pharmacy/PharmacyProfilePage').then((m) => ({ default: m.PharmacyProfilePage }))
);
const AdminDashboard = lazy(() =>
  import('../features/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const VerificationQueue = lazy(() =>
  import('../features/admin/VerificationQueue').then((m) => ({ default: m.VerificationQueue }))
);
const CatalougeManager = lazy(() =>
  import('../features/admin/CatalougeManager').then((m) => ({ default: m.CatalougeManager }))
);
const AvailabilityReportsPage = lazy(() =>
  import('../features/admin/AvailabilityReportsPage').then((m) => ({ default: m.AvailabilityReportsPage }))
);
const AuditLogPage = lazy(() =>
  import('../features/admin/AuditLogPage').then((m) => ({ default: m.AuditLogPage }))
);
const ThresholdsPage = lazy(() =>
  import('../features/admin/ThresholdsPage').then((m) => ({ default: m.ThresholdsPage }))
);
const ExportsPage = lazy(() =>
  import('../features/admin/ExportsPage').then((m) => ({ default: m.ExportsPage }))
);
const PrivacyRequestsPage = lazy(() =>
  import('../features/admin/PrivacyRequestsPage').then((m) => ({ default: m.PrivacyRequestsPage }))
);
const LoginPage = lazy(() =>
  import('../features/auth/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const RegisterPage = lazy(() =>
  import('../features/auth/RegisterPage').then((m) => ({ default: m.RegisterPage }))
);
const HomePage = lazy(() =>
  import('../features/customer/HomePage').then((m) => ({ default: m.HomePage }))
);
const SearchResults = lazy(() =>
  import('../features/customer/SearchResults').then((m) => ({ default: m.SearchResults }))
);
const MedicineDetailPage = lazy(() =>
  import('../features/customer/MedicineDetailPage').then((m) => ({ default: m.MedicineDetailPage }))
);
const ReservePickupPage = lazy(() =>
  import('../features/customer/ReservePickupPage').then((m) => ({ default: m.ReservePickupPage }))
);
const CustomerProfilePage = lazy(() =>
  import('../features/customer/CustomerProfilePage').then((m) => ({ default: m.CustomerProfilePage }))
);

const RouteLoading: React.FC = () => (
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
    <span style={{ color: 'var(--color-text-secondary)', fontSize: '14px' }}>Loading...</span>
  </div>
);

const RootEntry: React.FC = () => {
  const { user, isAuthenticated, selectedUserType, isWelcomeOpen } = useAuth();

  if (isWelcomeOpen || !selectedUserType) {
    return <div style={{ minHeight: '60vh' }} aria-hidden="true" />;
  }

  const effectiveRole = isAuthenticated && user ? user.role : selectedUserType;

  if (effectiveRole === 'PHARMACY') {
    return <Navigate to={isAuthenticated && user ? '/pharmacy/dashboard' : '/login'} replace />;
  }
  if (effectiveRole === 'ADMIN') {
    return <Navigate to={isAuthenticated && user ? '/admin/dashboard' : '/login'} replace />;
  }
  if (effectiveRole === 'CUSTOMER') {
    return (
      <ErrorBoundary fallbackTitle="Home Page Error">
        <HomePage />
      </ErrorBoundary>
    );
  }

  // Neutral background until user selects a user type in the Welcome modal
  return <div style={{ minHeight: '60vh' }} aria-hidden="true" />;
};

const CatchAllRedirect: React.FC = () => {
  const { user, isAuthenticated, selectedUserType, isWelcomeOpen } = useAuth();
  if (isWelcomeOpen || !selectedUserType) {
    return <Navigate to="/" replace />;
  }

  const effectiveRole = isAuthenticated && user ? user.role : selectedUserType;

  if (effectiveRole === 'PHARMACY') {
    return <Navigate to={isAuthenticated && user ? '/pharmacy/dashboard' : '/login'} replace />;
  }
  if (effectiveRole === 'ADMIN') {
    return <Navigate to={isAuthenticated && user ? '/admin/dashboard' : '/login'} replace />;
  }
  return <Navigate to="/" replace />;
};

export const AppRoutes: React.FC = () => {
  const location = useLocation();
  return (
    <Suspense fallback={<RouteLoading />}>
      <div key={location.pathname} className="animate-page-in">
        <Routes>
        {/* Role-aware Entry Route */}
        <Route path="/" element={<RootEntry />} />

        {/* Customer Discovery Routes (CUSTOMER only) */}
        <Route
          path="/search"
          element={
            <ProtectedRoute allowedRoles={['CUSTOMER']} requireAuth={false}>
              <ErrorBoundary fallbackTitle="Search Results Error">
                <SearchResults />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />
        <Route
          path="/medicine"
          element={
            <ProtectedRoute allowedRoles={['CUSTOMER']} requireAuth={false}>
              <ErrorBoundary fallbackTitle="Medicine Details Error">
                <MedicineDetailPage />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />
        <Route
          path="/medicine/:id"
          element={
            <ProtectedRoute allowedRoles={['CUSTOMER']} requireAuth={false}>
              <ErrorBoundary fallbackTitle="Medicine Details Error">
                <MedicineDetailPage />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />
        <Route
          path="/reserve"
          element={
            <ProtectedRoute allowedRoles={['CUSTOMER']} requireAuth={false}>
              <ErrorBoundary fallbackTitle="Pickup Reservation Error">
                <ReservePickupPage />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />
        <Route
          path="/reserve/:pharmacyId"
          element={
            <ProtectedRoute allowedRoles={['CUSTOMER']} requireAuth={false}>
              <ErrorBoundary fallbackTitle="Pickup Reservation Error">
                <ReservePickupPage />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />
        <Route
          path="/profile"
          element={
            <ProtectedRoute allowedRoles={['CUSTOMER']} requireAuth={false}>
              <ErrorBoundary fallbackTitle="Profile Error">
                <CustomerProfilePage />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />

        {/* Authentication Routes */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />

        {/* Pharmacy Owner Routes (PHARMACY only) */}
        <Route
          path="/pharmacy/register"
          element={
            <ProtectedRoute allowedRoles={['PHARMACY']} requireAuth={false}>
              <ErrorBoundary fallbackTitle="Pharmacy Onboarding Error">
                <PharmacyRegisterPage />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />
        <Route
          path="/pharmacy/dashboard"
          element={
            <ProtectedRoute allowedRoles={['PHARMACY']}>
              <ErrorBoundary fallbackTitle="Pharmacy Workspace Error">
                <PharmacyDashboard />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />
        <Route
          path="/pharmacy/inventory"
          element={
            <ProtectedRoute allowedRoles={['PHARMACY']}>
              <ErrorBoundary fallbackTitle="Inventory Workbench Error">
                <PharmacyInventoryPage />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />
        <Route
          path="/pharmacy/reservations"
          element={
            <ProtectedRoute allowedRoles={['PHARMACY']}>
              <ErrorBoundary fallbackTitle="Customer Pickup Holds Error">
                <PharmacyReservationsPage />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />
        <Route
          path="/pharmacy/profile"
          element={
            <ProtectedRoute allowedRoles={['PHARMACY']}>
              <ErrorBoundary fallbackTitle="Pharmacy Profile Error">
                <PharmacyProfilePage />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />
        <Route path="/pharmacy/status" element={<Navigate to="/pharmacy/dashboard" replace />} />

        {/* Administrator Routes (ADMIN only) */}
        <Route
          path="/admin"
          element={<Navigate to="/admin/dashboard" replace />}
        />
        <Route
          path="/admin/overview"
          element={<Navigate to="/admin/dashboard" replace />}
        />
        <Route
          path="/admin/dashboard"
          element={
            <ProtectedRoute allowedRoles={['ADMIN']}>
              <ErrorBoundary fallbackTitle="Administration Overview Error">
                <AdminDashboard />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/verification"
          element={
            <ProtectedRoute allowedRoles={['ADMIN']}>
              <ErrorBoundary fallbackTitle="Pharmacy Verification Error">
                <VerificationQueue />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/catalogue"
          element={
            <ProtectedRoute allowedRoles={['ADMIN']}>
              <ErrorBoundary fallbackTitle="Medicine Catalogue Error">
                <CatalougeManager />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/reports"
          element={
            <ProtectedRoute allowedRoles={['ADMIN']}>
              <ErrorBoundary fallbackTitle="Availability Reports Error">
                <AvailabilityReportsPage />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/audit-log"
          element={
            <ProtectedRoute allowedRoles={['ADMIN']}>
              <ErrorBoundary fallbackTitle="Audit Log Error">
                <AuditLogPage />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/thresholds"
          element={
            <ProtectedRoute allowedRoles={['ADMIN']}>
              <ErrorBoundary fallbackTitle="Thresholds Error">
                <ThresholdsPage />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/exports"
          element={
            <ProtectedRoute allowedRoles={['ADMIN']}>
              <ErrorBoundary fallbackTitle="Data Exports Error">
                <ExportsPage />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/privacy-requests"
          element={
            <ProtectedRoute allowedRoles={['ADMIN']}>
              <ErrorBoundary fallbackTitle="Privacy Requests Error">
                <PrivacyRequestsPage />
              </ErrorBoundary>
            </ProtectedRoute>
          }
        />

          {/* Catch-all route */}
          <Route path="*" element={<CatchAllRedirect />} />
        </Routes>
      </div>
    </Suspense>
  );
};
