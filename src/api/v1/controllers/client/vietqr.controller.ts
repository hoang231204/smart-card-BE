import { Request, Response } from 'express';
import { env } from '../../../../config/env';
import { AppError } from '../../middlewares/errorHandler';
import {
  adminConfirmVietqrDeposit,
  createVietqrDeposit,
  getVietqrDepositStatus,
  handleSepayWebhook,
  SepayWebhookPayload,
} from '../../services/vietqrDeposit.service';
import { extractClientIp } from '../../utils/vnpay.util';
import { verifySepayAuthorization } from '../../utils/vietqr.util';

/**
 * POST /api/v1/payments/vietqr/create-deposit
 * Authenticated STUDENT (for self) or ADMIN/OPERATOR (passing studentId).
 */
export async function handleCreateVietqrDeposit(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    throw new AppError('Unauthorized', 401, 'UNAUTHORIZED');
  }

  const { amount, studentId: bodyStudentId } = (req.body ?? {}) as {
    amount?: number;
    studentId?: string;
  };

  const targetStudentId =
    req.user.role === 'STUDENT' ? req.user.studentId : (bodyStudentId ?? '').trim();

  if (!targetStudentId) {
    throw new AppError('studentId is required', 400, 'INVALID_REQUEST');
  }

  const result = await createVietqrDeposit({
    studentId: targetStudentId,
    actorUserId: req.user.userId,
    amount: Number(amount),
  });

  res.status(201).json({ success: true, data: result });
}

/**
 * GET /api/v1/payments/vietqr/status/:txnRef
 * Authenticated polling endpoint for Mobile / Web.
 */
export async function handleGetVietqrStatus(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    throw new AppError('Unauthorized', 401, 'UNAUTHORIZED');
  }

  const txnRef = String(req.params.txnRef ?? '').trim();
  if (!txnRef) {
    throw new AppError('txnRef is required', 400, 'INVALID_REQUEST');
  }

  const result = await getVietqrDepositStatus({
    txnRef,
    requesterRole: req.user.role,
    requesterStudentId: req.user.studentId,
  });

  res.status(200).json({ success: true, data: result });
}

/**
 * POST /api/v1/payments/vietqr/webhook
 * Public webhook endpoint called by SePay when money arrives in the linked bank account.
 * Verifies `Authorization: Apikey <SEPAY_WEBHOOK_API_KEY>`.
 */
export async function handleSepayWebhookRoute(req: Request, res: Response): Promise<void> {
  const authHeader =
    typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;

  if (!verifySepayAuthorization(authHeader, env.vietqr.sepayApiKey)) {
    res.status(401).json({ success: false, message: 'Invalid SePay API Key' });
    return;
  }

  try {
    const payload = (req.body ?? {}) as SepayWebhookPayload;
    const result = await handleSepayWebhook(payload);
    // SePay expects HTTP 200/201 with { success: true } to mark webhook delivered
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    console.error('[SePay Webhook Error]', err);
    res.status(500).json({ success: false, message: 'Internal error processing SePay webhook' });
  }
}

/**
 * POST /api/v1/payments/vietqr/:txnRef/confirm
 * Admin manual confirmation for a PENDING VietQR deposit.
 */
export async function handleAdminConfirmVietqr(req: Request, res: Response): Promise<void> {
  if (!req.user || (req.user.role !== 'ADMIN' && req.user.role !== 'OPERATOR')) {
    throw new AppError('Only ADMIN or OPERATOR can manually confirm VietQR deposit', 403, 'FORBIDDEN');
  }

  const txnRef = String(req.params.txnRef ?? '').trim();
  if (!txnRef) {
    throw new AppError('txnRef is required', 400, 'INVALID_REQUEST');
  }

  const result = await adminConfirmVietqrDeposit({
    txnRef,
    actorUserId: req.user.userId,
    actorUsername: req.user.username,
    actorRole: req.user.role,
    ipAddr: extractClientIp(req),
  });

  res.status(200).json({ success: true, data: result });
}
