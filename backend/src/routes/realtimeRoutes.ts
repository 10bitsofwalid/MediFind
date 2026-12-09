// backend/src/routes/realtimeRoutes.ts
import { Router } from 'express';
import { requireAuth } from '../middleware/authMiddleware';
import {
  streamRealtimeEventsHandler,
  streamPublicRealtimeEventsHandler,
} from '../controllers/realtimeController';

const realtimeRouter = Router();

realtimeRouter.get('/stream', requireAuth, streamRealtimeEventsHandler);
realtimeRouter.get('/public-stream', streamPublicRealtimeEventsHandler);

export default realtimeRouter;
