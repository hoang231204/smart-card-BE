import { Op } from 'sequelize';
import { v4 as uuidv4 } from 'uuid';
import { AppError } from '../middlewares/errorHandler';
import { Card, Student } from '../models';
import { CardStatus } from '../models/Card';
import {
  DEFAULT_APPLET_AID,
  ParsedStatusWord,
  decodeCardInfo,
  decodeCardStatus,
  decodePinStatus,
  decodePublicKey,
  encodeBlockCard,
  encodeChangePin,
  encodeGenerateKeyPair,
  encodeGetCardInfo,
  encodeGetCardStatus,
  encodeGetPinStatus,
  encodeGetPublicKey,
  encodeInitializeCard,
  encodeSelect,
  encodeTerminateCard,
  encodeUnblockCard,
  encodeVerifyPin,
} from '../utils/apduCodec';
import { uncompressedPublicKeyToPem } from '../utils/ecdsaCrypto';
import { ensureAppletSelected, sendApduCommand } from './apdu.service';
import { ResetMode, simulatorClient } from './simulator.client';

export function mapAppletStateToCardStatus(state: number, fallback: CardStatus): CardStatus {
  switch (state) {
    case 0: // UNINITIALIZED
    case 1: // INITIALIZED
      return 'INIT';
    case 2: // ACTIVE
      return 'ACTIVE';
    case 3: // BLOCKED
      return 'BLOCKED';
    case 4: // TERMINATED
      return 'REVOKED';
    default:
      return fallback;
  }
}

async function handleCardCommandFailure(card: Card, sw: ParsedStatusWord): Promise<never> {
  if (sw.code === 'WRONG_PIN') {
    const remaining = sw.attemptsRemaining ?? Math.max(0, card.pinAttemptsRemaining - 1);
    await card.update({
      pinAttemptsRemaining: remaining,
      pinBlocked: remaining === 0,
      ...(remaining === 0 ? { cardStatus: 'BLOCKED' as const } : {}),
    });
    throw new AppError(sw.message, 401, 'WRONG_PIN', {
      statusWord: sw.statusWord,
      attemptsRemaining: remaining,
      pinBlocked: remaining === 0,
    });
  }

  if (sw.code === 'PIN_BLOCKED' || sw.code === 'CARD_BLOCKED') {
    await card.update({
      pinBlocked: true,
      pinAttemptsRemaining: 0,
      cardStatus: 'BLOCKED',
    });
    throw new AppError(sw.message, 423, sw.code, {
      statusWord: sw.statusWord,
      attemptsRemaining: 0,
      pinBlocked: true,
    });
  }

  if (sw.code === 'CARD_TERMINATED') {
    await card.update({ cardStatus: 'REVOKED' });
    throw new AppError(sw.message, 423, 'CARD_TERMINATED', { statusWord: sw.statusWord });
  }

  throw new AppError(sw.message, sw.httpStatus, sw.code, { statusWord: sw.statusWord });
}

export async function findCardOrThrow(cardId: string): Promise<Card> {
  const card = await Card.findByPk(cardId);
  if (!card) {
    throw new AppError(`Card not found: ${cardId}`, 404, 'CARD_NOT_FOUND');
  }
  return card;
}

/**
 * Full card issuance pipeline:
 * createSession -> installApplet -> SELECT -> INITIALIZE_CARD
 * -> GENERATE_KEY_PAIR -> GET_PUBLIC_KEY -> save to MySQL.
 */
export interface IssuedCardResult {
  cardId: string;
  cardNumber: string;
  studentId: string;
  appletAid: string;
  cardStatus: string;
  simulatorSessionId: string | null;
  simulatorStatus: string | null;
  sessionExpiresAt: Date | null;
  publicKeyHex: string | null;
  publicKeyPem: string | null;
}

/**
 * Generates a unique human-readable card number in format: SSC-YYYY-NNNNNN
 */
async function generateNextCardNumber(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `SSC-${year}-`;
  const latest = await Card.findOne({
    where: {
      cardNumber: {
        [Op.like]: `${prefix}%`,
      },
    },
    order: [['cardNumber', 'DESC']],
    attributes: ['cardNumber'],
  });

  let nextSeq = 1;
  if (latest?.cardNumber) {
    const suffix = latest.cardNumber.slice(prefix.length);
    const parsed = Number.parseInt(suffix, 10);
    if (Number.isFinite(parsed) && parsed >= 1) {
      nextSeq = parsed + 1;
    }
  }

  return `${prefix}${String(nextSeq).padStart(6, '0')}`;
}

