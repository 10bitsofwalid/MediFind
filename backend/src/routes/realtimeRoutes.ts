// backend/src/routes/realtimeRoutes.ts
import { Router } from 'express';
import { requireAuth } from '../middleware/authMiddleware';
import { streamRealtimeEventsHandler } from '../controllers/realtimeController';

const realtimeRouter = Router();

realtimeRouter.get('/stream', requireAuth, streamRealtimeEventsHandler);

export default realtimeRouter;
