import { Transaction as SequelizeTx } from 'sequelize';
import { v4 as uuidv4 } from 'uuid';
import { AppError } from '../middlewares/errorHandler';
import { Card, LedgerEntry, sequelize, Student, Transaction, Wallet } from '../models';
import { safeDecryptProfile } from '../controllers/client/student.controller';
import { verifyCardPin } from './card.service';

export interface WalletInfoResult {
  id: number;
  studentId: string;
  balance: number;
  updatedAt: Date;
}

export interface TopUpResult {
  transactionId: number;
  txCode: string;
  idempotencyKey: string;
  studentId: string;
  cardId: string | null;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  idempotentReplay?: boolean;
  createdAt: Date;
}

export async function getWalletByStudentId(studentId: string): Promise<WalletInfoResult> {
  const wallet = await Wallet.findOne({ where: { studentId } });
  if (!wallet) {
    throw new AppError(`Wallet not found for student: ${studentId}`, 404, 'WALLET_NOT_FOUND');
  }
  return {
    id: Number(wallet.id),
    studentId: wallet.studentId,
    balance: Number(wallet.balance),
    updatedAt: wallet.updatedAt,
  };
}

/**
 * UC09: Top-up student wallet by authorized Admin.
 * - Integer VND (BIGINT), no float
 * - Requires idempotency_key (replaying returns existing result, never double-credits)
 * - Does NOT require student PIN (BR-02: Admin must not know student PIN); verifies PIN only if explicitly provided
 * - Writes balanced double-entry ledger_entries (DEBIT SYSTEM_CASH, CREDIT STUDENT_WALLET) + audit log
 */
export async function topUpWallet(params: {
  studentId: string;
  amount: number;
  actorUserId: number;
  pin?: string;
  idempotencyKey: string;
  cardId?: string;
}): Promise<TopUpResult> {
  const { studentId, amount, actorUserId, pin, idempotencyKey, cardId } = params;

  const trimmedKey = idempotencyKey.trim();
  if (!trimmedKey || trimmedKey.length > 128) {
    throw new AppError('idempotencyKey is required (1-128 characters)', 400, 'MISSING_IDEMPOTENCY_KEY');
  }

  if (!Number.isInteger(amount) || amount <= 0) {
    throw new AppError('Top-up amount must be a positive integer (VND)', 400, 'INVALID_AMOUNT');
  }

  // Idempotency check BEFORE touching card or wallet
  const existingTx = await Transaction.findOne({ where: { idempotencyKey: trimmedKey } });
  if (existingTx) {
    if (existingTx.studentId !== studentId || Number(existingTx.amount) !== amount) {
      throw new AppError(
        'Idempotency-Key was already used with a different studentId or amount',
        409,
        'IDEMPOTENCY_CONFLICT'
      );
    }
    return {
      transactionId: Number(existingTx.id),
      txCode: existingTx.txCode,
      idempotencyKey: trimmedKey,
      studentId: existingTx.studentId,
      cardId: existingTx.cardId,
      amount: Number(existingTx.amount),
      balanceBefore: Number(existingTx.balanceBefore),
      balanceAfter: Number(existingTx.balanceAfter),
      idempotentReplay: true,
      createdAt: existingTx.createdAt,
    };
  }

  const student = await Student.findByPk(studentId);
  if (!student) {
    throw new AppError(`Student not found: ${studentId}`, 404, 'STUDENT_NOT_FOUND');
  }
  if (safeDecryptProfile(student).walletStatus === 'SUSPENDED') {
    throw new AppError('Ví sinh viên đang bị tạm khóa, không thể nạp tiền.', 423, 'WALLET_SUSPENDED');
  }

  const card = cardId
    ? await Card.findOne({ where: { cardId, studentId } })
    : await Card.findOne({
        where: { studentId, cardStatus: 'ACTIVE' },
        order: [['createdAt', 'DESC']],
      });

  if (pin && pin.trim().length > 0) {
    if (!card) {
      throw new AppError(
        'Sinh viên chưa có thẻ ACTIVE để xác thực PIN.',
        403,
        'ACTIVE_CARD_REQUIRED'
      );
    }
    await verifyCardPin(card.cardId, pin.trim());
  }

  const resolvedCardId = card?.cardId ?? null;

  return sequelize.transaction(async (t) => {
    // Re-check idempotency inside transaction to prevent concurrent race
    const raceTx = await Transaction.findOne({
      where: { idempotencyKey: trimmedKey },
      transaction: t,
    });
    if (raceTx) {
      if (raceTx.studentId !== studentId || Number(raceTx.amount) !== amount) {
        throw new AppError(
          'Idempotency-Key was already used with a different studentId or amount',
          409,
          'IDEMPOTENCY_CONFLICT'
        );
      }
      return {
        transactionId: Number(raceTx.id),
        txCode: raceTx.txCode,
        idempotencyKey: trimmedKey,
        studentId: raceTx.studentId,
        cardId: raceTx.cardId,
        amount: Number(raceTx.amount),
        balanceBefore: Number(raceTx.balanceBefore),
        balanceAfter: Number(raceTx.balanceAfter),
        idempotentReplay: true,
        createdAt: raceTx.createdAt,
      };
    }

    const wallet = await Wallet.findOne({
      where: { studentId },
      lock: SequelizeTx.LOCK.UPDATE,
      transaction: t,
    });

    if (!wallet) {
      throw new AppError(`Wallet not found for student: ${studentId}`, 404, 'WALLET_NOT_FOUND');
    }

    const balanceBefore = BigInt(wallet.balance);
    const amountBig = BigInt(amount);
    const balanceAfter = balanceBefore + amountBig;

    await wallet.update({ balance: Number(balanceAfter) }, { transaction: t });

    const tx = await Transaction.create(
      {
        txCode: uuidv4(),
        idempotencyKey: trimmedKey,
        studentId,
        cardId: resolvedCardId,
        orderId: null,
        actorUserId,
        txType: 'TOP_UP',
        amount,
        balanceBefore: Number(balanceBefore),
        balanceAfter: Number(balanceAfter),
        cardCounter: null,
        signatureHex: null,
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
          accountType: 'SYSTEM_CASH',
          studentId: null,
          entryType: 'DEBIT',
          amount,
          balanceAfter: null,
        },
        {
          transactionId: Number(tx.id),
          accountType: 'STUDENT_WALLET',
          studentId,
          entryType: 'CREDIT',
          amount,
          balanceAfter: Number(balanceAfter),
        },
      ],
      { transaction: t }
    );

    return {
      transactionId: Number(tx.id),
      txCode: tx.txCode,
      idempotencyKey: trimmedKey,
      studentId,
      cardId: resolvedCardId,
      amount,
      balanceBefore: Number(balanceBefore),
      balanceAfter: Number(balanceAfter),
      createdAt: tx.createdAt,
    };
  });
}
