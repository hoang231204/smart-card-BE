import { Op } from 'sequelize';
import { v4 as uuidv4 } from 'uuid';
import { AppError } from '../middlewares/errorHandler';
import { Card, Student } from '../models';
import { CardStatus } from '../models/Card';
import {
  CardProfileTlvInput,
  DEFAULT_APPLET_AID,
  ParsedStatusWord,
  PHOTO_MAX_BYTES,
  decodeCardInfo,
  decodeCardStatus,
  decodePhotoInfo,
  decodePinStatus,
  decodeProfileTlv,
  decodePublicKey,
  encodeBlockCard,
  encodeChangePin,
  encodeClearPhoto,
  encodeGenerateKeyPair,
  encodeGetCardInfo,
  encodeGetCardStatus,
  encodeGetPhotoInfo,
  encodeGetPinStatus,
  encodeGetProfileChunk,
  encodeGetPublicKey,
  encodeInitializeCard,
  encodeReadPhotoChunk,
  encodeResetPin,
  encodeSelect,
  encodeSetProfileChunks,
  encodeTerminateCard,
  encodeUnblockCard,
  encodeVerifyPin,
  encodeWritePhotoChunks,
} from '../utils/apduCodec';
import {
  prepareProfileUpdateFields,
  rewrapStudentMasterKeyOnPinChange,
  wrapStudentMasterKeyForPin,
} from './studentCrypto.service';
import { safeDecryptProfile, type StudentProfilePayload } from '../controllers/client/student.controller';
import { uncompressedPublicKeyToPem } from '../utils/ecdsaCrypto';
import { ensureAppletSelected, sendApduCommand } from './apdu.service';
import { recordAuditEvent } from './audit.service';
import { ResetMode, simulatorClient, SimulatorError } from './simulator.client';

