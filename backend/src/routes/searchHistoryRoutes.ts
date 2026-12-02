// backend/src/routes/searchHistoryRoutes.ts
import { Router } from 'express';
import {
  getSearchHistory,
  recordSearchHistory,
  deleteSearchHistoryEntry,
  clearSearchHistory,
} from '../controllers/searchHistoryController';
import { requireAuth, AuthRequest } from '../middleware/auth';

export const searchHistoryRouter = Router();

searchHistoryRouter.use((req, res, next) => requireAuth(req as AuthRequest, res, next));

searchHistoryRouter.get('/', (req, res, next) => getSearchHistory(req as AuthRequest, res, next));
searchHistoryRouter.post('/', (req, res, next) => recordSearchHistory(req as AuthRequest, res, next));
searchHistoryRouter.delete('/', (req, res, next) => clearSearchHistory(req as AuthRequest, res, next));
searchHistoryRouter.delete('/:id', (req, res, next) => deleteSearchHistoryEntry(req as AuthRequest, res, next));
