import { Request, Response } from 'express';
import { Op } from 'sequelize';
import { AppError } from '../../middlewares/errorHandler';
import { Transaction } from '../../models';

export { listTransactions } from '../client/transaction.controller';

export async function deleteTransaction(req: Request, res: Response): Promise<void> {
  const rawId = String(req.params.id).trim();
  const numericId = Number(rawId);

  const tx = await Transaction.findOne({
    where:
      Number.isInteger(numericId) && numericId > 0
        ? { [Op.or]: [{ id: numericId }, { txCode: rawId }] }
        : { txCode: rawId },
  });

  if (!tx) {
    throw new AppError(`Transaction not found: ${rawId}`, 404, 'TRANSACTION_NOT_FOUND');
  }

  await tx.destroy();

  res.status(200).json({
    success: true,
    data: { deleted: true },
  });
}
