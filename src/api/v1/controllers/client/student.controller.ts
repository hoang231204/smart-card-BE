import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import { Card, InformationStudent, Student } from '../../models';
import { ensureAppletSelected, sendApduCommand } from '../../services/apdu.service';
import { decryptChipProfileWithPin } from '../../services/card.service';
import {
  infoRowToProfile,
  type StudentProfilePayload,
} from '../../services/studentCrypto.service';
import { DEFAULT_KDF_ITERATIONS } from '../../utils/aesCrypto';
import { decodeCardStatus, encodeGetCardStatus } from '../../utils/apduCodec';

export type { StudentProfilePayload };

/**
 * GET /api/v1/students/me
 * Minimal unauthenticated-PIN identity for the app header ONLY:
 * returns studentId, username, and account status (no personal info from DB).
 * Full student profile is encrypted on the Java Card chip and only decrypted after PIN entry.
 */
export async function getMyStudentProfile(req: Request, res: Response): Promise<void> {
  const studentId = req.user?.studentId;
  if (!studentId) {
    throw new AppError('Student profile not linked to this account', 403, 'FORBIDDEN');
  }

  const [student, info] = await Promise.all([
    Student.findByPk(studentId),
    InformationStudent.findByPk(studentId, { attributes: ['studentId', 'status'] }),
  ]);
  if (!student) {
    throw new AppError(`Student not found: ${studentId}`, 404, 'STUDENT_NOT_FOUND');
  }

  res.status(200).json({
    success: true,
    data: {
      studentId: student.studentId,
      username: req.user?.username ?? student.studentId.toLowerCase(),
      status: info?.status ?? 'ACTIVE',
    },
  });
}

/**
 * GET /api/v1/admin/students/:studentId/profile & GET /api/v1/students/:studentId/profile
 * - Admin/Operator: reads administrative record from `information_student`.
 * - Student: requires PIN-validated session on chip (and directs them to PIN decrypt endpoint).
 */
export async function getStudentProfile(req: Request, res: Response): Promise<void> {
  const studentId = String(req.params.studentId);
  const requestedCardId = req.query.cardId ? String(req.query.cardId) : undefined;

  if (req.user?.role === 'STUDENT' && req.user.studentId !== studentId) {
    throw new AppError('You can only view your own profile', 403, 'FORBIDDEN');
  }

  const [student, info] = await Promise.all([
    Student.findByPk(studentId),
    InformationStudent.findByPk(studentId),
  ]);
  if (!student) {
    throw new AppError(`Student not found: ${studentId}`, 404, 'STUDENT_NOT_FOUND');
  }

  if (req.user?.role === 'STUDENT') {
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
  }

  const profile = infoRowToProfile(info, student.studentId);

  res.status(200).json({
    success: true,
    data: {
      studentId: student.studentId,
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
 * 1. Enforces first-time PIN change (`mustChangePin = false`).
 * 2. Verifies PIN on the Java Card Applet (enforces 3-attempt hardware retry counter).
 * 3. Reads encrypted AES-256-GCM profile directly from the Java Card chip (GET_PROFILE).
 * 4. Derives KEK_PIN = PBKDF2-HMAC-SHA256(pin, mk_pin_salt, 100000, 32B) -> unwraps MK -> decrypts chip payload.
 */
export async function decryptMyProfileWithPin(req: Request, res: Response): Promise<void> {
  const studentId = String(req.params.studentId);
  const { pin, cardId: requestedCardId } = req.body as { pin?: string; cardId?: string };

  if (req.user?.role === 'STUDENT' && req.user.studentId !== studentId) {
    throw new AppError('You can only decrypt your own profile', 403, 'FORBIDDEN');
  }

  const cleanPin = typeof pin === 'string' ? pin.trim() : '';
  if (!cleanPin) {
    throw new AppError('Vui lòng nhập mã PIN thẻ.', 400, 'INVALID_REQUEST');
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
      'Bạn chưa có thẻ sinh viên đang hoạt động.',
      403,
      'ACTIVE_CARD_REQUIRED'
    );
  }

  const { profile, photoBase64 } = await decryptChipProfileWithPin(card.cardId, cleanPin);

  res.status(200).json({
    success: true,
    data: {
      studentId: student.studentId,
      cardId: card.cardId,
      photoBase64: photoBase64 ?? student.photoBase64 ?? null,
      kdf: {
        algorithm: 'PBKDF2-HMAC-SHA256',
        iterations: student.mkKdfIterations || DEFAULT_KDF_ITERATIONS,
        keyWrap: 'AES-256-GCM',
        decryptedByPinKdf: true,
        source: 'JAVA_CARD_CHIP',
      },
      profile: {
        ...profile,
        photoBase64: photoBase64 ?? student.photoBase64 ?? null,
      },
    },
  });
}
