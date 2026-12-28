import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';

const MAX_ORDER_AMOUNT = 100_000_000;

export function validateCreateOrder(req: Request, _res: Response, next: NextFunction): void {
  const { amount, totalAmount, productId, quantity, items, paymentMethod, studentId, description } = (req.body ?? {}) as {
    amount?: unknown;
    totalAmount?: unknown;
    productId?: unknown;
    quantity?: unknown;
    items?: unknown;
    paymentMethod?: unknown;
    studentId?: unknown;
    description?: unknown;
  };

  const hasItems = Array.isArray(items) && items.length > 0;
  const hasProductId =
    productId !== undefined && productId !== null && String(productId).trim() !== '';

  if (hasItems) {
    if (items.length > 50) {
      next(new AppError('Một đơn hàng tối đa 50 dòng sản phẩm.', 400, 'INVALID_REQUEST'));
      return;
    }
    for (const rawItem of items) {
      const item = rawItem as { productId?: unknown; quantity?: unknown } | null;
      const parsedPid = Number(item?.productId);
      const parsedQty = Number(item?.quantity);
      if (!Number.isInteger(parsedPid) || parsedPid <= 0) {
        next(new AppError('Sản phẩm trong danh sách không hợp lệ.', 400, 'INVALID_REQUEST'));
        return;
      }
      if (!Number.isInteger(parsedQty) || parsedQty < 1 || parsedQty > 999) {
        next(new AppError('Số lượng mỗi sản phẩm phải là số nguyên từ 1 đến 999.', 400, 'INVALID_REQUEST'));
        return;
      }
    }
  } else if (hasProductId) {
    const parsedPid = Number(productId);
    if (!Number.isInteger(parsedPid) || parsedPid <= 0) {
      next(new AppError('Sản phẩm được chọn không hợp lệ.', 400, 'INVALID_REQUEST'));
      return;
    }
    if (quantity !== undefined && quantity !== null) {
      const parsedQty = Number(quantity);
      if (!Number.isInteger(parsedQty) || parsedQty < 1 || parsedQty > 999) {
        next(new AppError('Số lượng phải là số nguyên từ 1 đến 999.', 400, 'INVALID_REQUEST'));
        return;
      }
    }
  } else {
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
  }

  if (
    paymentMethod !== undefined &&
    paymentMethod !== 'SMART_CARD_WALLET' &&
    paymentMethod !== 'VIETQR_SEPAY' &&
    paymentMethod !== 'CASH'
  ) {
    next(new AppError('Phương thức thanh toán không hợp lệ.', 400, 'INVALID_REQUEST'));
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
