import bcrypt from 'bcryptjs';
import { Request, Response } from 'express';
import { Op } from 'sequelize';
import { AppError } from '../../middlewares/errorHandler';
import {
  ApduLog,
  AuditLog,
  Card,
  Faculty,
  InformationStudent,
  Order,
  PaymentChallenge,
  sequelize,
  Student,
  Transaction,
  User,
  Wallet,
} from '../../models';
import {
  createStudentMasterKeyFields,
  infoRowToProfile,
  type StudentProfilePayload,
} from '../../services/studentCrypto.service';
import { normalizeAndValidatePhotoBase64 } from '../../validations/admin/student.validation';

export { getStudentProfile } from '../client/student.controller';
export type { StudentProfilePayload } from '../../services/studentCrypto.service';

/**
 * GET /api/v1/admin/students
 * Lists all students from `information_student` (ADMIN / OPERATOR).
 */
export async function listStudents(_req: Request, res: Response): Promise<void> {
  const [students, infos, users] = await Promise.all([
    Student.findAll({ order: [['createdAt', 'DESC']] }),
    InformationStudent.findAll(),
    User.findAll({
      where: { role: 'STUDENT' },
      attributes: ['id', 'username', 'isActive'],
    }),
  ]);
  const infoByStudentId = new Map(infos.map((i) => [i.studentId, i]));
  const userById = new Map(users.map((u) => [Number(u.id), u]));

  res.status(200).json({
    success: true,
    data: students.map((student) => {
      const profile = infoRowToProfile(infoByStudentId.get(student.studentId), student.studentId);
      const user = userById.get(Number(student.userId));
      return {
        studentId: student.studentId,
        userId: Number(student.userId),
        username: user?.username ?? student.studentId.toLowerCase(),
        fullName: profile.fullName ?? student.studentId,
        dateOfBirth: profile.dateOfBirth ?? '',
        email: profile.email ?? `${student.studentId.toLowerCase()}@university.edu.vn`,
        phone: profile.phone ?? '',
        hometown: profile.hometown ?? '',
        permanentAddress: profile.permanentAddress ?? '',
        fatherName: profile.fatherName ?? '',
        fatherPhone: profile.fatherPhone ?? '',
        motherName: profile.motherName ?? '',
        motherPhone: profile.motherPhone ?? '',
        faculty: profile.faculty ?? '',
        major: profile.major ?? '',
        className: profile.className ?? '',
        academicYear: profile.academicYear ?? '',
        photoBase64: student.photoBase64 ?? null,
        status: profile.status ?? (user?.isActive === false ? 'SUSPENDED' : 'ACTIVE'),
        createdAt: student.createdAt,
        updatedAt: student.updatedAt,
      };
    }),
  });
}

