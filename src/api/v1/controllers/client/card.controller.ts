import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import { Card, Student, Transaction } from '../../models';
import {
  changeCardPin,
  findCardOrThrow,
  getCardPinStatus,
  readCardOnChipData,
  resetCard,
  scanCard,
  updateCardPhotoAndDb,
  updateCardProfileAndDb,
  verifyCardPin,
} from '../../services/card.service';
import { getWalletByStudentId } from '../../services/wallet.service';
import { ResetMode } from '../../services/simulator.client';
import {
  decryptStudentProfileWithPin,
  wrapStudentMasterKeyForPin,
} from '../../services/studentCrypto.service';
import { DEFAULT_KDF_ITERATIONS } from '../../utils/aesCrypto';
import { type StudentProfilePayload } from './student.controller';

export function assertCardOwnershipIfStudent(req: Request, cardStudentId: string): void {
  if (req.user?.role === 'STUDENT' && req.user.studentId !== cardStudentId) {
    throw new AppError('You can only access your own smart card', 403, 'FORBIDDEN');
  }
}

export interface SerializedCard {
  cardId: string;
  cardNumber: string;
  studentId: string;
  appletAid: string;
  publicKeyHex: string | null;
  lastCounter: number;
  cardStatus: string;
  pinBlocked: boolean;
  pinAttemptsRemaining: number;
  mustChangePin: boolean;
  profileSyncStatus: string;
  simulatorSessionId: string | null;
  simulatorStatus: string | null;
  sessionExpiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export function serializeCard(card: Card): SerializedCard {
  return {
    cardId: card.cardId,
    cardNumber: card.cardNumber,
    studentId: card.studentId,
    appletAid: card.appletAid,
    publicKeyHex: card.publicKeyHex,
    lastCounter: Number(card.lastCounter),
    cardStatus: card.cardStatus,
    pinBlocked: card.pinBlocked,
    pinAttemptsRemaining: Number(card.pinAttemptsRemaining),
    mustChangePin: Boolean(card.mustChangePin),
    profileSyncStatus: card.profileSyncStatus ?? 'SYNCED',
    simulatorSessionId: card.simulatorSessionId,
    simulatorStatus: card.simulatorStatus,
    sessionExpiresAt: card.sessionExpiresAt,
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
  };
}

export async function handleListCards(req: Request, res: Response): Promise<void> {
  const where: Record<string, unknown> = {};
  if (req.user?.role === 'STUDENT') {
    if (!req.user.studentId) {
      throw new AppError('Student profile not linked to this account', 403, 'FORBIDDEN');
    }
    where.studentId = req.user.studentId;
  } else if (req.query.studentId) {
    where.studentId = String(req.query.studentId);
  }

  const cards = await Card.findAll({
    where,
    order: [['createdAt', 'DESC']],
  });

  res.status(200).json({
    success: true,
    data: cards.map(serializeCard),
  });
}

export async function handleGetCardById(req: Request, res: Response): Promise<void> {
  const cardId = String(req.params.id);
  const card = await findCardOrThrow(cardId);
  assertCardOwnershipIfStudent(req, card.studentId);

  res.status(200).json({
    success: true,
    data: serializeCard(card),
  });
}

export async function handleScanCard(req: Request, res: Response): Promise<void> {
  const cardId = String(req.params.id);
  const card = await findCardOrThrow(cardId);
  assertCardOwnershipIfStudent(req, card.studentId);

  const result = await scanCard(cardId);
  res.status(200).json({ success: true, data: result });
}

export async function handleResetCard(req: Request, res: Response): Promise<void> {
  const cardId = String(req.params.id);
  const card = await findCardOrThrow(cardId);
  assertCardOwnershipIfStudent(req, card.studentId);

  const mode = ((req.body as { mode?: ResetMode })?.mode ?? 'RESET_CARD') as ResetMode;
  if (mode !== 'RESET_CARD' && mode !== 'RECREATE') {
    throw new AppError('mode must be RESET_CARD or RECREATE', 400, 'INVALID_REQUEST');
  }
  if (mode === 'RECREATE' && req.user?.role !== 'ADMIN') {
    throw new AppError('Only ADMIN can perform RECREATE reset', 403, 'FORBIDDEN');
  }

  const result = await resetCard(cardId, mode);
  res.status(200).json({ success: true, data: result });
}

export async function handleVerifyPin(req: Request, res: Response): Promise<void> {
  const cardId = String(req.params.id);
  const card = await findCardOrThrow(cardId);
  assertCardOwnershipIfStudent(req, card.studentId);

  const { pin } = req.body as { pin?: string };
  if (!pin) {
    throw new AppError('pin is required', 400, 'INVALID_REQUEST');
  }

  const result = await verifyCardPin(cardId, pin);
  res.status(200).json({ success: true, data: result });
}

export async function handleChangePin(req: Request, res: Response): Promise<void> {
  const cardId = String(req.params.id);
  const card = await findCardOrThrow(cardId);
  assertCardOwnershipIfStudent(req, card.studentId);

  const { oldPin, newPin } = req.body as { oldPin?: string; newPin?: string };
  if (!oldPin || !newPin) {
    throw new AppError('oldPin and newPin are required', 400, 'INVALID_REQUEST');
  }

  const result = await changeCardPin(cardId, oldPin, newPin);
  res.status(200).json({ success: true, data: result });
}

export async function handleGetPinStatus(req: Request, res: Response): Promise<void> {
  const cardId = String(req.params.id);
  const card = await findCardOrThrow(cardId);
  assertCardOwnershipIfStudent(req, card.studentId);

  const result = await getCardPinStatus(cardId);
  res.status(200).json({ success: true, data: result });
}

/** UC05: Read card info, profile TLV, and photo directly from Applet (NO PIN required) */
export async function handleReadCardOnChip(req: Request, res: Response): Promise<void> {
  const cardId = String(req.params.id);
  const card = await findCardOrThrow(cardId);
  assertCardOwnershipIfStudent(req, card.studentId);

  const result = await readCardOnChipData(cardId);
  res.status(200).json({ success: true, data: result });
}

/** UC06: Verify PIN and return full sensitive student details (wallet, transactions, profile) */
export async function handleUnlockCardDetails(req: Request, res: Response): Promise<void> {
  const cardId = String(req.params.id);
  const card = await findCardOrThrow(cardId);
  assertCardOwnershipIfStudent(req, card.studentId);

  const { pin } = req.body as { pin?: string };
  if (!pin) {
    throw new AppError('pin is required', 400, 'INVALID_REQUEST');
  }

  await verifyCardPin(cardId, pin);

  const [student, wallet, txRows] = await Promise.all([
    Student.findByPk(card.studentId),
    getWalletByStudentId(card.studentId).catch(() => null),
    Transaction.findAll({
      where: { studentId: card.studentId },
      order: [['createdAt', 'DESC']],
      limit: 50,
    }),
  ]);

  let profile: StudentProfilePayload | null = null;
  if (student) {
    if (!student.mkPinWrapped || !student.mkPinSalt) {
      await wrapStudentMasterKeyForPin(student, pin);
    }
    try {
      profile = decryptStudentProfileWithPin(student, pin);
    } catch {
      await wrapStudentMasterKeyForPin(student, pin);
      profile = decryptStudentProfileWithPin(student, pin);
    }
  }

  res.status(200).json({
    success: true,
    data: {
      card: serializeCard(card),
      wallet,
      kdf: student
        ? {
            algorithm: 'PBKDF2-HMAC-SHA256',
            iterations: student.mkKdfIterations || DEFAULT_KDF_ITERATIONS,
            keyWrap: 'AES-256-GCM',
            decryptedByPinKdf: true,
          }
        : null,
      profile: profile
        ? {
            ...profile,
            photoBase64: student?.photoBase64 ?? null,
          }
        : null,
      photoBase64: student?.photoBase64 ?? null,
      transactions: txRows.map((tx) => ({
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
    },
  });
}

/** UC08: Update student profile on card (SET_PROFILE) + MySQL (requires PIN) */
export async function handleUpdateCardProfile(req: Request, res: Response): Promise<void> {
  const cardId = String(req.params.id);
  const card = await findCardOrThrow(cardId);
  assertCardOwnershipIfStudent(req, card.studentId);

  const { pin, ...profilePatch } = req.body as {
    pin?: string;
  } & Partial<StudentProfilePayload>;

  if (!pin) {
    throw new AppError('pin is required to update card profile', 400, 'INVALID_REQUEST');
  }

  const result = await updateCardProfileAndDb({
    cardId,
    pin,
    profilePatch,
  });
  res.status(200).json({ success: true, data: result });
}

/** UC08: Update photo on card (WRITE_PHOTO) + MySQL (requires PIN) */
export async function handleUpdateCardPhoto(req: Request, res: Response): Promise<void> {
  const cardId = String(req.params.id);
  const card = await findCardOrThrow(cardId);
  assertCardOwnershipIfStudent(req, card.studentId);

  const { pin, photoBase64 } = req.body as { pin?: string; photoBase64?: string | null };
  if (!pin) {
    throw new AppError('pin is required to update card photo', 400, 'INVALID_REQUEST');
  }

  const result = await updateCardPhotoAndDb({
    cardId,
    pin,
    photoBase64: photoBase64 ?? null,
  });
  res.status(200).json({ success: true, data: result });
}

/** UC08: Clear photo on card (CLEAR_PHOTO) + MySQL (requires PIN) */
export async function handleClearCardPhoto(req: Request, res: Response): Promise<void> {
  const cardId = String(req.params.id);
  const card = await findCardOrThrow(cardId);
  assertCardOwnershipIfStudent(req, card.studentId);

  const { pin } = (req.body ?? {}) as { pin?: string };
  if (!pin) {
    throw new AppError('pin is required to clear card photo', 400, 'INVALID_REQUEST');
  }

  const result = await updateCardPhotoAndDb({
    cardId,
    pin,
    photoBase64: null,
  });
  res.status(200).json({ success: true, data: result });
}
