// backend/src/routes/savedMedicineRoutes.ts
import { Router } from 'express';
import {
  getSavedMedicines,
  saveMedicine,
  removeSavedMedicine,
} from '../controllers/savedMedicineController';
import { requireAuth, AuthRequest } from '../middleware/auth';

export const savedMedicineRouter = Router();

savedMedicineRouter.use((req, res, next) => requireAuth(req as AuthRequest, res, next));

savedMedicineRouter.get('/', (req, res, next) => getSavedMedicines(req as AuthRequest, res, next));
savedMedicineRouter.post('/', (req, res, next) => saveMedicine(req as AuthRequest, res, next));
savedMedicineRouter.delete('/:medicineId', (req, res, next) => removeSavedMedicine(req as AuthRequest, res, next));
