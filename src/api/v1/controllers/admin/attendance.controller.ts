import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import {
  AttendanceStudentInput,
  createAttendanceSession,
  createClassroom,
  deleteAttendanceSession,
  deleteClassroom,
  getAttendanceDashboardSummary,
  getAttendanceSessionDetail,
  getClassroomAttendanceSummaryReport,
  getClassroomDetail,
  importStudentsToClassroom,
  listClassrooms,
  listMyStudentAttendances,
  requestMySessionExcuse,
  setStudentSessionExcused,
  tapMySessionAttendance,
  tapSessionAttendance,
  updateAttendanceSession,
  updateAttendanceSessionStatus,
  updateClassroom,
  updateClassroomStatus,
} from '../../services/attendance.service';

function parsePositiveId(raw: string, label: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(`Invalid ${label}`, 400, 'INVALID_REQUEST');
  }
  return id;
}

export async function handleGetAttendanceSummary(req: Request, res: Response): Promise<void> {
  const date = typeof req.query.date === 'string' ? req.query.date : undefined;
  const data = await getAttendanceDashboardSummary({
    requesterUserId: req.user!.userId,
    requesterRole: req.user!.role,
    date,
  });
  res.status(200).json({ success: true, data });
}

export async function handleListClassrooms(req: Request, res: Response): Promise<void> {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const data = await listClassrooms({
    requesterUserId: req.user!.userId,
    requesterRole: req.user!.role,
    search,
  });
  res.status(200).json({ success: true, data });
}

export async function handleCreateClassroom(req: Request, res: Response): Promise<void> {
  const {
    name,
    teacherId,
    roomId,
    room,
    checkInEarlyMinutes,
    lateGraceMinutes,
    checkOutEarlyMinutes,
    checkOutLateMinutes,
    totalSessions,
    maxExcusedAbsences,
    students,
  } = (req.body ?? {}) as {
    name?: string;
    teacherId?: number | string | null;
    roomId?: number | string | null;
    room?: string | null;
    checkInEarlyMinutes?: number;
    lateGraceMinutes?: number;
    checkOutEarlyMinutes?: number;
    checkOutLateMinutes?: number;
    totalSessions?: number;
    maxExcusedAbsences?: number;
    students?: AttendanceStudentInput[];
  };
  if (!name || !name.trim()) {
    throw new AppError('Tên lớp học (name) là bắt buộc.', 400, 'INVALID_REQUEST');
  }

  const parsedTeacherId =
    req.user!.role === 'ADMIN' && teacherId !== undefined && teacherId !== null && String(teacherId).trim() !== ''
      ? parsePositiveId(String(teacherId), 'teacherId')
      : req.user!.userId;

  const parsedRoomId =
    roomId !== undefined && roomId !== null && String(roomId).trim() !== ''
      ? parsePositiveId(String(roomId), 'roomId')
      : null;

  const created = await createClassroom({
    teacherId: parsedTeacherId,
    name,
    roomId: parsedRoomId,
    room: room ?? null,
    checkInEarlyMinutes,
    lateGraceMinutes,
    checkOutEarlyMinutes,
    checkOutLateMinutes,
    totalSessions,
    maxExcusedAbsences,
    students: Array.isArray(students) ? students : [],
  });
  res.status(201).json({ success: true, data: created });
}

export async function handleGetClassroomDetail(req: Request, res: Response): Promise<void> {
  const classroomId = parsePositiveId(String(req.params.id), 'classroom id');
  const detail = await getClassroomDetail({
    classroomId,
    requesterUserId: req.user!.userId,
    requesterRole: req.user!.role,
  });
  res.status(200).json({ success: true, data: detail });
}

