import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import { ApduLog, PaymentChallenge, sequelize, Transaction } from '../../models';
import { CardStatus } from '../../models/Card';
import {
  findCardOrThrow,
  issueCard,
  terminateCardSession,
} from '../../services/card.service';
import { simulatorClient } from '../../services/simulator.client';
import { serializeCard } from '../client/card.controller';

export {
  handleChangePin,
  handleGetCardById,
  handleGetPinStatus,
  handleListCards,
  handleResetCard,
  handleScanCard,
  handleVerifyPin,
} from '../client/card.controller';

export async function handleUpdateCardStatus(req: Request, res: Response): Promise<void> {
  const cardId = String(req.params.id);
  const card = await findCardOrThrow(cardId);
  const { status, action } = req.body as {
    status?: CardStatus;
    action?: 'SUSPEND' | 'REACTIVATE' | 'REVOKE';
  };

  let nextStatus: CardStatus | undefined = status;
  if (!nextStatus && action) {
    if (action === 'SUSPEND') nextStatus = 'BLOCKED';
    else if (action === 'REACTIVATE') nextStatus = 'ACTIVE';
    else if (action === 'REVOKE') nextStatus = 'REVOKED';
  }

  if (!nextStatus || !['ACTIVE', 'BLOCKED', 'REVOKED'].includes(nextStatus)) {
    throw new AppError('status must be ACTIVE, BLOCKED, or REVOKED', 400, 'INVALID_REQUEST');
  }
  if (card.cardStatus === 'REVOKED' && nextStatus !== 'REVOKED') {
    throw new AppError('Revoked card cannot be reactivated', 409, 'CARD_REVOKED');
  }

  if (nextStatus === 'REVOKED' && card.simulatorSessionId) {
    await simulatorClient.terminateSession(card.simulatorSessionId).catch(() => undefined);
    await card.update({ cardStatus: 'REVOKED', simulatorStatus: 'TERMINATED' });
  } else {
    await card.update({ cardStatus: nextStatus });
  }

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

  if (!studentId || !initialPin) {
    throw new AppError('studentId and initialPin are required', 400, 'INVALID_REQUEST');
  }

  const result = await issueCard({ studentId, initialPin, profile, appletAid });
  res.status(201).json({ success: true, data: result });
}

export async function handleTerminateSession(req: Request, res: Response): Promise<void> {
  const cardId = String(req.params.id);
  const result = await terminateCardSession(cardId);
  res.status(200).json({ success: true, data: result });
}