export function mapAppletStateToCardStatus(state: number, fallback: CardStatus): CardStatus {
  switch (state) {
    case 0: // UNINITIALIZED
    case 1: // INITIALIZED
      return 'PENDING';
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

function assertBackendCardUsable(card: Card): void {
  if (card.cardStatus === 'REVOKED') {
    throw new AppError(
      'Card has been permanently revoked/terminated. Please issue a new card.',
      409,
      'CARD_REVOKED'
    );
  }
  if (card.cardStatus === 'SUSPENDED') {
    throw new AppError(
      'Card is temporarily suspended in backend.',
      403,
      'CARD_SUSPENDED'
    );
  }
  if (card.cardStatus === 'BLOCKED' || card.pinBlocked) {
    throw new AppError(
      'Card is blocked due to PIN lock or admin block.',
      423,
      'CARD_BLOCKED'
    );
  }
  if (card.cardStatus === 'PENDING') {
    throw new AppError(
      'Card is still pending provisioning and not yet active.',
      409,
      'CARD_PENDING'
    );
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
    void recordAuditEvent({
      action: remaining === 0 ? 'PIN_BLOCKED' : 'PIN_VERIFICATION_FAILED',
      severity: remaining === 0 ? 'HIGH' : 'MEDIUM',
      result: 'FAILED',
      studentId: card.studentId,
      cardId: card.cardId,
      description:
        remaining === 0
          ? `Thẻ ${card.cardNumber} bị khóa PIN sau 3 lần nhập sai.`
          : `Nhập sai PIN trên thẻ ${card.cardNumber} (còn ${remaining} lần thử).`,
      metadata: { attemptsRemaining: remaining, statusWord: sw.statusWord },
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
    void recordAuditEvent({
      action: 'PIN_BLOCKED',
      severity: 'HIGH',
      result: 'FAILED',
      studentId: card.studentId,
      cardId: card.cardId,
      description: `Thẻ ${card.cardNumber} đang bị khóa PIN (${sw.statusWord}).`,
      metadata: { statusWord: sw.statusWord },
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
export const DEFAULT_INITIAL_PIN = '123456';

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
  profileSynced: boolean;
  photoBytes: number;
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

/**
 * Automatically generates the next ISO 7816-5 Java Card Applet AID by incrementing
 * the highest existing AID by +1 (starting from DEFAULT_APPLET_AID = A00000000101).
 */
async function generateNextAppletAid(): Promise<string> {
  const rows = await Card.findAll({ attributes: ['appletAid'] });
  const baseAid = BigInt(`0x${DEFAULT_APPLET_AID}`);
  let maxAid: bigint | null = null;

  for (const row of rows) {
    const clean = (row.appletAid ?? '').trim().toUpperCase();
    if (/^[ADEF][0-9A-F]{11}$/.test(clean)) {
      const val = BigInt(`0x${clean}`);
      if (maxAid === null || val > maxAid) {
        maxAid = val;
      }
    }
  }

  const nextVal = maxAid === null ? baseAid : maxAid + 1n;
  return nextVal.toString(16).toUpperCase().padStart(12, '0');
}

async function ensureProvisionSession(card: Card, profile: string): Promise<string> {
  let sessionId = card.simulatorSessionId;
  let sessionStatus: string | null = null;

  if (sessionId) {
    try {
      const status = await simulatorClient.getSessionStatus(sessionId);
      if (status.status !== 'TERMINATED') {
        sessionStatus = status.status;
      } else {
        sessionId = null;
      }
    } catch (err) {
      if (err instanceof SimulatorError && err.code === 'SESSION_NOT_FOUND') {
        sessionId = null;
      } else {
        throw err;
      }
    }
  }

  if (!sessionId) {
    const created = await simulatorClient.createSession({
      cardId: card.cardId,
      profile,
      metadata: { studentId: card.studentId },
    });
    sessionId = created.sessionId;
    sessionStatus = created.status;
    await card.update({
      simulatorSessionId: created.sessionId,
      simulatorStatus: created.status,
      sessionExpiresAt: created.expiresAt ? new Date(created.expiresAt) : null,
    });
  }

  if (sessionStatus === 'READY') {
    const installed = await simulatorClient.installApplet(sessionId, {
      appletAid: card.appletAid,
    });
    await card.update({ simulatorStatus: installed.status });
  }

  await sendApduCommand({
    sessionId,
    cardId: card.cardId,
    commandName: 'SELECT',
    commandHex: encodeSelect(card.appletAid),
  });

  return sessionId;
}

/**
 * Idempotent UC03 provisioning pipeline.
 * Resumes safely from GET_CARD_STATUS, tolerates 9A0B/9A05, re-verifies PIN on 6982,
 * and preserves cardStatus='INIT' on mid-way failure so admin can retry.
 */
async function executeProvisionPipeline(params: {
  card: Card;
  student: Student;
  initialPin: string;
  profile: string;
}): Promise<IssuedCardResult> {
  const { card, student, initialPin, profile } = params;
  let currentStep = 'CREATE_SESSION';

  try {
    // 1-3. Ensure Simulator session, install applet if needed, SELECT applet
    currentStep = 'INSTALL_AND_SELECT_APPLET';
    let sessionId = await ensureProvisionSession(card, profile);

    const runWithSessionRecovery = async <T>(fn: (sid: string) => Promise<T>): Promise<T> => {
      try {
        return await fn(sessionId);
      } catch (err) {
        if (err instanceof AppError && err.code === 'CARD_SESSION_EXPIRED') {
          await card.update({ simulatorSessionId: null, simulatorStatus: 'TERMINATED' });
          sessionId = await ensureProvisionSession(card, profile);
          return fn(sessionId);
        }
        throw err;
      }
    };

    // Inspect current applet state so retry skips already-completed steps
    currentStep = 'GET_CARD_STATUS';
    const cardStatusRes = await runWithSessionRecovery((sid) =>
      sendApduCommand({
        sessionId: sid,
        cardId: card.cardId,
        commandName: 'GET_CARD_STATUS',
        commandHex: encodeGetCardStatus(),
      })
    );
    const appletStatus = decodeCardStatus(cardStatusRes.raw.data);

    // 4. INITIALIZE_CARD (skip if already initialized or 9A0B)
    if (appletStatus.state === 0) {
      currentStep = 'INITIALIZE_CARD';
      const initRes = await runWithSessionRecovery((sid) =>
        sendApduCommand({
          sessionId: sid,
          cardId: card.cardId,
          commandName: 'INITIALIZE_CARD',
          commandHex: encodeInitializeCard({
            cardId: card.cardId,
            studentId: student.studentId,
            pin: initialPin,
          }),
          throwOnCardError: false,
        })
      );
      if (!initRes.sw.ok && initRes.sw.statusWord !== '9A0B') {
        throw new AppError(initRes.sw.message, initRes.sw.httpStatus, initRes.sw.code, {
          statusWord: initRes.sw.statusWord,
        });
      }
    }

    // 5. GENERATE_KEY_PAIR (skip if already generated or 9A05)
    if (!appletStatus.keyInitialized) {
      currentStep = 'GENERATE_KEY_PAIR';
      const keyRes = await runWithSessionRecovery((sid) =>
        sendApduCommand({
          sessionId: sid,
          cardId: card.cardId,
          commandName: 'GENERATE_KEY_PAIR',
          commandHex: encodeGenerateKeyPair(),
          throwOnCardError: false,
        })
      );
      if (!keyRes.sw.ok && keyRes.sw.statusWord !== '9A05') {
        throw new AppError(keyRes.sw.message, keyRes.sw.httpStatus, keyRes.sw.code, {
          statusWord: keyRes.sw.statusWord,
        });
      }
    }

    // 6. GET_PUBLIC_KEY
    if (!card.publicKeyPem || !card.publicKeyHex) {
      currentStep = 'GET_PUBLIC_KEY';
      const pubKeyRes = await runWithSessionRecovery((sid) =>
        sendApduCommand({
          sessionId: sid,
          cardId: card.cardId,
          commandName: 'GET_PUBLIC_KEY',
          commandHex: encodeGetPublicKey(),
        })
      );
      const decodedPub = decodePublicKey(pubKeyRes.raw.data);
      const publicKeyPem = uncompressedPublicKeyToPem(decodedPub.publicKeyHex);
      await card.update({
        publicKeyHex: decodedPub.publicKeyHex,
        publicKeyPem,
      });
    }

    // 7. VERIFY_PIN (mandatory before SET_PROFILE and WRITE_PHOTO)
    currentStep = 'VERIFY_PIN';
    const verifyPinNow = async (sid: string) => {
      await sendApduCommand({
        sessionId: sid,
        cardId: card.cardId,
        commandName: 'VERIFY_PIN',
        commandHex: encodeVerifyPin(initialPin),
      });
    };
    await runWithSessionRecovery(verifyPinNow);

    // 8. SET_PROFILE (TLV v1: tags 0x01..0x07 supported by Java Card Applet)
    currentStep = 'SET_PROFILE';
    const decryptedProfile = safeDecryptProfile(student);
    const profileChunks = encodeSetProfileChunks({
      studentCode: student.studentId,
      fullName: decryptedProfile.fullName,
      email: decryptedProfile.email,
      faculty: decryptedProfile.faculty,
      major: decryptedProfile.major,
      className: decryptedProfile.className,
      academicYear: decryptedProfile.academicYear,
    });

    const sendAllChunks = async (
      commandName: 'SET_PROFILE' | 'WRITE_PHOTO',
      chunks: string[]
    ): Promise<void> => {
      const attemptWrite = async (sid: string) => {
        for (const chunkHex of chunks) {
          await sendApduCommand({
            sessionId: sid,
            cardId: card.cardId,
            commandName,
            commandHex: chunkHex,
          });
        }
      };

      try {
        await runWithSessionRecovery(attemptWrite);
      } catch (err) {
        if (err instanceof AppError && err.code === 'PIN_NOT_VERIFIED') {
          await runWithSessionRecovery(async (sid) => {
            await verifyPinNow(sid);
            await attemptWrite(sid);
          });
          return;
        }
        throw err;
      }
    };

    await sendAllChunks('SET_PROFILE', profileChunks);

    // 9. WRITE_PHOTO (if student has a saved JPEG photo <= 15 KB)
    let photoBytes = 0;
    if (student.photoBase64) {
      currentStep = 'WRITE_PHOTO';
      const photoBuf = Buffer.from(student.photoBase64, 'base64');
      if (photoBuf.length > 0) {
        const photoChunks = encodeWritePhotoChunks(photoBuf);
        await sendAllChunks('WRITE_PHOTO', photoChunks);
        photoBytes = photoBuf.length;
      }
    }

    // 10. Wrap student's Master Key with KEK derived from initial PIN (PBKDF2-HMAC-SHA256)
    currentStep = 'WRAP_MASTER_KEY';
    await wrapStudentMasterKeyForPin(student, initialPin);

    // 11. Activate card in MySQL
    currentStep = 'ACTIVATE_CARD';
    await card.update({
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
      profileSynced: true,
      photoBytes,
    };
  } catch (err) {
    // Keep card in PENDING state so Admin can retry from the exact failed step
    if (card.cardStatus !== 'ACTIVE') {
      await card.update({ cardStatus: 'PENDING' }).catch(() => undefined);
    }

    const baseMessage = err instanceof Error ? err.message : 'Card provisioning failed';
    void recordAuditEvent({
      action: 'PROVISIONING_FAILED',
      severity: 'HIGH',
      result: 'FAILED',
      studentId: card.studentId,
      cardId: card.cardId,
      description: `Phát hành thẻ ${card.cardNumber} dừng ở bước ${currentStep}: ${baseMessage}`,
      metadata: { failedStep: currentStep, appletAid: card.appletAid },
    });
    const baseStatus = err instanceof AppError ? err.statusCode : 502;
    const baseCode = err instanceof AppError ? err.code : 'PROVISIONING_FAILED';
    const prevDetails =
      err instanceof AppError && typeof err.details === 'object' && err.details !== null
        ? (err.details as Record<string, unknown>)
        : {};

    throw new AppError(`Phát hành thẻ dừng ở bước ${currentStep}: ${baseMessage}`, baseStatus, baseCode, {
      ...prevDetails,
      cardId: card.cardId,
      cardNumber: card.cardNumber,
      appletAid: card.appletAid,
      failedStep: currentStep,
    });
  }
}

export async function issueCard(params: {
  studentId: string;
  initialPin?: string;
  profile?: string;
  appletAid?: string;
}): Promise<IssuedCardResult> {
  const {
    studentId,
    initialPin = DEFAULT_INITIAL_PIN,
    profile = 'STUDENT_CARD_V1',
    appletAid,
  } = params;

  const normalizedAid = appletAid?.trim()
    ? appletAid.replace(/\s+/g, '').toUpperCase()
    : await generateNextAppletAid();

  if (!/^[0-9A-F]{10,32}$/.test(normalizedAid) || normalizedAid.length % 2 !== 0) {
    throw new AppError('appletAid must be 5-16 bytes valid HEX (10-32 chars)', 400, 'INVALID_AID');
  }

  const student = await Student.findByPk(studentId);
  if (!student) {
    throw new AppError(`Student not found: ${studentId}`, 404, 'STUDENT_NOT_FOUND');
  }

  const cardId = uuidv4();

  // Persist initial card row (PENDING) so APDU logs & retry can reference cardId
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
        cardStatus: 'PENDING',
        pinBlocked: false,
        pinAttemptsRemaining: 3,
        mustChangePin: true,
        profileSyncStatus: 'SYNCED',
        simulatorSessionId: null,
        simulatorStatus: null,
        sessionExpiresAt: null,
      });
      break;
    } catch (err) {
      const isUniqueErr =
        err instanceof Error && err.name === 'SequelizeUniqueConstraintError';
      if (!isUniqueErr || attempt === 4) {
        throw err;
      }
    }
  }
  if (!card) {
    throw new AppError('Could not allocate unique card number', 500, 'CARD_NUMBER_GENERATION_FAILED');
  }

  return executeProvisionPipeline({ card, student, initialPin, profile });
}

export async function retryProvisionCard(
  cardId: string,
  params: { initialPin?: string; profile?: string } = {}
): Promise<IssuedCardResult> {
  const card = await findCardOrThrow(cardId);
  if (card.cardStatus === 'REVOKED') {
    throw new AppError('Cannot retry provisioning on a revoked card', 409, 'CARD_REVOKED');
  }

  const student = await Student.findByPk(card.studentId);
  if (!student) {
    throw new AppError(`Student not found: ${card.studentId}`, 404, 'STUDENT_NOT_FOUND');
  }

  return executeProvisionPipeline({
    card,
    student,
    initialPin: params.initialPin ?? DEFAULT_INITIAL_PIN,
    profile: params.profile ?? 'STUDENT_CARD_V1',
  });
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

  // BE is the final source of truth:
  // Never overwrite SUSPENDED or REVOKED back to ACTIVE even if Applet reports ACTIVE.
  const mappedAppletStatus = mapAppletStateToCardStatus(cardStatus.state, card.cardStatus);
  let nextStatus: CardStatus = card.cardStatus;
  if (card.cardStatus === 'REVOKED' || card.cardStatus === 'SUSPENDED') {
    nextStatus = card.cardStatus;
  } else if (cardStatus.pinBlocked || mappedAppletStatus === 'BLOCKED') {
    nextStatus = 'BLOCKED';
  } else if (mappedAppletStatus === 'REVOKED') {
    nextStatus = 'REVOKED';
  } else {
    nextStatus = mappedAppletStatus;
  }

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
    ...(mode === 'RECREATE' ? { cardStatus: 'PENDING' as const } : {}),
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
  let sessionId: string;
  try {
    sessionId = await ensureAppletSelected(card);
  } catch (err) {
    if (err instanceof AppError && err.code === 'CARD_SESSION_EXPIRED') {
      return false;
    }
    throw err;
  }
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
 * Transitions card business status in Backend (Section 5.2):
 * PENDING -> ACTIVE -> (SUSPENDED / BLOCKED) -> REVOKED (permanent)
 */
export async function updateCardStatus(cardId: string, nextStatus: CardStatus) {
  const card = await findCardOrThrow(cardId);

  if (card.cardStatus === 'REVOKED' && nextStatus !== 'REVOKED') {
    throw new AppError(
      'Revoked/terminated card cannot be reactivated. Please issue a new card record.',
      409,
      'CARD_REVOKED'
    );
  }

  if (nextStatus === 'SUSPENDED') {
    if (card.cardStatus === 'PENDING') {
      throw new AppError(
        'Cannot suspend a PENDING card that has not finished provisioning.',
        409,
        'INVALID_STATE_TRANSITION'
      );
    }
    await card.update({ cardStatus: 'SUSPENDED' });
    void recordAuditEvent({
      action: 'CARD_SUSPENDED',
      severity: 'HIGH',
      studentId: card.studentId,
      cardId: card.cardId,
      description: `Tạm dừng thẻ ${card.cardNumber}.`,
    });
    return card;
  }

  if (nextStatus === 'BLOCKED') {
    await trySendLifecycleApdu(card, 'BLOCK_CARD', encodeBlockCard());
    await card.update({ cardStatus: 'BLOCKED' });
    void recordAuditEvent({
      action: 'CARD_BLOCKED',
      severity: 'HIGH',
      studentId: card.studentId,
      cardId: card.cardId,
      description: `Khóa cứng thẻ ${card.cardNumber} (BLOCKED).`,
    });
    return card;
  }

  if (nextStatus === 'ACTIVE') {
    if (card.cardStatus === 'PENDING') {
      throw new AppError(
        'Cannot activate a PENDING card directly. Complete or retry provisioning first.',
        409,
        'INVALID_STATE_TRANSITION'
      );
    }
    if (card.cardStatus === 'BLOCKED') {
      await trySendLifecycleApdu(card, 'UNBLOCK_CARD', encodeUnblockCard(false));
    }
    await card.update({
      cardStatus: 'ACTIVE',
      pinBlocked: false,
      pinAttemptsRemaining: 3,
    });
    void recordAuditEvent({
      action: 'CARD_REACTIVATED',
      severity: 'MEDIUM',
      studentId: card.studentId,
      cardId: card.cardId,
      description: `Mở khóa / kích hoạt lại thẻ ${card.cardNumber}.`,
    });
    return card;
  }

  if (nextStatus === 'REVOKED') {
    if (card.cardStatus === 'PENDING') {
      throw new AppError(
        'Cannot terminate a PENDING card directly. Complete provisioning or delete it instead.',
        409,
        'INVALID_STATE_TRANSITION'
      );
    }
    await trySendLifecycleApdu(card, 'TERMINATE_CARD', encodeTerminateCard());
    await card.update({ cardStatus: 'REVOKED' });
    void recordAuditEvent({
      action: 'CARD_TERMINATED',
      severity: 'CRITICAL',
      studentId: card.studentId,
      cardId: card.cardId,
      description: `Thu hồi vĩnh viễn thẻ ${card.cardNumber} (REVOKED/TERMINATED).`,
    });
    return card;
  }

  throw new AppError('Unsupported target card status', 400, 'INVALID_REQUEST');
}

export async function verifyCardPin(cardId: string, pin: string) {
  const card = await findCardOrThrow(cardId);
  assertBackendCardUsable(card);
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
  assertBackendCardUsable(card);
  const sessionId = await ensureAppletSelected(card);

  const { sw } = await sendApduCommand({
    sessionId,
    cardId: card.cardId,
    commandName: 'CHANGE_PIN',
    commandHex: encodeChangePin(oldPin, newPin),
    throwOnCardError: false,
  });

  if (sw.ok) {
    const student = await Student.findByPk(card.studentId);
    if (student) {
      await rewrapStudentMasterKeyOnPinChange(student, oldPin, newPin);
    }

    await card.update({
      pinBlocked: false,
      pinAttemptsRemaining: 3,
      mustChangePin: false,
    });
    return {
      cardId: card.cardId,
      changed: true,
      mustChangePin: false,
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

/**
 * Admin-authorized PIN reset (forgotten PIN):
 * Sends RESET_PIN (0x23) APDU to chip to reset PIN to default (123456),
 * unblocks retry counter & BLOCKED state, forces mustChangePin = true,
 * and records a CRITICAL audit event.
 */
export async function adminResetCardPin(params: {
  cardId: string;
  newPin?: string;
  reason?: string;
  actorUserId?: number | null;
  actorUsername?: string | null;
  actorRole?: string | null;
  ipAddr?: string | null;
}) {
  const card = await findCardOrThrow(params.cardId);
  if (card.cardStatus === 'PENDING') {
    throw new AppError('Thẻ chưa hoàn tất cấp phát, không thể đặt lại PIN.', 409, 'CARD_PENDING');
  }
  if (card.cardStatus === 'REVOKED') {
    throw new AppError(
      'Thẻ đã bị thu hồi vĩnh viễn, không thể đặt lại PIN. Vui lòng cấp lại thẻ mới.',
      409,
      'CARD_REVOKED'
    );
  }

  const targetPin = (params.newPin?.trim() || DEFAULT_INITIAL_PIN);
  const sessionId = await ensureAppletSelected(card);

  const { sw } = await sendApduCommand({
    sessionId,
    cardId: card.cardId,
    commandName: 'RESET_PIN',
    commandHex: encodeResetPin(targetPin),
    throwOnCardError: false,
  });

  if (!sw.ok) {
    throw new AppError(sw.message, sw.httpStatus, sw.code, { statusWord: sw.statusWord });
  }

  // Recover student's Master Key from Admin KEK and re-wrap with the reset PIN (PBKDF2)
  const student = await Student.findByPk(card.studentId);
  if (student) {
    await wrapStudentMasterKeyForPin(student, targetPin);
  }

  await card.update({
    cardStatus: 'ACTIVE',
    pinBlocked: false,
    pinAttemptsRemaining: 3,
    mustChangePin: true,
  });

  void recordAuditEvent({
    actorUserId: params.actorUserId ?? null,
    actorUsername: params.actorUsername ?? null,
    actorRole: params.actorRole ?? null,
    ipAddr: params.ipAddr ?? null,
    action: 'CARD_PIN_RESET',
    severity: 'CRITICAL',
    studentId: card.studentId,
    cardId: card.cardId,
    description: `Admin đặt lại mã PIN mặc định cho thẻ ${card.cardNumber} (lý do: ${params.reason || 'FORGOT_PIN'}). Bắt buộc đổi PIN lần đầu.`,
  });

  return {
    cardId: card.cardId,
    cardNumber: card.cardNumber,
    cardStatus: 'ACTIVE',
    pinBlocked: false,
    pinAttemptsRemaining: 3,
    mustChangePin: true,
    defaultPin: targetPin,
  };
}

/**
 * UC05: Read card info, profile TLV, and photo directly from the Applet (NO PIN required).
 * Only requires the card to be initialized and not BLOCKED/TERMINATED/REVOKED.
 */
export async function readCardOnChipData(cardId: string) {
  const card = await findCardOrThrow(cardId);
  if (card.cardStatus === 'PENDING') {
    throw new AppError('Card has not finished provisioning yet.', 409, 'CARD_PENDING');
  }
  if (card.cardStatus === 'BLOCKED' || card.cardStatus === 'REVOKED' || card.pinBlocked) {
    throw new AppError(
      'Card is blocked or revoked and cannot be read.',
      423,
      'CARD_UNAVAILABLE'
    );
  }

  const sessionId = await ensureAppletSelected(card);

  const infoRes = await sendApduCommand({
    sessionId,
    cardId: card.cardId,
    commandName: 'GET_CARD_INFO',
    commandHex: encodeGetCardInfo(),
  });
  const cardInfo = decodeCardInfo(infoRes.raw.data);

  // Read profile TLV in 200-byte chunks
  const profileChunks: Buffer[] = [];
  let profileOffset = 0;
  let profile: Partial<CardProfileTlvInput> = {};
  for (let i = 0; i < 6; i += 1) {
    const profRes = await sendApduCommand({
      sessionId,
      cardId: card.cardId,
      commandName: 'GET_PROFILE',
      commandHex: encodeGetProfileChunk(profileOffset, 200),
      throwOnCardError: false,
    });
    if (!profRes.sw.ok) {
      break;
    }
    const chunk = Buffer.from(profRes.raw.data, 'hex');
    if (chunk.length === 0) break;
    profileChunks.push(chunk);
    profileOffset += chunk.length;
    if (chunk.length < 200) break;
  }
  if (profileChunks.length > 0) {
    profile = decodeProfileTlv(Buffer.concat(profileChunks));
  }

  // Read photo info + photo bytes in 250-byte chunks
  let photoBase64: string | null = null;
  let photoBytes = 0;
  const photoInfoRes = await sendApduCommand({
    sessionId,
    cardId: card.cardId,
    commandName: 'GET_PHOTO_INFO',
    commandHex: encodeGetPhotoInfo(),
    throwOnCardError: false,
  });
  if (photoInfoRes.sw.ok && photoInfoRes.raw.data) {
    const photoInfo = decodePhotoInfo(photoInfoRes.raw.data);
    if (photoInfo.photoInitialized && photoInfo.photoLength > 0) {
      const photoChunks: Buffer[] = [];
      let photoOffset = 0;
      while (photoOffset < photoInfo.photoLength && photoOffset < PHOTO_MAX_BYTES) {
        const remaining = Math.min(250, photoInfo.photoLength - photoOffset);
        const readRes = await sendApduCommand({
          sessionId,
          cardId: card.cardId,
          commandName: 'READ_PHOTO',
          commandHex: encodeReadPhotoChunk(photoOffset, remaining),
          throwOnCardError: false,
        });
        if (!readRes.sw.ok) break;
        const chunk = Buffer.from(readRes.raw.data, 'hex');
        if (chunk.length === 0) break;
        photoChunks.push(chunk);
        photoOffset += chunk.length;
        if (chunk.length < remaining) break;
      }
      if (photoChunks.length > 0) {
        const fullPhoto = Buffer.concat(photoChunks);
        photoBytes = fullPhoto.length;
        photoBase64 = fullPhoto.toString('base64');
      }
    }
  }

  return {
    cardId: card.cardId,
    cardNumber: card.cardNumber,
    cardState: String(card.cardStatus) as CardStatus,
    appletState: cardInfo.state,
    studentId: String(cardInfo.studentId || card.studentId),
    mustChangePin: Boolean(card.mustChangePin),
    profileSyncStatus: String(card.profileSyncStatus ?? 'SYNCED'),
    profile: {
      studentCode: profile.studentCode ?? card.studentId,
      fullName: profile.fullName ?? '',
      email: profile.email ?? '',
      faculty: profile.faculty ?? '',
      major: profile.major ?? '',
      className: profile.className ?? '',
      academicYear: profile.academicYear ?? '',
      dateOfBirth: profile.dateOfBirth ?? '',
    },
    photoBase64,
    photoBytes,
  };
}

/**
 * UC08: Update student profile on BOTH Applet (SET_PROFILE) and MySQL (AES-256-GCM).
 * Requires PIN verification first.
 */
export async function updateCardProfileAndDb(params: {
  cardId: string;
  pin: string;
  profilePatch: Partial<StudentProfilePayload>;
}) {
  const { cardId, pin, profilePatch } = params;
  const card = await findCardOrThrow(cardId);
  assertBackendCardUsable(card);

  const student = await Student.findByPk(card.studentId);
  if (!student) {
    throw new AppError(`Student not found: ${card.studentId}`, 404, 'STUDENT_NOT_FOUND');
  }

  const asOptionalString = (value: unknown, field: string): string | undefined => {
    if (value === undefined) return undefined;
    if (typeof value !== 'string') {
      throw new AppError(`${field} must be a string`, 400, 'INVALID_REQUEST');
    }
    return value.trim();
  };

  const current = safeDecryptProfile(student);
  const merged: StudentProfilePayload = {
    ...current,
    ...(profilePatch.fullName !== undefined
      ? { fullName: asOptionalString(profilePatch.fullName, 'fullName')! }
      : {}),
    ...(profilePatch.dateOfBirth !== undefined
      ? { dateOfBirth: asOptionalString(profilePatch.dateOfBirth, 'dateOfBirth')! }
      : {}),
    ...(profilePatch.email !== undefined
      ? { email: asOptionalString(profilePatch.email, 'email')! }
      : {}),
    ...(profilePatch.phone !== undefined
      ? { phone: asOptionalString(profilePatch.phone, 'phone')! }
      : {}),
    ...(profilePatch.hometown !== undefined
      ? { hometown: asOptionalString(profilePatch.hometown, 'hometown')! }
      : {}),
    ...(profilePatch.permanentAddress !== undefined
      ? { permanentAddress: asOptionalString(profilePatch.permanentAddress, 'permanentAddress')! }
      : {}),
    ...(profilePatch.fatherName !== undefined
      ? { fatherName: asOptionalString(profilePatch.fatherName, 'fatherName')! }
      : {}),
    ...(profilePatch.motherName !== undefined
      ? { motherName: asOptionalString(profilePatch.motherName, 'motherName')! }
      : {}),
    ...(profilePatch.faculty !== undefined
      ? { faculty: asOptionalString(profilePatch.faculty, 'faculty')! }
      : {}),
    ...(profilePatch.major !== undefined
      ? { major: asOptionalString(profilePatch.major, 'major')! }
      : {}),
    ...(profilePatch.className !== undefined
      ? { className: asOptionalString(profilePatch.className, 'className')! }
      : {}),
    ...(profilePatch.academicYear !== undefined
      ? { academicYear: asOptionalString(profilePatch.academicYear, 'academicYear')! }
      : {}),
  };

  const profileCommands = encodeSetProfileChunks({
    studentCode: student.studentId,
    fullName: merged.fullName,
    email: merged.email,
    faculty: merged.faculty,
    major: merged.major,
    className: merged.className,
    academicYear: merged.academicYear,
    dateOfBirth: merged.dateOfBirth,
  });

  await verifyCardPin(card.cardId, pin);

  const sessionId = await ensureAppletSelected(card);
  for (const cmdHex of profileCommands) {
    await sendApduCommand({
      sessionId,
      cardId: card.cardId,
      commandName: 'SET_PROFILE',
      commandHex: cmdHex,
    });
  }

  try {
    const encryptedFields = prepareProfileUpdateFields(student, merged);
    await student.update(encryptedFields);
    await card.update({ profileSyncStatus: 'SYNCED' });
  } catch (dbErr) {
    await card.update({ profileSyncStatus: 'OUT_OF_SYNC' }).catch(() => undefined);
    throw dbErr;
  }

  return {
    cardId: card.cardId,
    studentId: student.studentId,
    profile: merged,
    profileSyncStatus: 'SYNCED' as const,
  };
}

/**
 * UC08: Update or clear student photo on BOTH Applet (WRITE_PHOTO / CLEAR_PHOTO) and MySQL.
 * Requires PIN verification first.
 */
export async function updateCardPhotoAndDb(params: {
  cardId: string;
  pin: string;
  photoBase64: string | null;
}) {
  const { cardId, pin, photoBase64 } = params;
  const card = await findCardOrThrow(cardId);
  assertBackendCardUsable(card);

  const student = await Student.findByPk(card.studentId);
  if (!student) {
    throw new AppError(`Student not found: ${card.studentId}`, 404, 'STUDENT_NOT_FOUND');
  }

  const normalizedPhoto = photoBase64
    ? photoBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim()
    : null;

  let photoCommands: string[] = [];
  let photoBytes = 0;
  if (normalizedPhoto) {
    const photoBuf = Buffer.from(normalizedPhoto, 'base64');
    photoBytes = photoBuf.length;
    photoCommands = encodeWritePhotoChunks(photoBuf);
  }

  await verifyCardPin(card.cardId, pin);

  const sessionId = await ensureAppletSelected(card);
  if (normalizedPhoto) {
    for (const cmdHex of photoCommands) {
      await sendApduCommand({
        sessionId,
        cardId: card.cardId,
        commandName: 'WRITE_PHOTO',
        commandHex: cmdHex,
      });
    }
  } else {
    await sendApduCommand({
      sessionId,
      cardId: card.cardId,
      commandName: 'CLEAR_PHOTO',
      commandHex: encodeClearPhoto(),
    });
  }

  try {
    await student.update({ photoBase64: normalizedPhoto });
    await card.update({ profileSyncStatus: 'SYNCED' });
  } catch (dbErr) {
    await card.update({ profileSyncStatus: 'OUT_OF_SYNC' }).catch(() => undefined);
    throw dbErr;
  }

  return {
    cardId: card.cardId,
    studentId: student.studentId,
    photoCleared: !normalizedPhoto,
    photoBytes,
    profileSyncStatus: 'SYNCED' as const,
  };
}

/**
 * UC12: Reissue replacement card (lost / damaged / PIN blocked).
 * 1. Revokes & terminates the old card (preserving old publicKey & history — never overwrites).
 * 2. Issues a brand-new Card Record with new cardId, cardNumber, appletAid, ECDSA keypair, mustChangePin=true.
 * 3. Records CARD_TERMINATED + KEY_ROTATION audit events.
 */
export async function reissueCard(params: {
  oldCardId: string;
  reason?: string;
  initialPin?: string;
  actorUserId?: number | null;
  actorUsername?: string | null;
  actorRole?: string | null;
  ipAddr?: string | null;
}) {
  const { oldCardId, reason = 'CARD_REPLACEMENT', initialPin, actorUserId, actorUsername, actorRole, ipAddr } = params;
  const oldCard = await findCardOrThrow(oldCardId);

  if (oldCard.cardStatus === 'PENDING') {
    throw new AppError(
      'Thẻ đang ở trạng thái PENDING, hãy dùng chức năng Thử cấp lại (Retry Provision) thay vì cấp lại thẻ mới.',
      409,
      'INVALID_STATE_TRANSITION'
    );
  }

  // 1. Suspend & terminate old card if not already REVOKED (preserving its publicKeyPem for historical audits)
  if (oldCard.cardStatus !== 'REVOKED') {
    await oldCard.update({ cardStatus: 'SUSPENDED' });
    await trySendLifecycleApdu(oldCard, 'TERMINATE_CARD', encodeTerminateCard()).catch(() => false);
    await oldCard.update({ cardStatus: 'REVOKED' });

    void recordAuditEvent({
      action: 'CARD_TERMINATED',
      severity: 'CRITICAL',
      actorUserId,
      actorUsername,
      actorRole,
      studentId: oldCard.studentId,
      cardId: oldCard.cardId,
      ipAddr,
      description: `Thu hồi thẻ cũ ${oldCard.cardNumber} để cấp lại thẻ mới (lý do: ${reason}).`,
      metadata: { reason, oldCardNumber: oldCard.cardNumber },
    });
  }

  // 2. Provision a brand-new Card Record with a fresh ECDSA P-256 keypair
  const newCard = await issueCard({
    studentId: oldCard.studentId,
    initialPin: initialPin || undefined,
  });

  // 3. Record KEY_ROTATION audit event linking old -> new card
  void recordAuditEvent({
    action: 'KEY_ROTATION',
    severity: 'HIGH',
    actorUserId,
    actorUsername,
    actorRole,
    studentId: oldCard.studentId,
    cardId: newCard.cardId,
    ipAddr,
    description: `Cấp lại thẻ mới ${newCard.cardNumber} thay thế thẻ ${oldCard.cardNumber} (lý do: ${reason}).`,
    metadata: {
      reason,
      oldCardId: oldCard.cardId,
      oldCardNumber: oldCard.cardNumber,
      newCardId: newCard.cardId,
      newCardNumber: newCard.cardNumber,
    },
  });

  return {
    oldCardId: oldCard.cardId,
    oldCardNumber: oldCard.cardNumber,
    oldCardStatus: 'REVOKED',
    newCard,
  };
}
