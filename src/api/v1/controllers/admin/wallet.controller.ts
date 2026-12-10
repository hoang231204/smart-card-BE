import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import { Student, Transaction, Wallet } from '../../models';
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
  const { studentId, amount, pin, idempotencyKey: bodyKey, cardId } = req.body as {
    studentId?: string;
    amount?: number;
    pin?: string;
    idempotencyKey?: string;
    cardId?: string;
  };
  const headerKey =
    typeof req.headers['idempotency-key'] === 'string'
      ? req.headers['idempotency-key']
      : undefined;
  const idempotencyKey = (headerKey ?? bodyKey ?? '').trim();

  if (!studentId || amount === undefined) {
    throw new AppError('studentId and amount are required', 400, 'INVALID_REQUEST');
  }
  if (!idempotencyKey) {
    throw new AppError(
      'Idempotency-Key header hoặc idempotencyKey trong body là bắt buộc khi nạp tiền.',
      400,
      'MISSING_IDEMPOTENCY_KEY'
    );
  }
  if (!pin) {
    throw new AppError(
      'Mã PIN thẻ sinh viên là bắt buộc khi nạp tiền.',
      400,
      'PIN_REQUIRED'
    );
  }

  const result = await topUpWallet({
    studentId,
    amount: Number(amount),
    actorUserId: req.user!.userId,
    pin,
    idempotencyKey,
    cardId,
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

  if (BigInt(wallet.balance) > 0n) {
    throw new AppError(
      'Không thể xóa ví khi số dư lớn hơn 0.',
      409,
      'WALLET_NON_ZERO_BALANCE'
    );
  }

  const txCount = await Transaction.count({ where: { studentId: wallet.studentId } });
  if (txCount > 0) {
    throw new AppError(
      'Không thể xóa ví đã có lịch sử giao dịch.',
      409,
      'WALLET_HAS_TRANSACTIONS'
    );
  }

  await wallet.destroy();

  res.status(200).json({
    success: true,
    data: { deleted: true },
  });
}

/**
 * GET /api/v1/admin/wallets/:id/transactions
 * UC11: Paginated transaction history scoped to a specific wallet.
 */
export async function handleListWalletTransactions(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Invalid wallet id', 400, 'INVALID_REQUEST');
  }

  const wallet = await Wallet.findByPk(id);
  if (!wallet) {
    throw new AppError(`Wallet not found: ${id}`, 404, 'WALLET_NOT_FOUND');
  }

  const pageNum = Math.max(1, Number(req.query.page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const offset = (pageNum - 1) * limitNum;

  const where: Record<string, unknown> = { studentId: wallet.studentId };
  if (req.query.txType === 'TOP_UP' || req.query.txType === 'PAYMENT') {
    where.txType = req.query.txType;
  }

  const { rows, count } = await Transaction.findAndCountAll({
    where,
    order: [['createdAt', 'DESC']],
    limit: limitNum,
    offset,
  });

  res.status(200).json({
    success: true,
    data: {
      walletId: Number(wallet.id),
      studentId: wallet.studentId,
      balance: Number(wallet.balance),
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
        totalPages: Math.max(1, Math.ceil(count / limitNum)),
      },
    },
  });
}
