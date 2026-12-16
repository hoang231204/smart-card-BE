import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import {
  createFaculty,
  createMajor,
  createStudentClass,
  deleteFaculty,
  deleteMajor,
  deleteStudentClass,
  listFaculties,
  updateFaculty,
  updateFacultyStatus,
  updateMajor,
  updateStudentClass,
} from '../../services/faculty.service';

function parsePositiveId(raw: string, label: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(`Invalid ${label}`, 400, 'INVALID_REQUEST');
  }
  return id;
}

export async function handleListFaculties(req: Request, res: Response): Promise<void> {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const data = await listFaculties({ search, status });
  res.status(200).json({ success: true, data });
}

export async function handleCreateFaculty(req: Request, res: Response): Promise<void> {
  const { code, name } = (req.body ?? {}) as { code?: string; name?: string };
  if (!code?.trim() || !name?.trim()) {
    throw new AppError('Mã khoa và tên khoa là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  const data = await createFaculty({ code, name });
  res.status(201).json({ success: true, data });
}

export async function handleUpdateFaculty(req: Request, res: Response): Promise<void> {
  const id = parsePositiveId(String(req.params.id), 'faculty id');
  const { code, name } = (req.body ?? {}) as { code?: string; name?: string };
  const data = await updateFaculty(id, { code, name });
  res.status(200).json({ success: true, data });
}

export async function handleUpdateFacultyStatus(req: Request, res: Response): Promise<void> {
  const id = parsePositiveId(String(req.params.id), 'faculty id');
  const { status } = (req.body ?? {}) as { status?: 'ACTIVE' | 'LOCKED' };
  if (status !== 'ACTIVE' && status !== 'LOCKED') {
    throw new AppError('status must be ACTIVE or LOCKED', 400, 'INVALID_REQUEST');
  }
  const data = await updateFacultyStatus(id, status);
  res.status(200).json({ success: true, data });
}

export async function handleDeleteFaculty(req: Request, res: Response): Promise<void> {
  const id = parsePositiveId(String(req.params.id), 'faculty id');
  const data = await deleteFaculty(id);
  res.status(200).json({ success: true, data });
}

export async function handleCreateMajor(req: Request, res: Response): Promise<void> {
  const facultyId = parsePositiveId(String(req.params.facultyId), 'faculty id');
  const { name } = (req.body ?? {}) as { name?: string };
  if (!name?.trim()) {
    throw new AppError('Tên ngành học là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  const data = await createMajor(facultyId, name);
  res.status(201).json({ success: true, data });
}

export async function handleUpdateMajor(req: Request, res: Response): Promise<void> {
  const id = parsePositiveId(String(req.params.id), 'major id');
  const { name } = (req.body ?? {}) as { name?: string };
  if (!name?.trim()) {
    throw new AppError('Tên ngành học là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  const data = await updateMajor(id, name);
  res.status(200).json({ success: true, data });
}

export async function handleDeleteMajor(req: Request, res: Response): Promise<void> {
  const id = parsePositiveId(String(req.params.id), 'major id');
  const data = await deleteMajor(id);
  res.status(200).json({ success: true, data });
}

export async function handleCreateStudentClass(req: Request, res: Response): Promise<void> {
  const majorId = parsePositiveId(String(req.params.majorId), 'major id');
  const { name } = (req.body ?? {}) as { name?: string };
  if (!name?.trim()) {
    throw new AppError('Tên lớp là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  const data = await createStudentClass(majorId, name);
  res.status(201).json({ success: true, data });
}

export async function handleUpdateStudentClass(req: Request, res: Response): Promise<void> {
  const id = parsePositiveId(String(req.params.id), 'class id');
  const { name } = (req.body ?? {}) as { name?: string };
  if (!name?.trim()) {
    throw new AppError('Tên lớp là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  const data = await updateStudentClass(id, name);
  res.status(200).json({ success: true, data });
}

export async function handleDeleteStudentClass(req: Request, res: Response): Promise<void> {
  const id = parsePositiveId(String(req.params.id), 'class id');
  const data = await deleteStudentClass(id);
  res.status(200).json({ success: true, data });
}
