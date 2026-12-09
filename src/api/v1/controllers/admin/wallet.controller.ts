import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import { Student, Wallet } from '../../models';
import { topUpWallet } from '../../services/wallet.service';
import { encryptProfile } from '../../utils/aesCrypto';
import { safeDecryptProfile } from '../client/student.controller';

export async function handleListWallets(req: Request, res: Response): Promise<void> {
  const where: Record<string, unknown> = {};
  if (req.query.studentId) {
    where.studentId = String(req.query.studentId);
  }

  const [wallets, students] = await Promise.all([
    Wallet.findAll({ where, order: [['id', 'ASC']] }),
    Student.findAll(),
  ]);

  const statusByStudent = new Map<string, string>();
  for (const s of students) {
    const profile = safeDecryptProfile(s);
    statusByStudent.set(s.studentId, profile.walletStatus ?? 'ACTIVE');
  }

  res.status(200).json({
    success: true,
    data: wallets.map((w) => ({
      id: Number(w.id),
      studentId: w.studentId,
      balance: Number(w.balance),
      currency: 'VND',
      status: statusByStudent.get(w.studentId) ?? 'ACTIVE',
      updatedAt: w.updatedAt,
    })),
  });
}

export async function handleAdminTopUp(req: Request, res: Response): Promise<void> {
  const { studentId, amount } = req.body as { studentId?: string; amount?: number };

  if (!studentId || amount === undefined) {
    throw new AppError('studentId and amount are required', 400, 'INVALID_REQUEST');
  }

  const result = await topUpWallet({
    studentId,
    amount: Number(amount),
    actorUserId: req.user!.userId,
  });

  res.status(200).json({ success: true, data: result });
}

export async function handleUpdateWalletStatus(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Invalid wallet id', 400, 'INVALID_REQUEST');
  }

  const { status } = req.body as { status?: string };
  if (status !== 'ACTIVE' && status !== 'SUSPENDED') {
    throw new AppError('status must be ACTIVE or SUSPENDED', 400, 'INVALID_REQUEST');
  }

  const wallet = await Wallet.findByPk(id);
  if (!wallet) {
    throw new AppError(`Wallet not found: ${id}`, 404, 'WALLET_NOT_FOUND');
  }

  const student = await Student.findByPk(wallet.studentId);
  if (student) {
    const profile = safeDecryptProfile(student);
    const encrypted = encryptProfile({ ...profile, walletStatus: status });
    await student.update({
      profileCiphertext: encrypted.ciphertext,
      profileIv: encrypted.ivHex,
      profileAuthTag: encrypted.authTagHex,
    });
  }

  res.status(200).json({
    success: true,
    data: {
      id: Number(wallet.id),
      studentId: wallet.studentId,
      balance: Number(wallet.balance),
      currency: 'VND',
      status,
      updatedAt: wallet.updatedAt,
    },
  });
}

export async function handleDeleteWallet(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Invalid wallet id', 400, 'INVALID_REQUEST');
  }

  const wallet = await Wallet.findByPk(id);
  if (!wallet) {
    throw new AppError(`Wallet not found: ${id}`, 404, 'WALLET_NOT_FOUND');
  }

  await wallet.destroy();

  res.status(200).json({
    success: true,
    data: { deleted: true },
  });
}
