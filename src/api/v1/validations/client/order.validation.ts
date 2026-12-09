import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';

const MAX_ORDER_AMOUNT = 100_000_000;

export function validateCreateOrder(req: Request, _res: Response, next: NextFunction): void {
  const { amount, totalAmount, studentId, description } = (req.body ?? {}) as {
    amount?: unknown;
    totalAmount?: unknown;
    studentId?: unknown;
    description?: unknown;
  };

  const resolvedAmount = Number(totalAmount ?? amount);
  if (
    !Number.isInteger(resolvedAmount) ||
    resolvedAmount < 1 ||
    resolvedAmount > MAX_ORDER_AMOUNT
  ) {
    next(
      new AppError(
        `Số tiền thanh toán phải là số nguyên dương từ 1 đến ${MAX_ORDER_AMOUNT.toLocaleString('en-US')} VND`,
        400,
        'INVALID_REQUEST'
      )
    );
    return;
  }

  if (studentId !== undefined && studentId !== null && studentId !== '') {
    if (
      typeof studentId !== 'string' ||
      studentId.trim().length > 32 ||
      !/^[A-Za-z0-9_-]+$/.test(studentId.trim())
    ) {
      next(
        new AppError(
          'Mã sinh viên chỉ gồm chữ, số, dấu gạch ngang/gạch dưới và tối đa 32 ký tự',
          400,
          'INVALID_REQUEST'
        )
      );
      return;
    }
  }

  if (description !== undefined && description !== null) {
    if (typeof description !== 'string') {
      next(new AppError('Mô tả phải là chuỗi ký tự', 400, 'INVALID_REQUEST'));
      return;
    }
    if (description.trim().length > 255) {
      next(new AppError('Mô tả tối đa 255 ký tự', 400, 'INVALID_REQUEST'));
      return;
    }
  }

  next();
}
