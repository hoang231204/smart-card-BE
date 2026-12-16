import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import {
  createTeacher,
  deleteTeacher,
  listTeachers,
  updateTeacher,
  updateTeacherStatus,
} from '../../services/teacher.service';

function parsePositiveId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Invalid teacher id', 400, 'INVALID_REQUEST');
  }
  return id;
}

export async function handleListTeachers(req: Request, res: Response): Promise<void> {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const data = await listTeachers({ search, status });
  res.status(200).json({ success: true, data });
}

export async function handleCreateTeacher(req: Request, res: Response): Promise<void> {
  const { teacherCode, fullName, username, password, email, phone, department } = (req.body ?? {}) as {
    teacherCode?: string;
    fullName?: string;
    username?: string;
    password?: string;
    email?: string | null;
    phone?: string | null;
    department?: string | null;
  };
  if (!fullName?.trim()) {
    throw new AppError('Họ tên giảng viên là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  const data = await createTeacher({
    teacherCode: teacherCode?.trim() || undefined,
    fullName,
    username,
    password,
    email,
    phone,
    department,
  });
  res.status(201).json({ success: true, data });
}

export async function handleUpdateTeacher(req: Request, res: Response): Promise<void> {
  const id = parsePositiveId(String(req.params.id));
  const { teacherCode, fullName, email, phone, department, password } = (req.body ?? {}) as {
    teacherCode?: string;
    fullName?: string;
    email?: string | null;
    phone?: string | null;
    department?: string | null;
    password?: string;
  };
  const data = await updateTeacher(id, {
    teacherCode,
    fullName,
    email,
    phone,
    department,
    password,
  });
  res.status(200).json({ success: true, data });
}

export async function handleUpdateTeacherStatus(req: Request, res: Response): Promise<void> {
  const id = parsePositiveId(String(req.params.id));
  const { status } = (req.body ?? {}) as { status?: 'ACTIVE' | 'LOCKED' };
  if (status !== 'ACTIVE' && status !== 'LOCKED') {
    throw new AppError('status must be ACTIVE or LOCKED', 400, 'INVALID_REQUEST');
  }
  const data = await updateTeacherStatus(id, status);
  res.status(200).json({ success: true, data });
}

export async function handleDeleteTeacher(req: Request, res: Response): Promise<void> {
  const id = parsePositiveId(String(req.params.id));
  const data = await deleteTeacher(id);
  res.status(200).json({ success: true, data });
}
