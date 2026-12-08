import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth';
import { reservationService } from '../services/reservationService';

export const createReservation = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const customerId = req.user?.userId;
    if (!customerId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } });
      return;
    }

    const { pharmacyId, medicineId, quantity, customerName, customerPhone, notes } = req.body;
    if (!pharmacyId || !medicineId) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'pharmacyId and medicineId are required.' } });
      return;
    }

    const reservation = await reservationService.createReservation({
      customerId,
      pharmacyId,
      medicineId,
      quantity,
      customerName: typeof customerName === 'string' ? customerName : undefined,
      customerPhone: typeof customerPhone === 'string' ? customerPhone : undefined,
      notes: typeof notes === 'string' ? notes : undefined,
    });

    res.status(201).json({ success: true, data: reservation });
  } catch (err: any) {
    if (err.status) {
      res.status(err.status).json({ success: false, error: { code: err.status === 429 ? 'LIMIT_EXCEEDED' : err.status === 409 ? 'OUT_OF_STOCK' : 'BAD_REQUEST', message: err.message } });
      return;
    }
    next(err);
  }
};

export const getMyReservations = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const customerId = req.user?.userId;
    if (!customerId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } });
      return;
    }

    const list = await reservationService.getCustomerReservations(customerId);
    res.status(200).json({ success: true, count: list.length, data: list });
  } catch (err) {
    next(err);
  }
};

export const cancelReservation = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const customerId = req.user?.userId;
    if (!customerId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } });
      return;
    }

    const reservationId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const { reason } = req.body;

    const result = await reservationService.cancelReservation(customerId, reservationId, reason);
    res.status(200).json({ success: true, message: 'Reservation cancelled successfully.', data: result });
  } catch (err: any) {
    if (err.status) {
      res.status(err.status).json({ success: false, error: { code: err.status === 404 ? 'NOT_FOUND' : 'BAD_REQUEST', message: err.message } });
      return;
    }
    next(err);
  }
};

export const collectReservation = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const customerId = req.user?.userId;
    if (!customerId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } });
      return;
    }

    const reservationId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const result = await reservationService.collectReservation(customerId, reservationId);
    res.status(200).json({ success: true, message: 'Reservation marked as collected.', data: result });
  } catch (err: any) {
    if (err.status) {
      res.status(err.status).json({ success: false, error: { code: err.status === 404 ? 'NOT_FOUND' : 'BAD_REQUEST', message: err.message } });
      return;
    }
    next(err);
  }
};

// ============================================================================
// Pharmacy Owner Reservation Queue Handlers
// ============================================================================

export async function getOwnerReservationsHandler(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const ownerId = req.user!.userId;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const result = await reservationService.getPharmacyReservations(ownerId, { status, q });
    res.status(200).json({
      data: result.reservations,
      summary: result.summary,
    });
  } catch (err) {
    next(err);
  }
}

export async function confirmOwnerReservationHandler(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const ownerId = req.user!.userId;
    const reservationId = Array.isArray(req.params.reservationId)
      ? req.params.reservationId[0]
      : req.params.reservationId;
    const updated = await reservationService.confirmOwnerReservation(ownerId, String(reservationId));
    res.status(200).json({ data: updated, message: 'Hold confirmed and marked ready for pickup.' });
  } catch (err) {
    next(err);
  }
}

export async function collectOwnerReservationHandler(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const ownerId = req.user!.userId;
    const reservationId = Array.isArray(req.params.reservationId)
      ? req.params.reservationId[0]
      : req.params.reservationId;
    const pickupCode = typeof req.body?.pickupCode === 'string' ? req.body.pickupCode : undefined;
    const updated = await reservationService.collectOwnerReservation(
      ownerId,
      String(reservationId),
      pickupCode,
      req.user?.name
    );
    res.status(200).json({ data: updated, message: 'Pickup verified and reservation marked collected.' });
  } catch (err) {
    next(err);
  }
}

export async function releaseOwnerReservationHandler(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const ownerId = req.user!.userId;
    const reservationId = Array.isArray(req.params.reservationId)
      ? req.params.reservationId[0]
      : req.params.reservationId;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    const updated = await reservationService.releaseOwnerReservation(
      ownerId,
      String(reservationId),
      reason
    );
    res.status(200).json({ data: updated, message: 'Reservation hold released.' });
  } catch (err) {
    next(err);
  }
}