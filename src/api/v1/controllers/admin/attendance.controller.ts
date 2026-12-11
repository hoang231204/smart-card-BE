import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import {
  AttendanceStudentInput,
  createClassroom,
  deleteClassroom,
  getClassroomDetail,
  importStudentsToClassroom,
  listClassrooms,
  listMyStudentAttendances,
  tapCardForAttendance,
} from '../../services/attendance.service';

function parseClassroomId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Invalid classroom id', 400, 'INVALID_REQUEST');
  }
  return id;
}

export async function handleListClassrooms(req: Request, res: Response): Promise<void> {
  const date = typeof req.query.date === 'string' ? req.query.date : undefined;
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;

  const data = await listClassrooms({
    requesterUserId: req.user!.userId,
    requesterRole: req.user!.role,
    date,
    search,
  });

  res.status(200).json({ success: true, data });
}

export async function handleCreateClassroom(req: Request, res: Response): Promise<void> {
  const { name, room, date, startTime, endTime, lateGraceMinutes, students } = (req.body ?? {}) as {
    name?: string;
    room?: string;
    date?: string;
    startTime?: string;
    endTime?: string;
    lateGraceMinutes?: number;
    students?: AttendanceStudentInput[];
  };

  if (!name || !room || !date || !startTime || !endTime) {
    throw new AppError(
      'name, room, date, startTime, and endTime are required',
      400,
      'INVALID_REQUEST'
    );
  }

  const created = await createClassroom({
    teacherId: req.user!.userId,
    name,
    room,
    date,
    startTime,
    endTime,
    lateGraceMinutes,
    students: Array.isArray(students) ? students : [],
  });

  res.status(201).json({ success: true, data: created });
}

export async function handleGetClassroomDetail(req: Request, res: Response): Promise<void> {
  const classroomId = parseClassroomId(String(req.params.id));
  const detail = await getClassroomDetail({
    classroomId,
    requesterUserId: req.user!.userId,
    requesterRole: req.user!.role,
  });

  res.status(200).json({ success: true, data: detail });
}

export async function handleImportClassroomStudents(req: Request, res: Response): Promise<void> {
  const classroomId = parseClassroomId(String(req.params.id));
  const { students } = (req.body ?? {}) as { students?: AttendanceStudentInput[] };

  if (!Array.isArray(students) || students.length === 0) {
    throw new AppError('students array is required', 400, 'INVALID_REQUEST');
  }

  const result = await importStudentsToClassroom({
    classroomId,
    requesterUserId: req.user!.userId,
    requesterRole: req.user!.role,
    students,
  });

  res.status(200).json({ success: true, data: result });
}

export async function handleTapClassroomAttendance(req: Request, res: Response): Promise<void> {
  const classroomId = parseClassroomId(String(req.params.id));
  const { phase, studentCode, cardId, cardNumber, tapTime, simulate } = (req.body ?? {}) as {
    phase?: 'CHECK_IN' | 'CHECK_OUT';
    studentCode?: string;
    cardId?: string;
    cardNumber?: string;
    tapTime?: string;
    simulate?: boolean;
  };

  if (!phase) {
    throw new AppError('phase (CHECK_IN | CHECK_OUT) is required', 400, 'INVALID_REQUEST');
  }

  const result = await tapCardForAttendance({
    classroomId,
    requesterUserId: req.user!.userId,
    requesterRole: req.user!.role,
    phase,
    studentCode,
    cardId,
    cardNumber,
    tapTime,
    simulate,
  });

  res.status(200).json({ success: true, data: result });
}

export async function handleDeleteClassroom(req: Request, res: Response): Promise<void> {
  const classroomId = parseClassroomId(String(req.params.id));
  const result = await deleteClassroom({
    classroomId,
    requesterUserId: req.user!.userId,
    requesterRole: req.user!.role,
  });

  res.status(200).json({ success: true, data: result });
}

export async function handleListMyStudentAttendances(req: Request, res: Response): Promise<void> {
  const studentCode = req.user?.studentId;
  if (!studentCode) {
    throw new AppError('Student identity not found on token', 403, 'FORBIDDEN');
  }
  const items = await listMyStudentAttendances(studentCode);
  res.status(200).json({ success: true, data: items });
}
