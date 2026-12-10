import { Request, Response } from 'express';
import { Op, WhereOptions } from 'sequelize';
import { AppError } from '../../middlewares/errorHandler';
import { Transaction } from '../../models';
import { assertStudentPinVerified } from './wallet.controller';

export async function listTransactions(req: Request, res: Response): Promise<void> {
  const {
    studentId,
    txType,
    verifyStatus,
    fromDate,
    toDate,
    page = '1',
    limit = '20',
  } = req.query as Record<string, string | undefined>;

  const where: WhereOptions = {};

  if (req.user?.role === 'STUDENT') {
    if (!req.user.studentId) {
      throw new AppError('Student profile not linked to this account', 403, 'FORBIDDEN');
    }
    await assertStudentPinVerified(req.user.studentId);
    where.studentId = req.user.studentId;
  } else if (studentId) {
    where.studentId = studentId;
  }

  if (txType === 'TOP_UP' || txType === 'PAYMENT') {
    where.txType = txType;
  }

  if (
    verifyStatus === 'NOT_APPLICABLE' ||
    verifyStatus === 'VERIFIED' ||
    verifyStatus === 'INVALID_SIGNATURE' ||
    verifyStatus === 'REJECTED'
  ) {
    where.verifyStatus = verifyStatus;
  }

  if (fromDate || toDate) {
    const dateCond: Record<symbol, Date> = {};
    if (fromDate) dateCond[Op.gte] = new Date(fromDate);
    if (toDate) dateCond[Op.lte] = new Date(toDate);
    where.createdAt = dateCond;
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
  const offset = (pageNum - 1) * limitNum;

  const { rows, count } = await Transaction.findAndCountAll({
    where,
    order: [['createdAt', 'DESC']],
    limit: limitNum,
    offset,
  });

  res.status(200).json({
    success: true,
    data: {
      items: rows.map((tx) => ({
        id: Number(tx.id),
        txCode: tx.txCode,
        studentId: tx.studentId,
        cardId: tx.cardId,
        orderId: tx.orderId !== null ? Number(tx.orderId) : null,
        actorUserId: Number(tx.actorUserId),
        txType: tx.txType,
        amount: Number(tx.amount),
        balanceBefore: Number(tx.balanceBefore),
        balanceAfter: Number(tx.balanceAfter),
        cardCounter: tx.cardCounter,
        verifyStatus: tx.verifyStatus,
        failureReason: tx.failureReason,
        createdAt: tx.createdAt,
      })),
      pagination: {
        page: pageNum,
        limit: limitNum,
        total: count,
        totalPages: Math.ceil(count / limitNum),
      },
    },
  });
}
