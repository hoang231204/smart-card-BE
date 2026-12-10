import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_OF_BIRTH_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const PHONE_REGEX = /^[0-9+\-\s().]{8,20}$/;
const STUDENT_ID_REGEX = /^[A-Za-z0-9_-]{1,32}$/;
const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,50}$/;
const VALID_STUDENT_STATUSES = ['ACTIVE', 'SUSPENDED', 'GRADUATED'] as const;
const MAX_PHOTO_BYTES = 15360;

export function normalizeAndValidatePhotoBase64(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') {
    throw new AppError('Ảnh thẻ (photoBase64) phải là chuỗi base64 hợp lệ', 400, 'INVALID_PHOTO');
  }
  const stripped = value.trim().replace(/^data:image\/jpe?g;base64,/i, '');
  if (!stripped || !/^[A-Za-z0-9+/=\r\n]+$/.test(stripped)) {
    throw new AppError('Chuỗi base64 ảnh thẻ không hợp lệ', 400, 'INVALID_PHOTO');
  }
  const buf = Buffer.from(stripped, 'base64');
  if (buf.length === 0 || buf.length > MAX_PHOTO_BYTES) {
    throw new AppError(
      `Dung lượng ảnh thẻ JPEG phải nhỏ hơn hoặc bằng ${MAX_PHOTO_BYTES} bytes (15 KB). Hiện tại: ${buf.length} bytes`,
      400,
      'PHOTO_TOO_LARGE'
    );
  }
  if (buf.length < 2 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    throw new AppError('Ảnh thẻ phải đúng định dạng JPEG (header FF D8)', 400, 'INVALID_PHOTO_FORMAT');
  }
  return buf.toString('base64');
}

function validateRequiredTextField(value: unknown, fieldLabel: string, maxLength = 100): string | null {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return `${fieldLabel} không được để trống`;
  }
  if (value.trim().length > maxLength) {
    return `${fieldLabel} tối đa ${maxLength} ký tự`;
  }
  return null;
}

function validateOptionalTextField(value: unknown, fieldLabel: string, maxLength = 100): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') {
    return `${fieldLabel} phải là chuỗi ký tự`;
  }
  if (value.trim().length > maxLength) {
    return `${fieldLabel} tối đa ${maxLength} ký tự`;
  }
  return null;
}

export function validateCreateStudent(req: Request, _res: Response, next: NextFunction): void {
  const {
    studentId: rawStudentId,
    studentCode,
    fullName,
    dateOfBirth,
    email,
    phone,
    hometown,
    permanentAddress,
    fatherName,
    motherName,
    faculty,
    major,
    className,
    academicYear,
    status,
    username,
    password,
    photoBase64,
  } = (req.body ?? {}) as Record<string, unknown>;

  const studentId = String(rawStudentId ?? studentCode ?? '').trim().toUpperCase();
  if (!studentId) {
    next(new AppError('Mã sinh viên không được để trống', 400, 'INVALID_REQUEST'));
    return;
  }
  if (!STUDENT_ID_REGEX.test(studentId)) {
    next(
      new AppError(
        'Mã sinh viên chỉ gồm chữ, số, dấu gạch ngang/gạch dưới và tối đa 32 ký tự',
        400,
        'INVALID_REQUEST'
      )
    );
    return;
  }

  if (typeof fullName !== 'string' || fullName.trim().length < 2 || fullName.trim().length > 100) {
    next(new AppError('Họ và tên không được để trống (từ 2 đến 100 ký tự)', 400, 'INVALID_REQUEST'));
    return;
  }

  if (typeof dateOfBirth !== 'string' || !DATE_OF_BIRTH_REGEX.test(dateOfBirth.trim())) {
    next(new AppError('Ngày sinh không được để trống và phải đúng định dạng YYYY-MM-DD', 400, 'INVALID_REQUEST'));
    return;
  }

  if (email !== undefined && email !== null && email !== '') {
    if (
      typeof email !== 'string' ||
      email.trim().length > 150 ||
      !EMAIL_REGEX.test(email.trim())
    ) {
      next(new AppError('Email không đúng định dạng', 400, 'INVALID_REQUEST'));
      return;
    }
  }

  if (phone !== undefined && phone !== null && phone !== '') {
    if (typeof phone !== 'string' || !PHONE_REGEX.test(phone.trim())) {
      next(new AppError('Số điện thoại không đúng định dạng (8-20 ký tự số)', 400, 'INVALID_REQUEST'));
      return;
    }
  }

  for (const [val, label, maxLen] of [
    [faculty, 'Khoa', 100],
    [major, 'Ngành học', 100],
    [className, 'Lớp', 100],
  ] as const) {
    const errMsg = validateRequiredTextField(val, label, maxLen);
    if (errMsg) {
      next(new AppError(errMsg, 400, 'INVALID_REQUEST'));
      return;
    }
  }

  for (const [val, label, maxLen] of [
    [academicYear, 'Niên khóa', 100],
    [hometown, 'Quê quán', 200],
    [permanentAddress, 'Nơi thường trú', 255],
    [fatherName, 'Họ tên bố', 100],
    [motherName, 'Họ tên mẹ', 100],
  ] as const) {
    const errMsg = validateOptionalTextField(val, label, maxLen);
    if (errMsg) {
      next(new AppError(errMsg, 400, 'INVALID_REQUEST'));
      return;
    }
  }

  if (
    status !== undefined &&
    !VALID_STUDENT_STATUSES.includes(status as (typeof VALID_STUDENT_STATUSES)[number])
  ) {
    next(new AppError('status must be ACTIVE, SUSPENDED, or GRADUATED', 400, 'INVALID_REQUEST'));
    return;
  }

  if (username !== undefined && username !== null && username !== '') {
    if (typeof username !== 'string' || !USERNAME_REGEX.test(username.trim())) {
      next(
        new AppError(
          'Tên đăng nhập phải từ 3-50 ký tự (chữ, số, dấu chấm, gạch ngang, gạch dưới)',
          400,
          'INVALID_REQUEST'
        )
      );
      return;
    }
  }

  if (password !== undefined && password !== null && password !== '') {
    if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
      next(new AppError('Mật khẩu phải từ 6 đến 128 ký tự', 400, 'INVALID_REQUEST'));
      return;
    }
  }

  try {
    const normalizedPhoto = normalizeAndValidatePhotoBase64(photoBase64);
    if (!normalizedPhoto) {
      next(new AppError('Ảnh thẻ sinh viên không được để trống', 400, 'INVALID_PHOTO'));
      return;
    }
  } catch (err) {
    next(err);
    return;
  }

  next();
}

