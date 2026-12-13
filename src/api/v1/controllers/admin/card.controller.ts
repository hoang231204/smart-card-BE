import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import { ApduLog, PaymentChallenge, sequelize, Transaction } from '../../models';
import { CardStatus } from '../../models/Card';
import {
  adminResetCardPin,
  findCardOrThrow,
  issueCard,
  reissueCard,
  retryProvisionCard,
  terminateCardSession,
  updateCardStatus,
} from '../../services/card.service';
import { extractClientIp } from '../../utils/vnpay.util';
import { simulatorClient } from '../../services/simulator.client';
import { serializeCard } from '../client/card.controller';

export {
  handleChangePin,
  handleClearCardPhoto,
  handleGetCardById,
  handleGetPinStatus,
  handleListCards,
  handleReadCardOnChip,
  handleResetCard,
  handleScanCard,
  handleUnlockCardDetails,
  handleUpdateCardPhoto,
  handleUpdateCardProfile,
  handleVerifyPin,
} from '../client/card.controller';

export async function handleUpdateCardStatus(req: Request, res: Response): Promise<void> {
  const cardId = String(req.params.id);
  const { status, action } = req.body as {
    status?: CardStatus;
    action?: 'SUSPEND' | 'REACTIVATE' | 'REVOKE';
  };

  let nextStatus: CardStatus | undefined = status;
  if (!nextStatus && action) {
    if (action === 'SUSPEND') nextStatus = 'SUSPENDED';
    else if (action === 'REACTIVATE') nextStatus = 'ACTIVE';
    else if (action === 'REVOKE') nextStatus = 'REVOKED';
  }

  if (!nextStatus || !['ACTIVE', 'SUSPENDED', 'BLOCKED', 'REVOKED'].includes(nextStatus)) {
    throw new AppError(
      'status must be ACTIVE, SUSPENDED, BLOCKED, or REVOKED',
      400,
      'INVALID_REQUEST'
    );
  }

  const card = await updateCardStatus(cardId, nextStatus);

  res.status(200).json({
    success: true,
    data: serializeCard(card),
  });
}

export async function handleDeleteCard(req: Request, res: Response): Promise<void> {
  const cardId = String(req.params.id);
  const card = await findCardOrThrow(cardId);

  if (card.simulatorSessionId) {
    await simulatorClient.terminateSession(card.simulatorSessionId).catch(() => undefined);
  }

  await sequelize.transaction(async (t) => {
    await Transaction.update({ cardId: null }, { where: { cardId }, transaction: t });
    await PaymentChallenge.destroy({ where: { cardId }, transaction: t });
    await ApduLog.destroy({ where: { cardId }, transaction: t });
    await card.destroy({ transaction: t });
  });

  res.status(200).json({
    success: true,
    data: { deleted: true },
  });
}

export async function handleIssueCard(req: Request, res: Response): Promise<void> {
  const { studentId, initialPin, profile, appletAid } = req.body as {
    studentId?: string;
    initialPin?: string;
    profile?: string;
    appletAid?: string;
  };

  if (!studentId) {
    throw new AppError('studentId is required', 400, 'INVALID_REQUEST');
  }

  const result = await issueCard({
    studentId,
    initialPin: initialPin || undefined,
    profile,
    appletAid: appletAid || undefined,
  });
  res.status(201).json({ success: true, data: result });
}

export async function handleRetryProvisionCard(req: Request, res: Response): Promise<void> {
  const cardId = String(req.params.id);
  const { initialPin, profile } = (req.body ?? {}) as {
    initialPin?: string;
    profile?: string;
  };

  const result = await retryProvisionCard(cardId, {
    initialPin: initialPin || undefined,
    profile,
  });
  res.status(200).json({ success: true, data: result });
}

export async function handleTerminateSession(req: Request, res: Response): Promise<void> {
  const cardId = String(req.params.id);
  const result = await terminateCardSession(cardId);
  res.status(200).json({ success: true, data: result });
}

/**
 * POST /api/v1/admin/cards/:id/reissue
 * UC12: Revoke/terminate old card and provision a brand-new replacement card.
 */
export async function handleReissueCard(req: Request, res: Response): Promise<void> {
  const oldCardId = String(req.params.id);
  const { reason, initialPin } = (req.body ?? {}) as {
    reason?: string;
    initialPin?: string;
  };

  const result = await reissueCard({
    oldCardId,
    reason: reason?.trim() || 'CARD_REPLACEMENT',
    initialPin: initialPin || undefined,
    actorUserId: req.user?.userId ?? null,
    actorUsername: req.user?.username ?? null,
    actorRole: req.user?.role ?? null,
    ipAddr: extractClientIp(req),
  });

  res.status(201).json({ success: true, data: result });
}

/**
 * POST /api/v1/admin/cards/:id/reset-pin
 * Admin resets a forgotten card PIN back to default (123456) and forces mustChangePin = true.
 */
export async function handleResetCardPin(req: Request, res: Response): Promise<void> {
  const cardId = String(req.params.id);
  const { newPin, reason } = (req.body ?? {}) as {
    newPin?: string;
    reason?: string;
  };

  const result = await adminResetCardPin({
    cardId,
    newPin: newPin || undefined,
    reason: reason?.trim() || 'FORGOT_PIN',
    actorUserId: req.user?.userId ?? null,
    actorUsername: req.user?.username ?? null,
    actorRole: req.user?.role ?? null,
    ipAddr: extractClientIp(req),
  });

  res.status(200).json({ success: true, data: result });
}
