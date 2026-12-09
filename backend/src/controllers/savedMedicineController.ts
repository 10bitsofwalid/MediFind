// backend/src/controllers/savedMedicineController.ts
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth';
import { savedMedicineService } from '../services/savedMedicineService';
import { publishRealtimeEvent } from '../realtime/realtimeService';

export const getSavedMedicines = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const customerId = req.user?.userId;
    const list = await savedMedicineService.getSavedMedicines(customerId);
    res.status(200).json({ success: true, count: list.length, data: list });
  } catch (err) {
    next(err);
  }
};

export const saveMedicine = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const customerId = req.user?.userId;
    const { medicineId, medicineName, genericName, strength, form } = req.body || {};
    const saved = await savedMedicineService.saveMedicine(customerId, {
      medicineId,
      medicineName,
      genericName,
      strength,
      form,
    });
    publishRealtimeEvent({
      event: 'saved_medicine.updated',
      resourceId: saved.id,
      resourceType: 'account',
      data: {
        medicineId: saved.medicineId,
        medicineName: saved.medicineName,
        action: 'saved',
      },
      target: {
        userIds: [String(customerId)],
      },
    });
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    if (err?.status) {
      res.status(err.status).json({
        success: false,
        error: {
          code: err.status === 409 ? 'DUPLICATE_SAVED_MEDICINE' : 'VALIDATION_ERROR',
          message: err.message,
        },
      });
      return;
    }
    next(err);
  }
};

export const removeSavedMedicine = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const customerId = req.user?.userId;
    const rawId = req.params.medicineId;
    const medicineId = Array.isArray(rawId) ? rawId[0] : rawId;
    await savedMedicineService.removeSavedMedicine(customerId, medicineId);
    publishRealtimeEvent({
      event: 'saved_medicine.updated',
      resourceId: String(medicineId),
      resourceType: 'account',
      data: {
        medicineId: String(medicineId),
        action: 'removed',
      },
      target: {
        userIds: [String(customerId)],
      },
    });
    res.status(200).json({ success: true, message: 'Removed from saved medicines.' });
  } catch (err: any) {
    if (err?.status) {
      res.status(err.status).json({
        success: false,
        error: {
          code: err.status === 404 ? 'NOT_FOUND' : 'BAD_REQUEST',
          message: err.message,
        },
      });
      return;
    }
    next(err);
  }
};
