import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';

export function validateLogin(req: Request, _res: Response, next: NextFunction): void {
  const { username, password } = (req.body ?? {}) as { username?: unknown; password?: unknown };

  if (typeof username !== 'string' || !username.trim()) {
    next(new AppError('Tên đăng nhập là bắt buộc', 400, 'INVALID_REQUEST'));
    return;
  }

  const trimmedUsername = username.trim();
  if (trimmedUsername.length < 3 || trimmedUsername.length > 50 || /\s/.test(trimmedUsername)) {
    next(
      new AppError(
        'Tên đăng nhập phải từ 3-50 ký tự và không chứa khoảng trắng',
        400,
        'INVALID_REQUEST'
      )
    );
    return;
  }

  if (typeof password !== 'string' || password.length === 0) {
    next(new AppError('Mật khẩu là bắt buộc', 400, 'INVALID_REQUEST'));
    return;
  }

  if (password.length > 128) {
    next(new AppError('Mật khẩu tối đa 128 ký tự', 400, 'INVALID_REQUEST'));
    return;
  }

  next();
}
