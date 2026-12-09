import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9+\-\s().]{8,20}$/;
const STUDENT_ID_REGEX = /^[A-Za-z0-9_-]{1,32}$/;
const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,50}$/;
const VALID_STUDENT_STATUSES = ['ACTIVE', 'SUSPENDED', 'GRADUATED'] as const;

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
  } = (req.body ?? {}) as Record<string, unknown>;

  const studentId = String(rawStudentId ?? studentCode ?? '').trim().toUpperCase();
  if (!studentId) {
    next(new AppError('Mã sinh viên (studentId) là bắt buộc', 400, 'INVALID_REQUEST'));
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
    next(new AppError('Họ và tên phải từ 2 đến 100 ký tự', 400, 'INVALID_REQUEST'));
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
  } = (req.body ?? {}) as Record<string, unknown>;

  if (fullName !== undefined) {
    if (typeof fullName !== 'string' || fullName.trim().length < 2 || fullName.trim().length > 100) {
      next(new AppError('Họ và tên phải từ 2 đến 100 ký tự', 400, 'INVALID_REQUEST'));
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
