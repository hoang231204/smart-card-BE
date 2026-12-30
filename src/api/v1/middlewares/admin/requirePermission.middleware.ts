import { NextFunction, Request, Response } from 'express';
import { Op, col, fn, where } from 'sequelize';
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
  'teacher_view',
  'teacher_create',
  'teacher_edit',
  'teacher_delete',
  'room_view',
  'room_create',
  'room_edit',
  'room_delete',
  'faculty_view',
  'faculty_create',
  'faculty_edit',
  'faculty_delete',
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
  'product_category_view',
  'product_category_create',
  'product_category_edit',
  'product_category_delete',
  'product_view',
  'product_create',
  'product_edit',
  'product_delete',
  'payment_create',
  'transaction_view',
  'transaction_delete',
  'apdu_log_view',
  'setting_view',
  'setting_edit',
  'attendance_view',
  'attendance_create',
  'attendance_edit',
  'attendance_delete',
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

const PERMISSION_CACHE_TTL_MS = 45_000;

interface CachedUserAuth {
  isActive: boolean;
  role: string;
  roleId: number | null;
  expiresAt: number;
}

interface CachedRolePerms {
  permissions: string[] | null; // null = no matching role row in `roles` table
  expiresAt: number;
}

const userAuthCache = new Map<number, CachedUserAuth>();
const rolePermsCache = new Map<string, CachedRolePerms>();

/**
 * Clears cached user/role permission entries (call after updating roles, permissions, or users).
 */
export function invalidatePermissionCache(userId?: number): void {
  if (userId !== undefined) {
    userAuthCache.delete(userId);
    return;
  }
  userAuthCache.clear();
  rolePermsCache.clear();
}

/**
 * Finds the active Role row matching a role name (case-insensitive, e.g. 'OPERATOR' -> 'operator').
 */
export async function findRoleByName(roleName: string): Promise<Role | null> {
  return Role.findOne({
    where: {
      [Op.and]: [
        { deleted: false },
        where(fn('LOWER', col('title')), roleName.trim().toLowerCase()),
      ],
    },
  });
}

/**
 * Resolves the active Role row for a user:
 * 1. Explicit `user.roleId` if assigned.
 * 2. Otherwise matches a non-deleted Role whose `LOWER(title) = LOWER(user.role)`
 *    (so accounts created before roles existed still obey the Roles permission matrix).
 */
export async function resolveUserRoleRecord(user: User): Promise<Role | null> {
  if (user.roleId) {
    const byId = await Role.findOne({
      where: { id: user.roleId, deleted: false },
    });
    if (byId) return byId;
  }

  return findRoleByName(user.role);
}

async function getCachedUserAuth(userId: number): Promise<CachedUserAuth | null> {
  const now = Date.now();
  const cached = userAuthCache.get(userId);
  if (cached && cached.expiresAt > now) {
    return cached;
  }
  const user = await User.findByPk(userId, {
    attributes: ['id', 'isActive', 'role', 'roleId'],
  });
  if (!user) return null;
  const entry: CachedUserAuth = {
    isActive: Boolean(user.isActive),
    role: user.role,
    roleId: user.roleId ? Number(user.roleId) : null,
    expiresAt: now + PERMISSION_CACHE_TTL_MS,
  };
  userAuthCache.set(userId, entry);
  return entry;
}

async function getCachedRolePermissions(
  roleId: number | null,
  roleName: string
): Promise<string[] | null> {
  const now = Date.now();
  const cacheKey = roleId ? `id:${roleId}` : `name:${roleName.trim().toLowerCase()}`;
  const cached = rolePermsCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.permissions;
  }

  let assignedRole: Role | null = null;
  if (roleId) {
    assignedRole = await Role.findOne({
      where: { id: roleId, deleted: false },
      attributes: ['id', 'permissions'],
    });
  }
  if (!assignedRole) {
    assignedRole = await findRoleByName(roleName);
  }

  const perms = assignedRole
    ? Array.isArray(assignedRole.permissions)
      ? assignedRole.permissions
      : []
    : null;
  rolePermsCache.set(cacheKey, {
    permissions: perms,
    expiresAt: now + PERMISSION_CACHE_TTL_MS,
  });
  return perms;
}

export function requireAnyPermission(...requiredPermissions: (AdminPermission | string)[]) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
        return;
      }

      const user = await getCachedUserAuth(req.user.userId);
      if (!user || !user.isActive) {
        next(new AppError('Account is inactive or not found', 401, 'UNAUTHORIZED'));
        return;
      }

      const permissions = await getCachedRolePermissions(user.roleId, user.role);
      if (permissions !== null) {
        if (requiredPermissions.some((perm) => permissions.includes(perm))) {
          next();
          return;
        }

        next(
          new AppError(
            `Access denied. Required permission: ${requiredPermissions.join(' or ')}`,
            403,
            'FORBIDDEN'
          )
        );
        return;
      }

      // Only fall back when the `roles` table has no matching role row at all
      if (user.role === 'ADMIN') {
        next();
        return;
      }

      next(
        new AppError(
          `Access denied. Required permission: ${requiredPermissions.join(' or ')}`,
          403,
          'FORBIDDEN'
        )
      );
    } catch (err) {
      next(err);
    }
  };
}

export function requirePermission(permission: AdminPermission | string) {
  return requireAnyPermission(permission);
}