async function generateNextStudentCode(
  facultyCodeRaw: string | undefined,
  facultyName: string,
  academicYear: string
): Promise<string> {
  let codePrefix = (facultyCodeRaw ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

  if (!codePrefix && facultyName.trim()) {
    const matchedFaculty = await Faculty.findOne({
      where: {
        [Op.or]: [
          { name: facultyName.trim() },
          { code: facultyName.trim().toUpperCase() },
        ],
      },
      attributes: ['code'],
    });
    if (matchedFaculty?.code) {
      codePrefix = matchedFaculty.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    }
  }

  if (!codePrefix) {
    codePrefix = 'SV';
  }

  const yearMatch = academicYear.match(/\b(20\d{2})\b/);
  const year2 = yearMatch ? yearMatch[1].slice(-2) : String(new Date().getFullYear()).slice(-2);
  const prefix = `${codePrefix}${year2}`;
  const regex = new RegExp(`^${prefix}(\\d+)$`, 'i');

  const [students, users] = await Promise.all([
    Student.findAll({
      where: { studentId: { [Op.like]: `${prefix}%` } },
      attributes: ['studentId'],
    }),
    User.findAll({
      where: { username: { [Op.like]: `${prefix}%` } },
      attributes: ['username'],
    }),
  ]);

  let maxNum = -1;
  for (const s of students) {
    const m = regex.exec(s.studentId.trim());
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  for (const u of users) {
    const m = regex.exec(u.username.trim());
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }

  return `${prefix}${String(maxNum + 1).padStart(3, '0')}`;
}

/**
 * POST /api/v1/admin/students
 * Creates User (STUDENT) + encrypted Student profile + Wallet (0 VND) atomically.
 */
export async function createStudent(req: Request, res: Response): Promise<void> {
  const {
    studentId: rawStudentId,
    studentCode,
    facultyCode,
    fullName,
    dateOfBirth = '',
    email = '',
    phone = '',
    hometown = '',
    permanentAddress = '',
    fatherName = '',
    fatherPhone = '',
    motherName = '',
    motherPhone = '',
    faculty = '',
    major = '',
    className = '',
    academicYear = '',
    photoBase64,
    status = 'ACTIVE',
    username,
    password = process.env.DEFAULT_STUDENT_PASSWORD ?? '123456',
  } = req.body as {
    studentId?: string;
    studentCode?: string;
    facultyCode?: string;
    fullName?: string;
    dateOfBirth?: string;
    email?: string;
    phone?: string;
    hometown?: string;
    permanentAddress?: string;
    fatherName?: string;
    fatherPhone?: string;
    motherName?: string;
    motherPhone?: string;
    faculty?: string;
    major?: string;
    className?: string;
    academicYear?: string;
    photoBase64?: string | null;
    status?: 'ACTIVE' | 'SUSPENDED' | 'GRADUATED';
    username?: string;
    password?: string;
  };

  if (!fullName?.trim()) {
    throw new AppError('Họ và tên sinh viên (fullName) là bắt buộc.', 400, 'INVALID_REQUEST');
  }

  const manualId = (rawStudentId ?? studentCode ?? '').trim().toUpperCase();
  const studentId = manualId || (await generateNextStudentCode(facultyCode, faculty, academicYear));
  if (studentId.length > 32) {
    throw new AppError('studentId must be at most 32 characters', 400, 'INVALID_REQUEST');
  }

  const existingStudent = await Student.findByPk(studentId);
  if (existingStudent) {
    throw new AppError(`Student already exists: ${studentId}`, 409, 'STUDENT_EXISTS');
  }

  const resolvedUsername = (username?.trim() || studentId.toLowerCase()).slice(0, 50);
  const existingUser = await User.findOne({ where: { username: resolvedUsername } });
  if (existingUser) {
    throw new AppError(`Username already exists: ${resolvedUsername}`, 409, 'USERNAME_EXISTS');
  }

  const profilePayload: StudentProfilePayload = {
    fullName: fullName.trim(),
    dateOfBirth: dateOfBirth.trim(),
    email: email.trim(),
    phone: phone.trim(),
    hometown: hometown.trim(),
    permanentAddress: permanentAddress.trim(),
    fatherName: fatherName.trim(),
    fatherPhone: fatherPhone.trim(),
    motherName: motherName.trim(),
    motherPhone: motherPhone.trim(),
    faculty: faculty.trim(),
    major: major.trim(),
    className: className.trim(),
    academicYear: academicYear.trim(),
    status,
  };
  const masterKeyFields = createStudentMasterKeyFields(studentId);
  const normalizedPhoto = normalizeAndValidatePhotoBase64(photoBase64);
  const passwordHash = await bcrypt.hash(password, 10);

  const created = await sequelize.transaction(async (t) => {
    const user = await User.create(
      {
        username: resolvedUsername,
        passwordHash,
        role: 'STUDENT',
        isActive: status !== 'SUSPENDED',
      },
      { transaction: t }
    );

    const student = await Student.create(
      {
        studentId,
        userId: Number(user.id),
        ...masterKeyFields,
        photoBase64: normalizedPhoto,
      },
      { transaction: t }
    );

    await InformationStudent.create(
      {
        studentId: student.studentId,
        fullName: profilePayload.fullName,
        dateOfBirth: profilePayload.dateOfBirth ?? '',
        email: profilePayload.email ?? '',
        phone: profilePayload.phone ?? '',
        hometown: profilePayload.hometown ?? '',
        permanentAddress: profilePayload.permanentAddress ?? '',
        fatherName: profilePayload.fatherName ?? '',
        fatherPhone: profilePayload.fatherPhone ?? '',
        motherName: profilePayload.motherName ?? '',
        motherPhone: profilePayload.motherPhone ?? '',
        faculty: profilePayload.faculty ?? '',
        major: profilePayload.major ?? '',
        className: profilePayload.className ?? '',
        academicYear: profilePayload.academicYear ?? '',
        status,
        walletStatus: 'ACTIVE',
      },
      { transaction: t }
    );

    await Wallet.create(
      {
        studentId: student.studentId,
        balance: 0,
      },
      { transaction: t }
    );

    return { user, student };
  });

  res.status(201).json({
    success: true,
    data: {
      studentId: created.student.studentId,
      userId: Number(created.user.id),
      username: created.user.username,
      ...profilePayload,
      photoBase64: created.student.photoBase64 ?? null,
      createdAt: created.student.createdAt,
      updatedAt: created.student.updatedAt,
    },
  });
}

/**
 * PUT /api/v1/admin/students/:studentId
 * Updates a student's encrypted profile fields (ADMIN).
 */
export async function updateStudent(req: Request, res: Response): Promise<void> {
  const studentId = String(req.params.studentId).trim();
  const student = await Student.findByPk(studentId);
  if (!student) {
    throw new AppError(`Student not found: ${studentId}`, 404, 'STUDENT_NOT_FOUND');
  }

  const existingInfo = await InformationStudent.findByPk(studentId);
  const current = infoRowToProfile(existingInfo, studentId);
  const body = req.body as Partial<StudentProfilePayload> & { photoBase64?: string | null };

  const nextProfile: StudentProfilePayload = {
    fullName: body.fullName !== undefined ? body.fullName.trim() : current.fullName,
    dateOfBirth:
      body.dateOfBirth !== undefined ? body.dateOfBirth.trim() : (current.dateOfBirth ?? ''),
    email: body.email !== undefined ? body.email.trim() : (current.email ?? ''),
    phone: body.phone !== undefined ? body.phone.trim() : (current.phone ?? ''),
    hometown: body.hometown !== undefined ? body.hometown.trim() : (current.hometown ?? ''),
    permanentAddress:
      body.permanentAddress !== undefined
        ? body.permanentAddress.trim()
        : (current.permanentAddress ?? ''),
    fatherName: body.fatherName !== undefined ? body.fatherName.trim() : (current.fatherName ?? ''),
    fatherPhone:
      body.fatherPhone !== undefined ? body.fatherPhone.trim() : (current.fatherPhone ?? ''),
    motherName: body.motherName !== undefined ? body.motherName.trim() : (current.motherName ?? ''),
    motherPhone:
      body.motherPhone !== undefined ? body.motherPhone.trim() : (current.motherPhone ?? ''),
    faculty: body.faculty !== undefined ? body.faculty.trim() : (current.faculty ?? ''),
    major: body.major !== undefined ? body.major.trim() : (current.major ?? ''),
    className: body.className !== undefined ? body.className.trim() : (current.className ?? ''),
    academicYear:
      body.academicYear !== undefined ? body.academicYear.trim() : (current.academicYear ?? ''),
    status: body.status ?? current.status ?? 'ACTIVE',
    walletStatus: current.walletStatus ?? 'ACTIVE',
  };

  if (!nextProfile.fullName) {
    throw new AppError('fullName cannot be empty', 400, 'INVALID_REQUEST');
  }

  if (existingInfo) {
    await existingInfo.update({
      fullName: nextProfile.fullName,
      dateOfBirth: nextProfile.dateOfBirth ?? '',
      email: nextProfile.email ?? '',
      phone: nextProfile.phone ?? '',
      hometown: nextProfile.hometown ?? '',
      permanentAddress: nextProfile.permanentAddress ?? '',
      fatherName: nextProfile.fatherName ?? '',
      fatherPhone: nextProfile.fatherPhone ?? '',
      motherName: nextProfile.motherName ?? '',
      motherPhone: nextProfile.motherPhone ?? '',
      faculty: nextProfile.faculty ?? '',
      major: nextProfile.major ?? '',
      className: nextProfile.className ?? '',
      academicYear: nextProfile.academicYear ?? '',
      status: nextProfile.status ?? 'ACTIVE',
    });
  } else {
    await InformationStudent.create({
      studentId,
      fullName: nextProfile.fullName,
      dateOfBirth: nextProfile.dateOfBirth ?? '',
      email: nextProfile.email ?? '',
      phone: nextProfile.phone ?? '',
      hometown: nextProfile.hometown ?? '',
      permanentAddress: nextProfile.permanentAddress ?? '',
      fatherName: nextProfile.fatherName ?? '',
      fatherPhone: nextProfile.fatherPhone ?? '',
      motherName: nextProfile.motherName ?? '',
      motherPhone: nextProfile.motherPhone ?? '',
      faculty: nextProfile.faculty ?? '',
      major: nextProfile.major ?? '',
      className: nextProfile.className ?? '',
      academicYear: nextProfile.academicYear ?? '',
      status: nextProfile.status ?? 'ACTIVE',
      walletStatus: nextProfile.walletStatus ?? 'ACTIVE',
    });
  }

  if (body.photoBase64 !== undefined) {
    await student.update({
      photoBase64: normalizeAndValidatePhotoBase64(body.photoBase64),
    });
  }

  await Card.update(
    { profileSyncStatus: 'OUT_OF_SYNC' },
    { where: { studentId, cardStatus: { [Op.in]: ['ACTIVE', 'BLOCKED', 'SUSPENDED'] } } }
  );

  if (body.status) {
    await User.update(
      { isActive: body.status !== 'SUSPENDED' },
      { where: { id: student.userId } }
    );
  }

  res.status(200).json({
    success: true,
    data: {
      studentId: student.studentId,
      userId: Number(student.userId),
      ...nextProfile,
      photoBase64: student.photoBase64 ?? null,
      createdAt: student.createdAt,
      updatedAt: student.updatedAt,
    },
  });
}

/**
 * PATCH /api/v1/admin/students/:studentId/status
 * Locks or unlocks a student account and updates encrypted profile status (ADMIN).
 */
export async function updateStudentStatus(req: Request, res: Response): Promise<void> {
  const studentId = String(req.params.studentId).trim();
  const { status } = req.body as { status?: string };

  if (status !== 'ACTIVE' && status !== 'SUSPENDED' && status !== 'GRADUATED') {
    throw new AppError('status must be ACTIVE, SUSPENDED, or GRADUATED', 400, 'INVALID_REQUEST');
  }

  const student = await Student.findByPk(studentId);
  if (!student) {
    throw new AppError(`Student not found: ${studentId}`, 404, 'STUDENT_NOT_FOUND');
  }

  const existingInfo = await InformationStudent.findByPk(studentId);
  const current = infoRowToProfile(existingInfo, studentId);
  const nextProfile: StudentProfilePayload = {
    ...current,
    status,
  };

  await sequelize.transaction(async (t) => {
    if (existingInfo) {
      await existingInfo.update({ status }, { transaction: t });
    } else {
      await InformationStudent.create(
        {
          studentId,
          fullName: studentId,
          status,
        },
        { transaction: t }
      );
    }

    await User.update(
      { isActive: status !== 'SUSPENDED' },
      { where: { id: student.userId }, transaction: t }
    );
  });

  res.status(200).json({
    success: true,
    data: {
      studentId: student.studentId,
      userId: Number(student.userId),
      ...nextProfile,
      createdAt: student.createdAt,
      updatedAt: student.updatedAt,
    },
  });
}

/**
 * DELETE /api/v1/admin/students/:studentId
 * Deletes a student and related records cleanly inside a transaction (ADMIN).
 */
export async function deleteStudent(req: Request, res: Response): Promise<void> {
  const studentId = String(req.params.studentId).trim();
  const student = await Student.findByPk(studentId);
  if (!student) {
    throw new AppError(`Student not found: ${studentId}`, 404, 'STUDENT_NOT_FOUND');
  }

  const txCount = await Transaction.count({ where: { studentId } });
  if (txCount > 0) {
    throw new AppError(
      'Không thể xóa sinh viên đã phát sinh giao dịch tài chính (vi phạm tính bất biến sổ cái). Vui lòng tạm khóa tài khoản thay vì xóa.',
      409,
      'STUDENT_HAS_TRANSACTIONS'
    );
  }

  const wallet = await Wallet.findOne({ where: { studentId } });
  if (wallet && BigInt(wallet.balance) > 0n) {
    throw new AppError(
      'Không thể xóa sinh viên khi ví vẫn còn số dư dương.',
      409,
      'WALLET_NON_ZERO_BALANCE'
    );
  }

  await sequelize.transaction(async (t) => {
    const cards = await Card.findAll({
      where: { studentId },
      attributes: ['cardId'],
      transaction: t,
    });
    const cardIds = cards.map((c) => c.cardId);

    const orders = await Order.findAll({
      where: { studentId },
      attributes: ['id'],
      transaction: t,
    });
    const orderIds = orders.map((o) => Number(o.id));

    await Transaction.destroy({ where: { studentId }, transaction: t });

    if (cardIds.length > 0 || orderIds.length > 0) {
      const challengeOr: Record<string, unknown>[] = [];
      if (cardIds.length > 0) challengeOr.push({ cardId: { [Op.in]: cardIds } });
      if (orderIds.length > 0) challengeOr.push({ orderId: { [Op.in]: orderIds } });
      await PaymentChallenge.destroy({ where: { [Op.or]: challengeOr }, transaction: t });
    }

    if (orderIds.length > 0) {
      await Order.destroy({ where: { id: { [Op.in]: orderIds } }, transaction: t });
    }

    if (cardIds.length > 0) {
      await ApduLog.destroy({ where: { cardId: { [Op.in]: cardIds } }, transaction: t });
      await Card.destroy({ where: { cardId: { [Op.in]: cardIds } }, transaction: t });
    }

    await Wallet.destroy({ where: { studentId }, transaction: t });
    await InformationStudent.destroy({ where: { studentId }, transaction: t });
    const userId = Number(student.userId);
    await student.destroy({ transaction: t });
    await User.destroy({ where: { id: userId, role: 'STUDENT' }, transaction: t });
  });

  res.status(200).json({
    success: true,
    data: { deleted: true },
  });
}

/**
 * PATCH /api/v1/admin/students/:studentId/password
 * Resets a student's app login password (ADMIN).
 */
export async function resetStudentPassword(req: Request, res: Response): Promise<void> {
  const studentId = String(req.params.studentId).trim();
  const { newPassword } = (req.body ?? {}) as { newPassword?: unknown };

  if (typeof newPassword !== 'string' || newPassword.trim().length < 6 || newPassword.trim().length > 100) {
    throw new AppError('Mật khẩu mới phải từ 6 đến 100 ký tự.', 400, 'INVALID_REQUEST');
  }

  const student = await Student.findByPk(studentId);
  if (!student) {
    throw new AppError(`Student not found: ${studentId}`, 404, 'STUDENT_NOT_FOUND');
  }

  const user = await User.findByPk(student.userId);
  if (!user) {
    throw new AppError(`Tài khoản đăng nhập của sinh viên ${studentId} không tồn tại.`, 404, 'USER_NOT_FOUND');
  }

  const passwordHash = await bcrypt.hash(newPassword.trim(), 10);
  await user.update({ passwordHash });

  await AuditLog.create({
    actorUserId: req.user?.userId ?? null,
    actorUsername: req.user?.username ?? 'admin',
    actorRole: req.user?.role ?? null,
    action: 'ADMIN_STUDENT_PASSWORD_RESET',
    severity: 'MEDIUM',
    studentId: student.studentId,
    cardId: null,
    result: 'SUCCESS',
    correlationId: null,
    ipAddr: req.ip ?? null,
    description: `Admin đặt lại mật khẩu đăng nhập app cho sinh viên ${student.studentId}`,
    metadata: {
      studentId: student.studentId,
      userId: Number(user.id),
      username: user.username,
    },
  }).catch(() => {});

  res.status(200).json({
    success: true,
    data: {
      studentId: student.studentId,
      username: user.username,
    },
  });
}
