// src/app/App.tsx
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './AuthProvider';
import { RealtimeProvider } from './RealtimeProvider';
import { Navbar } from '../components/Navbar';
import { WelcomeRoleModal } from '../components/WelcomeRoleModal';
import { PharmacyStockReminderManager } from '../components/PharmacyStockReminderManager';
import { RealtimeToastRegion } from '../components/RealtimeNotificationBar';
import { AppRoutes } from './routes';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { ensureMockDataSeeded } from '../services/mockSeedData';
import { isMockApiEnabled } from '../services/pharmacyService';
import '../index.css';

if (isMockApiEnabled()) {
  ensureMockDataSeeded();
}

export function App() {
  return (
    <ErrorBoundary fallbackTitle="MediFind Application Error">
      <BrowserRouter>
        <AuthProvider>
          <RealtimeProvider>
          <div
            style={{
              minHeight: '100vh',
              display: 'flex',
              flexDirection: 'column',
              backgroundColor: 'var(--color-surface-canvas)',
              color: 'var(--color-text-primary)',
            }}
          >
            {/* Skip to Main Content link for keyboard navigation */}
            <a href="#main-content" className="skip-link">
              Skip to main content
            </a>

            {/* Global Header */}
            <Navbar />

            {/* Welcome User-Type Selection Modal */}
            <WelcomeRoleModal />

            {/* Pharmacy Owner Stock Reminder Pop-ups */}
            <PharmacyStockReminderManager />

            {/* Real-Time Update Toast Notifications */}
            <RealtimeToastRegion />

            {/* Main Application Content */}
            <main id="main-content" tabIndex={-1} style={{ flex: 1, outline: 'none' }}>
              <AppRoutes />
            </main>

            {/* Healthcare Safety & Regulatory Integrity Footer */}
            <footer
              style={{
                backgroundColor: 'var(--color-surface-panel)',
                borderTop: '1px solid var(--color-border-default)',
                padding: '24px 16px',
                textAlign: 'center',
                fontSize: '13px',
                color: 'var(--color-text-secondary)',
                marginTop: 'auto',
              }}
            >
              <div style={{ maxWidth: '800px', margin: '0 auto', lineHeight: 1.6 }}>
                <p style={{ margin: '0 0 6px', fontWeight: 500, color: 'var(--color-text-primary)' }}>
                  MediFind Healthcare Discovery & Pharmacy Operations Platform
                </p>
                <p style={{ margin: 0, fontSize: '12px' }}>
                  Availability information is pharmacy-reported and does not constitute guaranteed inventory, medical advice,
                  diagnosis, or prescription fulfillment. Pending pharmacies are not publicly listed until verified by
                  regulatory authorities.
                </p>
              </div>
            </footer>
          </div>
          </RealtimeProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;
