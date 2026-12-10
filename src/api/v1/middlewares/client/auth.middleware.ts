import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../../../../config/env';
import { User } from '../../models';
import { UserRole } from '../../models/User';
import { AppError } from '../errorHandler';

export interface AuthUserPayload {
  userId: number;
  username: string;
  role: UserRole;
  studentId?: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUserPayload;
    }
  }
}

export function signAccessToken(payload: AuthUserPayload): string {
  return jwt.sign(payload, env.jwt.secret, {
    algorithm: 'HS256',
    expiresIn: env.jwt.expiresIn as jwt.SignOptions['expiresIn'],
  });
}

export async function authenticateJWT(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next(new AppError('Missing or invalid Authorization header', 401, 'UNAUTHORIZED'));
    return;
  }

  const token = authHeader.slice(7).trim();
  try {
    const decoded = jwt.verify(token, env.jwt.secret, {
      algorithms: ['HS256'],
    }) as AuthUserPayload;

    const dbUser = await User.findByPk(decoded.userId, {
      attributes: ['id', 'isActive'],
    });
    if (!dbUser || !dbUser.isActive) {
      next(new AppError('Tài khoản đã bị khóa hoặc không tồn tại', 401, 'ACCOUNT_INACTIVE'));
      return;
    }

    req.user = decoded;
    next();
  } catch {
    next(new AppError('Invalid or expired access token', 401, 'TOKEN_INVALID'));
  }
}

export function authorizeRoles(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(
        new AppError(
          `Access denied. Required role: ${allowedRoles.join(', ')}`,
          403,
          'FORBIDDEN'
        )
      );
      return;
    }
    next();
  };
}

export const authenticateClient = [authenticateJWT, authorizeRoles('STUDENT')];
