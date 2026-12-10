import { Op, Transaction as SequelizeTx } from 'sequelize';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../../../config/env';
import { AppError } from '../middlewares/errorHandler';
import {
  Card,
  DepositOrder,
  LedgerEntry,
  sequelize,
  Student,
  Transaction,
  Wallet,
} from '../models';
import { safeDecryptProfile } from '../controllers/client/student.controller';
import {
  buildVnpayPaymentUrl,
  formatVnpayDate,
  generateVnpTxnRef,
  queryVnpayTransaction,
  sanitizeOrderInfo,
  verifyVnpaySignature,
} from '../utils/vnpay.util';

export interface CreateVnpayDepositResult {
  txnRef: string;
  studentId: string;
  amount: number;
  status: 'PENDING';
  paymentUrl: string;
  vnpCreateDate: string;
  vnpExpireDate: string;
  expiresAt: Date;
}

export interface VnpayIpnResponse {
  RspCode: string;
  Message: string;
}

function assertVnpayConfigured(): void {
  if (!env.vnpay.tmnCode || !env.vnpay.hashSecret) {
    throw new AppError(
      'VNPay chưa được cấu hình (thiếu VNP_TMN_CODE hoặc VNP_HASH_SECRET).',
      500,
      'VNPAY_NOT_CONFIGURED'
    );
  }
}

/**
 * Flow A: Create PENDING deposit_orders row and return signed VNPay checkout URL.
 */
