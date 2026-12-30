import { AppError } from '../middlewares/errorHandler';
import { ApduLog, Card } from '../models';
import {
  ApduCommandName,
  DEFAULT_APPLET_AID,
  encodeSelect,
  maskSensitiveApdu,
  ParsedStatusWord,
  parseStatusWord,
} from '../utils/apduCodec';
import { sessionLock } from './sessionLock.service';
import { simulatorClient, SimulatorError, TransmitApduResponse } from './simulator.client';

export interface ApduExecutionResult {
  raw: TransmitApduResponse;
  sw: ParsedStatusWord;
}

/**
 * Sends a single APDU command through the per-session lock,
 * logs the masked command into `apdu_logs`, and handles 404 SESSION_NOT_FOUND
 * by marking the card's simulatorStatus as TERMINATED.
 */
export async function sendApduCommand(params: {
  sessionId: string;
  cardId?: string | null;
  commandName: ApduCommandName;
  commandHex: string;
  throwOnCardError?: boolean;
}): Promise<ApduExecutionResult> {
  const { sessionId, cardId = null, commandName, commandHex, throwOnCardError = true } = params;

  return sessionLock.runExclusive(sessionId, async () => {
    let raw: TransmitApduResponse | null = null;
    let lastErr: unknown = null;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        raw = await simulatorClient.transmitApdu(sessionId, commandHex);
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        if (err instanceof SimulatorError && err.code === 'SESSION_BUSY' && attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 150 * (attempt + 1)));
          continue;
        }
        break;
      }
    }

    if (lastErr || !raw) {
      if (lastErr instanceof SimulatorError && lastErr.code === 'SESSION_NOT_FOUND' && cardId) {
        await Card.update(
          { simulatorStatus: 'TERMINATED' },
          { where: { cardId } }
        );
        throw new AppError(
          'Simulator session expired or was reset. Please retry the operation.',
          404,
          'CARD_SESSION_EXPIRED'
        );
      }
      throw lastErr;
    }

    const sw = parseStatusWord(raw.statusWord);

    // Fire-and-forget APDU audit logging so sequential chip commands don't wait on cloud DB latency
    void ApduLog.create({
      sessionId,
      cardId,
      commandName,
      commandHexMasked: maskSensitiveApdu(commandName, commandHex),
      statusWord: raw.statusWord.toUpperCase().slice(0, 4),
      executionTimeMs: raw.executionTimeMs ?? null,
    }).catch(() => undefined);

    if (throwOnCardError && !sw.ok) {
      throw new AppError(sw.message, sw.httpStatus, sw.code, {
        statusWord: sw.statusWord,
        ...(sw.attemptsRemaining !== undefined
          ? { attemptsRemaining: sw.attemptsRemaining }
          : {}),
      });
    }

    return { raw, sw };
  });
}

/**
 * Attempts to recreate a Simulator session for an existing card from Simulator's
 * encrypted disk snapshot (keyed by cardId). If Simulator has no snapshot
 * (session comes back as READY), cleans up the empty session and throws 404.
 */
async function restoreCardSessionFromSnapshot(card: Card): Promise<{
  sessionId: string;
  expiresAt: string | null;
}> {
  if (card.cardStatus === 'REVOKED') {
    throw new AppError('Card has been revoked and cannot be restored', 409, 'CARD_REVOKED');
  }

  const recreated = await simulatorClient.createSession({
    cardId: card.cardId,
    profile: 'STUDENT_CARD_V1',
    metadata: { studentId: card.studentId, restored: true },
  });

  if (recreated.status === 'READY') {
    // No snapshot persisted on Simulator disk for this cardId
    await simulatorClient.terminateSession(recreated.sessionId).catch(() => undefined);
    await card.update({ simulatorStatus: 'TERMINATED' });
    throw new AppError(
      'Simulator session expired and no saved card snapshot was found. Please re-issue this card.',
      404,
      'CARD_SESSION_EXPIRED'
    );
  }

  await card.update({
    simulatorSessionId: recreated.sessionId,
    simulatorStatus: recreated.status,
    sessionExpiresAt: recreated.expiresAt ? new Date(recreated.expiresAt) : null,
  });

  return {
    sessionId: recreated.sessionId,
    expiresAt: recreated.expiresAt ?? null,
  };
}

/**
 * Ensures the card's simulator session is alive and the StudentCardApplet is selected.
 * Automatically restores the session from Simulator's encrypted snapshot if the
 * previous in-memory session expired or was terminated.
 */
export async function ensureAppletSelected(card: Card): Promise<string> {
  return sessionLock.runExclusive(`card-session:${card.cardId}`, async () => {
    // Always reload from DB so callers holding a stale Card instance (e.g. after verifyCardPin
    // restored a new simulator session) reuse the active sessionId instead of triggering SESSION_BUSY.
    await card.reload();

    if (card.cardStatus === 'REVOKED') {
      throw new AppError('Card has been revoked', 409, 'CARD_REVOKED');
    }

    let sessionId = card.simulatorSessionId;
    let needsSelect = false;
    let expiresAt: string | null = null;

    if (!sessionId) {
      const restored = await restoreCardSessionFromSnapshot(card);
      sessionId = restored.sessionId;
      expiresAt = restored.expiresAt;
      needsSelect = true;
    } else {
      let status;
      try {
        status = await simulatorClient.getSessionStatus(sessionId);
      } catch (err) {
        if (err instanceof SimulatorError && err.code === 'SESSION_NOT_FOUND') {
          const restored = await restoreCardSessionFromSnapshot(card);
          sessionId = restored.sessionId;
          expiresAt = restored.expiresAt;
          needsSelect = true;
        } else {
          throw err;
        }
      }

      if (status) {
        if (status.status === 'TERMINATED') {
          const restored = await restoreCardSessionFromSnapshot(card);
          sessionId = restored.sessionId;
          expiresAt = restored.expiresAt;
          needsSelect = true;
        } else if (!status.applet?.installed) {
          throw new AppError(
            'Applet is not installed on this simulator session',
            409,
            'APPLET_NOT_INSTALLED'
          );
        } else {
          expiresAt = status.expiresAt ?? null;
          needsSelect = !status.applet.selected;
        }
      }
    }

    if (needsSelect) {
      await sendApduCommand({
        sessionId,
        cardId: card.cardId,
        commandName: 'SELECT',
        commandHex: encodeSelect(card.appletAid || DEFAULT_APPLET_AID),
      });
    }

    const nextExpiresAt = expiresAt ? new Date(expiresAt) : card.sessionExpiresAt;
    const expiryDrifted =
      nextExpiresAt &&
      (!card.sessionExpiresAt ||
        Math.abs(nextExpiresAt.getTime() - new Date(card.sessionExpiresAt).getTime()) > 60_000);

    if (
      card.simulatorSessionId !== sessionId ||
      card.simulatorStatus !== 'ACTIVE' ||
      expiryDrifted
    ) {
      await card.update({
        simulatorSessionId: sessionId,
        simulatorStatus: 'ACTIVE',
        sessionExpiresAt: nextExpiresAt,
      });
    }

    return sessionId;
  });
}
