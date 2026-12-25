import { Transaction as SequelizeTx } from 'sequelize';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../../../config/env';
import { safeDecryptProfile } from '../controllers/client/student.controller';
import { AppError } from '../middlewares/errorHandler';
import {
  Card,
  LedgerEntry,
  Order,
  sequelize,
  Student,
  Transaction,
  VietqrDeposit,
  Wallet,
} from '../models';
import {
  buildVietqrImageUrl,
  buildVietqrTransferContent,
  extractOrderVietqrRef,
  extractVietqrTxnRef,
  generateVietqrTxnRef,
} from '../utils/vietqr.util';
import { recordAuditEvent } from './audit.service';

export interface CreateVietqrDepositResult {
  txnRef: string;
  studentId: string;
  amount: number;
  status: 'PENDING';
  transferContent: string;
  bankId: string;
  accountNo: string;
  accountName: string;
  qrUrl: string;
  expiresAt: Date;
}

export interface SepayWebhookPayload {
  id?: number | string;
  gateway?: string;
  transactionDate?: string;
  accountNumber?: string;
  code?: string | null;
  content?: string | null;
  transferType?: string;
  transferAmount?: number | string;
  accumulated?: number | string;
  subAccount?: string | null;
  referenceCode?: string | null;
  description?: string | null;
  [key: string]: unknown;
}

function assertVietqrConfigured(): void {
  if (!env.vietqr.bankId || !env.vietqr.accountNo) {
    throw new AppError(
      'VietQR chưa được cấu hình (thiếu VIETQR_BANK_ID hoặc VIETQR_ACCOUNT_NO trong .env).',
      500,
      'VIETQR_NOT_CONFIGURED'
    );
  }
}

/**
 * Creates a PENDING VietQR deposit order and returns the VietQR Quick Link image URL
 * plus bank transfer details for the student to scan and pay.
 */
export async function createVietqrDeposit(params: {
  studentId: string;
  actorUserId: number;
  amount: number;
}): Promise<CreateVietqrDepositResult> {
  assertVietqrConfigured();
  const { studentId, actorUserId, amount } = params;

  if (!Number.isInteger(amount) || amount < env.vietqr.minAmount || amount > env.vietqr.maxAmount) {
    throw new AppError(
      `Số tiền nạp VietQR phải là số nguyên từ ${env.vietqr.minAmount.toLocaleString('vi-VN')} đến ${env.vietqr.maxAmount.toLocaleString('vi-VN')} VND.`,
      400,
      'INVALID_AMOUNT'
    );
  }

  const student = await Student.findByPk(studentId);
  if (!student) {
    throw new AppError(`Student not found: ${studentId}`, 404, 'STUDENT_NOT_FOUND');
  }
  if (safeDecryptProfile(student).walletStatus === 'SUSPENDED') {
    throw new AppError('Ví sinh viên đang bị tạm khóa, không thể nạp tiền.', 423, 'WALLET_SUSPENDED');
  }

  const activeCard = await Card.findOne({
    where: { studentId, cardStatus: 'ACTIVE' },
    order: [['createdAt', 'DESC']],
  });

  const now = new Date();
  const expiresAt = new Date(now.getTime() + env.vietqr.expireMinutes * 60 * 1000);
  const txnRef = generateVietqrTxnRef(now);
  const transferContent = buildVietqrTransferContent(txnRef);
  const qrUrl = buildVietqrImageUrl({
    bankId: env.vietqr.bankId,
    accountNo: env.vietqr.accountNo,
    accountName: env.vietqr.accountName,
    template: env.vietqr.template,
    amount,
    transferContent,
  });

  await VietqrDeposit.create({
    txnRef,
    studentId,
    actorUserId,
    cardId: activeCard?.cardId ?? null,
    amount,
    transferContent,
    bankId: env.vietqr.bankId,
    accountNo: env.vietqr.accountNo,
    accountName: env.vietqr.accountName || env.vietqr.accountNo,
    qrUrl,
    status: 'PENDING',
    expiresAt,
  });

  return {
    txnRef,
    studentId,
    amount,
    status: 'PENDING',
    transferContent,
    bankId: env.vietqr.bankId,
    accountNo: env.vietqr.accountNo,
    accountName: env.vietqr.accountName || env.vietqr.accountNo,
    qrUrl,
    expiresAt,
  };
}

/**
 * Atomically settles a PENDING VietQR deposit order, credits the student's wallet,
 * creates a TOP_UP Transaction + double-entry LedgerEntry rows.
 */
