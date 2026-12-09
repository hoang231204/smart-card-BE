import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import { confirmPayment, initiatePayment } from '../../services/payment.service';

export async function handleInitiatePayment(req: Request, res: Response): Promise<void> {
  const { orderId, cardId, ttlSeconds } = req.body as {
    orderId?: number;
    cardId?: string;
    ttlSeconds?: number;
  };

  if (!orderId || !cardId) {
    throw new AppError('orderId and cardId are required', 400, 'INVALID_REQUEST');
  }

  const result = await initiatePayment({
    orderId: Number(orderId),
    cardId,
    ttlSeconds: ttlSeconds !== undefined ? Number(ttlSeconds) : undefined,
  });

  res.status(201).json({ success: true, data: result });
}

export async function handleConfirmPayment(req: Request, res: Response): Promise<void> {
  const { paymentId, pin } = req.body as {
    paymentId?: string;
    pin?: string;
  };

  if (!paymentId) {
    throw new AppError('paymentId is required', 400, 'INVALID_REQUEST');
  }

  const result = await confirmPayment({
    paymentId,
    actorUserId: req.user!.userId,
    pin,
  });

  res.status(200).json({ success: true, data: result });
}