export async function issueCard(params: {
  studentId: string;
  initialPin: string;
  profile?: string;
  appletAid?: string;
}): Promise<IssuedCardResult> {
  const {
    studentId,
    initialPin,
    profile = 'STUDENT_CARD_V1',
    appletAid = DEFAULT_APPLET_AID,
  } = params;
  const normalizedAid = appletAid.replace(/\s+/g, '').toUpperCase();
  if (!/^[0-9A-F]{10,32}$/.test(normalizedAid) || normalizedAid.length % 2 !== 0) {
    throw new AppError('appletAid must be 5-16 bytes valid HEX (10-32 chars)', 400, 'INVALID_AID');
  }

  const student = await Student.findByPk(studentId);
  if (!student) {
    throw new AppError(`Student not found: ${studentId}`, 404, 'STUDENT_NOT_FOUND');
  }

  const cardId = uuidv4();

  // 1. Create simulator session
  const session = await simulatorClient.createSession({
    cardId,
    profile,
    metadata: { studentId },
  });

  // Persist initial card row so APDU logs can reference cardId
  let card: Card | null = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const cardNumber = await generateNextCardNumber();
    try {
      card = await Card.create({
        cardId,
        cardNumber,
        studentId,
        appletAid: normalizedAid,
        lastCounter: 0,
        cardStatus: 'INIT',
        pinBlocked: false,
        pinAttemptsRemaining: 3,
        simulatorSessionId: session.sessionId,
        simulatorStatus: session.status,
        sessionExpiresAt: session.expiresAt ? new Date(session.expiresAt) : null,
      });
      break;
    } catch (err) {
      const isUniqueErr =
        err instanceof Error && err.name === 'SequelizeUniqueConstraintError';
      if (!isUniqueErr || attempt === 4) {
        await simulatorClient.terminateSession(session.sessionId).catch(() => undefined);
        throw err;
      }
    }
  }
  if (!card) {
    await simulatorClient.terminateSession(session.sessionId).catch(() => undefined);
    throw new AppError('Could not allocate unique card number', 500, 'CARD_NUMBER_GENERATION_FAILED');
  }

  try {
    // 2. Install Applet
    const installed = await simulatorClient.installApplet(session.sessionId, {
      appletAid: normalizedAid,
    });
    await card.update({ simulatorStatus: installed.status });

    // 3. SELECT Applet
    await sendApduCommand({
      sessionId: session.sessionId,
      cardId,
      commandName: 'SELECT',
      commandHex: encodeSelect(normalizedAid),
    });

    // 4. INITIALIZE_CARD
    await sendApduCommand({
      sessionId: session.sessionId,
      cardId,
      commandName: 'INITIALIZE_CARD',
      commandHex: encodeInitializeCard({
        cardId,
        studentId,
        pin: initialPin,
      }),
    });

    // 5. GENERATE_KEY_PAIR (ECDSA secp256r1 inside Java Card)
    await sendApduCommand({
      sessionId: session.sessionId,
      cardId,
      commandName: 'GENERATE_KEY_PAIR',
      commandHex: encodeGenerateKeyPair(),
    });

    // 6. GET_PUBLIC_KEY
    const pubKeyRes = await sendApduCommand({
      sessionId: session.sessionId,
      cardId,
      commandName: 'GET_PUBLIC_KEY',
      commandHex: encodeGetPublicKey(),
    });
    const decodedPub = decodePublicKey(pubKeyRes.raw.data);
    const publicKeyPem = uncompressedPublicKeyToPem(decodedPub.publicKeyHex);

    await card.update({
      publicKeyHex: decodedPub.publicKeyHex,
      publicKeyPem,
      cardStatus: 'ACTIVE',
      simulatorStatus: 'ACTIVE',
    });

    return {
      cardId: card.cardId,
      cardNumber: card.cardNumber,
      studentId: card.studentId,
      appletAid: card.appletAid,
      cardStatus: card.cardStatus,
      simulatorSessionId: card.simulatorSessionId,
      simulatorStatus: card.simulatorStatus,
      sessionExpiresAt: card.sessionExpiresAt,
      publicKeyHex: card.publicKeyHex,
      publicKeyPem: card.publicKeyPem,
    };
  } catch (err) {
    // Clean up simulator session if issuance fails mid-way
    await simulatorClient.terminateSession(session.sessionId).catch(() => undefined);
    await card.update({ cardStatus: 'REVOKED', simulatorStatus: 'TERMINATED' }).catch(() => undefined);
    throw err;
  }
}

