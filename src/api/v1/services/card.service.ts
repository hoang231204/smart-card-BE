import { v4 as uuidv4 } from 'uuid';
import { AppError } from '../middlewares/errorHandler';
import { Card, Student } from '../models';
import {
  DEFAULT_APPLET_AID,
  decodeCardInfo,
  decodeCardStatus,
  decodePinStatus,
  decodePublicKey,
  encodeChangePin,
  encodeGenerateKeyPair,
  encodeGetCardInfo,
  encodeGetCardStatus,
  encodeGetPinStatus,
  encodeGetPublicKey,
  encodeInitializeCard,
  encodeSelect,
  encodeVerifyPin,
} from '../utils/apduCodec';
import { uncompressedPublicKeyToPem } from '../utils/ecdsaCrypto';
import { ensureAppletSelected, sendApduCommand } from './apdu.service';
import { ResetMode, simulatorClient } from './simulator.client';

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
  studentId: string;
  appletAid: string;
  cardStatus: string;
  simulatorSessionId: string | null;
  simulatorStatus: string | null;
  sessionExpiresAt: Date | null;
  publicKeyHex: string | null;
  publicKeyPem: string | null;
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
  const card = await Card.create({
    cardId,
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

  await card.update({
    pinBlocked: cardStatus.pinBlocked,
    pinAttemptsRemaining: cardStatus.attemptsRemaining,
    cardStatus: cardStatus.pinBlocked ? 'BLOCKED' : card.cardStatus,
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

  if (sw.code === 'PIN_BLOCKED') {
    await card.update({
      pinBlocked: true,
      pinAttemptsRemaining: 0,
      cardStatus: 'BLOCKED',
    });
    throw new AppError(sw.message, 423, 'PIN_BLOCKED', {
      statusWord: sw.statusWord,
      attemptsRemaining: 0,
      pinBlocked: true,
    });
  }

  throw new AppError(sw.message, sw.httpStatus, sw.code, { statusWord: sw.statusWord });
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

  if (sw.code === 'WRONG_PIN') {
    const remaining = sw.attemptsRemaining ?? Math.max(0, card.pinAttemptsRemaining - 1);
    await card.update({
      pinAttemptsRemaining: remaining,
      pinBlocked: remaining === 0,
    });
    throw new AppError(sw.message, 401, 'WRONG_PIN', {
      statusWord: sw.statusWord,
      attemptsRemaining: remaining,
    });
  }

  if (sw.code === 'PIN_BLOCKED') {
    await card.update({
      pinBlocked: true,
      pinAttemptsRemaining: 0,
      cardStatus: 'BLOCKED',
    });
    throw new AppError(sw.message, 423, 'PIN_BLOCKED', { statusWord: sw.statusWord });
  }

  throw new AppError(sw.message, sw.httpStatus, sw.code, { statusWord: sw.statusWord });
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
