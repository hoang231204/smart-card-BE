import { Transaction as SequelizeTx } from 'sequelize';
import { v4 as uuidv4 } from 'uuid';
import { AppError } from '../middlewares/errorHandler';
import { Card, LedgerEntry, Order, PaymentChallenge, sequelize, Student, Transaction, Wallet } from '../models';
import { safeDecryptProfile } from '../controllers/client/student.controller';
import {
  buildSignTransactionPayload,
  decodeCardStatus,
  decodeSignTransaction,
  encodeGetCardStatus,
  encodeSignTransaction,
} from '../utils/apduCodec';
import { randomHex, sha256Hex, verifyTransactionSignature } from '../utils/ecdsaCrypto';
import { ensureAppletSelected, sendApduCommand } from './apdu.service';
import { recordAuditEvent } from './audit.service';
import { verifyCardPin } from './card.service';

const DEFAULT_CHALLENGE_TTL_SECONDS = 120;

/**
 * POST /api/v1/payments/initiate
 * Generates paymentId (16B UUID), challenge (32B), merchantHash (SHA-256),
 * expiresAtUnix (8B), packs exact 116-byte payload and stores in payment_challenges.
 */
export async function initiatePayment(params: {
  orderId: number;
  cardId: string;
  ttlSeconds?: number;
}) {
  const { orderId, cardId, ttlSeconds = DEFAULT_CHALLENGE_TTL_SECONDS } = params;

  const order = await Order.findByPk(orderId);
  if (!order) {
    throw new AppError(`Order not found: ${orderId}`, 404, 'ORDER_NOT_FOUND');
  }
  if (order.status !== 'PENDING') {
    throw new AppError(`Order is not in PENDING status (current: ${order.status})`, 409, 'ORDER_NOT_PENDING');
  }

  const card = await Card.findByPk(cardId);
  if (!card) {
    throw new AppError(`Card not found: ${cardId}`, 404, 'CARD_NOT_FOUND');
  }
  if (order.studentId && order.studentId !== card.studentId) {
    throw new AppError(
      'Đơn hàng này thuộc về sinh viên khác, không thể khởi tạo thanh toán bằng thẻ này',
      403,
      'FORBIDDEN'
    );
  }
  if (card.cardStatus !== 'ACTIVE' || card.pinBlocked) {
    throw new AppError('Card is not active or PIN is blocked', 423, 'CARD_UNAVAILABLE');
  }
  if (card.mustChangePin) {
    throw new AppError(
      'Bạn cần đổi mã PIN mặc định (123456) trước khi thực hiện thanh toán.',
      403,
      'MUST_CHANGE_PIN'
    );
  }
  if (!card.publicKeyPem) {
    throw new AppError('Card has no registered ECDSA public key', 409, 'CARD_KEY_NOT_INITIALIZED');
  }

  const student = await Student.findByPk(card.studentId);
  if (student && safeDecryptProfile(student).walletStatus === 'SUSPENDED') {
    throw new AppError('Ví sinh viên đang bị tạm khóa, không thể thanh toán.', 423, 'WALLET_SUSPENDED');
  }

  const amount = Number(order.totalAmount);
  const wallet = await Wallet.findOne({ where: { studentId: card.studentId } });
  if (!wallet) {
    throw new AppError('Student wallet not found', 404, 'WALLET_NOT_FOUND');
  }
  if (BigInt(wallet.balance) < BigInt(amount)) {
    throw new AppError(
      `Số dư ví không đủ. Hiện có: ${Number(wallet.balance).toLocaleString('vi-VN')} ₫, cần: ${amount.toLocaleString('vi-VN')} ₫.`,
      400,
      'INSUFFICIENT_BALANCE'
    );
  }

  const paymentId = uuidv4();
  const currency = 'VND';
  const merchantHashHex = sha256Hex(`SMART_CARD_PAYMENT:${order.orderCode}`);
  const challengeHex = randomHex(32);
  const expiresAtUnix = Math.floor(Date.now() / 1000) + ttlSeconds;

  const payload116 = buildSignTransactionPayload({
    paymentId,
    cardId: card.cardId,
    amount,
    currency,
    merchantHashHex,
    challengeHex,
    expiresAtUnix,
  });
  const rawPayloadHex = payload116.toString('hex').toUpperCase();

  await PaymentChallenge.create({
    paymentId,
    orderId: Number(order.id),
    cardId: card.cardId,
    amount,
    currency,
    merchantHashHex,
    challengeHex,
    rawPayloadHex,
    expiresAtUnix,
    status: 'PENDING',
  });

  return {
    paymentId,
    orderId: Number(order.id),
    orderCode: order.orderCode,
    cardId: card.cardId,
    amount,
    currency,
    merchantHashHex,
    challengeHex,
    rawPayloadHex,
    expiresAtUnix,
    status: 'PENDING',
  };
}

