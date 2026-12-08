// frontend/src/components/RealtimeNotificationBar.tsx
import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../app/useAuth';
import { useRealtime } from '../app/useRealtime';
import type { RealtimeNotificationItem } from '../app/RealtimeContext';
import {
  Bell,
  CheckCheck,
  Trash2,
  X,
  CheckCircle2,
  AlertTriangle,
  Info,
  AlertCircle,
  Wifi,
  WifiOff,
  ArrowRight,
} from 'lucide-react';

function formatTimeShort(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Just now';
  return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function getToneStyles(tone: RealtimeNotificationItem['tone']) {
  switch (tone) {
    case 'success':
      return {
        color: 'var(--color-status-available)',
        bg: 'var(--color-status-available-bg)',
        border: 'var(--color-status-available-border)',
        Icon: CheckCircle2,
      };
    case 'warning':
      return {
        color: 'var(--color-status-caution)',
        bg: 'var(--color-status-caution-bg)',
        border: 'var(--color-status-caution-border)',
        Icon: AlertTriangle,
      };
    case 'danger':
      return {
        color: 'var(--color-status-problem)',
        bg: 'var(--color-status-problem-bg)',
        border: 'var(--color-status-problem-border)',
        Icon: AlertCircle,
      };
    default:
      return {
        color: 'var(--color-action-primary)',
        bg: 'var(--color-action-subtle)',
        border: 'rgba(23, 107, 135, 0.28)',
        Icon: Info,
      };
  }
}

export const RealtimeNotificationBell: React.FC = () => {
  const { isAuthenticated } = useAuth();
  const {
    connectionState,
    notifications,
    unreadCount,
    markAsRead,
    markAllAsRead,
    clearNotifications,
  } = useRealtime();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  if (!isAuthenticated) {
    return null;
  }

  const isLive = connectionState === 'connected';
  const statusLabel =
    connectionState === 'connected'
      ? 'Live updates connected'
      : connectionState === 'reconnecting' || connectionState === 'connecting'
      ? 'Reconnecting live updates'
      : connectionState === 'fallback'
      ? 'Standard refresh fallback active'
      : 'Updates paused';

  return (
    <div ref={containerRef} style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="btn-secondary"
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`Notifications (${unreadCount} unread, ${statusLabel})`}
        title={statusLabel}
        style={{
          position: 'relative',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '6px',
          minWidth: '38px',
          height: '36px',
          padding: unreadCount > 0 ? '0 10px' : '0 9px',
          borderRadius: 'var(--radius-full)',
          border: '1px solid var(--color-border-default)',
          backgroundColor: 'var(--color-surface-canvas)',
          color: 'var(--color-text-primary)',
          cursor: 'pointer',
          fontSize: '12px',
          fontWeight: 700,
        }}
      >
        <Bell size={15} aria-hidden="true" />
        <span
          aria-hidden="true"
          style={{
            width: '7px',
            height: '7px',
            borderRadius: '50%',
            backgroundColor: isLive ? 'var(--color-status-available)' : '#d97706',
            flexShrink: 0,
          }}
        />
        {unreadCount > 0 && (
          <span
            style={{
              minWidth: '18px',
              height: '18px',
              padding: '0 5px',
              borderRadius: 'var(--radius-full)',
              backgroundColor: 'var(--color-action-primary)',
              color: '#ffffff',
              fontSize: '11px',
              fontWeight: 800,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="In-app notifications"
          style={{
            position: 'absolute',
            right: 0,
            top: 'calc(100% + 8px)',
            width: 'min(360px, calc(100vw - 24px))',
            maxHeight: '440px',
            display: 'flex',
            flexDirection: 'column',
            backgroundColor: 'var(--color-surface-panel)',
            border: '1px solid var(--color-border-default)',
            borderRadius: 'var(--radius-lg)',
            boxShadow: 'var(--shadow-lg)',
            zIndex: 400,
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              padding: '12px 14px',
              borderBottom: '1px solid var(--color-border-default)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              backgroundColor: '#f8fafc',
            }}
          >
            <div>
              <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                Updates &amp; Notifications
              </div>
              <div
                style={{
                  fontSize: '11.5px',
                  color: isLive ? 'var(--color-status-available)' : 'var(--color-text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  marginTop: '2px',
                }}
              >
                {isLive ? <Wifi size={11} aria-hidden="true" /> : <WifiOff size={11} aria-hidden="true" />}
                <span>{statusLabel}</span>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllAsRead}
                  className="btn-secondary"
                  title="Mark all as read"
                  style={{
                    padding: '4px 8px',
                    fontSize: '11.5px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--color-border-default)',
                    backgroundColor: '#ffffff',
                    color: 'var(--color-text-secondary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    cursor: 'pointer',
                  }}
                >
                  <CheckCheck size={12} aria-hidden="true" />
                  <span>Read all</span>
                </button>
              )}
              {notifications.length > 0 && (
                <button
                  type="button"
                  onClick={clearNotifications}
                  className="btn-secondary"
                  aria-label="Clear all notifications"
                  title="Clear notifications"
                  style={{
                    padding: '4px 7px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--color-border-default)',
                    backgroundColor: '#ffffff',
                    color: 'var(--color-text-secondary)',
                    cursor: 'pointer',
                  }}
                >
                  <Trash2 size={12} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div style={{ overflowY: 'auto', flex: 1 }}>
            {notifications.length === 0 ? (
              <div
                style={{
                  padding: '28px 16px',
                  textAlign: 'center',
                  fontSize: '13px',
                  color: 'var(--color-text-secondary)',
                }}
              >
                No new notifications yet. Authorized updates will appear here automatically.
              </div>
            ) : (
              notifications.map((item) => {
                const tone = getToneStyles(item.tone);
                const ToneIcon = tone.Icon;
                return (
                  <div
                    key={item.id}
                    style={{
                      padding: '12px 14px',
                      borderBottom: '1px solid #eef3f7',
                      backgroundColor: item.read ? '#ffffff' : '#f4f9fc',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '10px',
                    }}
                  >
                    <div
                      style={{
                        width: '28px',
                        height: '28px',
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: tone.bg,
                        color: tone.color,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        marginTop: '2px',
                      }}
                      aria-hidden="true"
                    >
                      <ToneIcon size={15} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                        <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                          {item.title}
                        </span>
                        {!item.read && (
                          <span
                            aria-label="Unread"
                            style={{
                              width: '7px',
                              height: '7px',
                              borderRadius: '50%',
                              backgroundColor: 'var(--color-action-primary)',
                              flexShrink: 0,
                            }}
                          />
                        )}
                      </div>
                      <p style={{ margin: '3px 0 6px', fontSize: '12.5px', color: 'var(--color-text-secondary)', lineHeight: 1.4 }}>
                        {item.message}
                      </p>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                        <span style={{ fontSize: '11px', color: 'var(--color-text-secondary)' }}>
                          {formatTimeShort(item.timestamp)}
                        </span>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          {!item.read && (
                            <button
                              type="button"
                              onClick={() => markAsRead(item.id)}
                              style={{
                                border: 'none',
                                background: 'none',
                                color: 'var(--color-text-secondary)',
                                fontSize: '11.5px',
                                fontWeight: 600,
                                cursor: 'pointer',
                                padding: 0,
                              }}
                            >
                              Mark read
                            </button>
                          )}
                          {item.linkTo && (
                            <button
                              type="button"
                              onClick={() => {
                                markAsRead(item.id);
                                setOpen(false);
                                navigate(item.linkTo!);
                              }}
                              style={{
                                border: 'none',
                                background: 'none',
                                color: 'var(--color-action-primary)',
                                fontSize: '11.5px',
                                fontWeight: 700,
                                cursor: 'pointer',
                                padding: 0,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                              }}
                            >
                              <span>View</span>
                              <ArrowRight size={11} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const RealtimeToastRegion: React.FC = () => {
  const { isAuthenticated } = useAuth();
  const { toasts, dismissToast, markAsRead } = useRealtime();
  const navigate = useNavigate();

  if (!isAuthenticated || toasts.length === 0) {
    return null;
  }

  return (
    <div
      aria-live="polite"
      aria-label="Live activity notifications"
      style={{
        position: 'fixed',
        bottom: '16px',
        left: '16px',
        zIndex: 270,
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        width: 'min(380px, calc(100vw - 32px))',
        pointerEvents: 'none',
      }}
    >
      {toasts.map((item) => {
        const tone = getToneStyles(item.tone);
        const ToneIcon = tone.Icon;
        return (
          <div
            key={item.id}
            role="status"
            className="card animate-toast-in"
            style={{
              pointerEvents: 'auto',
              backgroundColor: 'var(--color-surface-panel)',
              border: `1px solid ${tone.border}`,
              borderLeft: `5px solid ${tone.color}`,
              borderRadius: 'var(--radius-lg)',
              boxShadow: 'var(--shadow-lg)',
              padding: '12px 14px',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '10px',
            }}
          >
            <div
              style={{
                width: '30px',
                height: '30px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: tone.bg,
                color: tone.color,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
              aria-hidden="true"
            >
              <ToneIcon size={16} />
            </div>

            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                {item.title}
              </div>
              <p style={{ margin: '2px 0 6px', fontSize: '12.5px', color: 'var(--color-text-secondary)', lineHeight: 1.4 }}>
                {item.message}
              </p>
              {item.linkTo && (
                <button
                  type="button"
                  onClick={() => {
                    markAsRead(item.id);
                    dismissToast(item.id);
                    navigate(item.linkTo!);
                  }}
                  style={{
                    border: 'none',
                    background: 'none',
                    color: 'var(--color-action-primary)',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    padding: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <span>Open update</span>
                  <ArrowRight size={12} aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => dismissToast(item.id)}
              aria-label={`Dismiss ${item.title}`}
              style={{
                border: 'none',
                background: 'none',
                color: 'var(--color-text-secondary)',
                cursor: 'pointer',
                padding: '2px',
                flexShrink: 0,
              }}
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
