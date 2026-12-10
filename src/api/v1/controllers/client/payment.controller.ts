import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import { Card, PaymentChallenge } from '../../models';
import {
  confirmPayment,
  getPaymentStatus,
  initiatePayment,
} from '../../services/payment.service';

export async function handleInitiatePayment(req: Request, res: Response): Promise<void> {
  const { orderId, cardId, ttlSeconds } = req.body as {
    orderId?: number;
    cardId?: string;
    ttlSeconds?: number;
  };

  if (!orderId || !cardId) {
    throw new AppError('orderId and cardId are required', 400, 'INVALID_REQUEST');
  }

  if (req.user?.role === 'STUDENT') {
    const card = await Card.findByPk(cardId);
    if (!card || card.studentId !== req.user.studentId) {
      throw new AppError('Bạn chỉ có thể khởi tạo thanh toán bằng thẻ của chính mình', 403, 'FORBIDDEN');
    }
  }

  const result = await initiatePayment({
    orderId: Number(orderId),
    cardId,
    ttlSeconds: ttlSeconds !== undefined ? Number(ttlSeconds) : undefined,
  });

  res.status(201).json({ success: true, data: result });
}

export async function handleConfirmPayment(req: Request, res: Response): Promise<void> {
  const { paymentId, pin, idempotencyKey: bodyKey } = req.body as {
    paymentId?: string;
    pin?: string;
    idempotencyKey?: string;
  };
  const headerKey =
    typeof req.headers['idempotency-key'] === 'string'
      ? req.headers['idempotency-key']
      : undefined;

  if (!paymentId) {
    throw new AppError('paymentId is required', 400, 'INVALID_REQUEST');
  }

  if (req.user?.role === 'STUDENT') {
    const challenge = await PaymentChallenge.findByPk(paymentId);
    if (challenge) {
      const card = await Card.findByPk(challenge.cardId);
      if (!card || card.studentId !== req.user.studentId) {
        throw new AppError('Bạn chỉ có thể xác nhận giao dịch bằng thẻ của chính mình', 403, 'FORBIDDEN');
      }
    }
  }

  const result = await confirmPayment({
    paymentId,
    actorUserId: req.user!.userId,
    requesterRole: req.user?.role,
    requesterStudentId: req.user?.studentId ?? null,
    pin,
    idempotencyKey: headerKey ?? bodyKey,
  });

  res.status(200).json({ success: true, data: result });
}

export async function handleGetPaymentStatus(req: Request, res: Response): Promise<void> {
  const paymentId = String(req.params.paymentId ?? '').trim();
  if (!paymentId) {
    throw new AppError('paymentId is required', 400, 'INVALID_REQUEST');
  }

  const result = await getPaymentStatus({
    paymentId,
    requesterRole: req.user!.role,
    requesterStudentId: req.user!.studentId,
  });

  res.status(200).json({ success: true, data: result });
}
