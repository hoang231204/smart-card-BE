import { NextFunction, Request, Response } from 'express';
import { Role, User } from '../../models';
import { AppError } from '../errorHandler';

export const ADMIN_PERMISSIONS = [
  'role_view',
  'role_create',
  'role_edit',
  'role_delete',
  'user_view',
  'user_create',
  'user_edit',
  'user_delete',
  'student_view',
  'student_create',
  'student_edit',
  'student_delete',
  'card_view',
  'card_create',
  'card_edit',
  'card_delete',
  'wallet_view',
  'wallet_topup',
  'wallet_edit',
  'wallet_delete',
  'order_view',
  'order_create',
  'payment_create',
  'transaction_view',
  'transaction_delete',
  'apdu_log_view',
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

const DEFAULT_OPERATOR_PERMISSIONS = new Set<string>([
  'student_view',
  'card_view',
  'card_edit',
  'wallet_view',
  'order_view',
  'order_create',
  'payment_create',
  'transaction_view',
]);

export function requirePermission(permission: AdminPermission | string) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
        return;
      }

      const user = await User.findByPk(req.user.userId);
      if (!user || !user.isActive) {
        next(new AppError('Account is inactive or not found', 401, 'UNAUTHORIZED'));
        return;
      }

      if (user.roleId) {
        const assignedRole = await Role.findOne({
          where: { id: user.roleId, deleted: false },
        });
        const permissions = Array.isArray(assignedRole?.permissions)
          ? assignedRole.permissions
          : [];

        if (permissions.includes(permission)) {
          next();
          return;
        }

        next(
          new AppError(
            `Access denied. Required permission: ${permission}`,
            403,
            'FORBIDDEN'
          )
        );
        return;
      }

      // Backward compatibility for accounts without an explicit Role row assigned yet
      if (user.role === 'ADMIN') {
        next();
        return;
      }
      if (user.role === 'OPERATOR' && DEFAULT_OPERATOR_PERMISSIONS.has(permission)) {
        next();
        return;
      }

      next(
        new AppError(
          `Access denied. Required permission: ${permission}`,
          403,
          'FORBIDDEN'
        )
      );
    } catch (err) {
      next(err);
    }
  };
}