async function settleVietqrDepositAtomically(params: {
  txnRef: string;
  paidAmount: number;
  sepayTxId?: string | null;
  bankReferenceCode?: string | null;
  bankGateway?: string | null;
  paidAt?: Date;
  rawWebhookPayload?: Record<string, unknown> | null;
  actorUserIdOverride?: number | null;
}): Promise<{
  outcome: 'CONFIRMED' | 'ALREADY_CONFIRMED' | 'NOT_FOUND' | 'AMOUNT_INSUFFICIENT';
  studentId?: string;
  amount?: number;
  transactionId?: number;
}> {
  return sequelize.transaction(async (t) => {
    const lockedOrder = await VietqrDeposit.findOne({
      where: { txnRef: params.txnRef },
      lock: SequelizeTx.LOCK.UPDATE,
      transaction: t,
    });

    if (!lockedOrder) {
      return { outcome: 'NOT_FOUND' };
    }
    if (lockedOrder.status !== 'PENDING') {
      return {
        outcome: 'ALREADY_CONFIRMED',
        studentId: lockedOrder.studentId,
        amount: Number(lockedOrder.amount),
        transactionId: lockedOrder.transactionId ? Number(lockedOrder.transactionId) : undefined,
      };
    }

    const expectedAmount = Number(lockedOrder.amount);
    if (params.paidAmount < expectedAmount) {
      return {
        outcome: 'AMOUNT_INSUFFICIENT',
        studentId: lockedOrder.studentId,
        amount: expectedAmount,
      };
    }

    const wallet = await Wallet.findOne({
      where: { studentId: lockedOrder.studentId },
      lock: SequelizeTx.LOCK.UPDATE,
      transaction: t,
    });
    if (!wallet) {
      throw new AppError(
        `Wallet not found for student: ${lockedOrder.studentId}`,
        404,
        'WALLET_NOT_FOUND'
      );
    }

    const balanceBefore = BigInt(wallet.balance);
    const amountBig = BigInt(expectedAmount);
    const balanceAfter = balanceBefore + amountBig;

    await wallet.update({ balance: Number(balanceAfter) }, { transaction: t });

    const tx = await Transaction.create(
      {
        txCode: uuidv4(),
        idempotencyKey: `vietqr:${lockedOrder.txnRef}`,
        studentId: lockedOrder.studentId,
        cardId: lockedOrder.cardId,
        orderId: null,
        actorUserId: Number(params.actorUserIdOverride ?? lockedOrder.actorUserId),
        txType: 'TOP_UP',
        amount: Number(amountBig),
        balanceBefore: Number(balanceBefore),
        balanceAfter: Number(balanceAfter),
        cardCounter: null,
        signatureHex: null,
        verifyStatus: 'VERIFIED',
        failureReason: null,
      },
      { transaction: t }
    );

    await LedgerEntry.bulkCreate(
      [
        {
          transactionId: Number(tx.id),
          accountType: 'SYSTEM_CASH',
          studentId: null,
          entryType: 'DEBIT',
          amount: Number(amountBig),
          balanceAfter: null,
        },
        {
          transactionId: Number(tx.id),
          accountType: 'STUDENT_WALLET',
          studentId: lockedOrder.studentId,
          entryType: 'CREDIT',
          amount: Number(amountBig),
          balanceAfter: Number(balanceAfter),
        },
      ],
      { transaction: t }
    );

    await lockedOrder.update(
      {
        status: 'SUCCESS',
        sepayTxId: params.sepayTxId ?? null,
        bankReferenceCode: params.bankReferenceCode ?? null,
        bankGateway: params.bankGateway ?? null,
        paidAmount: params.paidAmount,
        paidAt: params.paidAt ?? new Date(),
        transactionId: Number(tx.id),
        rawWebhookPayload: params.rawWebhookPayload ?? null,
      },
      { transaction: t }
    );

    return {
      outcome: 'CONFIRMED',
      studentId: lockedOrder.studentId,
      amount: Number(amountBig),
      transactionId: Number(tx.id),
    };
  });
}

/**
 * Processes an incoming SePay bank-transfer webhook.
 * Idempotent by both `sepay_tx_id` and `txn_ref`.
 */
