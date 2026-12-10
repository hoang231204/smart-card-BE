import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import { CardStatus } from '../../models/Card';
import { isValidPin } from '../client/card.validation';

export {
  validateChangePin,
  validateResetCard,
  validateVerifyPin,
} from '../client/card.validation';

export function validateIssueCard(req: Request, _res: Response, next: NextFunction): void {
  const { studentId, initialPin, appletAid, profile } = (req.body ?? {}) as {
    studentId?: unknown;
    initialPin?: unknown;
    appletAid?: unknown;
    profile?: unknown;
  };

  if (typeof studentId !== 'string' || !studentId.trim() || studentId.trim().length > 32) {
    next(new AppError('studentId là bắt buộc và tối đa 32 ký tự', 400, 'INVALID_REQUEST'));
    return;
  }

  if (initialPin !== undefined && initialPin !== '') {
    if (typeof initialPin !== 'string' || !isValidPin(initialPin)) {
      next(
        new AppError(
          'Mã PIN khởi tạo phải gồm 4-8 ký tự chữ hoặc số (không dấu, không khoảng trắng)',
          400,
          'INVALID_PIN_FORMAT'
        )
      );
      return;
    }
  }

  if (appletAid !== undefined && appletAid !== '') {
    if (typeof appletAid !== 'string') {
      next(new AppError('appletAid phải là chuỗi HEX hợp lệ', 400, 'INVALID_AID'));
      return;
    }
    const normalizedAid = appletAid.replace(/\s+/g, '').toUpperCase();
    if (!/^[0-9A-F]{10,32}$/.test(normalizedAid) || normalizedAid.length % 2 !== 0) {
      next(new AppError('appletAid phải gồm 5-16 byte HEX hợp lệ (10-32 ký tự chẵn)', 400, 'INVALID_AID'));
      return;
    }
  }

  if (profile !== undefined && (typeof profile !== 'string' || profile.trim().length > 64)) {
    next(new AppError('profile phải là chuỗi tối đa 64 ký tự', 400, 'INVALID_REQUEST'));
    return;
  }

  next();
}

export function validateUpdateCardStatus(req: Request, _res: Response, next: NextFunction): void {
  const { status, action } = (req.body ?? {}) as {
    status?: CardStatus;
    action?: 'SUSPEND' | 'REACTIVATE' | 'REVOKE';
  };

  let nextStatus: CardStatus | undefined = status;
  if (!nextStatus && action) {
    if (action === 'SUSPEND') nextStatus = 'SUSPENDED';
    else if (action === 'REACTIVATE') nextStatus = 'ACTIVE';
    else if (action === 'REVOKE') nextStatus = 'REVOKED';
  }

  if (!nextStatus || !['ACTIVE', 'SUSPENDED', 'BLOCKED', 'REVOKED'].includes(nextStatus)) {
    next(
      new AppError(
        'status must be ACTIVE, SUSPENDED, BLOCKED, or REVOKED',
        400,
        'INVALID_REQUEST'
      )
    );
    return;
  }

  next();
}