export function validateUpdateStudent(req: Request, _res: Response, next: NextFunction): void {
  const {
    fullName,
    email,
    phone,
    hometown,
    permanentAddress,
    fatherName,
    motherName,
    faculty,
    major,
    className,
    academicYear,
    status,
    photoBase64,
  } = (req.body ?? {}) as Record<string, unknown>;

  if (fullName !== undefined) {
    if (typeof fullName !== 'string' || fullName.trim().length < 2 || fullName.trim().length > 100) {
      next(new AppError('Họ và tên không được để trống (từ 2 đến 100 ký tự)', 400, 'INVALID_REQUEST'));
      return;
    }
  }

  if (email !== undefined && email !== null && email !== '') {
    if (
      typeof email !== 'string' ||
      email.trim().length > 150 ||
      !EMAIL_REGEX.test(email.trim())
    ) {
      next(new AppError('Email không đúng định dạng', 400, 'INVALID_REQUEST'));
      return;
    }
  }

  if (phone !== undefined && phone !== null && phone !== '') {
    if (typeof phone !== 'string' || !PHONE_REGEX.test(phone.trim())) {
      next(new AppError('Số điện thoại không đúng định dạng (8-20 ký tự số)', 400, 'INVALID_REQUEST'));
      return;
    }
  }

  for (const [val, label, maxLen] of [
    [faculty, 'Khoa', 100],
    [major, 'Ngành học', 100],
    [className, 'Lớp', 100],
  ] as const) {
    if (val !== undefined) {
      const errMsg = validateRequiredTextField(val, label, maxLen);
      if (errMsg) {
        next(new AppError(errMsg, 400, 'INVALID_REQUEST'));
        return;
      }
    }
  }

  for (const [val, label, maxLen] of [
    [academicYear, 'Niên khóa', 100],
    [hometown, 'Quê quán', 200],
    [permanentAddress, 'Nơi thường trú', 255],
    [fatherName, 'Họ tên bố', 100],
    [motherName, 'Họ tên mẹ', 100],
  ] as const) {
    const errMsg = validateOptionalTextField(val, label, maxLen);
    if (errMsg) {
      next(new AppError(errMsg, 400, 'INVALID_REQUEST'));
      return;
    }
  }

  if (
    status !== undefined &&
    !VALID_STUDENT_STATUSES.includes(status as (typeof VALID_STUDENT_STATUSES)[number])
  ) {
    next(new AppError('status must be ACTIVE, SUSPENDED, or GRADUATED', 400, 'INVALID_REQUEST'));
    return;
  }

  if (photoBase64 !== undefined) {
    try {
      const normalizedPhoto = normalizeAndValidatePhotoBase64(photoBase64);
      if (!normalizedPhoto) {
        next(new AppError('Ảnh thẻ sinh viên không được để trống', 400, 'INVALID_PHOTO'));
        return;
      }
    } catch (err) {
      next(err);
      return;
    }
  }

  next();
}

export function validateUpdateStudentStatus(req: Request, _res: Response, next: NextFunction): void {
  const { status } = (req.body ?? {}) as { status?: unknown };
  if (
    !VALID_STUDENT_STATUSES.includes(status as (typeof VALID_STUDENT_STATUSES)[number])
  ) {
    next(new AppError('status must be ACTIVE, SUSPENDED, or GRADUATED', 400, 'INVALID_REQUEST'));
    return;
  }

  next();
}