export async function createVnpayDeposit(params: {
  studentId: string;
  actorUserId: number;
  amount: number;
  ipAddr: string;
  locale?: 'vn' | 'en';
  bankCode?: string;
}): Promise<CreateVnpayDepositResult> {
  assertVnpayConfigured();
  const { studentId, actorUserId, amount, ipAddr, locale = 'vn', bankCode } = params;

  if (!Number.isInteger(amount) || amount < env.vnpay.minAmount || amount > env.vnpay.maxAmount) {
    throw new AppError(
      `Số tiền nạp phải là số nguyên từ ${env.vnpay.minAmount.toLocaleString('vi-VN')} đến ${env.vnpay.maxAmount.toLocaleString('vi-VN')} VND.`,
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
  const expiresAt = new Date(now.getTime() + env.vnpay.expireMinutes * 60 * 1000);
  const vnpCreateDate = formatVnpayDate(now);
  const vnpExpireDate = formatVnpayDate(expiresAt);
  const txnRef = generateVnpTxnRef(now);
  const orderInfo = sanitizeOrderInfo(`Nap vi sinh vien ${studentId} ma ${txnRef}`);

  await DepositOrder.create({
    vnpTxnRef: txnRef,
    studentId,
    actorUserId,
    cardId: activeCard?.cardId ?? null,
    amount,
    status: 'PENDING',
    orderInfo,
    ipAddr,
    vnpCreateDate,
    vnpExpireDate,
    expiresAt,
  });

  const paymentUrl = buildVnpayPaymentUrl({
    txnRef,
    amountVnd: amount,
    orderInfo,
    ipAddr,
    createDate: vnpCreateDate,
    expireDate: vnpExpireDate,
    locale,
    bankCode,
  });

  return {
    txnRef,
    studentId,
    amount,
    status: 'PENDING',
    paymentUrl,
    vnpCreateDate,
    vnpExpireDate,
    expiresAt,
  };
}

/**
 * Shared atomic settlement used by BOTH IPN Webhook (Flow C) and QueryDR Reconcile (Flow D).
 * Locks both deposit_orders row and wallets row with SELECT ... FOR UPDATE.
 */
async function settleDepositOrderAtomically(params: {
  txnRef: string;
  isSuccess: boolean;
  vnpResponseCode: string;
  vnpTransactionStatus: string;
  vnpTransactionNo?: string | null;
  vnpBankCode?: string | null;
  vnpPayDate?: string | null;
  rawPayload: Record<string, unknown>;
  fallbackFailureStatus?: 'FAILED' | 'EXPIRED';
}): Promise<'CONFIRMED' | 'ALREADY_CONFIRMED' | 'NOT_FOUND'> {
  return sequelize.transaction(async (t) => {
    const lockedOrder = await DepositOrder.findOne({
      where: { vnpTxnRef: params.txnRef },
      lock: SequelizeTx.LOCK.UPDATE,
      transaction: t,
    });

    if (!lockedOrder) {
      return 'NOT_FOUND';
    }
    if (lockedOrder.status !== 'PENDING') {
      return 'ALREADY_CONFIRMED';
    }

    if (!params.isSuccess) {
      await lockedOrder.update(
        {
          status: params.fallbackFailureStatus ?? 'FAILED',
          vnpResponseCode: params.vnpResponseCode,
          vnpTransactionStatus: params.vnpTransactionStatus,
          vnpTransactionNo: params.vnpTransactionNo ?? null,
          vnpBankCode: params.vnpBankCode ?? null,
          vnpPayDate: params.vnpPayDate ?? null,
          rawIpnPayload: params.rawPayload,
        },
        { transaction: t }
      );
      return 'CONFIRMED';
    }

    const wallet = await Wallet.findOne({
      where: { studentId: lockedOrder.studentId },
      lock: SequelizeTx.LOCK.UPDATE,
      transaction: t,
    });
    if (!wallet) {
      throw new AppError(`Wallet not found for student: ${lockedOrder.studentId}`, 404, 'WALLET_NOT_FOUND');
    }

    const balanceBefore = BigInt(wallet.balance);
    const amountBig = BigInt(lockedOrder.amount);
    const balanceAfter = balanceBefore + amountBig;

    await wallet.update({ balance: Number(balanceAfter) }, { transaction: t });

    const tx = await Transaction.create(
      {
        txCode: uuidv4(),
        idempotencyKey: `vnpay:${lockedOrder.vnpTxnRef}`,
        studentId: lockedOrder.studentId,
        cardId: lockedOrder.cardId,
        orderId: null,
        actorUserId: Number(lockedOrder.actorUserId),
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

    // Double-entry balanced ledger entries (Auditability)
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
        vnpResponseCode: params.vnpResponseCode,
        vnpTransactionStatus: params.vnpTransactionStatus,
        vnpTransactionNo: params.vnpTransactionNo ?? null,
        vnpBankCode: params.vnpBankCode ?? null,
        vnpPayDate: params.vnpPayDate ?? null,
        transactionId: Number(tx.id),
        rawIpnPayload: params.rawPayload,
      },
      { transaction: t }
    );

    return 'CONFIRMED';
  });
}

/**
 * Flow B: Return URL verification (UI/UX ONLY — NEVER credits wallet here!).
 */
export async function handleVnpayReturn(rawQuery: Record<string, unknown>): Promise<{
  validSignature: boolean;
  txnRef: string;
  amount?: number;
  status: string;
  vnpResponseCode: string;
  vnpTransactionStatus?: string;
  message: string;
}> {
  const validSignature = verifyVnpaySignature(rawQuery);
  const txnRef = typeof rawQuery.vnp_TxnRef === 'string' ? rawQuery.vnp_TxnRef : '';
  const vnpResponseCode =
    typeof rawQuery.vnp_ResponseCode === 'string' ? rawQuery.vnp_ResponseCode : '';
  const vnpTransactionStatus =
    typeof rawQuery.vnp_TransactionStatus === 'string' ? rawQuery.vnp_TransactionStatus : '';

  if (!validSignature) {
    return {
      validSignature: false,
      txnRef,
      status: 'INVALID_SIGNATURE',
      vnpResponseCode,
      message: 'Chữ ký phản hồi từ VNPay không hợp lệ.',
    };
  }

  const order = txnRef ? await DepositOrder.findOne({ where: { vnpTxnRef: txnRef } }) : null;

  return {
    validSignature: true,
    txnRef,
    amount: order ? Number(order.amount) : Number(rawQuery.vnp_Amount ?? 0) / 100,
    status: order?.status ?? 'PENDING',
    vnpResponseCode,
    vnpTransactionStatus,
    message:
      vnpResponseCode === '00' && vnpTransactionStatus === '00'
        ? order?.status === 'SUCCESS'
          ? 'Nạp tiền thành công! Số dư ví đã được cập nhật.'
          : 'Thanh toán VNPay thành công! Hệ thống đang đồng bộ số dư ví...'
        : vnpResponseCode === '24'
          ? 'Bạn đã hủy giao dịch nạp tiền.'
          : `Giao dịch không thành công (mã VNPay: ${vnpResponseCode || 'UNKNOWN'}).`,
  };
}

/**
 * Flow C: VNPay IPN Webhook (Source of Truth for crediting student wallet).
 * Returns exact VNPay JSON contract: { RspCode, Message }.
 */
export async function handleVnpayIpn(rawQuery: Record<string, unknown>): Promise<VnpayIpnResponse> {
  // 1. Verify HMAC-SHA512 signature
  if (!verifyVnpaySignature(rawQuery)) {
    return { RspCode: '97', Message: 'Invalid Signature' };
  }

  const txnRef = typeof rawQuery.vnp_TxnRef === 'string' ? rawQuery.vnp_TxnRef : '';
  const vnpAmountRaw = Number(rawQuery.vnp_Amount ?? NaN);
  const vnpResponseCode =
    typeof rawQuery.vnp_ResponseCode === 'string' ? rawQuery.vnp_ResponseCode : '';
  const vnpTransactionStatus =
    typeof rawQuery.vnp_TransactionStatus === 'string' ? rawQuery.vnp_TransactionStatus : '';

  // 2. Check order exists
  const order = txnRef ? await DepositOrder.findOne({ where: { vnpTxnRef: txnRef } }) : null;
  if (!order) {
    return { RspCode: '01', Message: 'Order not Found' };
  }

  // 3. Verify amount matches DB (vnp_Amount is amount * 100)
  if (!Number.isFinite(vnpAmountRaw) || Math.round(vnpAmountRaw) !== Number(order.amount) * 100) {
    return { RspCode: '04', Message: 'Invalid Amount' };
  }

  // 4. Fast idempotency check
  if (order.status !== 'PENDING') {
    return { RspCode: '02', Message: 'Order already confirmed' };
  }

  // 5. Settle atomically inside DB transaction with row locks
  const isSuccess = vnpResponseCode === '00' && vnpTransactionStatus === '00';
  const outcome = await settleDepositOrderAtomically({
    txnRef,
    isSuccess,
    vnpResponseCode,
    vnpTransactionStatus,
    vnpTransactionNo:
      typeof rawQuery.vnp_TransactionNo === 'string' ? rawQuery.vnp_TransactionNo : null,
    vnpBankCode: typeof rawQuery.vnp_BankCode === 'string' ? rawQuery.vnp_BankCode : null,
    vnpPayDate: typeof rawQuery.vnp_PayDate === 'string' ? rawQuery.vnp_PayDate : null,
    rawPayload: rawQuery,
    fallbackFailureStatus: 'FAILED',
  });

  if (outcome === 'ALREADY_CONFIRMED') {
    return { RspCode: '02', Message: 'Order already confirmed' };
  }
  if (outcome === 'NOT_FOUND') {
    return { RspCode: '01', Message: 'Order not Found' };
  }

  return { RspCode: '00', Message: 'Confirm Success' };
}

/**
 * Polling endpoint for Frontend / Mobile to check real DB status of a VNPay deposit.
 */
export async function getDepositStatus(params: {
  txnRef: string;
  requesterRole: string;
  requesterStudentId?: string | null;
}): Promise<{
  txnRef: string;
  studentId: string;
  amount: number;
  status: string;
  vnpResponseCode: string | null;
  vnpTransactionStatus: string | null;
  vnpTransactionNo: string | null;
  vnpBankCode: string | null;
  vnpPayDate: string | null;
  transactionId: number | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}> {
  const order = await DepositOrder.findOne({ where: { vnpTxnRef: params.txnRef } });
  if (!order) {
    throw new AppError(`Deposit order not found: ${params.txnRef}`, 404, 'DEPOSIT_NOT_FOUND');
  }
  if (params.requesterRole === 'STUDENT' && order.studentId !== params.requesterStudentId) {
    throw new AppError('You can only view your own deposit orders', 403, 'FORBIDDEN');
  }

  return {
    txnRef: order.vnpTxnRef,
    studentId: order.studentId,
    amount: Number(order.amount),
    status: order.status,
    vnpResponseCode: order.vnpResponseCode,
    vnpTransactionStatus: order.vnpTransactionStatus,
    vnpTransactionNo: order.vnpTransactionNo,
    vnpBankCode: order.vnpBankCode,
    vnpPayDate: order.vnpPayDate,
    transactionId: order.transactionId ? Number(order.transactionId) : null,
    expiresAt: order.expiresAt,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

/**
 * Flow D: Background reconciliation worker for stale PENDING deposits past expiresAt.
 * Queries VNPay QueryDR API to recover missed IPNs, or marks EXPIRED/FAILED.
 */
export async function reconcilePendingDeposits(): Promise<{
  checked: number;
  succeeded: number;
  failedOrExpired: number;
}> {
  if (!env.vnpay.tmnCode || !env.vnpay.hashSecret) {
    return { checked: 0, succeeded: 0, failedOrExpired: 0 };
  }

  const staleOrders = await DepositOrder.findAll({
    where: {
      status: 'PENDING',
      expiresAt: { [Op.lt]: new Date() },
    },
    limit: 50,
    order: [['createdAt', 'ASC']],
  });

  let succeeded = 0;
  let failedOrExpired = 0;

  for (const order of staleOrders) {
    try {
      const dr = await queryVnpayTransaction({
        txnRef: order.vnpTxnRef,
        transactionDate: order.vnpCreateDate,
        orderInfo: order.orderInfo,
        ipAddr: order.ipAddr || '127.0.0.1',
      });

      const respCode = String(dr.vnp_ResponseCode ?? '');
      const txStatus = String(dr.vnp_TransactionStatus ?? '');
      const drAmount = Number(dr.vnp_Amount ?? 0);
      const expectedAmount = Number(order.amount) * 100;
      const amountValid = !Number.isNaN(drAmount) && drAmount === expectedAmount;
      const isSuccess = respCode === '00' && txStatus === '00' && amountValid;

      const outcome = await settleDepositOrderAtomically({
        txnRef: order.vnpTxnRef,
        isSuccess,
        vnpResponseCode: respCode || 'TIMEOUT',
        vnpTransactionStatus: txStatus || 'EXPIRED',
        vnpTransactionNo:
          typeof dr.vnp_TransactionNo === 'string' ? dr.vnp_TransactionNo : null,
        vnpBankCode: typeof dr.vnp_BankCode === 'string' ? dr.vnp_BankCode : null,
        vnpPayDate: typeof dr.vnp_PayDate === 'string' ? dr.vnp_PayDate : null,
        rawPayload: dr,
        fallbackFailureStatus: respCode === '91' || !respCode ? 'EXPIRED' : 'FAILED',
      });

      if (outcome === 'CONFIRMED') {
        if (isSuccess) succeeded += 1;
        else failedOrExpired += 1;
      }
    } catch {
      // If VNPay sandbox is temporarily unreachable, mark very old (>30m past expiry) as EXPIRED
      const graceCutoff = new Date(order.expiresAt.getTime() + 15 * 60 * 1000);
      if (new Date() > graceCutoff) {
        await order.update({ status: 'EXPIRED', vnpResponseCode: 'TIMEOUT' }).catch(() => undefined);
        failedOrExpired += 1;
      }
    }
  }

  return { checked: staleOrders.length, succeeded, failedOrExpired };
}
