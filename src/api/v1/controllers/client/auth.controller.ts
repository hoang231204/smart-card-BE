import bcrypt from 'bcryptjs';
import { Request, Response } from 'express';
import {
  ADMIN_PERMISSIONS,
  resolveUserRoleRecord,
} from '../../middlewares/admin/requirePermission.middleware';
import { signAccessToken } from '../../middlewares/client/auth.middleware';
import { AppError } from '../../middlewares/errorHandler';
import { Student, User } from '../../models';

async function getEffectivePermissions(user: User): Promise<string[]> {
  if (user.role === 'STUDENT') return [];
  const assignedRole = await resolveUserRoleRecord(user);
  if (assignedRole) {
    return Array.isArray(assignedRole.permissions) ? assignedRole.permissions : [];
  }
  if (user.role === 'ADMIN') {
    return [...ADMIN_PERMISSIONS];
  }
  return [];
}

export async function login(req: Request, res: Response): Promise<void> {
  const { username, password } = req.body as { username?: string; password?: string };

  if (!username || !password) {
    throw new AppError('username and password are required', 400, 'INVALID_REQUEST');
  }

  const user = await User.findOne({ where: { username: username.trim() } });
  if (!user || !user.isActive) {
    throw new AppError('Invalid username or password', 401, 'INVALID_CREDENTIALS');
  }

  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) {
    throw new AppError('Invalid username or password', 401, 'INVALID_CREDENTIALS');
  }

  let studentId: string | null = null;
  if (user.role === 'STUDENT') {
    const student = await Student.findOne({ where: { userId: user.id } });
    studentId = student?.studentId ?? null;
  }

  const permissions = await getEffectivePermissions(user);

  const token = signAccessToken({
    userId: Number(user.id),
    username: user.username,
    role: user.role,
    studentId,
  });

  res.status(200).json({
    success: true,
    data: {
      accessToken: token,
      user: {
        id: Number(user.id),
        username: user.username,
        role: user.role,
        studentId,
        permissions,
      },
    },
  });
}

export async function getMe(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    throw new AppError('Unauthorized', 401, 'UNAUTHORIZED');
  }

  const user = await User.findByPk(req.user.userId);
  if (!user || !user.isActive) {
    throw new AppError('Account is inactive or not found', 401, 'UNAUTHORIZED');
  }

  const permissions = await getEffectivePermissions(user);

  res.status(200).json({
    success: true,
    data: {
      id: Number(user.id),
      userId: Number(user.id),
      username: user.username,
      role: user.role,
      studentId: req.user.studentId ?? null,
      permissions,
    },
  });
}