export async function scanCard(cardId: string) {
  const card = await findCardOrThrow(cardId);
  const sessionId = await ensureAppletSelected(card);

  const infoRes = await sendApduCommand({
    sessionId,
    cardId: card.cardId,
    commandName: 'GET_CARD_INFO',
    commandHex: encodeGetCardInfo(),
  });
  const cardInfo = decodeCardInfo(infoRes.raw.data);

  const statusRes = await sendApduCommand({
    sessionId,
    cardId: card.cardId,
    commandName: 'GET_CARD_STATUS',
    commandHex: encodeGetCardStatus(),
  });
  const cardStatus = decodeCardStatus(statusRes.raw.data);

  const mappedStatus = mapAppletStateToCardStatus(cardStatus.state, card.cardStatus);
  const nextStatus: CardStatus =
    cardStatus.pinBlocked && mappedStatus !== 'REVOKED' ? 'BLOCKED' : mappedStatus;

  await card.update({
    pinBlocked: cardStatus.pinBlocked,
    pinAttemptsRemaining: cardStatus.attemptsRemaining,
    cardStatus: nextStatus,
  });

  return {
    cardId: card.cardId,
    studentId: cardInfo.studentId,
    sessionId,
    cardInfo,
    cardStatus,
  };
}

export async function resetCard(cardId: string, mode: ResetMode = 'RESET_CARD') {
  const card = await findCardOrThrow(cardId);
  if (!card.simulatorSessionId) {
    throw new AppError('Card has no active simulator session', 409, 'NO_SIMULATOR_SESSION');
  }

  const result = await simulatorClient.resetSession(card.simulatorSessionId, mode);
  await card.update({
    simulatorStatus: result.status,
    ...(mode === 'RECREATE' ? { cardStatus: 'INIT' as const } : {}),
  });

  return {
    cardId: card.cardId,
    sessionId: result.sessionId,
    resetMode: result.resetMode,
    simulatorStatus: result.status,
    resetAt: result.resetAt,
  };
}

export async function terminateCardSession(cardId: string) {
  const card = await findCardOrThrow(cardId);
  if (!card.simulatorSessionId) {
    throw new AppError('Card has no simulator session', 409, 'NO_SIMULATOR_SESSION');
  }

  const result = await simulatorClient.terminateSession(card.simulatorSessionId);
  await card.update({ simulatorStatus: 'TERMINATED' });

  return {
    cardId: card.cardId,
    sessionId: result.sessionId,
    simulatorStatus: result.status,
    terminatedAt: result.terminatedAt,
  };
}

async function trySendLifecycleApdu(
  card: Card,
  commandName: 'BLOCK_CARD' | 'UNBLOCK_CARD' | 'TERMINATE_CARD',
  commandHex: string
): Promise<boolean> {
  if (!card.simulatorSessionId || card.simulatorStatus === 'TERMINATED') {
    return false;
  }
  const sessionId = await ensureAppletSelected(card);
  const { sw } = await sendApduCommand({
    sessionId,
    cardId: card.cardId,
    commandName,
    commandHex,
    throwOnCardError: false,
  });
  if (sw.ok) {
    return true;
  }
  if (sw.code === 'INS_NOT_SUPPORTED') {
    return false;
  }
  throw new AppError(sw.message, sw.httpStatus, sw.code, { statusWord: sw.statusWord });
}

/**
 * Transitions card status following the Applet State Machine:
 * - BLOCKED: INITIALIZED / ACTIVE -> BLOCKED (via BLOCK_CARD)
 * - ACTIVE: BLOCKED -> ACTIVE/INIT (via UNBLOCK_CARD P1=00);
 *           TERMINATED (REVOKED) -> ACTIVE/INIT (via UNBLOCK_CARD P1=01, Admin only)
 * - REVOKED (TERMINATED): ACTIVE / BLOCKED -> TERMINATED (via TERMINATE_CARD)
 */
