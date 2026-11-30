// src/features/pharmacy/StockReminderSettings.tsx
import React, { useState } from 'react';
import { useAuth } from '../../app/useAuth';
import {
  formatTimeDisplay,
  getReminderPreferences,
  isValidReminderTime,
  saveReminderPreferences,
  TEST_REMINDER_EVENT,
  type StockReminderPreferences,
} from '../../services/stockReminderService';
import { Bell, Clock, Plus, X, CheckCircle2, AlertCircle, Sparkles } from 'lucide-react';

export const StockReminderSettings: React.FC = () => {
  const { user } = useAuth();
  const userId = user?.id || '';

  const [prefs, setPrefs] = useState<StockReminderPreferences>(() =>
    userId
      ? getReminderPreferences(userId)
      : { dailyLoginEnabled: true, customScheduleEnabled: true, times: [] }
  );
  const [newTime, setNewTime] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  if (!userId) return null;

  const persistPrefs = (next: StockReminderPreferences, message: string) => {
    const saved = saveReminderPreferences(userId, next);
    setPrefs(saved);
    setErrorMsg(null);
    setSavedMsg(message);
  };

  const handleToggleDaily = (enabled: boolean) => {
    persistPrefs(
      { ...prefs, dailyLoginEnabled: enabled },
      enabled
        ? 'Daily first-login reminder enabled.'
        : 'Daily first-login reminder paused.'
    );
  };

  const handleToggleCustomSchedule = (enabled: boolean) => {
    persistPrefs(
      { ...prefs, customScheduleEnabled: enabled },
      enabled
        ? 'Custom scheduled reminders enabled.'
        : 'Custom scheduled reminders paused.'
    );
  };

  const handleAddTime = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavedMsg(null);

    if (!newTime || !isValidReminderTime(newTime)) {
      setErrorMsg('Please select a valid notification time.');
      return;
    }

    if (prefs.times.includes(newTime)) {
      setErrorMsg(`${formatTimeDisplay(newTime)} is already in your reminder schedule.`);
      return;
    }

    const updatedTimes = [...prefs.times, newTime];
    persistPrefs(
      { ...prefs, customScheduleEnabled: true, times: updatedTimes },
      `Added reminder at ${formatTimeDisplay(newTime)}.`
    );
    setNewTime('');
  };

  const handleRemoveTime = (timeToRemove: string) => {
    const updatedTimes = prefs.times.filter((t) => t !== timeToRemove);
    persistPrefs(
      { ...prefs, times: updatedTimes },
      `Removed reminder for ${formatTimeDisplay(timeToRemove)}.`
    );
  };

  const handlePreviewPopup = () => {
    window.dispatchEvent(new CustomEvent(TEST_REMINDER_EVENT));
  };

  return (
    <section
      id="stock-reminders"
      className="card pharmacy-section-card"
      aria-labelledby="stock-reminders-heading"
    >
      <div className="pharmacy-section-header">
        <div className="pharmacy-section-title-group">
          <div className="pharmacy-section-icon" aria-hidden="true">
            <Bell size={19} />
          </div>
          <div>
            <h2 id="stock-reminders-heading" className="pharmacy-section-title">
              Stock Update Reminders
            </h2>
            <p className="pharmacy-section-subtitle">
              Pop-up nudges at first daily sign-in and at your preferred dispensary check times.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handlePreviewPopup}
          className="btn-secondary btn-action btn-action--secondary"
          style={{
            fontSize: '12.5px',
            padding: '8px 14px',
            color: 'var(--color-action-primary)',
          }}
        >
          <Sparkles size={14} aria-hidden="true" />
          <span>Preview Pop-up</span>
        </button>
      </div>

      {errorMsg && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            backgroundColor: 'var(--color-status-problem-bg)',
            border: '1px solid var(--color-status-problem-border)',
            borderRadius: 'var(--radius-md)',
            color: 'var(--color-status-problem)',
            fontSize: '13px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '14px',
          }}
        >
          <AlertCircle size={15} aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {savedMsg && (
        <div
          role="status"
          aria-live="polite"
          style={{
            padding: '10px 14px',
            backgroundColor: 'var(--color-status-available-bg)',
            border: '1px solid var(--color-status-available-border)',
            borderRadius: 'var(--radius-md)',
            color: 'var(--color-status-available)',
            fontSize: '13px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '14px',
          }}
        >
          <CheckCircle2 size={15} aria-hidden="true" />
          <span>{savedMsg}</span>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {/* Daily First-Login Toggle */}
        <label className="pharmacy-switch-row">
          <div style={{ minWidth: 0 }}>
            <strong style={{ fontSize: '14px', color: 'var(--color-text-primary)', display: 'block', marginBottom: '2px' }}>
              Daily First-Login Stock Reminder
            </strong>
            <span style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)', lineHeight: 1.4, display: 'block' }}>
              Show a pop-up reminder the first time you open or sign in to MediFind each day.
            </span>
          </div>
          <input
            type="checkbox"
            checked={prefs.dailyLoginEnabled}
            onChange={(e) => handleToggleDaily(e.target.checked)}
            style={{ width: '19px', height: '19px', flexShrink: 0, accentColor: 'var(--color-action-primary)', cursor: 'pointer' }}
          />
        </label>

        {/* Custom Scheduled Reminder Times */}
        <div
          style={{
            padding: '16px',
            borderRadius: 'var(--radius-lg)',
            backgroundColor: '#f8fafc',
            border: '1px solid #e3ebf1',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '14px',
              cursor: 'pointer',
            }}
          >
            <div style={{ minWidth: 0 }}>
              <strong style={{ fontSize: '14px', color: 'var(--color-text-primary)', display: 'block', marginBottom: '2px' }}>
                Custom Scheduled Reminder Times
              </strong>
              <span style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)', lineHeight: 1.4, display: 'block' }}>
                Receive a pop-up reminder at your preferred times of day while signed in.
              </span>
            </div>
            <input
              type="checkbox"
              checked={prefs.customScheduleEnabled}
              onChange={(e) => handleToggleCustomSchedule(e.target.checked)}
              style={{ width: '19px', height: '19px', flexShrink: 0, accentColor: 'var(--color-action-primary)', cursor: 'pointer' }}
            />
          </label>

          <form
            onSubmit={handleAddTime}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              flexWrap: 'wrap',
              paddingTop: '12px',
              borderTop: '1px solid var(--color-border-default)',
            }}
          >
            <label htmlFor="custom-reminder-time" style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
              Add Time
            </label>
            <input
              id="custom-reminder-time"
              type="time"
              value={newTime}
              onChange={(e) => setNewTime(e.target.value)}
              className="medifind-input"
              style={{
                width: 'auto',
                padding: '8px 12px',
                fontSize: '14px',
                minHeight: '44px',
              }}
            />
            <button
              type="submit"
              className="btn-primary btn-action"
              style={{
                padding: '8px 14px',
                fontSize: '13px',
              }}
            >
              <Plus size={14} aria-hidden="true" />
              <span>Add Time</span>
            </button>
          </form>

          {prefs.times.length === 0 ? (
            <div style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)', fontStyle: 'italic' }}>
              No preferred reminder times added yet. Choose a time above to set your custom schedule.
            </div>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }} aria-label="Configured reminder times">
              {prefs.times.map((timeStr) => (
                <span
                  key={timeStr}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                    padding: '5px 8px 5px 11px',
                    borderRadius: 'var(--radius-full)',
                    backgroundColor: 'var(--color-surface-panel)',
                    border: '1px solid var(--color-border-default)',
                    fontSize: '13px',
                    fontWeight: 600,
                    color: 'var(--color-text-primary)',
                    boxShadow: 'var(--shadow-sm)',
                  }}
                >
                  <Clock size={13} color="var(--color-action-primary)" aria-hidden="true" />
                  <span>{formatTimeDisplay(timeStr)}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveTime(timeStr)}
                    aria-label={`Remove ${formatTimeDisplay(timeStr)} reminder`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: '28px',
                      height: '28px',
                      borderRadius: '50%',
                      border: 'none',
                      backgroundColor: '#f1f5f8',
                      color: 'var(--color-text-secondary)',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

