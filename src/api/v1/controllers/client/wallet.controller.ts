import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import { getWalletByStudentId } from '../../services/wallet.service';

export async function handleGetMyWallet(req: Request, res: Response): Promise<void> {
  const studentId = req.user?.studentId;
  if (!studentId) {
    throw new AppError('Only student accounts have a personal wallet', 403, 'FORBIDDEN');
  }

  const wallet = await getWalletByStudentId(studentId);
  res.status(200).json({ success: true, data: wallet });
}
