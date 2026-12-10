import { NextFunction, Request, Response } from 'express';
import { env } from '../../../../config/env';
import { AppError } from '../../middlewares/errorHandler';
import {
  createVnpayDeposit,
  getDepositStatus,
  handleVnpayIpn,
  handleVnpayReturn,
  reconcilePendingDeposits,
} from '../../services/vnpayDeposit.service';
import { extractClientIp } from '../../utils/vnpay.util';

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Optional IP Whitelist guard for VNPay IPN webhook (enabled when VNP_IPN_WHITELIST is set).
 */
export function verifyVnpayIpnWhitelist(req: Request, res: Response, next: NextFunction): void {
  if (env.vnpay.ipnWhitelist.length === 0) {
    next();
    return;
  }
  const clientIp = extractClientIp(req);
  if (!env.vnpay.ipnWhitelist.includes(clientIp)) {
    res.status(403).json({ RspCode: '99', Message: 'IP not allowed' });
    return;
  }
  next();
}

/**
 * POST /api/v1/payments/vnpay/create-deposit
 * Authenticated STUDENT (for self) or ADMIN/OPERATOR (passing studentId).
 */
export async function handleCreateVnpayDeposit(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    throw new AppError('Unauthorized', 401, 'UNAUTHORIZED');
  }

  const { amount, studentId: bodyStudentId, locale, bankCode } = (req.body ?? {}) as {
    amount?: number;
    studentId?: string;
    locale?: 'vn' | 'en';
    bankCode?: string;
  };

  const targetStudentId =
    req.user.role === 'STUDENT' ? req.user.studentId : (bodyStudentId ?? '').trim();

  if (!targetStudentId) {
    throw new AppError('studentId is required', 400, 'INVALID_REQUEST');
  }

  const parsedAmount = Number(amount);
  const ipAddr = extractClientIp(req);

  const result = await createVnpayDeposit({
    studentId: targetStudentId,
    actorUserId: req.user.userId,
    amount: parsedAmount,
    ipAddr,
    locale: locale === 'en' ? 'en' : 'vn',
    bankCode,
  });

  res.status(201).json({ success: true, data: result });
}

/**
 * GET /api/v1/payments/vnpay/return
 * Public redirect target from VNPay (UI/UX only — NEVER credits wallet).
 */
export async function handleVnpayReturnRoute(req: Request, res: Response): Promise<void> {
  const result = await handleVnpayReturn(req.query as Record<string, unknown>);

  if (req.headers.accept?.includes('application/json') || req.query.format === 'json') {
    res.status(200).json({ success: true, data: result });
    return;
  }

  const isOk = result.validSignature && result.vnpResponseCode === '00';
  const color = isOk ? '#16a34a' : '#dc2626';
  const title = isOk ? 'Thanh toán VNPay thành công' : 'Thanh toán VNPay chưa hoàn tất';
  const amountText =
    typeof result.amount === 'number' && result.amount > 0
      ? `${result.amount.toLocaleString('vi-VN')} ₫`
      : '—';

  res.status(200).send(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${title}</title>
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px}
    .card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;max-width:440px;width:100%;padding:28px;text-align:center;box-shadow:0 10px 30px rgba(15,23,42,.08)}
    .badge{display:inline-flex;width:56px;height:56px;border-radius:50%;align-items:center;justify-content:center;background:${color};color:#fff;font-size:28px;font-weight:800;margin-bottom:14px}
    h1{font-size:20px;margin:0 0 8px}
    p{color:#475569;line-height:1.5;margin:6px 0}
    .meta{background:#f1f5f9;border-radius:10px;padding:12px;margin-top:16px;text-align:left;font-size:13px}
    .meta div{margin:4px 0}
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">${isOk ? '✓' : '!'}</div>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(result.message)}</p>
    <div class="meta">
      <div><strong>Mã tham chiếu:</strong> ${escapeHtml(result.txnRef || '—')}</div>
      <div><strong>Số tiền:</strong> ${escapeHtml(amountText)}</div>
      <div><strong>Trạng thái DB:</strong> ${escapeHtml(result.status)}</div>
    </div>
    <p style="margin-top:16px;font-size:12px">Bạn có thể đóng trang này và quay lại ứng dụng Smart Student Card.</p>
  </div>
</body>
</html>`);
}

/**
 * GET /api/v1/payments/vnpay/ipn
 * Public VNPay IPN Webhook (Source of Truth). Always returns HTTP 200 with { RspCode, Message }.
 */
export async function handleVnpayIpnRoute(req: Request, res: Response): Promise<void> {
  try {
    const result = await handleVnpayIpn(req.query as Record<string, unknown>);
    res.status(200).json(result);
  } catch (err) {
    console.error('[VNPay IPN Error]', err);
    res.status(200).json({ RspCode: '99', Message: 'Unknown error' });
  }
}

/**
 * GET /api/v1/payments/vnpay/status/:txnRef
 * Authenticated polling endpoint for Frontend / Mobile.
 */
export async function handleGetVnpayStatus(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    throw new AppError('Unauthorized', 401, 'UNAUTHORIZED');
  }

  const txnRef = String(req.params.txnRef ?? '').trim();
  if (!txnRef) {
    throw new AppError('txnRef is required', 400, 'INVALID_REQUEST');
  }

  const result = await getDepositStatus({
    txnRef,
    requesterRole: req.user.role,
    requesterStudentId: req.user.studentId,
  });

  res.status(200).json({ success: true, data: result });
}

/**
 * POST /api/v1/payments/vnpay/reconcile
 * Admin/Operator manual trigger for Flow D (QueryDR reconciliation of stale PENDING orders).
 */
export async function handleManualReconcile(req: Request, res: Response): Promise<void> {
  if (!req.user || (req.user.role !== 'ADMIN' && req.user.role !== 'OPERATOR')) {
    throw new AppError('Only ADMIN or OPERATOR can trigger reconciliation', 403, 'FORBIDDEN');
  }

  const summary = await reconcilePendingDeposits();
  res.status(200).json({ success: true, data: summary });
}