export async function handleSepayWebhook(payload: SepayWebhookPayload): Promise<{
  handled: boolean;
  reason: string;
  txnRef?: string;
  transactionId?: number;
}> {
  // 1. Only process incoming transfers
  if (String(payload.transferType ?? '').toLowerCase() !== 'in') {
    return { handled: false, reason: 'IGNORED_OUTGOING_TRANSFER' };
  }

  const sepayTxId =
    payload.id !== undefined && payload.id !== null ? String(payload.id).trim() : null;

  // 2. Fast idempotency check by SePay transaction ID
  if (sepayTxId) {
    const existingBySepayId = await VietqrDeposit.findOne({ where: { sepayTxId } });
    if (existingBySepayId) {
      return {
        handled: false,
        reason: 'DUPLICATE_SEPAY_TX_ID',
        txnRef: existingBySepayId.txnRef,
      };
    }
  }

  // 3. Extract our SCYYMMDDXXXXXX (wallet top-up) OR TTYYMMDDXXXXXX (direct order payment) reference
  const txnRef = extractVietqrTxnRef(payload.code, payload.content, payload.description);
  const orderRef = txnRef
    ? null
    : extractOrderVietqrRef(payload.code, payload.content, payload.description);

  if (!txnRef && !orderRef) {
    return { handled: false, reason: 'TXN_REF_NOT_FOUND_IN_CONTENT' };
  }

  const paidAmount = Math.round(Number(payload.transferAmount ?? 0));
  if (!Number.isFinite(paidAmount) || paidAmount <= 0) {
    return { handled: false, reason: 'INVALID_TRANSFER_AMOUNT', txnRef: txnRef ?? orderRef ?? undefined };
  }

  const parsedPaidAt =
    typeof payload.transactionDate === 'string' && !Number.isNaN(Date.parse(payload.transactionDate))
      ? new Date(payload.transactionDate)
      : new Date();

  // Direct Order Payment via VietQR + SePay (prefix TT...)
  if (orderRef) {
    if (sepayTxId) {
      const existingOrderBySepay = await Order.findOne({ where: { sepayTxId } });
      if (existingOrderBySepay) {
        return {
          handled: false,
          reason: 'DUPLICATE_SEPAY_TX_ID',
          txnRef: orderRef,
        };
      }
    }

    const orderResult = await sequelize.transaction(async (t) => {
      const lockedOrder = await Order.findOne({
        where: { vietqrRef: orderRef },
        lock: SequelizeTx.LOCK.UPDATE,
        transaction: t,
      });
      if (!lockedOrder) {
        return { outcome: 'NOT_FOUND' as const };
      }
      if (lockedOrder.status !== 'PENDING') {
        return { outcome: 'ALREADY_CONFIRMED' as const, orderCode: lockedOrder.orderCode };
      }
      if (paidAmount < Number(lockedOrder.totalAmount)) {
        return { outcome: 'AMOUNT_INSUFFICIENT' as const, orderCode: lockedOrder.orderCode };
      }

      await lockedOrder.update(
        {
          status: 'PAID',
          sepayTxId,
          paidAt: parsedPaidAt,
        },
        { transaction: t }
      );

      return {
        outcome: 'CONFIRMED' as const,
        orderCode: lockedOrder.orderCode,
        studentId: lockedOrder.studentId,
        amount: Number(lockedOrder.totalAmount),
      };
    });

    if (orderResult.outcome === 'CONFIRMED') {
      void recordAuditEvent({
        action: 'ORDER_VIETQR_PAID',
        severity: 'INFO',
        studentId: orderResult.studentId ?? null,
        description: `Thanh toán trực tiếp VietQR (SePay) thành công cho đơn ${orderResult.orderCode} (${orderResult.amount.toLocaleString('vi-VN')} VND).`,
        metadata: {
          orderRef,
          orderCode: orderResult.orderCode,
          sepayTxId,
          paidAmount,
          bankGateway: payload.gateway ?? null,
        },
      });
      return { handled: true, reason: 'ORDER_CONFIRMED', txnRef: orderRef };
    }

    return { handled: false, reason: orderResult.outcome, txnRef: orderRef };
  }

  if (!txnRef) {
    return { handled: false, reason: 'TXN_REF_NOT_FOUND_IN_CONTENT' };
  }

  const result = await settleVietqrDepositAtomically({
    txnRef,
    paidAmount,
    sepayTxId,
    bankReferenceCode:
      typeof payload.referenceCode === 'string' ? payload.referenceCode.trim() : null,
    bankGateway: typeof payload.gateway === 'string' ? payload.gateway.trim() : null,
    paidAt: parsedPaidAt,
    rawWebhookPayload: payload,
  });

  if (result.outcome === 'CONFIRMED') {
    void recordAuditEvent({
      action: 'VIETQR_DEPOSIT_SUCCESS',
      severity: 'INFO',
      studentId: result.studentId ?? null,
      description: `Nạp tiền VietQR (SePay) thành công cho đơn ${txnRef} (+${(result.amount ?? 0).toLocaleString('vi-VN')} VND).`,
      metadata: {
        txnRef,
        sepayTxId,
        bankGateway: payload.gateway ?? null,
        bankReferenceCode: payload.referenceCode ?? null,
        paidAmount,
        transactionId: result.transactionId,
      },
    });
    return {
      handled: true,
      reason: 'CONFIRMED',
      txnRef,
      transactionId: result.transactionId,
    };
  }

  return {
    handled: false,
    reason: result.outcome,
    txnRef,
  };
}

