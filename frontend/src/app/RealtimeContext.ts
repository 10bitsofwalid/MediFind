// frontend/src/app/RealtimeContext.ts
import { createContext } from 'react';
import type {
  RealtimeConnectionState,
  RealtimeEventEnvelope,
  RealtimeEventName,
} from '../services/realtimeClient';

export type NotificationCategory =
  | 'application'
  | 'reservation'
  | 'inventory'
  | 'report'
  | 'pharmacy'
  | 'system';

export interface RealtimeNotificationItem {
  id: string;
  event: RealtimeEventName;
  category: NotificationCategory;
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  linkTo?: string;
  tone: 'info' | 'success' | 'warning' | 'danger';
}

export type RealtimeEventListener = (envelope: RealtimeEventEnvelope) => void;
export type RealtimeReconnectListener = (info: { replayTruncated: boolean }) => void;

export interface RealtimeContextValue {
  connectionState: RealtimeConnectionState;
  isRealtimeConnected: boolean;
  isFallbackActive: boolean;
  notifications: RealtimeNotificationItem[];
  toasts: RealtimeNotificationItem[];
  unreadCount: number;
  unreadReservationsCount: number;
  unreadApplicationsCount: number;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
  clearNotifications: () => void;
  dismissToast: (id: string) => void;
  subscribe: (
    events: RealtimeEventName | RealtimeEventName[] | '*',
    listener: RealtimeEventListener
  ) => () => void;
  subscribeReconnect: (listener: RealtimeReconnectListener) => () => void;
}

export const RealtimeContext = createContext<RealtimeContextValue | undefined>(undefined);