export async function handleImportClassroomStudents(req: Request, res: Response): Promise<void> {
  const classroomId = parsePositiveId(String(req.params.id), 'classroom id');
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

export async function handleUpdateClassroom(req: Request, res: Response): Promise<void> {
  const classroomId = parsePositiveId(String(req.params.id), 'classroom id');
  const {
    name,
    teacherId,
    roomId,
    room,
    checkInEarlyMinutes,
    lateGraceMinutes,
    checkOutEarlyMinutes,
    checkOutLateMinutes,
    totalSessions,
    maxExcusedAbsences,
  } = (req.body ?? {}) as {
    name?: string;
    teacherId?: number | string | null;
    roomId?: number | string | null;
    room?: string | null;
    checkInEarlyMinutes?: number;
    lateGraceMinutes?: number;
    checkOutEarlyMinutes?: number;
    checkOutLateMinutes?: number;
    totalSessions?: number;
    maxExcusedAbsences?: number;
  };
  if (!name || !name.trim()) {
    throw new AppError('Tên lớp học (name) là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  const parsedTeacherId =
    teacherId !== undefined && teacherId !== null && String(teacherId).trim() !== ''
      ? parsePositiveId(String(teacherId), 'teacherId')
      : undefined;
  const parsedRoomId =
    roomId === null || roomId === ''
      ? null
      : roomId !== undefined
        ? parsePositiveId(String(roomId), 'roomId')
        : undefined;

  const updated = await updateClassroom({
    classroomId,
    requesterUserId: req.user!.userId,
    requesterRole: req.user!.role,
    name,
    teacherId: parsedTeacherId,
    roomId: parsedRoomId,
    room,
    checkInEarlyMinutes,
    lateGraceMinutes,
    checkOutEarlyMinutes,
    checkOutLateMinutes,
    totalSessions,
    maxExcusedAbsences,
  });
  res.status(200).json({ success: true, data: updated });
}

export async function handleGetClassroomAttendanceReport(
  req: Request,
  res: Response
): Promise<void> {
  const classroomId = parsePositiveId(String(req.params.id), 'classroom id');
  const report = await getClassroomAttendanceSummaryReport({
    classroomId,
    requesterUserId: req.user!.userId,
    requesterRole: req.user!.role,
  });
  res.status(200).json({ success: true, data: report });
}

export async function handleUpdateClassroomStatus(req: Request, res: Response): Promise<void> {
  const classroomId = parsePositiveId(String(req.params.id), 'classroom id');
  const { status } = (req.body ?? {}) as { status?: 'ACTIVE' | 'LOCKED' };
  if (status !== 'ACTIVE' && status !== 'LOCKED') {
    throw new AppError('status must be ACTIVE or LOCKED', 400, 'INVALID_REQUEST');
  }
  const updated = await updateClassroomStatus({
    classroomId,
    requesterUserId: req.user!.userId,
    requesterRole: req.user!.role,
    status,
  });
  res.status(200).json({ success: true, data: updated });
}

export async function handleDeleteClassroom(req: Request, res: Response): Promise<void> {
  const classroomId = parsePositiveId(String(req.params.id), 'classroom id');
  const result = await deleteClassroom({
    classroomId,
    requesterUserId: req.user!.userId,
    requesterRole: req.user!.role,
  });
  res.status(200).json({ success: true, data: result });
}

export async function handleCreateAttendanceSession(req: Request, res: Response): Promise<void> {
  const classroomId = parsePositiveId(String(req.params.id), 'classroom id');
  const {
    title,
    room,
    date,
    startTime,
    endTime,
    checkInEarlyMinutes,
    lateGraceMinutes,
    checkOutEarlyMinutes,
    checkOutLateMinutes,
    enforceTimeWindow,
  } = (req.body ?? {}) as {
    title?: string;
    room?: string;
    date?: string;
    startTime?: string;
    endTime?: string;
    checkInEarlyMinutes?: number;
    lateGraceMinutes?: number;
    checkOutEarlyMinutes?: number;
    checkOutLateMinutes?: number;
    enforceTimeWindow?: boolean;
  };

  if (!room || !date || !startTime || !endTime) {
    throw new AppError('room, date, startTime, and endTime are required', 400, 'INVALID_REQUEST');
  }

  const session = await createAttendanceSession({
    classroomId,
    requesterUserId: req.user!.userId,
    requesterRole: req.user!.role,
    title,
    room,
    date,
    startTime,
    endTime,
    checkInEarlyMinutes,
    lateGraceMinutes,
    checkOutEarlyMinutes,
    checkOutLateMinutes,
    enforceTimeWindow,
  });
  res.status(201).json({ success: true, data: session });
}

export async function handleGetAttendanceSessionDetail(req: Request, res: Response): Promise<void> {
  const sessionId = parsePositiveId(String(req.params.sessionId), 'session id');
  const detail = await getAttendanceSessionDetail({
    sessionId,
    requesterUserId: req.user!.userId,
    requesterRole: req.user!.role,
  });
  res.status(200).json({ success: true, data: detail });
}

export async function handleTapSessionAttendance(req: Request, res: Response): Promise<void> {
  const sessionId = parsePositiveId(String(req.params.sessionId), 'session id');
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

  const result = await tapSessionAttendance({
    sessionId,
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

export async function handleUpdateAttendanceSession(req: Request, res: Response): Promise<void> {
  const sessionId = parsePositiveId(String(req.params.sessionId), 'session id');
  const {
    title,
    room,
    date,
    startTime,
    endTime,
    checkInEarlyMinutes,
    lateGraceMinutes,
    checkOutEarlyMinutes,
    checkOutLateMinutes,
    enforceTimeWindow,
  } = (req.body ?? {}) as {
    title?: string;
    room?: string;
    date?: string;
    startTime?: string;
    endTime?: string;
    checkInEarlyMinutes?: number;
    lateGraceMinutes?: number;
    checkOutEarlyMinutes?: number;
    checkOutLateMinutes?: number;
    enforceTimeWindow?: boolean;
  };
  const updated = await updateAttendanceSession({
    sessionId,
    requesterUserId: req.user!.userId,
    requesterRole: req.user!.role,
    title,
    room,
    date,
    startTime,
    endTime,
    checkInEarlyMinutes,
    lateGraceMinutes,
    checkOutEarlyMinutes,
    checkOutLateMinutes,
    enforceTimeWindow,
  });
  res.status(200).json({ success: true, data: updated });
}

export async function handleSetStudentExcused(req: Request, res: Response): Promise<void> {
  const sessionId = parsePositiveId(String(req.params.sessionId), 'session id');
  const studentCode = String(req.params.studentCode ?? '').trim();
  if (!studentCode) {
    throw new AppError('studentCode is required', 400, 'INVALID_REQUEST');
  }
  const { excused } = (req.body ?? {}) as { excused?: boolean };
  const result = await setStudentSessionExcused({
    sessionId,
    studentCode,
    excused: excused !== false,
    requesterUserId: req.user!.userId,
    requesterRole: req.user!.role,
  });
  res.status(200).json({ success: true, data: result });
}

export async function handleUpdateAttendanceSessionStatus(
  req: Request,
  res: Response
): Promise<void> {
  const sessionId = parsePositiveId(String(req.params.sessionId), 'session id');
  const { status } = (req.body ?? {}) as { status?: 'ACTIVE' | 'LOCKED' };
  if (status !== 'ACTIVE' && status !== 'LOCKED') {
    throw new AppError('status must be ACTIVE or LOCKED', 400, 'INVALID_REQUEST');
  }
  const updated = await updateAttendanceSessionStatus({
    sessionId,
    requesterUserId: req.user!.userId,
    requesterRole: req.user!.role,
    status,
  });
  res.status(200).json({ success: true, data: updated });
}

export async function handleDeleteAttendanceSession(req: Request, res: Response): Promise<void> {
  const sessionId = parsePositiveId(String(req.params.sessionId), 'session id');
  const result = await deleteAttendanceSession({
    sessionId,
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

export async function handleTapMyAttendance(req: Request, res: Response): Promise<void> {
  const studentCode = req.user?.studentId;
  if (!studentCode) {
    throw new AppError('Student identity not found on token', 403, 'FORBIDDEN');
  }
  const sessionId = parsePositiveId(String(req.params.sessionId), 'session id');
  const { phase } = (req.body ?? {}) as { phase?: 'CHECK_IN' | 'CHECK_OUT' };
  if (phase !== 'CHECK_IN' && phase !== 'CHECK_OUT') {
    throw new AppError('phase (CHECK_IN | CHECK_OUT) is required', 400, 'INVALID_REQUEST');
  }
  const data = await tapMySessionAttendance({
    sessionId,
    studentCode,
    phase,
  });
  res.status(200).json({ success: true, data });
}

export async function handleRequestMyExcuse(req: Request, res: Response): Promise<void> {
  const studentCode = req.user?.studentId;
  if (!studentCode) {
    throw new AppError('Student identity not found on token', 403, 'FORBIDDEN');
  }
  const sessionId = parsePositiveId(String(req.params.sessionId), 'session id');
  const data = await requestMySessionExcuse({
    sessionId,
    studentCode,
  });
  res.status(200).json({ success: true, data });
}
