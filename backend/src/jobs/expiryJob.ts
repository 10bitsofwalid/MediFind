import { reservationService } from '../services/reservationService';
import { sanitizeConnectionError } from '../config/env';
import { isDatabaseConnected } from '../config/database';

export const runReservationExpiryCheck = async (): Promise<number> => {
  try {
    if (!isDatabaseConnected() && process.env.NODE_ENV !== 'test') {
      return 0;
    }
    const count = await reservationService.sweepExpiredReservations();
    if (count > 0 && process.env.NODE_ENV !== 'test') {
      console.log('[ExpiryJob] Swept ' + count + ' expired customer reservations.');
    }
    return count;
  } catch (err) {
    console.error('[ExpiryJob] Error sweeping expired reservations:', sanitizeConnectionError(err));
    return 0;
  }
};