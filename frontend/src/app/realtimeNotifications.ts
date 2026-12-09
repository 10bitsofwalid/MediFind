// frontend/src/app/realtimeNotifications.ts
import type { RealtimeEventEnvelope } from '../services/realtimeClient';
import type { RealtimeNotificationItem } from './RealtimeContext';
import type { Role } from '../types/pharmacy';

export const REALTIME_EVENT_CUSTOM_NAME = 'medifind:realtime_event';
export const REALTIME_RECONNECTED_CUSTOM_NAME = 'medifind:realtime_reconnected';

export function buildNotificationFromEnvelope(
  envelope: RealtimeEventEnvelope,
  role: Role | undefined
): RealtimeNotificationItem | null {
  const data = envelope.data || {};
  const pharmacyName =
    typeof data.pharmacyName === 'string' && data.pharmacyName.trim()
      ? data.pharmacyName.trim()
      : 'Pharmacy';
  const medicineName =
    typeof data.medicineName === 'string' && data.medicineName.trim()
      ? data.medicineName.trim()
      : 'Medicine';

  switch (envelope.event) {
    case 'pharmacy_application.submitted': {
      if (role !== 'ADMIN') return null;
      const appId = typeof data.applicationId === 'string' ? data.applicationId : envelope.resourceId;
      const isResubmit = Boolean(data.resubmitted);
      return {
        id: envelope.id,
        event: envelope.event,
        category: 'application',
        title: isResubmit ? 'Application Resubmitted' : 'New Pharmacy Application',
        message: `"${pharmacyName}" ${isResubmit ? 'resubmitted' : 'submitted'} an application for verification review.`,
        timestamp: envelope.timestamp,
        read: false,
        linkTo: `/admin/verification?id=${encodeURIComponent(appId)}`,
        tone: 'info',
      };
    }

    case 'pharmacy_application.updated': {
      if (role !== 'ADMIN') return null;
      const appId = typeof data.applicationId === 'string' ? data.applicationId : envelope.resourceId;
      return {
        id: envelope.id,
        event: envelope.event,
        category: 'application',
        title: 'Pharmacy Application Updated',
        message: `"${pharmacyName}" updated their application details for review.`,
        timestamp: envelope.timestamp,
        read: false,
        linkTo: `/admin/verification?id=${encodeURIComponent(appId)}`,
        tone: 'info',
      };
    }

    case 'pharmacy_application.withdrawn': {
      if (role !== 'ADMIN') return null;
      return {
        id: envelope.id,
        event: envelope.event,
        category: 'application',
        title: 'Application Withdrawn',
        message: `"${pharmacyName}" withdrew their pending application.`,
        timestamp: envelope.timestamp,
        read: false,
        linkTo: '/admin/verification',
        tone: 'warning',
      };
    }

    case 'pharmacy_application.status_changed': {
      if (role !== 'PHARMACY') return null;
      const status = typeof data.status === 'string' ? data.status : 'pending';
      if (status === 'verified') {
        return {
          id: envelope.id,
          event: envelope.event,
          category: 'application',
          title: 'Pharmacy Application Approved',
          message: `"${pharmacyName}" is now verified. Inventory and pickup holds are unlocked.`,
          timestamp: envelope.timestamp,
          read: false,
          linkTo: '/pharmacy/dashboard',
          tone: 'success',
        };
      }
      if (status === 'rejected') {
        return {
          id: envelope.id,
          event: envelope.event,
          category: 'application',
          title: 'Application Needs Updates',
          message: `"${pharmacyName}" was not approved. Review the administrator reason and resubmit.`,
          timestamp: envelope.timestamp,
          read: false,
          linkTo: '/pharmacy/dashboard',
          tone: 'danger',
        };
      }
      if (status === 'suspended') {
        return {
          id: envelope.id,
          event: envelope.event,
          category: 'application',
          title: 'Pharmacy Listing Suspended',
          message: `"${pharmacyName}" was suspended. Check your dashboard for compliance details.`,
          timestamp: envelope.timestamp,
          read: false,
          linkTo: '/pharmacy/dashboard',
          tone: 'danger',
        };
      }
      return {
        id: envelope.id,
        event: envelope.event,
        category: 'application',
        title: 'Application Status Updated',
        message: `"${pharmacyName}" status returned to pending review.`,
        timestamp: envelope.timestamp,
        read: false,
        linkTo: '/pharmacy/dashboard',
        tone: 'info',
      };
    }

    case 'reservation.created': {
      if (role === 'PHARMACY') {
        const qty = typeof data.quantity === 'number' ? data.quantity : 1;
        return {
          id: envelope.id,
          event: envelope.event,
          category: 'reservation',
          title: 'New Pickup Hold Request',
          message: `Incoming hold for ${medicineName} (${qty} unit${qty === 1 ? '' : 's'}). Review and confirm in Pickup Holds.`,
          timestamp: envelope.timestamp,
          read: false,
          linkTo: '/pharmacy/reservations',
          tone: 'info',
        };
      }
      return null;
    }

    case 'reservation.updated': {
      const status = typeof data.status === 'string' ? data.status : '';
      const reason = typeof data.reason === 'string' && data.reason.trim() ? data.reason.trim() : '';
      if (role === 'CUSTOMER') {
        if (status === 'confirmed') {
          return {
            id: envelope.id,
            event: envelope.event,
            category: 'reservation',
            title: 'Pickup Hold Confirmed',
            message: `${pharmacyName} confirmed your hold for ${medicineName} as ready for pickup (subject to counter verification).`,
            timestamp: envelope.timestamp,
            read: false,
            linkTo: '/profile',
            tone: 'success',
          };
        }
        if (status === 'collected') {
          return {
            id: envelope.id,
            event: envelope.event,
            category: 'reservation',
            title: 'Pickup Completed',
            message: `Your hold for ${medicineName} at ${pharmacyName} was marked collected.`,
            timestamp: envelope.timestamp,
            read: false,
            linkTo: '/profile',
            tone: 'success',
          };
        }
        if (status === 'cancelled') {
          return {
            id: envelope.id,
            event: envelope.event,
            category: 'reservation',
            title: 'Pickup Hold Released',
            message: `Your hold for ${medicineName} at ${pharmacyName} was cancelled${reason ? `: ${reason}` : '.'}`,
            timestamp: envelope.timestamp,
            read: false,
            linkTo: '/profile',
            tone: 'warning',
          };
        }
        if (status === 'expired') {
          return {
            id: envelope.id,
            event: envelope.event,
            category: 'reservation',
            title: 'Pickup Hold Expired',
            message: `Your hold for ${medicineName} at ${pharmacyName} expired before pickup.`,
            timestamp: envelope.timestamp,
            read: false,
            linkTo: '/profile',
            tone: 'warning',
          };
        }
      }
      if (role === 'PHARMACY') {
        if (status === 'cancelled') {
          return {
            id: envelope.id,
            event: envelope.event,
            category: 'reservation',
            title: 'Pickup Hold Cancelled',
            message: `Hold for ${medicineName} was cancelled${reason ? ` (${reason})` : '.'}`,
            timestamp: envelope.timestamp,
            read: false,
            linkTo: '/pharmacy/reservations',
            tone: 'warning',
          };
        }
        if (status === 'expired') {
          return {
            id: envelope.id,
            event: envelope.event,
            category: 'reservation',
            title: 'Pickup Hold Expired',
            message: `Hold for ${medicineName} expired and held stock was restored.`,
            timestamp: envelope.timestamp,
            read: false,
            linkTo: '/pharmacy/reservations',
            tone: 'info',
          };
        }
      }
      return null;
    }

    case 'stock_report.created': {
      if (role === 'PHARMACY') {
        return {
          id: envelope.id,
          event: envelope.event,
          category: 'report',
          title: 'Customer Availability Report',
          message: `A customer flagged ${medicineName} availability. Please check shelf stock.`,
          timestamp: envelope.timestamp,
          read: false,
          linkTo: '/pharmacy/dashboard',
          tone: 'warning',
        };
      }
      if (role === 'ADMIN') {
        return {
          id: envelope.id,
          event: envelope.event,
          category: 'report',
          title: 'New Discrepancy Report',
          message: `Availability discrepancy reported for ${medicineName} at ${pharmacyName}.`,
          timestamp: envelope.timestamp,
          read: false,
          linkTo: '/admin/reports',
          tone: 'warning',
        };
      }
      return null;
    }

    case 'stock_report.updated': {
      if (role === 'CUSTOMER' || role === 'PHARMACY') {
        const status = typeof data.status === 'string' ? data.status : 'updated';
        return {
          id: envelope.id,
          event: envelope.event,
          category: 'report',
          title: 'Availability Report Updated',
          message: `Report for ${medicineName} was marked ${status.replace(/_/g, ' ')}.`,
          timestamp: envelope.timestamp,
          read: false,
          linkTo: role === 'CUSTOMER' ? '/profile' : '/pharmacy/dashboard',
          tone: 'info',
        };
      }
      return null;
    }

    case 'inventory.updated': {
      if (role === 'PHARMACY' && data.status === 'unverified') {
        return {
          id: envelope.id,
          event: envelope.event,
          category: 'inventory',
          title: 'Stock Flagged Unverified',
          message: `${medicineName} was flagged unverified after multiple customer reports. Please reconfirm shelf stock.`,
          timestamp: envelope.timestamp,
          read: false,
          linkTo: '/pharmacy/dashboard',
          tone: 'warning',
        };
      }
      return null;
    }

    case 'restock_alert.triggered': {
      if (role !== 'CUSTOMER') return null;
      return {
        id: envelope.id,
        event: envelope.event,
        category: 'inventory',
        title: 'Medicine Restocked Nearby',
        message: `${medicineName} was reported available at ${pharmacyName}.`,
        timestamp: envelope.timestamp,
        read: false,
        linkTo: `/search?q=${encodeURIComponent(medicineName)}`,
        tone: 'success',
      };
    }

    case 'privacy_request.created': {
      if (role !== 'ADMIN') return null;
      const reqType =
        typeof data.requestType === 'string'
          ? data.requestType.replace(/_/g, ' ')
          : 'privacy';
      const requesterName =
        typeof data.requesterName === 'string' && data.requesterName.trim()
          ? data.requesterName.trim()
          : 'A user';
      return {
        id: envelope.id,
        event: envelope.event,
        category: 'system',
        title: 'New Privacy Request',
        message: `${requesterName} submitted a ${reqType} request for review.`,
        timestamp: envelope.timestamp,
        read: false,
        linkTo: '/admin/privacy-requests',
        tone: 'info',
      };
    }

    case 'privacy_request.updated': {
      if (role !== 'CUSTOMER') return null;
      const status = typeof data.status === 'string' ? data.status.replace(/_/g, ' ') : 'updated';
      const reqType =
        typeof data.requestType === 'string'
          ? data.requestType.replace(/_/g, ' ')
          : 'privacy';
      return {
        id: envelope.id,
        event: envelope.event,
        category: 'system',
        title: 'Privacy Request Updated',
        message: `Your ${reqType} request status was updated to ${status}.`,
        timestamp: envelope.timestamp,
        read: false,
        linkTo: '/profile',
        tone: 'info',
      };
    }

    case 'review.updated': {
      if (role === 'PHARMACY' && data.action === 'created') {
        const rating = typeof data.rating === 'number' ? data.rating : null;
        return {
          id: envelope.id,
          event: envelope.event,
          category: 'pharmacy',
          title: 'New Customer Review',
          message: rating
            ? `A customer posted a ${rating}/5 review on your pharmacy profile.`
            : 'A customer posted a new review on your pharmacy profile.',
          timestamp: envelope.timestamp,
          read: false,
          linkTo: '/pharmacy/profile',
          tone: 'info',
        };
      }
      return null;
    }

    case 'settings.updated': {
      if (role === 'PHARMACY') {
        return {
          id: envelope.id,
          event: envelope.event,
          category: 'system',
          title: 'Platform Thresholds Updated',
          message: 'Freshness and reservation hold thresholds were updated by an administrator.',
          timestamp: envelope.timestamp,
          read: false,
          linkTo: '/pharmacy/dashboard',
          tone: 'info',
        };
      }
      return null;
    }

    default:
      return null;
  }
}
