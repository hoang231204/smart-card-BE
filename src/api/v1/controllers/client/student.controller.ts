import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import { Card, Student } from '../../models';
import { ensureAppletSelected, sendApduCommand } from '../../services/apdu.service';
import { verifyCardPin } from '../../services/card.service';
import {
  decryptStudentProfileWithAdmin,
  decryptStudentProfileWithPin,
  type StudentProfilePayload,
  wrapStudentMasterKeyForPin,
} from '../../services/studentCrypto.service';
import { DEFAULT_KDF_ITERATIONS } from '../../utils/aesCrypto';
import { decodeCardStatus, encodeGetCardStatus } from '../../utils/apduCodec';

export type { StudentProfilePayload };

export function safeDecryptProfile(student: Student): StudentProfilePayload {
  try {
    return decryptStudentProfileWithAdmin(student);
  } catch {
    return { fullName: student.studentId };
  }
}

/**
 * GET /api/v1/students/me
 * Returns basic profile info + photoBase64 for the authenticated student
 * without requiring an active card or PIN verification (for app header/home).
 */
export async function getMyStudentProfile(req: Request, res: Response): Promise<void> {
  const studentId = req.user?.studentId;
  if (!studentId) {
    throw new AppError('Student profile not linked to this account', 403, 'FORBIDDEN');
  }

  const student = await Student.findByPk(studentId);
  if (!student) {
    throw new AppError(`Student not found: ${studentId}`, 404, 'STUDENT_NOT_FOUND');
  }

  const profile = safeDecryptProfile(student);

  res.status(200).json({
    success: true,
    data: {
      studentId: student.studentId,
      fullName: profile.fullName || student.studentId,
      dateOfBirth: profile.dateOfBirth ?? '',
      email: profile.email ?? '',
      faculty: profile.faculty ?? '',
      major: profile.major ?? '',
      className: profile.className ?? '',
      academicYear: profile.academicYear ?? '',
      status: profile.status ?? 'ACTIVE',
      photoBase64: student.photoBase64 ?? null,
    },
  });
}

/**
 * GET /api/v1/client/students/:studentId/profile
 * Verifies the student's active smart card is PIN-validated (validated = 1)
 * via GET_CARD_STATUS before decrypting AES-256-GCM profile data.
 */
export async function getStudentProfile(req: Request, res: Response): Promise<void> {
  const studentId = String(req.params.studentId);
  const requestedCardId = req.query.cardId ? String(req.query.cardId) : undefined;

  if (req.user?.role === 'STUDENT' && req.user.studentId !== studentId) {
    throw new AppError('You can only view your own profile', 403, 'FORBIDDEN');
  }

  const student = await Student.findByPk(studentId);
  if (!student) {
    throw new AppError(`Student not found: ${studentId}`, 404, 'STUDENT_NOT_FOUND');
  }

  const card = requestedCardId
    ? await Card.findOne({ where: { cardId: requestedCardId, studentId } })
    : await Card.findOne({
        where: { studentId, cardStatus: 'ACTIVE' },
        order: [['createdAt', 'DESC']],
      });

  if (!card) {
    throw new AppError(
      'No active smart card found for this student. Issue and verify PIN first.',
      403,
      'ACTIVE_CARD_REQUIRED'
    );
  }

  const sessionId = await ensureAppletSelected(card);
  const statusRes = await sendApduCommand({
    sessionId,
    cardId: card.cardId,
    commandName: 'GET_CARD_STATUS',
    commandHex: encodeGetCardStatus(),
  });
  const cardStatus = decodeCardStatus(statusRes.raw.data);

  if (!cardStatus.pinValidated) {
    throw new AppError(
      'Card PIN has not been verified in this session. Please verify PIN before viewing profile.',
      403,
      'PIN_NOT_VERIFIED'
    );
  }

  const profile = safeDecryptProfile(student);

  res.status(200).json({
    success: true,
    data: {
      studentId: student.studentId,
      cardId: card.cardId,
      photoBase64: student.photoBase64 ?? null,
      profile: {
        ...profile,
        photoBase64: student.photoBase64 ?? null,
      },
    },
  });
}

/**
 * POST /api/v1/students/:studentId/profile/decrypt
 * 1. Verifies PIN on the Java Card Applet (enforces 3-attempt hardware retry counter).
 * 2. Derives KEK_PIN = PBKDF2-HMAC-SHA256(pin, mk_pin_salt, mk_kdf_iterations, 32B).
 * 3. Unwraps per-student Master Key (mk_pin_wrapped) and decrypts profileCiphertext with MK.
 */
export async function decryptMyProfileWithPin(req: Request, res: Response): Promise<void> {
  const studentId = String(req.params.studentId);
  const { pin, cardId: requestedCardId } = req.body as { pin?: string; cardId?: string };

  if (req.user?.role === 'STUDENT' && req.user.studentId !== studentId) {
    throw new AppError('You can only decrypt your own profile', 403, 'FORBIDDEN');
  }

  if (!pin || !/^\d{4,8}$/.test(pin.trim())) {
    throw new AppError('Mã PIN phải gồm 4-8 chữ số.', 400, 'INVALID_PIN_FORMAT');
  }
  const cleanPin = pin.trim();

  const student = await Student.findByPk(studentId);
  if (!student) {
    throw new AppError(`Student not found: ${studentId}`, 404, 'STUDENT_NOT_FOUND');
  }

  const card = requestedCardId
    ? await Card.findOne({ where: { cardId: requestedCardId, studentId } })
    : await Card.findOne({
        where: { studentId, cardStatus: 'ACTIVE' },
        order: [['createdAt', 'DESC']],
      });

  if (!card) {
    throw new AppError(
      'Không tìm thấy thẻ đang hoạt động của sinh viên.',
      403,
      'ACTIVE_CARD_REQUIRED'
    );
  }

  // 1. Verify PIN on chip first (enforces 3-attempt lock & validates session)
  await verifyCardPin(card.cardId, cleanPin);

  // 2. Transparently upgrade legacy cards that were issued before PIN-KDF wrapping
  if (!student.mkPinWrapped || !student.mkPinSalt) {
    await wrapStudentMasterKeyForPin(student, cleanPin);
  }

  // 3. Derive KEK_PIN via PBKDF2-HMAC-SHA256, unwrap MK, and decrypt profile
  let profile: StudentProfilePayload;
  try {
    profile = decryptStudentProfileWithPin(student, cleanPin);
  } catch {
    // Re-sync PIN wrap if chip PIN was verified OK but mk_pin_wrapped was stale
    await wrapStudentMasterKeyForPin(student, cleanPin);
    profile = decryptStudentProfileWithPin(student, cleanPin);
  }

  res.status(200).json({
    success: true,
    data: {
      studentId: student.studentId,
      cardId: card.cardId,
      photoBase64: student.photoBase64 ?? null,
      kdf: {
        algorithm: 'PBKDF2-HMAC-SHA256',
        iterations: student.mkKdfIterations || DEFAULT_KDF_ITERATIONS,
        keyWrap: 'AES-256-GCM',
        decryptedByPinKdf: true,
      },
      profile: {
        ...profile,
        photoBase64: student.photoBase64 ?? null,
      },
    },
  });
}