export async function updateCardStatus(cardId: string, nextStatus: CardStatus) {
  const card = await findCardOrThrow(cardId);

  if (nextStatus === 'BLOCKED') {
    if (card.cardStatus === 'REVOKED') {
      throw new AppError(
        'Card is TERMINATED (REVOKED). Admin must unblock it before blocking.',
        409,
        'CARD_TERMINATED'
      );
    }
    await trySendLifecycleApdu(card, 'BLOCK_CARD', encodeBlockCard());
    await card.update({ cardStatus: 'BLOCKED' });
    return card;
  }

  if (nextStatus === 'ACTIVE') {
    const fromTerminated = card.cardStatus === 'REVOKED';
    if (card.cardStatus === 'BLOCKED' || fromTerminated) {
      await trySendLifecycleApdu(card, 'UNBLOCK_CARD', encodeUnblockCard(fromTerminated));
    }
    const resolvedStatus: CardStatus = card.publicKeyHex ? 'ACTIVE' : 'INIT';
    await card.update({
      cardStatus: resolvedStatus,
      pinBlocked: false,
      pinAttemptsRemaining: 3,
    });
    return card;
  }

  if (nextStatus === 'REVOKED') {
    if (card.cardStatus === 'INIT') {
      throw new AppError(
        'Cannot terminate an unactivated (INIT) card directly. Activate or delete it instead.',
        409,
        'INVALID_STATE_TRANSITION'
      );
    }
    await trySendLifecycleApdu(card, 'TERMINATE_CARD', encodeTerminateCard());
    await card.update({ cardStatus: 'REVOKED' });
    return card;
  }

  throw new AppError('Unsupported target card status', 400, 'INVALID_REQUEST');
}

export async function verifyCardPin(cardId: string, pin: string) {
  const card = await findCardOrThrow(cardId);
  const sessionId = await ensureAppletSelected(card);

  const { sw } = await sendApduCommand({
    sessionId,
    cardId: card.cardId,
    commandName: 'VERIFY_PIN',
    commandHex: encodeVerifyPin(pin),
    throwOnCardError: false,
  });

  if (sw.ok) {
    await card.update({
      pinBlocked: false,
      pinAttemptsRemaining: 3,
    });
    return {
      cardId: card.cardId,
      verified: true,
      attemptsRemaining: 3,
      pinBlocked: false,
    };
  }

  return handleCardCommandFailure(card, sw);
}

export async function changeCardPin(cardId: string, oldPin: string, newPin: string) {
  if (newPin === oldPin) {
    throw new AppError(
      'Mã PIN mới không được trùng với mã PIN cũ. Vui lòng nhập lại mã PIN mới.',
      400,
      'PIN_SAME_AS_OLD'
    );
  }

  const card = await findCardOrThrow(cardId);
  const sessionId = await ensureAppletSelected(card);

  const { sw } = await sendApduCommand({
    sessionId,
    cardId: card.cardId,
    commandName: 'CHANGE_PIN',
    commandHex: encodeChangePin(oldPin, newPin),
    throwOnCardError: false,
  });

  if (sw.ok) {
    await card.update({
      pinBlocked: false,
      pinAttemptsRemaining: 3,
    });
    return {
      cardId: card.cardId,
      changed: true,
    };
  }

  return handleCardCommandFailure(card, sw);
}

export async function getCardPinStatus(cardId: string) {
  const card = await findCardOrThrow(cardId);
  const sessionId = await ensureAppletSelected(card);

  const res = await sendApduCommand({
    sessionId,
    cardId: card.cardId,
    commandName: 'GET_PIN_STATUS',
    commandHex: encodeGetPinStatus(),
  });
  const pinStatus = decodePinStatus(res.raw.data);

  await card.update({
    pinBlocked: pinStatus.pinBlocked,
    pinAttemptsRemaining: pinStatus.attemptsRemaining,
    ...(pinStatus.pinBlocked ? { cardStatus: 'BLOCKED' as const } : {}),
  });

  return {
    cardId: card.cardId,
    ...pinStatus,
  };
}
