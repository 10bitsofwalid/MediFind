// backend/src/utils/jwt.ts
import jwt from 'jsonwebtoken';
import { APP_DEFAULT_JWT_SECRET, ENV, getJwtSecret } from '../config/env';
import { UserRole } from '../models/User';

export interface JwtPayload {
  userId: string;
  email: string;
  role: UserRole;
}

export const signToken = (payload: JwtPayload): string => {
  const secret = getJwtSecret(process.env, APP_DEFAULT_JWT_SECRET);
  return jwt.sign(payload, secret, {
    expiresIn: ENV.JWT_EXPIRES_IN,
  } as jwt.SignOptions);
};

export const verifyToken = (token: string): JwtPayload => {
  const secret = getJwtSecret(process.env, APP_DEFAULT_JWT_SECRET);
  return jwt.verify(token, secret) as JwtPayload;
};
