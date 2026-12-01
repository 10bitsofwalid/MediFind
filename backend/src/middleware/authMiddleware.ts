// backend/src/middleware/authMiddleware.ts
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import { AuthorizationError, AuthenticatedUserContext, assertPharmacyRole, assertAdminRole } from '../auth/ownership';
import { getJwtSecret, isFailClosedEnvironment, normalizeNodeEnv } from '../config/env';
import { isDatabaseConnected } from '../config/database';
import { User } from '../models/User';
import { assertUserCanAuthenticate } from '../utils/accountSecurity';

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUserContext;
    }
  }
}

/**
 * Extracts and verifies authentication credential from Bearer Authorization header.
 * Attaches authoritative server user context to req.user.
 */
export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AuthorizationError(
        'Authentication required. Bearer token missing or expired.',
        'UNAUTHORIZED',
        401
      );
    }

    const token = authHeader.substring(7).trim();
    if (!token) {
      throw new AuthorizationError(
        'Authentication required. Bearer token missing or expired.',
        'UNAUTHORIZED',
        401
      );
    }

    let payload: any = null;
    const failClosed = isFailClosedEnvironment();
    const nodeEnv = normalizeNodeEnv(process.env.NODE_ENV);
    const secret = getJwtSecret();

    try {
      payload = jwt.verify(token, secret);
    } catch (verifyErr: any) {
      if (verifyErr?.name === 'TokenExpiredError') {
        throw new AuthorizationError(
          'Your session has expired. Please sign in again.',
          'SESSION_EXPIRED',
          401
        );
      }

      throw new AuthorizationError(
        'Invalid or expired authentication token.',
        'UNAUTHORIZED',
        401
      );
    }

    if (!payload || typeof payload !== 'object') {
      throw new AuthorizationError(
        'Invalid or expired authentication token.',
        'UNAUTHORIZED',
        401
      );
    }

    if (nodeEnv === 'production' && payload.isDemo === true) {
      throw new AuthorizationError(
        'Demo accounts cannot authenticate in production.',
        'DEMO_ACCOUNT_FORBIDDEN',
        403
      );
    }

    const rawUserId = payload.userId || payload.id || payload._id || payload.sub;
    if (!rawUserId) {
      throw new AuthorizationError(
        'Invalid authentication token: missing user identity.',
        'UNAUTHORIZED',
        401
      );
    }

    const userIdStr = String(rawUserId).trim();
    let authoritativeRole = payload.role;
    let authoritativeEmail = payload.email;
    let authoritativeName = payload.name;

    if (isDatabaseConnected() && Types.ObjectId.isValid(userIdStr)) {
      const dbUser = await User.findById(userIdStr)
        .select('status isSynthetic isDemoData demoSeedBatchId demoExpiresAt tokenVersion email name role')
        .lean();

      if (dbUser) {
        assertUserCanAuthenticate(dbUser, nodeEnv);
        const tokenVer = typeof payload.tokenVersion === 'number' ? payload.tokenVersion : 0;
        const userVer = typeof dbUser.tokenVersion === 'number' ? dbUser.tokenVersion : 0;
        if (tokenVer < userVer) {
          throw new AuthorizationError(
            'Your session has been revoked. Please sign in again.',
            'SESSION_REVOKED',
            401
          );
        }
        authoritativeRole = dbUser.role;
        authoritativeEmail = dbUser.email;
        authoritativeName = dbUser.name;
      } else if (failClosed) {
        throw new AuthorizationError(
          'Invalid or revoked authentication session.',
          'UNAUTHORIZED',
          401
        );
      }
    }

    // Role normalization: accepts PHARMACY, PHARMACY_OWNER, OWNER -> PHARMACY
    let rawRole = (authoritativeRole || 'CUSTOMER').toString().trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (rawRole === 'PHARMACY_OWNER' || rawRole === 'OWNER') {
      rawRole = 'PHARMACY';
    } else if (rawRole === 'ADMINISTRATOR') {
      rawRole = 'ADMIN';
    }

    req.user = {
      userId: userIdStr,
      role: rawRole as 'CUSTOMER' | 'PHARMACY' | 'ADMIN',
      email: authoritativeEmail,
      name: authoritativeName,
    };

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Middleware ensuring caller is authenticated.
 */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  void authenticate(req, res, next);
}

/**
 * Middleware ensuring caller has the PHARMACY owner role.
 */
export function requirePharmacyRole(req: Request, _res: Response, next: NextFunction): void {
  try {
    assertPharmacyRole(req.user);
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Middleware ensuring caller has the ADMIN role.
 */
export function requireAdminRole(req: Request, _res: Response, next: NextFunction): void {
  try {
    assertAdminRole(req.user);
    next();
  } catch (err) {
    next(err);
  }
}
