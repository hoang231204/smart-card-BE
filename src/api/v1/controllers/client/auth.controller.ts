import bcrypt from 'bcryptjs';
import { Request, Response } from 'express';
import {
  ADMIN_PERMISSIONS,
  resolveUserRoleRecord,
} from '../../middlewares/admin/requirePermission.middleware';
import { signAccessToken } from '../../middlewares/client/auth.middleware';
import { AppError } from '../../middlewares/errorHandler';
import { Student, User } from '../../models';
import { recordAuditEvent } from '../../services/audit.service';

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

/**
 * POST /api/v1/auth/change-password
 * Allows any authenticated user (STUDENT / ADMIN / OPERATOR / TEACHER) to change their login password.
 */
export async function changePassword(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    throw new AppError('Unauthorized', 401, 'UNAUTHORIZED');
  }

  const { currentPassword, newPassword, confirmPassword } = (req.body ?? {}) as {
    currentPassword?: unknown;
    newPassword?: unknown;
    confirmPassword?: unknown;
  };

  if (typeof currentPassword !== 'string' || !currentPassword) {
    throw new AppError('Vui lòng nhập mật khẩu hiện tại.', 400, 'INVALID_REQUEST');
  }
  if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 128) {
    throw new AppError('Mật khẩu mới phải dài từ 6 đến 128 ký tự.', 400, 'INVALID_PASSWORD_FORMAT');
  }
  if (confirmPassword !== undefined && confirmPassword !== newPassword) {
    throw new AppError('Mật khẩu xác nhận không khớp với mật khẩu mới.', 400, 'PASSWORD_MISMATCH');
  }
  if (newPassword === currentPassword) {
    throw new AppError('Mật khẩu mới phải khác mật khẩu hiện tại.', 400, 'PASSWORD_UNCHANGED');
  }

  const user = await User.findByPk(req.user.userId);
  if (!user || !user.isActive) {
    throw new AppError('Tài khoản không tồn tại hoặc đã bị khóa.', 401, 'UNAUTHORIZED');
  }

  const isCurrentValid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!isCurrentValid) {
    void recordAuditEvent({
      action: 'USER_CHANGE_PASSWORD',
      severity: 'MEDIUM',
      result: 'FAILED',
      actorUserId: Number(user.id),
      actorUsername: user.username,
      actorRole: user.role,
      studentId: req.user.studentId ?? null,
      ipAddr: req.ip ?? null,
      description: `${user.username} đổi mật khẩu thất bại: sai mật khẩu hiện tại.`,
    });
    throw new AppError('Mật khẩu hiện tại không chính xác.', 400, 'INVALID_CURRENT_PASSWORD');
  }

  const nextHash = await bcrypt.hash(newPassword, 10);
  await user.update({ passwordHash: nextHash });

  void recordAuditEvent({
    action: 'USER_CHANGE_PASSWORD',
    severity: 'INFO',
    result: 'SUCCESS',
    actorUserId: Number(user.id),
    actorUsername: user.username,
    actorRole: user.role,
    studentId: req.user.studentId ?? null,
    ipAddr: req.ip ?? null,
    description: `${user.username} đã đổi mật khẩu đăng nhập thành công.`,
  });

  res.status(200).json({
    success: true,
    data: {
      changed: true,
      message: 'Đổi mật khẩu thành công.',
    },
  });
}
