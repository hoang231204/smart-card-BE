import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';

export const PIN_REGEX = /^[0-9A-Za-z]{4,8}$/;

export function isValidPin(pin: unknown): pin is string {
  return typeof pin === 'string' && PIN_REGEX.test(pin);
}

export function validateResetCard(req: Request, _res: Response, next: NextFunction): void {
  const mode = (req.body as { mode?: unknown } | undefined)?.mode;
  if (mode !== undefined && mode !== 'RESET_CARD' && mode !== 'RECREATE') {
    next(new AppError('mode must be RESET_CARD or RECREATE', 400, 'INVALID_REQUEST'));
    return;
  }

  next();
}

export function validateVerifyPin(req: Request, _res: Response, next: NextFunction): void {
  const { pin } = (req.body ?? {}) as { pin?: unknown };
  if (typeof pin !== 'string' || !pin) {
    next(new AppError('Vui lòng nhập mã PIN', 400, 'INVALID_REQUEST'));
    return;
  }

  if (!isValidPin(pin)) {
    next(
      new AppError(
        'Mã PIN phải gồm 4-8 ký tự chữ hoặc số (không dấu, không khoảng trắng)',
        400,
        'INVALID_PIN_FORMAT'
      )
    );
    return;
  }

  next();
}

export function validateChangePin(req: Request, _res: Response, next: NextFunction): void {
  const { oldPin, newPin, confirmPin, confirmNewPin } = (req.body ?? {}) as {
    oldPin?: unknown;
    newPin?: unknown;
    confirmPin?: unknown;
    confirmNewPin?: unknown;
  };

  if (typeof oldPin !== 'string' || !oldPin) {
    next(new AppError('Vui lòng nhập mã PIN cũ', 400, 'INVALID_REQUEST'));
    return;
  }
  if (!isValidPin(oldPin)) {
    next(
      new AppError(
        'Mã PIN cũ phải gồm 4-8 ký tự chữ hoặc số (không dấu, không khoảng trắng)',
        400,
        'INVALID_PIN_FORMAT'
      )
    );
    return;
  }

  if (typeof newPin !== 'string' || !newPin) {
    next(new AppError('Vui lòng nhập mã PIN mới', 400, 'INVALID_REQUEST'));
    return;
  }
  if (!isValidPin(newPin)) {
    next(
      new AppError(
        'Mã PIN mới phải gồm 4-8 ký tự chữ hoặc số (không dấu, không khoảng trắng)',
        400,
        'INVALID_PIN_FORMAT'
      )
    );
    return;
  }

  if (newPin === oldPin) {
    next(
      new AppError(
        'Mã PIN mới không được trùng với mã PIN cũ. Vui lòng nhập lại mã PIN mới.',
        400,
        'PIN_SAME_AS_OLD'
      )
    );
    return;
  }

  const confirm = confirmNewPin !== undefined ? confirmNewPin : confirmPin;
  if (confirm !== undefined && confirm !== newPin) {
    next(
      new AppError(
        'Xác nhận mã PIN mới không khớp với mã PIN mới',
        400,
        'PIN_CONFIRM_MISMATCH'
      )
    );
    return;
  }

  next();
}