/**
 * Polling endpoint for Mobile / Web to check real DB status of a VietQR deposit.
 */
export async function getVietqrDepositStatus(params: {
  txnRef: string;
  requesterRole: string;
  requesterStudentId?: string | null;
}): Promise<{
  txnRef: string;
  studentId: string;
  amount: number;
  status: string;
  transferContent: string;
  bankId: string;
  accountNo: string;
  accountName: string;
  qrUrl: string;
  bankGateway: string | null;
  bankReferenceCode: string | null;
  paidAmount: number | null;
  paidAt: Date | null;
  transactionId: number | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}> {
  const order = await VietqrDeposit.findOne({ where: { txnRef: params.txnRef } });
  if (!order) {
    throw new AppError(`VietQR deposit order not found: ${params.txnRef}`, 404, 'DEPOSIT_NOT_FOUND');
  }
  if (params.requesterRole === 'STUDENT' && order.studentId !== params.requesterStudentId) {
    throw new AppError('You can only view your own deposit orders', 403, 'FORBIDDEN');
  }

  // Auto-mark expired if still PENDING past expiresAt
  if (order.status === 'PENDING' && new Date() > order.expiresAt) {
    await order.update({ status: 'EXPIRED' });
  }

  return {
    txnRef: order.txnRef,
    studentId: order.studentId,
    amount: Number(order.amount),
    status: String(order.status),
    transferContent: order.transferContent,
    bankId: order.bankId,
    accountNo: order.accountNo,
    accountName: order.accountName,
    qrUrl: order.qrUrl,
    bankGateway: order.bankGateway,
    bankReferenceCode: order.bankReferenceCode,
    paidAmount: order.paidAmount !== null ? Number(order.paidAmount) : null,
    paidAt: order.paidAt,
    transactionId: order.transactionId !== null ? Number(order.transactionId) : null,
    expiresAt: order.expiresAt,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

/**
 * Admin manual confirmation for a PENDING VietQR deposit (useful for support or offline demo).
 */
export async function adminConfirmVietqrDeposit(params: {
  txnRef: string;
  actorUserId: number;
  actorUsername?: string | null;
  actorRole?: string | null;
  ipAddr?: string | null;
}) {
  const existing = await VietqrDeposit.findOne({ where: { txnRef: params.txnRef } });
  if (!existing) {
    throw new AppError(`VietQR deposit order not found: ${params.txnRef}`, 404, 'DEPOSIT_NOT_FOUND');
  }

  const result = await settleVietqrDepositAtomically({
    txnRef: params.txnRef,
    paidAmount: Number(existing.amount),
    bankGateway: 'ADMIN_MANUAL',
    bankReferenceCode: `MANUAL-${Date.now()}`,
    paidAt: new Date(),
    actorUserIdOverride: params.actorUserId,
    rawWebhookPayload: {
      manualConfirmBy: params.actorUsername ?? params.actorUserId,
      confirmedAt: new Date().toISOString(),
    },
  });

  if (result.outcome === 'ALREADY_CONFIRMED') {
    throw new AppError('Đơn nạp VietQR này đã được xử lý trước đó.', 409, 'DEPOSIT_ALREADY_SETTLED');
  }

  void recordAuditEvent({
    actorUserId: params.actorUserId,
    actorUsername: params.actorUsername ?? null,
    actorRole: params.actorRole ?? null,
    ipAddr: params.ipAddr ?? null,
    action: 'VIETQR_DEPOSIT_MANUAL_CONFIRM',
    severity: 'MEDIUM',
    studentId: result.studentId ?? null,
    description: `Admin xác nhận thủ công đơn nạp VietQR ${params.txnRef} (+${(result.amount ?? 0).toLocaleString('vi-VN')} VND).`,
    metadata: { txnRef: params.txnRef, transactionId: result.transactionId },
  });

  return {
    txnRef: params.txnRef,
    status: 'SUCCESS',
    amount: result.amount ?? Number(existing.amount),
    transactionId: result.transactionId ?? null,
  };
}