/**
 * POST /api/v1/payments/confirm
 * 1. Validate challenge exists, PENDING, and not expired.
 * 2. Ensure card PIN is verified (or verify PIN first if provided).
 * 3. Send 116-byte payload to SIGN_TRANSACTION (80 50 00 00).
 * 4. Verify 64-byte IEEE P1363 ECDSA signature over 120 bytes (116B + 4B counter).
 * 5. Open MySQL Transaction (SELECT ... FOR UPDATE on wallets):
 *    check balance >= amount, counter > last_counter, challenge still PENDING & valid.
 * 6. Deduct wallet, update card.lastCounter, mark challenge USED, order PAID, insert Transaction.
 */
export interface ConfirmPaymentResult {
  transactionId: number;
  txCode: string;
  paymentId: string;
  orderId: number;
  orderCode: string;
  studentId: string;
  cardId: string;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  cardCounter: number;
  verifyStatus: string;
  orderStatus: string;
  createdAt: Date;
}

export async function confirmPayment(params: {
  paymentId: string;
  actorUserId: number;
  requesterRole?: string;
  requesterStudentId?: string | null;
  pin?: string;
  idempotencyKey?: string;
  /** Optional override for testing tampered payload / signature (TC05) */
  tamperedPayloadHex?: string;
}): Promise<ConfirmPaymentResult> {
  const {
    paymentId,
    actorUserId,
    requesterRole,
    requesterStudentId,
    pin,
    idempotencyKey,
    tamperedPayloadHex,
  } = params;
  const normalizedKey = idempotencyKey?.trim() ? `pay:${idempotencyKey.trim()}` : null;

  // Idempotency replay check: enforce ownership BEFORE returning cached receipt
  if (normalizedKey) {
    const existingTx = await Transaction.findOne({ where: { idempotencyKey: normalizedKey } });
    if (existingTx) {
      if (
        requesterRole === 'STUDENT' &&
        requesterStudentId &&
        existingTx.studentId !== requesterStudentId
      ) {
        throw new AppError(
          'Idempotency-Key không thuộc quyền sở hữu của bạn',
          403,
          'FORBIDDEN'
        );
      }
      const existingOrder = existingTx.orderId ? await Order.findByPk(existingTx.orderId) : null;
      return {
        transactionId: Number(existingTx.id),
        txCode: existingTx.txCode,
        paymentId,
        orderId: Number(existingTx.orderId ?? 0),
        orderCode: existingOrder?.orderCode ?? '',
        studentId: existingTx.studentId,
        cardId: existingTx.cardId ?? '',
        amount: Number(existingTx.amount),
        balanceBefore: Number(existingTx.balanceBefore),
        balanceAfter: Number(existingTx.balanceAfter),
        cardCounter: Number(existingTx.cardCounter ?? 0),
        verifyStatus: existingTx.verifyStatus,
        orderStatus: existingOrder?.status ?? 'PAID',
        createdAt: existingTx.createdAt,
      };
    }
  }

  const challenge = await PaymentChallenge.findByPk(paymentId);
  if (!challenge) {
    throw new AppError(`Payment challenge not found: ${paymentId}`, 404, 'CHALLENGE_NOT_FOUND');
  }
  if (challenge.status !== 'PENDING') {
    throw new AppError(
      `Payment challenge already processed (status: ${challenge.status})`,
      409,
      'CHALLENGE_ALREADY_USED'
    );
  }

  const nowUnix = Math.floor(Date.now() / 1000);
  if (nowUnix > Number(challenge.expiresAtUnix)) {
    await challenge.update({ status: 'EXPIRED' });
    throw new AppError('Payment challenge has expired', 410, 'CHALLENGE_EXPIRED');
  }

  const card = await Card.findByPk(challenge.cardId);
  if (!card) {
    throw new AppError('Card associated with challenge not found', 404, 'CARD_NOT_FOUND');
  }
  if (card.cardStatus !== 'ACTIVE' || card.pinBlocked) {
    throw new AppError('Card is blocked or not active', 423, 'CARD_UNAVAILABLE');
  }
  if (card.mustChangePin) {
    throw new AppError(
      'Bạn cần đổi mã PIN mặc định (123456) trước khi thực hiện thanh toán.',
      403,
      'MUST_CHANGE_PIN'
    );
  }
  if (!card.publicKeyPem) {
    throw new AppError('Card public key is missing', 409, 'CARD_KEY_NOT_INITIALIZED');
  }

  // Step 1: Verify PIN if provided, otherwise verify card status has pinValidated = 1
  if (pin) {
    await verifyCardPin(card.cardId, pin);
  } else {
    const sessionId = await ensureAppletSelected(card);
    const statusRes = await sendApduCommand({
      sessionId,
      cardId: card.cardId,
      commandName: 'GET_CARD_STATUS',
      commandHex: encodeGetCardStatus(),
    });
    const status = decodeCardStatus(statusRes.raw.data);
    if (!status.pinValidated) {
      throw new AppError('Card PIN must be verified before signing transaction', 403, 'PIN_NOT_VERIFIED');
    }
  }

  // Step 2: Send SIGN_TRANSACTION (80 50 00 00) with 116-byte payload
  const sessionId = await ensureAppletSelected(card);
  const payloadToSend = tamperedPayloadHex ?? challenge.rawPayloadHex;
  const signRes = await sendApduCommand({
    sessionId,
    cardId: card.cardId,
    commandName: 'SIGN_TRANSACTION',
    commandHex: encodeSignTransaction(payloadToSend),
  });
  const decodedSig = decodeSignTransaction(signRes.raw.data);

  // Step 3: Verify ECDSA signature on original 116B payload + 4B counter (120B)
  const isSignatureValid = verifyTransactionSignature({
    payload116Hex: challenge.rawPayloadHex,
    counter: decodedSig.counter,
    signature64Hex: decodedSig.signatureHex,
    publicKeyPem: card.publicKeyPem,
  });

  if (!isSignatureValid) {
    await challenge.update({ status: 'REJECTED' });
    const wallet = await Wallet.findOne({ where: { studentId: card.studentId } });
    const currentBalance = wallet ? Number(wallet.balance) : 0;

    await Transaction.create({
      txCode: uuidv4(),
      studentId: card.studentId,
      cardId: card.cardId,
      orderId: Number(challenge.orderId),
      actorUserId,
      txType: 'PAYMENT',
      amount: Number(challenge.amount),
      balanceBefore: currentBalance,
      balanceAfter: currentBalance,
      cardCounter: null, // Do not lock counter slot on failed verification
      signatureHex: decodedSig.signatureHex,
      verifyStatus: 'INVALID_SIGNATURE',
      failureReason: 'ECDSA secp256r1 signature verification failed',
    });

    void recordAuditEvent({
      action: 'SIGNATURE_VERIFICATION_FAILED',
      severity: 'CRITICAL',
      result: 'FAILED',
      actorUserId,
      studentId: card.studentId,
      cardId: card.cardId,
      description: `Xác minh chữ ký ECDSA P-256 thất bại cho payment ${paymentId}.`,
      metadata: { paymentId, orderId: Number(challenge.orderId) },
    });

    throw new AppError(
      'Transaction signature verification failed',
      400,
      'INVALID_SIGNATURE'
    );
  }

  // Step 4: Atomic MySQL Transaction with row-level lock (SELECT ... FOR UPDATE)
  return sequelize.transaction(async (t) => {
    const lockedChallenge = await PaymentChallenge.findByPk(paymentId, {
      lock: SequelizeTx.LOCK.UPDATE,
      transaction: t,
    });
    if (!lockedChallenge || lockedChallenge.status !== 'PENDING') {
      throw new AppError('Payment challenge already used or invalid', 409, 'CHALLENGE_ALREADY_USED');
    }
    if (Math.floor(Date.now() / 1000) > Number(lockedChallenge.expiresAtUnix)) {
      throw new AppError('Payment challenge expired', 410, 'CHALLENGE_EXPIRED');
    }

    const lockedOrder = await Order.findByPk(lockedChallenge.orderId, {
      lock: SequelizeTx.LOCK.UPDATE,
      transaction: t,
    });
    if (!lockedOrder || lockedOrder.status !== 'PENDING') {
      throw new AppError('Order is already paid or cancelled', 409, 'ORDER_NOT_PENDING');
    }

    const lockedCard = await Card.findByPk(card.cardId, {
      lock: SequelizeTx.LOCK.UPDATE,
      transaction: t,
    });
    if (!lockedCard) {
      throw new AppError('Card not found', 404, 'CARD_NOT_FOUND');
    }
    if (lockedCard.cardStatus !== 'ACTIVE' || lockedCard.pinBlocked) {
      throw new AppError('Card is blocked or not active', 423, 'CARD_UNAVAILABLE');
    }
    if (lockedCard.mustChangePin) {
      throw new AppError(
        'Bạn cần đổi mã PIN mặc định (123456) trước khi thực hiện thanh toán.',
        403,
        'MUST_CHANGE_PIN'
      );
    }
    if (lockedOrder.studentId && lockedOrder.studentId !== lockedCard.studentId) {
      throw new AppError('Order belongs to another student', 403, 'FORBIDDEN');
    }
    const lockedStudent = await Student.findByPk(lockedCard.studentId, { transaction: t });
    if (lockedStudent && safeDecryptProfile(lockedStudent).walletStatus === 'SUSPENDED') {
      throw new AppError('Ví sinh viên đang bị tạm khóa, không thể thanh toán.', 423, 'WALLET_SUSPENDED');
    }

    // Anti-replay counter check: counter MUST be strictly greater than lastCounter
    if (decodedSig.counter <= Number(lockedCard.lastCounter)) {
      void recordAuditEvent({
        action: 'COUNTER_ROLLBACK_DETECTED',
        severity: 'CRITICAL',
        result: 'FAILED',
        actorUserId,
        studentId: lockedCard.studentId,
        cardId: lockedCard.cardId,
        description: `Phát hiện bất thường counter trên thẻ ${lockedCard.cardNumber}: incoming=${decodedSig.counter} <= last=${lockedCard.lastCounter}.`,
        metadata: { paymentId, incomingCounter: decodedSig.counter, lastCounter: Number(lockedCard.lastCounter) },
      });
      throw new AppError(
        `Phát hiện bất thường counter (replay/rollback): card counter (${decodedSig.counter}) <= lastCounter (${lockedCard.lastCounter})`,
        409,
        'COUNTER_ROLLBACK_DETECTED'
      );
    }

    const lockedWallet = await Wallet.findOne({
      where: { studentId: lockedCard.studentId },
      lock: SequelizeTx.LOCK.UPDATE,
      transaction: t,
    });
    if (!lockedWallet) {
      throw new AppError('Student wallet not found', 404, 'WALLET_NOT_FOUND');
    }

    const balanceBefore = BigInt(lockedWallet.balance);
    const amountBig = BigInt(lockedChallenge.amount);

    if (balanceBefore < amountBig) {
      throw new AppError(
        `Insufficient wallet balance. Available: ${balanceBefore.toString()}, Required: ${amountBig.toString()}`,
        400,
        'INSUFFICIENT_BALANCE'
      );
    }

    const balanceAfter = balanceBefore - amountBig;

    // Perform all state updates atomically
    await lockedWallet.update({ balance: Number(balanceAfter) }, { transaction: t });
    await lockedCard.update({ lastCounter: decodedSig.counter }, { transaction: t });
    await lockedChallenge.update({ status: 'USED' }, { transaction: t });
    await lockedOrder.update(
      { status: 'PAID', studentId: lockedCard.studentId },
      { transaction: t }
    );

    const tx = await Transaction.create(
      {
        txCode: uuidv4(),
        idempotencyKey: normalizedKey,
        studentId: lockedCard.studentId,
        cardId: lockedCard.cardId,
        orderId: Number(lockedOrder.id),
        actorUserId,
        txType: 'PAYMENT',
        amount: Number(amountBig),
        balanceBefore: Number(balanceBefore),
        balanceAfter: Number(balanceAfter),
        cardCounter: decodedSig.counter,
        signatureHex: decodedSig.signatureHex,
        verifyStatus: 'VERIFIED',
        failureReason: null,
      },
      { transaction: t }
    );

    // Double-entry balanced ledger entries (UC09)
    await LedgerEntry.bulkCreate(
      [
        {
          transactionId: Number(tx.id),
          accountType: 'STUDENT_WALLET',
          studentId: lockedCard.studentId,
          entryType: 'DEBIT',
          amount: Number(amountBig),
          balanceAfter: Number(balanceAfter),
        },
        {
          transactionId: Number(tx.id),
          accountType: 'MERCHANT_REVENUE',
          studentId: null,
          entryType: 'CREDIT',
          amount: Number(amountBig),
          balanceAfter: null,
        },
      ],
      { transaction: t }
    );

    return {
      transactionId: Number(tx.id),
      txCode: tx.txCode,
      paymentId: lockedChallenge.paymentId,
      orderId: Number(lockedOrder.id),
      orderCode: lockedOrder.orderCode,
      studentId: lockedCard.studentId,
      cardId: lockedCard.cardId,
      amount: Number(amountBig),
      balanceBefore: Number(balanceBefore),
      balanceAfter: Number(balanceAfter),
      cardCounter: decodedSig.counter,
      verifyStatus: tx.verifyStatus,
      orderStatus: 'PAID',
      createdAt: tx.createdAt,
    };
  });
}

