import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';

const MAX_TOPUP_AMOUNT = 100_000_000;

export function validateAdminTopUp(req: Request, _res: Response, next: NextFunction): void {
  const { studentId, amount, pin, idempotencyKey: bodyKey } = (req.body ?? {}) as {
    studentId?: unknown;
    amount?: unknown;
    pin?: unknown;
    idempotencyKey?: unknown;
  };
  const headerKey =
    typeof req.headers['idempotency-key'] === 'string'
      ? req.headers['idempotency-key']
      : undefined;
  const resolvedKey = typeof headerKey === 'string' ? headerKey.trim() : typeof bodyKey === 'string' ? bodyKey.trim() : '';

  if (typeof studentId !== 'string' || !studentId.trim() || studentId.trim().length > 32) {
    next(new AppError('Mã sinh viên (studentId) là bắt buộc và tối đa 32 ký tự', 400, 'INVALID_REQUEST'));
    return;
  }

  const parsedAmount = Number(amount);
  if (!Number.isInteger(parsedAmount) || parsedAmount <= 0 || parsedAmount > MAX_TOPUP_AMOUNT) {
    next(
      new AppError(
        `Số tiền nạp phải là số nguyên dương từ 1 đến ${MAX_TOPUP_AMOUNT.toLocaleString('en-US')} VND`,
        400,
        'INVALID_AMOUNT'
      )
    );
    return;
  }

  if (pin !== undefined && pin !== null && pin !== '') {
    if (typeof pin !== 'string' || !/^[0-9A-Za-z]{4,8}$/.test(pin.trim())) {
      next(
        new AppError(
          'Mã PIN thẻ sinh viên (nếu cung cấp) phải gồm 4–8 ký tự chữ hoặc số',
          400,
          'INVALID_PIN_FORMAT'
        )
      );
      return;
    }
  }

  if (!resolvedKey || resolvedKey.length > 128) {
    next(
      new AppError(
        'idempotencyKey (hoặc header Idempotency-Key) là bắt buộc khi nạp tiền',
        400,
        'MISSING_IDEMPOTENCY_KEY'
      )
    );
    return;
  }

  next();
}

export function validateUpdateWalletStatus(req: Request, _res: Response, next: NextFunction): void {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    next(new AppError('Invalid wallet id', 400, 'INVALID_REQUEST'));
    return;
  }

  const { status } = (req.body ?? {}) as { status?: unknown };
  if (status !== 'ACTIVE' && status !== 'SUSPENDED') {
    next(new AppError('status must be ACTIVE or SUSPENDED', 400, 'INVALID_REQUEST'));
    return;
  }

  next();
}
