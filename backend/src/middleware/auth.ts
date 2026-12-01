// backend/src/middleware/auth.ts
import { Request, Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import { verifyToken } from '../utils/jwt';
import { AuthorizationError } from '../auth/ownership';
import { isFailClosedEnvironment, normalizeNodeEnv } from '../config/env';
import { isDatabaseConnected } from '../config/database';
import { User } from '../models/User';
import { assertUserCanAuthenticate } from '../utils/accountSecurity';

export interface AuthRequest extends Request {
  user?: any;
}

/**
 * Enforces mandatory JWT authentication
 */
export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      success: false,
      error: {
        code: 'UNAUTHORIZED',
        message: 'Authentication token missing or invalid format.',
      },
    });
    return;
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = verifyToken(token) as any;
    const nodeEnv = normalizeNodeEnv(process.env.NODE_ENV);
    if (nodeEnv === 'production' && decoded?.isDemo === true) {
      res.status(403).json({
        success: false,
        error: {
          code: 'DEMO_ACCOUNT_FORBIDDEN',
          message: 'Demo accounts cannot authenticate in production.',
        },
      });
      return;
    }

    const userId = String(decoded?.userId || '').trim();
    if (userId && isDatabaseConnected() && Types.ObjectId.isValid(userId)) {
      const dbUser = await User.findById(userId)
        .select('status isSynthetic isDemoData demoSeedBatchId demoExpiresAt tokenVersion email role')
        .lean();
      if (dbUser) {
        try {
          assertUserCanAuthenticate(dbUser, nodeEnv);
        } catch (authErr) {
          if (authErr instanceof AuthorizationError) {
            res.status(authErr.status).json({
              success: false,
              error: { code: authErr.code, message: authErr.message },
            });
            return;
          }
          throw authErr;
        }
        const tokenVer = typeof decoded.tokenVersion === 'number' ? decoded.tokenVersion : 0;
        const userVer = typeof dbUser.tokenVersion === 'number' ? dbUser.tokenVersion : 0;
        if (tokenVer < userVer) {
          res.status(401).json({
            success: false,
            error: {
              code: 'SESSION_REVOKED',
              message: 'Your session has been revoked. Please sign in again.',
            },
          });
          return;
        }
      } else if (isFailClosedEnvironment()) {
        res.status(401).json({
          success: false,
          error: {
            code: 'UNAUTHORIZED',
            message: 'Invalid or revoked authentication session.',
          },
        });
        return;
      }
    }

    req.user = decoded;
    next();
  } catch {
    res.status(401).json({
      success: false,
      error: {
        code: 'INVALID_TOKEN',
        message: 'Token verification failed or expired.',
      },
    });
  }
};
