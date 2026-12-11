import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';

const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,50}$/;

export function validateCreateAdminUser(req: Request, _res: Response, next: NextFunction): void {
  const { username, password, role, roleId } = (req.body ?? {}) as {
    username?: unknown;
    password?: unknown;
    role?: unknown;
    roleId?: unknown;
  };

  if (typeof username !== 'string' || !USERNAME_REGEX.test(username.trim())) {
    next(
      new AppError(
        'Tên đăng nhập phải từ 3-50 ký tự (chữ, số, dấu chấm, gạch ngang, gạch dưới)',
        400,
        'INVALID_REQUEST'
      )
    );
    return;
  }
  if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
    next(new AppError('Mật khẩu phải từ 6 đến 128 ký tự', 400, 'INVALID_REQUEST'));
    return;
  }
  if (role !== 'ADMIN' && role !== 'OPERATOR' && role !== 'TEACHER') {
    next(new AppError('role must be ADMIN, OPERATOR, or TEACHER', 400, 'INVALID_REQUEST'));
    return;
  }
  if (roleId !== undefined && roleId !== null) {
    const parsedRoleId = Number(roleId);
    if (!Number.isInteger(parsedRoleId) || parsedRoleId <= 0) {
      next(new AppError('roleId phải là số nguyên dương', 400, 'INVALID_REQUEST'));
      return;
    }
  }

  next();
}

export function validateUpdateAdminUser(req: Request, _res: Response, next: NextFunction): void {
  const { role, password, roleId } = (req.body ?? {}) as {
    role?: unknown;
    password?: unknown;
    roleId?: unknown;
  };

  if (role !== undefined && role !== 'ADMIN' && role !== 'OPERATOR' && role !== 'TEACHER') {
    next(new AppError('role must be ADMIN, OPERATOR, or TEACHER', 400, 'INVALID_REQUEST'));
    return;
  }
  if (password !== undefined && password !== '') {
    if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
      next(new AppError('Mật khẩu phải từ 6 đến 128 ký tự', 400, 'INVALID_REQUEST'));
      return;
    }
  }
  if (roleId !== undefined && roleId !== null) {
    const parsedRoleId = Number(roleId);
    if (!Number.isInteger(parsedRoleId) || parsedRoleId <= 0) {
      next(new AppError('roleId phải là số nguyên dương', 400, 'INVALID_REQUEST'));
      return;
    }
  }

  next();
}

export function validateUpdateAdminUserStatus(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const { isActive } = (req.body ?? {}) as { isActive?: unknown };
  if (typeof isActive !== 'boolean') {
    next(new AppError('isActive must be a boolean', 400, 'INVALID_REQUEST'));
    return;
  }

  next();
}
