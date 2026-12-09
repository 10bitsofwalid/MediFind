// backend/src/utils/jwt.ts
import jwt from 'jsonwebtoken';
import { ENV, getJwtSecret } from '../config/env';
import { UserRole } from '../models/User';

export interface JwtPayload {
  userId: string;
  email: string;
  role: UserRole;
  name?: string;
  isDemo?: boolean;
  tokenVersion?: number;
  iat?: number;
  exp?: number;
}

export const signToken = (payload: JwtPayload): string => {
  const secret = getJwtSecret(process.env);
  return jwt.sign(payload, secret, {
    expiresIn: ENV.JWT_EXPIRES_IN,
  } as jwt.SignOptions);
};

export const verifyToken = (token: string): JwtPayload => {
  const secret = getJwtSecret(process.env);
  return jwt.verify(token, secret) as JwtPayload;
};
