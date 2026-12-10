import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';

export { listTransactions } from '../client/transaction.controller';

/**
 * UC09: Ledger entries & financial transactions are strictly append-only (immutable).
 */
export async function deleteTransaction(_req: Request, _res: Response): Promise<void> {
  throw new AppError(
    'Không được phép sửa hoặc xóa giao dịch/bút toán ledger đã ghi sổ.',
    403,
    'LEDGER_IMMUTABLE'
  );
}
