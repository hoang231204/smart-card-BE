import bcrypt from 'bcryptjs';
import { Request, Response } from 'express';
import { Op } from 'sequelize';
import { AppError } from '../../middlewares/errorHandler';
import { findRoleByName } from '../../middlewares/admin/requirePermission.middleware';
import { Order, Transaction, User } from '../../models';

type AdminRole = 'ADMIN' | 'OPERATOR' | 'TEACHER';

const PORTAL_ROLES: AdminRole[] = ['ADMIN', 'OPERATOR', 'TEACHER'];

function serializeAdminUser(user: User) {
  return {
    id: Number(user.id),
    username: user.username,
    role: user.role as AdminRole,
    roleId: user.roleId !== null && user.roleId !== undefined ? Number(user.roleId) : null,
    isActive: Boolean(user.isActive),
    createdAt: user.createdAt,
  };
}

function parseUserId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Invalid user id', 400, 'INVALID_REQUEST');
  }
  return id;
}

/**
 * GET /api/v1/admin/users
 */
export async function listAdminUsers(_req: Request, res: Response): Promise<void> {
  const users = await User.findAll({
    where: { role: { [Op.in]: PORTAL_ROLES } },
    order: [['createdAt', 'DESC']],
  });

  res.status(200).json({
    success: true,
    data: users.map(serializeAdminUser),
  });
}

/**
 * POST /api/v1/admin/users
 */
export async function createAdminUser(req: Request, res: Response): Promise<void> {
  const { username, password, role } = req.body as {
    username?: string;
    password?: string;
    role?: string;
  };

  const trimmedUsername = (username ?? '').trim();
  if (trimmedUsername.length < 3 || trimmedUsername.length > 50) {
    throw new AppError('username must be between 3 and 50 characters', 400, 'INVALID_REQUEST');
  }
  if (!password || password.length < 6) {
    throw new AppError('password must be at least 6 characters', 400, 'INVALID_REQUEST');
  }
  if (role !== 'ADMIN' && role !== 'OPERATOR' && role !== 'TEACHER') {
    throw new AppError('role must be ADMIN, OPERATOR, or TEACHER', 400, 'INVALID_REQUEST');
  }

  const existing = await User.findOne({ where: { username: trimmedUsername } });
  if (existing) {
    throw new AppError(`Username already exists: ${trimmedUsername}`, 409, 'USERNAME_EXISTS');
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const matchedRole = await findRoleByName(role);
  const created = await User.create({
    username: trimmedUsername,
    passwordHash,
    role,
    roleId: matchedRole ? Number(matchedRole.id) : null,
    isActive: true,
  });

  res.status(201).json({
    success: true,
    data: serializeAdminUser(created),
  });
}

/**
 * PUT /api/v1/admin/users/:id
 */
export async function updateAdminUser(req: Request, res: Response): Promise<void> {
  const id = parseUserId(String(req.params.id));
  const user = await User.findOne({
    where: { id, role: { [Op.in]: PORTAL_ROLES } },
  });
  if (!user) {
    throw new AppError(`Admin user not found: ${id}`, 404, 'USER_NOT_FOUND');
  }

  const { role, password } = req.body as { role?: string; password?: string };
  if (role !== undefined && role !== 'ADMIN' && role !== 'OPERATOR' && role !== 'TEACHER') {
    throw new AppError('role must be ADMIN, OPERATOR, or TEACHER', 400, 'INVALID_REQUEST');
  }
  if (password !== undefined && password.length > 0 && password.length < 6) {
    throw new AppError('password must be at least 6 characters', 400, 'INVALID_REQUEST');
  }

  const updates: Partial<{ role: AdminRole; roleId: number | null; passwordHash: string }> = {};
  if (role) {
    updates.role = role;
    const matchedRole = await findRoleByName(role);
    updates.roleId = matchedRole ? Number(matchedRole.id) : null;
  }
  if (password && password.length >= 6) {
    updates.passwordHash = await bcrypt.hash(password, 10);
  }

  await user.update(updates);

  res.status(200).json({
    success: true,
    data: serializeAdminUser(user),
  });
}

/**
 * PATCH /api/v1/admin/users/:id/status
 */
export async function updateAdminUserStatus(req: Request, res: Response): Promise<void> {
  const id = parseUserId(String(req.params.id));
  if (req.user?.userId === id) {
    throw new AppError('Cannot lock or unlock your own account', 409, 'CANNOT_MODIFY_SELF');
  }

  const user = await User.findOne({
    where: { id, role: { [Op.in]: PORTAL_ROLES } },
  });
  if (!user) {
    throw new AppError(`Admin user not found: ${id}`, 404, 'USER_NOT_FOUND');
  }

  const { isActive } = req.body as { isActive?: boolean };
  if (typeof isActive !== 'boolean') {
    throw new AppError('isActive must be a boolean', 400, 'INVALID_REQUEST');
  }

  await user.update({ isActive });

  res.status(200).json({
    success: true,
    data: serializeAdminUser(user),
  });
}

/**
 * DELETE /api/v1/admin/users/:id
 */
export async function deleteAdminUser(req: Request, res: Response): Promise<void> {
  const id = parseUserId(String(req.params.id));
  if (req.user?.userId === id) {
    throw new AppError('Cannot delete your own account', 409, 'CANNOT_DELETE_SELF');
  }

  const user = await User.findOne({
    where: { id, role: { [Op.in]: PORTAL_ROLES } },
  });
  if (!user) {
    throw new AppError(`Admin user not found: ${id}`, 404, 'USER_NOT_FOUND');
  }

  const [txCount, orderCount] = await Promise.all([
    Transaction.count({ where: { actorUserId: id } }),
    Order.count({ where: { staffId: id } }),
  ]);
  if (txCount > 0 || orderCount > 0) {
    throw new AppError(
      'Cannot delete account with existing transaction or order history. Lock the account instead.',
      409,
      'USER_HAS_HISTORY',
    );
  }

  await user.destroy();

  res.status(200).json({
    success: true,
    data: { deleted: true },
  });
}
