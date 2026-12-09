import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import { isValidPin } from './card.validation';

const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export function validateInitiatePayment(req: Request, _res: Response, next: NextFunction): void {
  const { orderId, cardId, ttlSeconds } = (req.body ?? {}) as {
    orderId?: unknown;
    cardId?: unknown;
    ttlSeconds?: unknown;
  };

  const parsedOrderId = Number(orderId);
  if (!Number.isInteger(parsedOrderId) || parsedOrderId <= 0) {
    next(new AppError('orderId phải là số nguyên dương', 400, 'INVALID_REQUEST'));
    return;
  }

  if (typeof cardId !== 'string' || !UUID_REGEX.test(cardId.trim())) {
    next(new AppError('cardId phải là UUID hợp lệ', 400, 'INVALID_REQUEST'));
    return;
  }

  if (ttlSeconds !== undefined) {
    const ttl = Number(ttlSeconds);
    if (!Number.isInteger(ttl) || ttl < 10 || ttl > 3600) {
      next(new AppError('ttlSeconds phải là số nguyên từ 10 đến 3600 giây', 400, 'INVALID_REQUEST'));
      return;
    }
  }

  next();
}

export function validateConfirmPayment(req: Request, _res: Response, next: NextFunction): void {
  const { paymentId, pin } = (req.body ?? {}) as { paymentId?: unknown; pin?: unknown };

  if (typeof paymentId !== 'string' || !UUID_REGEX.test(paymentId.trim())) {
    next(new AppError('paymentId phải là UUID hợp lệ', 400, 'INVALID_REQUEST'));
    return;
  }

  if (pin !== undefined && pin !== null && pin !== '' && !isValidPin(pin)) {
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
