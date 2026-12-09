// frontend/src/app/RealtimeProvider.tsx
import React, { useEffect, useRef, useState, useCallback, useMemo, type ReactNode } from 'react';
import { useAuth } from './useAuth';
import { isMockApiEnabled } from '../services/pharmacyService';
import { PHARMACY_STATUS_UPDATED_EVENT } from '../services/stockReminderService';
import {
  RealtimeStreamClient,
  type RealtimeConnectionState,
  type RealtimeEventEnvelope,
  type RealtimeEventName,
} from '../services/realtimeClient';
import {
  RealtimeContext,
  type RealtimeNotificationItem,
  type RealtimeEventListener,
  type RealtimeReconnectListener,
} from './RealtimeContext';
import {
  buildNotificationFromEnvelope,
  REALTIME_EVENT_CUSTOM_NAME,
  REALTIME_RECONNECTED_CUSTOM_NAME,
} from './realtimeNotifications';
import type { Role } from '../types/pharmacy';

const MAX_NOTIFICATIONS = 30;
const TOAST_TTL_MS = 7000;

interface ScopedNotificationState {
  ownerId: string | null;
  items: RealtimeNotificationItem[];
}

export const RealtimeProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user, token, isAuthenticated } = useAuth();
  const activeOwnerId = isAuthenticated && user && token ? user.id : null;
  const mockMode = isMockApiEnabled();

  const [streamState, setStreamState] = useState<RealtimeConnectionState>('idle');
  const [notificationState, setNotificationState] = useState<ScopedNotificationState>({
    ownerId: null,
    items: [],
  });
  const [toastState, setToastState] = useState<ScopedNotificationState>({
    ownerId: null,
    items: [],
  });

  const listenersRef = useRef<Map<string, Set<RealtimeEventListener>>>(new Map());
  const reconnectListenersRef = useRef<Set<RealtimeReconnectListener>>(new Set());
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const userRoleRef = useRef<Role | undefined>(user?.role);
  const activeOwnerIdRef = useRef<string | null>(activeOwnerId);

  useEffect(() => {
    userRoleRef.current = user?.role;
    activeOwnerIdRef.current = activeOwnerId;
  }, [user?.role, activeOwnerId]);

  const notifications = useMemo(
    () => (activeOwnerId && notificationState.ownerId === activeOwnerId ? notificationState.items : []),
    [activeOwnerId, notificationState]
  );

  const toasts = useMemo(
    () => (activeOwnerId && toastState.ownerId === activeOwnerId ? toastState.items : []),
    [activeOwnerId, toastState]
  );

  const connectionState: RealtimeConnectionState = mockMode ? 'fallback' : streamState;

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToastState((prev) => ({
      ...prev,
      items: prev.items.filter((item) => item.id !== id),
    }));
  }, []);

  const pushNotification = useCallback((item: RealtimeNotificationItem) => {
    const ownerId = activeOwnerIdRef.current;
    if (!ownerId) return;

    setNotificationState((prev) => {
      const base = prev.ownerId === ownerId ? prev.items : [];
      if (base.some((existing) => existing.id === item.id)) {
        return prev;
      }
      return {
        ownerId,
        items: [item, ...base].slice(0, MAX_NOTIFICATIONS),
      };
    });

    setToastState((prev) => {
      const base = prev.ownerId === ownerId ? prev.items : [];
      if (base.some((existing) => existing.id === item.id)) {
        return prev;
      }
      return {
        ownerId,
        items: [item, ...base].slice(0, 4),
      };
    });

    if (!toastTimersRef.current.has(item.id)) {
      const timer = setTimeout(() => {
        toastTimersRef.current.delete(item.id);
        setToastState((prev) => ({
          ...prev,
          items: prev.items.filter((t) => t.id !== item.id),
        }));
      }, TOAST_TTL_MS);
      toastTimersRef.current.set(item.id, timer);
    }
  }, []);

  const dispatchEnvelope = useCallback(
    (envelope: RealtimeEventEnvelope) => {
      const wildcardListeners = listenersRef.current.get('*');
      if (wildcardListeners) {
        wildcardListeners.forEach((fn) => fn(envelope));
      }
      const typedListeners = listenersRef.current.get(envelope.event);
      if (typedListeners) {
        typedListeners.forEach((fn) => fn(envelope));
      }

      if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
        window.dispatchEvent(new CustomEvent(REALTIME_EVENT_CUSTOM_NAME, { detail: envelope }));
        if (envelope.event === 'reservation.created') {
          window.dispatchEvent(
            new CustomEvent('medifind:reservation_created', { detail: envelope.data })
          );
        } else if (envelope.event === 'reservation.updated') {
          window.dispatchEvent(
            new CustomEvent('medifind:reservation_updated', { detail: envelope.data })
          );
        } else if (
          envelope.event === 'pharmacy_application.status_changed' ||
          envelope.event === 'pharmacy.status_changed'
        ) {
          window.dispatchEvent(new CustomEvent(PHARMACY_STATUS_UPDATED_EVENT));
        }
      }

      if (activeOwnerIdRef.current) {
        const notification = buildNotificationFromEnvelope(envelope, userRoleRef.current);
        if (notification) {
          pushNotification(notification);
        }
      }
    },
    [pushNotification]
  );

  useEffect(() => {
    const timersMap = toastTimersRef.current;
    if (mockMode) {
      timersMap.forEach((t) => clearTimeout(t));
      timersMap.clear();
      return;
    }

    const usePublicStream = !activeOwnerId || !token;
    const client = new RealtimeStreamClient({
      getToken: () =>
        typeof localStorage !== 'undefined' ? localStorage.getItem('token') : token,
      publicStream: usePublicStream,
      baseUrl: import.meta.env?.VITE_API_BASE_URL,
      onStateChange: (next) => setStreamState(next),
      onEvent: (envelope) => dispatchEnvelope(envelope),
      onReconnect: (info) => {
        reconnectListenersRef.current.forEach((fn) => fn(info));
        if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
          window.dispatchEvent(new CustomEvent(REALTIME_RECONNECTED_CUSTOM_NAME, { detail: info }));
        }
      },
    });

    client.start();

    const handleOnline = () => {
      client.triggerImmediateReconnect();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
    }

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
      }
      client.stop();
      timersMap.forEach((t) => clearTimeout(t));
      timersMap.clear();
    };
  }, [activeOwnerId, token, mockMode, dispatchEnvelope]);

  const markAsRead = useCallback((id: string) => {
    setNotificationState((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.id === id ? { ...item, read: true } : item)),
    }));
  }, []);

  const markAllAsRead = useCallback(() => {
    setNotificationState((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.read ? item : { ...item, read: true })),
    }));
  }, []);

  const clearNotifications = useCallback(() => {
    setNotificationState((prev) => ({ ...prev, items: [] }));
    setToastState((prev) => ({ ...prev, items: [] }));
    toastTimersRef.current.forEach((t) => clearTimeout(t));
    toastTimersRef.current.clear();
  }, []);

  const subscribe = useCallback(
    (
      events: RealtimeEventName | RealtimeEventName[] | '*',
      listener: RealtimeEventListener
    ) => {
      const keys = events === '*' ? ['*'] : Array.isArray(events) ? events : [events];
      for (const key of keys) {
        let set = listenersRef.current.get(key);
        if (!set) {
          set = new Set();
          listenersRef.current.set(key, set);
        }
        set.add(listener);
      }
      return () => {
        for (const key of keys) {
          const set = listenersRef.current.get(key);
          if (set) {
            set.delete(listener);
            if (set.size === 0) {
              listenersRef.current.delete(key);
            }
          }
        }
      };
    },
    []
  );

  const subscribeReconnect = useCallback((listener: RealtimeReconnectListener) => {
    reconnectListenersRef.current.add(listener);
    return () => {
      reconnectListenersRef.current.delete(listener);
    };
  }, []);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const unreadReservationsCount = useMemo(
    () => notifications.filter((n) => !n.read && n.category === 'reservation').length,
    [notifications]
  );

  const unreadApplicationsCount = useMemo(
    () => notifications.filter((n) => !n.read && n.category === 'application').length,
    [notifications]
  );

  const value = useMemo(
    () => ({
      connectionState,
      isRealtimeConnected: connectionState === 'connected',
      isFallbackActive: connectionState === 'fallback' || connectionState === 'reconnecting',
      notifications,
      toasts,
      unreadCount,
      unreadReservationsCount,
      unreadApplicationsCount,
      markAsRead,
      markAllAsRead,
      clearNotifications,
      dismissToast,
      subscribe,
      subscribeReconnect,
    }),
    [
      connectionState,
      notifications,
      toasts,
      unreadCount,
      unreadReservationsCount,
      unreadApplicationsCount,
      markAsRead,
      markAllAsRead,
      clearNotifications,
      dismissToast,
      subscribe,
      subscribeReconnect,
    ]
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
};