/**
 * GET /api/v1/payments/:paymentId
 * Allows Client/Operator to query authoritative payment state after timeout (no blind retry).
 */
export async function getPaymentStatus(params: {
  paymentId: string;
  requesterRole: string;
  requesterStudentId?: string | null;
}): Promise<{
  paymentId: string;
  orderId: number;
  orderCode: string;
  cardId: string;
  studentId: string;
  amount: number;
  currency: string;
  status: string;
  orderStatus: string;
  expiresAtUnix: number;
  transaction: {
    transactionId: number;
    txCode: string;
    balanceAfter: number;
    cardCounter: number | null;
    verifyStatus: string;
    createdAt: Date;
  } | null;
}> {
  const challenge = await PaymentChallenge.findByPk(params.paymentId);
  if (!challenge) {
    throw new AppError(`Payment not found: ${params.paymentId}`, 404, 'CHALLENGE_NOT_FOUND');
  }

  const card = await Card.findByPk(challenge.cardId);
  if (params.requesterRole === 'STUDENT' && card?.studentId !== params.requesterStudentId) {
    throw new AppError('You can only view your own payment status', 403, 'FORBIDDEN');
  }

  const order = await Order.findByPk(challenge.orderId);
  const tx = order
    ? await Transaction.findOne({
        where: { orderId: Number(order.id), txType: 'PAYMENT' },
        order: [['createdAt', 'DESC']],
      })
    : null;

  const nowUnix = Math.floor(Date.now() / 1000);
  let effectiveStatus: string = challenge.status;
  if (effectiveStatus === 'PENDING' && nowUnix > Number(challenge.expiresAtUnix)) {
    effectiveStatus = 'EXPIRED';
  } else if (effectiveStatus === 'USED') {
    effectiveStatus = 'COMPLETED';
  }

  return {
    paymentId: challenge.paymentId,
    orderId: Number(challenge.orderId),
    orderCode: order?.orderCode ?? '',
    cardId: challenge.cardId,
    studentId: card?.studentId ?? order?.studentId ?? '',
    amount: Number(challenge.amount),
    currency: challenge.currency,
    status: effectiveStatus,
    orderStatus: order?.status ?? 'PENDING',
    expiresAtUnix: Number(challenge.expiresAtUnix),
    transaction: tx
      ? {
          transactionId: Number(tx.id),
          txCode: tx.txCode,
          balanceAfter: Number(tx.balanceAfter),
          cardCounter: tx.cardCounter,
          verifyStatus: tx.verifyStatus,
          createdAt: tx.createdAt,
        }
      : null,
  };
}
