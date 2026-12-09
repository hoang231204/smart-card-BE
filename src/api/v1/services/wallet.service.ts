import { Transaction as SequelizeTx } from 'sequelize';
import { v4 as uuidv4 } from 'uuid';
import { AppError } from '../middlewares/errorHandler';
import { sequelize, Student, Transaction, Wallet } from '../models';

export interface WalletInfoResult {
  id: number;
  studentId: string;
  balance: number;
  updatedAt: Date;
}

export interface TopUpResult {
  transactionId: number;
  txCode: string;
  studentId: string;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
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

export async function topUpWallet(params: {
  studentId: string;
  amount: number;
  actorUserId: number;
}): Promise<TopUpResult> {
  const { studentId, amount, actorUserId } = params;

  if (!Number.isInteger(amount) || amount <= 0) {
    throw new AppError('Top-up amount must be a positive integer (VND)', 400, 'INVALID_AMOUNT');
  }

  const student = await Student.findByPk(studentId);
  if (!student) {
    throw new AppError(`Student not found: ${studentId}`, 404, 'STUDENT_NOT_FOUND');
  }

  return sequelize.transaction(async (t) => {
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

    await wallet.update(
      { balance: Number(balanceAfter) },
      { transaction: t }
    );

    const tx = await Transaction.create(
      {
        txCode: uuidv4(),
        studentId,
        cardId: null,
        orderId: null,
        actorUserId,
        txType: 'TOP_UP',
        amount,
        balanceBefore: Number(balanceBefore),
        balanceAfter: Number(balanceAfter),
        cardCounter: null,
        signatureHex: null,
        verifyStatus: 'NOT_APPLICABLE',
        failureReason: null,
      },
      { transaction: t }
    );

    return {
      transactionId: Number(tx.id),
      txCode: tx.txCode,
      studentId,
      amount,
      balanceBefore: Number(balanceBefore),
      balanceAfter: Number(balanceAfter),
      createdAt: tx.createdAt,
    };
  });
}
