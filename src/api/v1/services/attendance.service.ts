import { Op, Transaction as SequelizeTx } from 'sequelize';
import { AppError } from '../middlewares/errorHandler';
import {
  AttendanceSession,
  Card,
  Classroom,
  ClassroomAttendance,
  ClassroomStudent,
  Room,
  sequelize,
  Student,
  Teacher,
  User,
} from '../models';
import type {
  AttendanceCheckInStatus,
  AttendanceCheckOutStatus,
} from '../models/ClassroomAttendance';
import { decodeSignTransaction, encodeAuthenticateCard } from '../utils/apduCodec';
import { randomHex, verifyCardAuthSignature } from '../utils/ecdsaCrypto';
import { ensureAppletSelected, sendApduCommand } from './apdu.service';

export interface AttendanceStudentInput {
  studentCode: string;
  fullName: string;
  className?: string | null;
  cardNumber?: string | null;
}

export interface AttendanceStats {
  total: number;
  onTime: number;
  late: number;
  excused: number;
  absent: number;
  checkedOut: number;
  leftEarly: number;
  completed: number;
  incomplete: number;
  present: number;
  attendanceRate: number;
}

export interface SerializedClassroomStudent {
  id: number;
  classroomId: number;
  studentCode: string;
  fullName: string;
  className: string | null;
  cardNumber: string | null;
  cardId: string | null;
}

export interface SerializedAttendanceRecord {
  id: number;
  classroomId: number;
  sessionId: number | null;
  studentCode: string;
  fullName: string;
  className: string | null;
  cardNumber: string | null;
  cardId: string | null;
  checkInTime: string | null;
  checkInStatus: AttendanceCheckInStatus;
  lateMinutes: number;
  checkInCounter: number | null;
  checkOutTime: string | null;
  checkOutStatus: AttendanceCheckOutStatus;
  checkOutCounter: number | null;
  completed: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface SerializedAttendanceSessionSummary {
  id: number;
  classroomId: number;
  title: string;
  status: 'ACTIVE' | 'LOCKED';
  room: string;
  date: string;
  startTime: string;
  endTime: string;
  checkInEarlyMinutes: number;
  lateGraceMinutes: number;
  checkOutEarlyMinutes: number;
  checkOutLateMinutes: number;
  enforceTimeWindow: boolean;
  stats: AttendanceStats;
  createdAt: Date;
}

function formatMinutesToHHmm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, totalMinutes));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function getVietnamNow(): { isoDate: string; minutesOfDay: number; hhmmss: string } {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const y = get('year');
  const m = get('month');
  const d = get('day');
  const hh = get('hour') === '24' ? '00' : get('hour');
  const mm = get('minute');
  const ss = get('second');

  return {
    isoDate: `${y}-${m}-${d}`,
    minutesOfDay: Number(hh) * 60 + Number(mm),
    hhmmss: `${hh}:${mm}:${ss}`,
  };
}

function parseHHmmToMinutes(hhmm: string): number {
  const parts = hhmm.trim().split(':');
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return NaN;
  }
  return h * 60 + m;
}

function formatCurrentTimeHHmmss(): string {
  return getVietnamNow().hhmmss;
}

function computeStats(rows: ClassroomAttendance[]): AttendanceStats {
  const total = rows.length;
  const onTime = rows.filter((r) => r.checkInStatus === 'ON_TIME').length;
  const late = rows.filter((r) => r.checkInStatus === 'LATE').length;
  const excused = rows.filter((r) => r.checkInStatus === 'EXCUSED').length;
  const absent = rows.filter((r) => r.checkInStatus === 'ABSENT').length;
  const checkedOut = rows.filter((r) => r.checkOutStatus === 'CHECKED_OUT').length;
  const leftEarly = rows.filter((r) => r.checkOutStatus === 'LEFT_EARLY').length;
  const completed = rows.filter((r) => Boolean(r.completed)).length;
  // Invariant: total = excused + absent + completed + incomplete
  const incomplete = rows.filter(
    (r) =>
      !Boolean(r.completed) &&
      r.checkInStatus !== 'ABSENT' &&
      r.checkInStatus !== 'EXCUSED'
  ).length;
  const present = onTime + late;
  const attendanceRate = total > 0 ? Math.round((present / total) * 100) : 0;

  return {
    total,
    onTime,
    late,
    excused,
    absent,
    checkedOut,
    leftEarly,
    completed,
    incomplete,
    present,
    attendanceRate,
  };
}

function clampMinutes(value: unknown, fallback: number, max = 180): number {
  const n = Number(value);
  if (!Number.isFinite(n) || Number.isNaN(n)) return fallback;
  return Math.max(0, Math.min(max, Math.round(n)));
}

function serializeRosterRow(row: ClassroomStudent): SerializedClassroomStudent {
  return {
    id: Number(row.id),
    classroomId: Number(row.classroomId),
    studentCode: row.studentCode,
    fullName: row.fullName,
    className: row.className ?? null,
    cardNumber: row.cardNumber ?? null,
    cardId: row.cardId ?? null,
  };
}

function serializeAttendanceRow(row: ClassroomAttendance): SerializedAttendanceRecord {
  return {
    id: Number(row.id),
    classroomId: Number(row.classroomId),
    sessionId: row.sessionId !== null && row.sessionId !== undefined ? Number(row.sessionId) : null,
    studentCode: row.studentCode,
    fullName: row.fullName,
    className: row.className ?? null,
    cardNumber: row.cardNumber ?? null,
    cardId: row.cardId ?? null,
    checkInTime: row.checkInTime ?? null,
    checkInStatus: row.checkInStatus as AttendanceCheckInStatus,
    lateMinutes: Number(row.lateMinutes ?? 0),
    checkInCounter: row.checkInCounter !== null ? Number(row.checkInCounter) : null,
    checkOutTime: row.checkOutTime ?? null,
    checkOutStatus: row.checkOutStatus as AttendanceCheckOutStatus,
    checkOutCounter: row.checkOutCounter !== null ? Number(row.checkOutCounter) : null,
    completed: Boolean(row.completed),
    createdAt: row.createdAt as Date,
    updatedAt: row.updatedAt as Date,
  };
}

function assertClassroomAccess(
  classroom: Classroom,
  requesterUserId: number,
  requesterRole: string
): void {
  if (requesterRole !== 'ADMIN' && Number(classroom.teacherId) !== requesterUserId) {
    throw new AppError(
      'Bạn chỉ có quyền xem và thao tác với các lớp học do chính mình tạo.',
      403,
      'FORBIDDEN'
    );
  }
}

function sanitizeStudentInputs(rawStudents: AttendanceStudentInput[] = []): AttendanceStudentInput[] {
  const seen = new Set<string>();
  const clean: AttendanceStudentInput[] = [];
  for (const item of rawStudents) {
    const code = String(item?.studentCode ?? '').trim().toUpperCase();
    const fullName = String(item?.fullName ?? '').trim();
    if (!code || !fullName) continue;
    if (seen.has(code)) continue;
    seen.add(code);
    clean.push({
      studentCode: code.slice(0, 32),
      fullName: fullName.slice(0, 150),
      className: item.className ? String(item.className).trim().slice(0, 64) : null,
      cardNumber: item.cardNumber ? String(item.cardNumber).trim().slice(0, 64) : null,
    });
  }
  return clean;
}

async function resolveActiveCardMapByStudentCodes(
  studentCodes: string[]
): Promise<Map<string, Card>> {
  if (studentCodes.length === 0) return new Map();
  const cards = await Card.findAll({
    where: {
      studentId: { [Op.in]: studentCodes },
      cardStatus: 'ACTIVE',
    },
    order: [['createdAt', 'DESC']],
  });
  const map = new Map<string, Card>();
  for (const c of cards) {
    const key = c.studentId.toUpperCase();
    if (!map.has(key)) {
      map.set(key, c);
    }
  }
  return map;
}

// ============================================================
// 1. CLASSROOMS (Lớp học: Tên lớp + Danh sách sinh viên từ Excel)
// ============================================================

export async function listClassrooms(params: {
  requesterUserId: number;
  requesterRole: string;
  search?: string;
}) {
  const { requesterUserId, requesterRole, search } = params;
  const where: Record<string, unknown> = {};

  if (requesterRole !== 'ADMIN') {
    where.teacherId = requesterUserId;
  }
  if (search?.trim()) {
    where.name = { [Op.like]: `%${search.trim()}%` };
  }

  const classrooms = await Classroom.findAll({
    where,
    order: [['createdAt', 'DESC']],
  });

  if (classrooms.length === 0) return [];

  const classIds = classrooms.map((c) => Number(c.id));
  const teacherIds = Array.from(new Set(classrooms.map((c) => Number(c.teacherId))));

  const [rosterRows, sessionRows, teachers, teacherProfiles] = await Promise.all([
    ClassroomStudent.findAll({
      where: { classroomId: { [Op.in]: classIds } },
      attributes: ['classroomId'],
    }),
    AttendanceSession.findAll({
      where: { classroomId: { [Op.in]: classIds } },
      attributes: ['classroomId'],
    }),
    User.findAll({
      where: { id: { [Op.in]: teacherIds } },
      attributes: ['id', 'username'],
    }),
    Teacher.findAll({
      where: { userId: { [Op.in]: teacherIds } },
      attributes: ['userId', 'teacherCode', 'fullName'],
    }),
  ]);

  const teacherNameById = new Map(teachers.map((t) => [Number(t.id), t.username]));
  const teacherFullNameById = new Map(
    teacherProfiles.map((p) => [Number(p.userId), `${p.fullName} (${p.teacherCode})`])
  );
  const studentCountByClass = new Map<number, number>();
  for (const r of rosterRows) {
    const cid = Number(r.classroomId);
    studentCountByClass.set(cid, (studentCountByClass.get(cid) ?? 0) + 1);
  }
  const sessionCountByClass = new Map<number, number>();
  for (const s of sessionRows) {
    const cid = Number(s.classroomId);
    sessionCountByClass.set(cid, (sessionCountByClass.get(cid) ?? 0) + 1);
  }

  return classrooms.map((c) => {
    const cid = Number(c.id);
    const tid = Number(c.teacherId);
    const uname = teacherNameById.get(tid) ?? `user_${c.teacherId}`;
    return {
      id: cid,
      name: c.name,
      status: (c.status ?? 'ACTIVE') as 'ACTIVE' | 'LOCKED',
      roomId: c.roomId !== null && c.roomId !== undefined ? Number(c.roomId) : null,
      room: c.room ? String(c.room) : null,
      checkInEarlyMinutes: Number(c.checkInEarlyMinutes ?? 15),
      lateGraceMinutes: Number(c.lateGraceMinutes ?? 15),
      checkOutEarlyMinutes: Number(c.checkOutEarlyMinutes ?? 45),
      checkOutLateMinutes: Number(c.checkOutLateMinutes ?? 15),
      totalSessions: Number(c.totalSessions ?? 10),
      maxExcusedAbsences: Number(c.maxExcusedAbsences ?? 2),
      teacherId: tid,
      teacherUsername: teacherFullNameById.get(tid) ?? uname,
      studentCount: studentCountByClass.get(cid) ?? 0,
      sessionCount: sessionCountByClass.get(cid) ?? 0,
      createdAt: c.createdAt as Date,
      updatedAt: c.updatedAt as Date,
    };
  });
}

export async function createClassroom(params: {
  teacherId: number;
  name: string;
  roomId?: number | null;
  room?: string | null;
  checkInEarlyMinutes?: number;
  lateGraceMinutes?: number;
  checkOutEarlyMinutes?: number;
  checkOutLateMinutes?: number;
  totalSessions?: number;
  maxExcusedAbsences?: number;
  students?: AttendanceStudentInput[];
}) {
  const name = params.name.trim();
  if (!name) {
    throw new AppError('Tên lớp học là bắt buộc.', 400, 'INVALID_REQUEST');
  }

  const assignedTeacher = await User.findByPk(params.teacherId);
  if (!assignedTeacher) {
    throw new AppError('Giáo viên được chọn không tồn tại.', 404, 'TEACHER_NOT_FOUND');
  }

  let resolvedRoomId: number | null = null;
  let resolvedRoomLabel: string | null = params.room?.trim() ? params.room.trim().slice(0, 128) : null;
  if (params.roomId !== undefined && params.roomId !== null) {
    const roomRecord = await Room.findByPk(params.roomId);
    if (!roomRecord) {
      throw new AppError('Phòng học được chọn không tồn tại.', 404, 'ROOM_NOT_FOUND');
    }
    resolvedRoomId = Number(roomRecord.id);
    resolvedRoomLabel = roomRecord.code;
  }

  const cleanStudents = sanitizeStudentInputs(params.students);
  const activeCardMap = await resolveActiveCardMapByStudentCodes(
    cleanStudents.map((s) => s.studentCode)
  );

  const created = await sequelize.transaction(async (t) => {
    const classroom = await Classroom.create(
      {
        name: name.slice(0, 255),
        roomId: resolvedRoomId,
        room: resolvedRoomLabel,
        classDate: null,
        startTime: null,
        endTime: null,
        checkInEarlyMinutes: clampMinutes(params.checkInEarlyMinutes, 15),
        lateGraceMinutes: clampMinutes(params.lateGraceMinutes, 15),
        checkOutEarlyMinutes: clampMinutes(params.checkOutEarlyMinutes, 45),
        checkOutLateMinutes: clampMinutes(params.checkOutLateMinutes, 15),
        totalSessions: Math.max(1, clampMinutes(params.totalSessions, 10, 200)),
        maxExcusedAbsences: clampMinutes(params.maxExcusedAbsences, 2, 200),
        teacherId: Number(assignedTeacher.id),
      },
      { transaction: t }
    );

    if (cleanStudents.length > 0) {
      await ClassroomStudent.bulkCreate(
        cleanStudents.map((s) => {
          const matchedCard = activeCardMap.get(s.studentCode);
          return {
            classroomId: Number(classroom.id),
            studentCode: s.studentCode,
            fullName: s.fullName,
            className: s.className ?? null,
            cardNumber: s.cardNumber || matchedCard?.cardNumber || null,
            cardId: matchedCard?.cardId ?? null,
          };
        }),
        { transaction: t }
      );
    }

    return classroom;
  });

  return getClassroomDetail({
    classroomId: Number(created.id),
    requesterUserId: params.teacherId,
    requesterRole: 'ADMIN',
  });
}

export async function getClassroomDetail(params: {
  classroomId: number;
  requesterUserId: number;
  requesterRole: string;
}) {
  const classroom = await Classroom.findByPk(params.classroomId);
  if (!classroom) {
    throw new AppError(`Classroom not found: ${params.classroomId}`, 404, 'CLASSROOM_NOT_FOUND');
  }
  assertClassroomAccess(classroom, params.requesterUserId, params.requesterRole);

  const [rosterRows, sessionRows, teacher, teacherProfile] = await Promise.all([
    ClassroomStudent.findAll({
      where: { classroomId: Number(classroom.id) },
      order: [['studentCode', 'ASC']],
    }),
    AttendanceSession.findAll({
      where: { classroomId: Number(classroom.id) },
      order: [
        ['sessionDate', 'DESC'],
        ['createdAt', 'DESC'],
      ],
    }),
    User.findByPk(classroom.teacherId, { attributes: ['id', 'username'] }),
    Teacher.findOne({
      where: { userId: classroom.teacherId },
      attributes: ['teacherCode', 'fullName'],
    }),
  ]);

  const sessionIds = sessionRows.map((s) => Number(s.id));
  const allAttendanceRows =
    sessionIds.length > 0
      ? await ClassroomAttendance.findAll({
          where: { sessionId: { [Op.in]: sessionIds } },
        })
      : [];

  const rowsBySessionId = new Map<number, ClassroomAttendance[]>();
  for (const r of allAttendanceRows) {
    const sid = Number(r.sessionId ?? 0);
    const list = rowsBySessionId.get(sid) ?? [];
    list.push(r);
    rowsBySessionId.set(sid, list);
  }

  const sessions: SerializedAttendanceSessionSummary[] = sessionRows.map((s) => {
    const sid = Number(s.id);
    return {
      id: sid,
      classroomId: Number(s.classroomId),
      title: s.title,
      status: (s.status ?? 'ACTIVE') as 'ACTIVE' | 'LOCKED',
      room: s.room,
      date: s.sessionDate,
      startTime: s.startTime,
      endTime: s.endTime,
      checkInEarlyMinutes: Number(s.checkInEarlyMinutes ?? classroom.checkInEarlyMinutes ?? 15),
      lateGraceMinutes: Number(s.lateGraceMinutes ?? classroom.lateGraceMinutes ?? 15),
      checkOutEarlyMinutes: Number(s.checkOutEarlyMinutes ?? classroom.checkOutEarlyMinutes ?? 45),
      checkOutLateMinutes: Number(s.checkOutLateMinutes ?? classroom.checkOutLateMinutes ?? 15),
      enforceTimeWindow: s.enforceTimeWindow !== false,
      stats: computeStats(rowsBySessionId.get(sid) ?? []),
      createdAt: s.createdAt as Date,
    };
  });

  return {
    id: Number(classroom.id),
    name: classroom.name,
    status: (classroom.status ?? 'ACTIVE') as 'ACTIVE' | 'LOCKED',
    roomId: classroom.roomId !== null && classroom.roomId !== undefined ? Number(classroom.roomId) : null,
    room: classroom.room ? String(classroom.room) : null,
    checkInEarlyMinutes: Number(classroom.checkInEarlyMinutes ?? 15),
    lateGraceMinutes: Number(classroom.lateGraceMinutes ?? 15),
    checkOutEarlyMinutes: Number(classroom.checkOutEarlyMinutes ?? 45),
    checkOutLateMinutes: Number(classroom.checkOutLateMinutes ?? 15),
    totalSessions: Number(classroom.totalSessions ?? 10),
    maxExcusedAbsences: Number(classroom.maxExcusedAbsences ?? 2),
    teacherId: Number(classroom.teacherId),
    teacherUsername: teacherProfile
      ? `${teacherProfile.fullName} (${teacherProfile.teacherCode})`
      : (teacher?.username ?? `user_${classroom.teacherId}`),
    studentCount: rosterRows.length,
    sessionCount: sessions.length,
    students: rosterRows.map(serializeRosterRow),
    sessions,
    createdAt: classroom.createdAt as Date,
    updatedAt: classroom.updatedAt as Date,
  };
}

export async function importStudentsToClassroom(params: {
  classroomId: number;
  requesterUserId: number;
  requesterRole: string;
  students: AttendanceStudentInput[];
}) {
  const classroom = await Classroom.findByPk(params.classroomId);
  if (!classroom) {
    throw new AppError(`Classroom not found: ${params.classroomId}`, 404, 'CLASSROOM_NOT_FOUND');
  }
  assertClassroomAccess(classroom, params.requesterUserId, params.requesterRole);
  if (classroom.status === 'LOCKED') {
    throw new AppError('Lớp học đang bị khóa, không thể import thêm sinh viên.', 423, 'CLASSROOM_LOCKED');
  }

  const cleanStudents = sanitizeStudentInputs(params.students);
  if (cleanStudents.length === 0) {
    throw new AppError('Danh sách sinh viên import trống hoặc không hợp lệ.', 400, 'INVALID_REQUEST');
  }

  const existing = await ClassroomStudent.findAll({
    where: { classroomId: Number(classroom.id) },
    attributes: ['studentCode'],
  });
  const existingSet = new Set(existing.map((r) => r.studentCode.toUpperCase()));
  const toInsert = cleanStudents.filter((s) => !existingSet.has(s.studentCode));

  if (toInsert.length > 0) {
    const activeCardMap = await resolveActiveCardMapByStudentCodes(
      toInsert.map((s) => s.studentCode)
    );
    await ClassroomStudent.bulkCreate(
      toInsert.map((s) => {
        const matchedCard = activeCardMap.get(s.studentCode);
        return {
          classroomId: Number(classroom.id),
          studentCode: s.studentCode,
          fullName: s.fullName,
          className: s.className ?? null,
          cardNumber: s.cardNumber || matchedCard?.cardNumber || null,
          cardId: matchedCard?.cardId ?? null,
        };
      })
    );
  }

  const detail = await getClassroomDetail({
    classroomId: Number(classroom.id),
    requesterUserId: params.requesterUserId,
    requesterRole: params.requesterRole,
  });

  return {
    addedCount: toInsert.length,
    skippedCount: cleanStudents.length - toInsert.length,
    classroom: detail,
  };
}

export async function updateClassroom(params: {
  classroomId: number;
  requesterUserId: number;
  requesterRole: string;
  name: string;
  teacherId?: number;
  roomId?: number | null;
  room?: string | null;
  checkInEarlyMinutes?: number;
  lateGraceMinutes?: number;
  checkOutEarlyMinutes?: number;
  checkOutLateMinutes?: number;
  totalSessions?: number;
  maxExcusedAbsences?: number;
}) {
  const classroom = await Classroom.findByPk(params.classroomId);
  if (!classroom) {
    throw new AppError(`Classroom not found: ${params.classroomId}`, 404, 'CLASSROOM_NOT_FOUND');
  }
  assertClassroomAccess(classroom, params.requesterUserId, params.requesterRole);

  const trimmedName = params.name.trim();
  if (!trimmedName) {
    throw new AppError('Tên lớp học là bắt buộc.', 400, 'INVALID_REQUEST');
  }

  const updatePayload: {
    name: string;
    teacherId?: number;
    roomId?: number | null;
    room?: string | null;
    checkInEarlyMinutes?: number;
    lateGraceMinutes?: number;
    checkOutEarlyMinutes?: number;
    checkOutLateMinutes?: number;
    totalSessions?: number;
    maxExcusedAbsences?: number;
  } = {
    name: trimmedName.slice(0, 255),
  };

  if (params.checkInEarlyMinutes !== undefined) {
    updatePayload.checkInEarlyMinutes = clampMinutes(params.checkInEarlyMinutes, 15);
  }
  if (params.lateGraceMinutes !== undefined) {
    updatePayload.lateGraceMinutes = clampMinutes(params.lateGraceMinutes, 15);
  }
  if (params.checkOutEarlyMinutes !== undefined) {
    updatePayload.checkOutEarlyMinutes = clampMinutes(params.checkOutEarlyMinutes, 45);
  }
  if (params.checkOutLateMinutes !== undefined) {
    updatePayload.checkOutLateMinutes = clampMinutes(params.checkOutLateMinutes, 15);
  }
  if (params.totalSessions !== undefined) {
    updatePayload.totalSessions = Math.max(1, clampMinutes(params.totalSessions, 10, 200));
  }
  if (params.maxExcusedAbsences !== undefined) {
    updatePayload.maxExcusedAbsences = clampMinutes(params.maxExcusedAbsences, 2, 200);
  }

  if (params.teacherId !== undefined && params.requesterRole === 'ADMIN') {
    const nextTeacher = await User.findByPk(params.teacherId);
    if (!nextTeacher) {
      throw new AppError('Giáo viên được chọn không tồn tại.', 404, 'TEACHER_NOT_FOUND');
    }
    updatePayload.teacherId = Number(nextTeacher.id);
  }

  if (params.roomId !== undefined) {
    if (params.roomId === null) {
      updatePayload.roomId = null;
      updatePayload.room = null;
    } else {
      const roomRecord = await Room.findByPk(params.roomId);
      if (!roomRecord) {
        throw new AppError('Phòng học được chọn không tồn tại.', 404, 'ROOM_NOT_FOUND');
      }
      updatePayload.roomId = Number(roomRecord.id);
      updatePayload.room = roomRecord.code;
    }
  } else if (params.room !== undefined) {
    updatePayload.room = params.room?.trim() ? params.room.trim().slice(0, 128) : null;
  }

  await classroom.update(updatePayload);
  return getClassroomDetail({
    classroomId: Number(classroom.id),
    requesterUserId: params.requesterUserId,
    requesterRole: params.requesterRole,
  });
}

export async function updateClassroomStatus(params: {
  classroomId: number;
  requesterUserId: number;
  requesterRole: string;
  status: 'ACTIVE' | 'LOCKED';
}) {
  if (params.status !== 'ACTIVE' && params.status !== 'LOCKED') {
    throw new AppError('status must be ACTIVE or LOCKED', 400, 'INVALID_REQUEST');
  }
  const classroom = await Classroom.findByPk(params.classroomId);
  if (!classroom) {
    throw new AppError(`Classroom not found: ${params.classroomId}`, 404, 'CLASSROOM_NOT_FOUND');
  }
  assertClassroomAccess(classroom, params.requesterUserId, params.requesterRole);

  await classroom.update({ status: params.status });
  return getClassroomDetail({
    classroomId: Number(classroom.id),
    requesterUserId: params.requesterUserId,
    requesterRole: params.requesterRole,
  });
}

export async function deleteClassroom(params: {
  classroomId: number;
  requesterUserId: number;
  requesterRole: string;
}) {
  const classroom = await Classroom.findByPk(params.classroomId);
  if (!classroom) {
    throw new AppError(`Classroom not found: ${params.classroomId}`, 404, 'CLASSROOM_NOT_FOUND');
  }
  assertClassroomAccess(classroom, params.requesterUserId, params.requesterRole);

  // Explicitly cascade-delete attendances, sessions, roster students, and classroom atomically
  await sequelize.transaction(async (t) => {
    const cid = Number(classroom.id);
    await ClassroomAttendance.destroy({ where: { classroomId: cid }, transaction: t });
    await AttendanceSession.destroy({ where: { classroomId: cid }, transaction: t });
    await ClassroomStudent.destroy({ where: { classroomId: cid }, transaction: t });
    await classroom.destroy({ transaction: t });
  });

  return { deleted: true };
}

// ============================================================
// 2. ATTENDANCE SESSIONS (Buổi điểm danh trong lớp: Phòng, Giờ vào, Giờ ra)
// ============================================================

export async function createAttendanceSession(params: {
  classroomId: number;
  requesterUserId: number;
  requesterRole: string;
  title?: string;
  room: string;
  date: string;
  startTime: string;
  endTime: string;
  checkInEarlyMinutes?: number;
  lateGraceMinutes?: number;
  checkOutEarlyMinutes?: number;
  checkOutLateMinutes?: number;
  enforceTimeWindow?: boolean;
}) {
  const classroom = await Classroom.findByPk(params.classroomId);
  if (!classroom) {
    throw new AppError(`Classroom not found: ${params.classroomId}`, 404, 'CLASSROOM_NOT_FOUND');
  }
  assertClassroomAccess(classroom, params.requesterUserId, params.requesterRole);
  if (classroom.status === 'LOCKED') {
    throw new AppError('Lớp học đang bị khóa, không thể tạo thêm ca học mới.', 423, 'CLASSROOM_LOCKED');
  }

  const room = params.room.trim();
  const sessionDate = params.date.trim();
  const startTime = params.startTime.trim();
  const endTime = params.endTime.trim();

  if (!room || !sessionDate) {
    throw new AppError('Phòng học và ngày điểm danh là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  const startMin = parseHHmmToMinutes(startTime);
  const endMin = parseHHmmToMinutes(endTime);
  if (Number.isNaN(startMin) || Number.isNaN(endMin) || endMin <= startMin) {
    throw new AppError(
      'Giờ vào và giờ ra không hợp lệ (giờ ra phải lớn hơn giờ vào).',
      400,
      'INVALID_TIME_RANGE'
    );
  }

  const checkInEarly = clampMinutes(
    params.checkInEarlyMinutes,
    Number(classroom.checkInEarlyMinutes ?? 15)
  );
  const grace = clampMinutes(
    params.lateGraceMinutes,
    Number(classroom.lateGraceMinutes ?? 15)
  );
  const checkOutEarly = clampMinutes(
    params.checkOutEarlyMinutes,
    Number(classroom.checkOutEarlyMinutes ?? 45)
  );
  const checkOutLate = clampMinutes(
    params.checkOutLateMinutes,
    Number(classroom.checkOutLateMinutes ?? 15)
  );
  const [roster, existingCount] = await Promise.all([
    ClassroomStudent.findAll({
      where: { classroomId: Number(classroom.id) },
      order: [['studentCode', 'ASC']],
    }),
    AttendanceSession.count({ where: { classroomId: Number(classroom.id) } }),
  ]);

  const title = (params.title?.trim() || `Buổi ${existingCount + 1}`).slice(0, 150);
  const activeCardMap = await resolveActiveCardMapByStudentCodes(
    roster.map((s) => s.studentCode.toUpperCase())
  );

  const createdSession = await sequelize.transaction(async (t) => {
    const session = await AttendanceSession.create(
      {
        classroomId: Number(classroom.id),
        title,
        room: room.slice(0, 128),
        sessionDate,
        startTime,
        endTime,
        checkInEarlyMinutes: checkInEarly,
        lateGraceMinutes: grace,
        checkOutEarlyMinutes: checkOutEarly,
        checkOutLateMinutes: checkOutLate,
        enforceTimeWindow: params.enforceTimeWindow !== undefined ? Boolean(params.enforceTimeWindow) : true,
        createdBy: params.requesterUserId,
      },
      { transaction: t }
    );

    if (roster.length > 0) {
      await ClassroomAttendance.bulkCreate(
        roster.map((s) => {
          const matchedCard = activeCardMap.get(s.studentCode.toUpperCase());
          return {
            classroomId: Number(classroom.id),
            sessionId: Number(session.id),
            studentCode: s.studentCode,
            fullName: s.fullName,
            className: s.className ?? null,
            cardNumber: s.cardNumber || matchedCard?.cardNumber || null,
            cardId: s.cardId || matchedCard?.cardId || null,
            checkInStatus: 'ABSENT' as AttendanceCheckInStatus,
            lateMinutes: 0,
            checkOutStatus: 'NOT_CHECKED_OUT' as AttendanceCheckOutStatus,
            completed: false,
          };
        }),
        { transaction: t }
      );
    }

    return session;
  });

  return getAttendanceSessionDetail({
    sessionId: Number(createdSession.id),
    requesterUserId: params.requesterUserId,
    requesterRole: params.requesterRole,
  });
}

export async function getAttendanceSessionDetail(params: {
  sessionId: number;
  requesterUserId: number;
  requesterRole: string;
}) {
  const session = await AttendanceSession.findByPk(params.sessionId);
  if (!session) {
    throw new AppError(`Attendance session not found: ${params.sessionId}`, 404, 'SESSION_NOT_FOUND');
  }

  const classroom = await Classroom.findByPk(session.classroomId);
  if (!classroom) {
    throw new AppError(`Classroom not found: ${session.classroomId}`, 404, 'CLASSROOM_NOT_FOUND');
  }
  assertClassroomAccess(classroom, params.requesterUserId, params.requesterRole);

  const [rows, teacher] = await Promise.all([
    ClassroomAttendance.findAll({
      where: { sessionId: Number(session.id) },
      order: [['studentCode', 'ASC']],
    }),
    User.findByPk(classroom.teacherId, { attributes: ['id', 'username'] }),
  ]);

  const studentCodes = Array.from(new Set(rows.map((r) => r.studentCode.trim().toUpperCase())));
  const studentPhotos =
    studentCodes.length > 0
      ? await Student.findAll({
          where: { studentId: { [Op.in]: studentCodes } },
          attributes: ['studentId', 'photoBase64'],
        })
      : [];
  const photoByCode = new Map<string, string | null>(
    studentPhotos.map((s) => [s.studentId.trim().toUpperCase(), s.photoBase64 ?? null])
  );

  return {
    id: Number(session.id),
    classroomId: Number(classroom.id),
    classroomName: classroom.name,
    classroomStatus: (classroom.status ?? 'ACTIVE') as 'ACTIVE' | 'LOCKED',
    teacherId: Number(classroom.teacherId),
    teacherUsername: teacher?.username ?? `user_${classroom.teacherId}`,
    title: session.title,
    status: (session.status ?? 'ACTIVE') as 'ACTIVE' | 'LOCKED',
    room: session.room,
    date: session.sessionDate,
    startTime: session.startTime,
    endTime: session.endTime,
    checkInEarlyMinutes: Number(session.checkInEarlyMinutes ?? classroom.checkInEarlyMinutes ?? 15),
    lateGraceMinutes: Number(session.lateGraceMinutes ?? classroom.lateGraceMinutes ?? 15),
    checkOutEarlyMinutes: Number(session.checkOutEarlyMinutes ?? classroom.checkOutEarlyMinutes ?? 45),
    checkOutLateMinutes: Number(session.checkOutLateMinutes ?? classroom.checkOutLateMinutes ?? 15),
    enforceTimeWindow: session.enforceTimeWindow !== false,
    stats: computeStats(rows),
    students: rows.map((r) => ({
      ...serializeAttendanceRow(r),
      photoBase64: photoByCode.get(r.studentCode.trim().toUpperCase()) ?? null,
    })),
    createdAt: session.createdAt as Date,
  };
}

export async function updateAttendanceSession(params: {
  sessionId: number;
  requesterUserId: number;
  requesterRole: string;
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
}) {
  const session = await AttendanceSession.findByPk(params.sessionId);
  if (!session) {
    throw new AppError(`Attendance session not found: ${params.sessionId}`, 404, 'SESSION_NOT_FOUND');
  }
  const classroom = await Classroom.findByPk(session.classroomId);
  if (!classroom) {
    throw new AppError(`Classroom not found: ${session.classroomId}`, 404, 'CLASSROOM_NOT_FOUND');
  }
  assertClassroomAccess(classroom, params.requesterUserId, params.requesterRole);

  const nextTitle = params.title !== undefined ? params.title.trim() : session.title;
  const nextRoom = params.room !== undefined ? params.room.trim() : session.room;
  const nextDate = params.date !== undefined ? params.date.trim() : session.sessionDate;
  const nextStart = params.startTime !== undefined ? params.startTime.trim() : session.startTime;
  const nextEnd = params.endTime !== undefined ? params.endTime.trim() : session.endTime;
  const nextCheckInEarly =
    params.checkInEarlyMinutes !== undefined
      ? clampMinutes(params.checkInEarlyMinutes, 15)
      : Number(session.checkInEarlyMinutes ?? 15);
  const nextGrace =
    params.lateGraceMinutes !== undefined
      ? clampMinutes(params.lateGraceMinutes, 15)
      : Number(session.lateGraceMinutes ?? 15);
  const nextCheckOutEarly =
    params.checkOutEarlyMinutes !== undefined
      ? clampMinutes(params.checkOutEarlyMinutes, 45)
      : Number(session.checkOutEarlyMinutes ?? 45);
  const nextCheckOutLate =
    params.checkOutLateMinutes !== undefined
      ? clampMinutes(params.checkOutLateMinutes, 15)
      : Number(session.checkOutLateMinutes ?? 15);

  if (!nextTitle || !nextRoom || !nextDate) {
    throw new AppError('Tên ca học, phòng học và ngày học không được để trống.', 400, 'INVALID_REQUEST');
  }
  const startMin = parseHHmmToMinutes(nextStart);
  const endMin = parseHHmmToMinutes(nextEnd);
  if (Number.isNaN(startMin) || Number.isNaN(endMin) || endMin <= startMin) {
    throw new AppError('Giờ vào và giờ ra không hợp lệ (giờ ra phải lớn hơn giờ vào).', 400, 'INVALID_TIME_RANGE');
  }

  await session.update({
    title: nextTitle.slice(0, 150),
    room: nextRoom.slice(0, 128),
    sessionDate: nextDate,
    startTime: nextStart,
    endTime: nextEnd,
    checkInEarlyMinutes: nextCheckInEarly,
    lateGraceMinutes: nextGrace,
    checkOutEarlyMinutes: nextCheckOutEarly,
    checkOutLateMinutes: nextCheckOutLate,
    ...(params.enforceTimeWindow !== undefined
      ? { enforceTimeWindow: Boolean(params.enforceTimeWindow) }
      : {}),
  });

  return getAttendanceSessionDetail({
    sessionId: Number(session.id),
    requesterUserId: params.requesterUserId,
    requesterRole: params.requesterRole,
  });
}

export async function updateAttendanceSessionStatus(params: {
  sessionId: number;
  requesterUserId: number;
  requesterRole: string;
  status: 'ACTIVE' | 'LOCKED';
}) {
  if (params.status !== 'ACTIVE' && params.status !== 'LOCKED') {
    throw new AppError('status must be ACTIVE or LOCKED', 400, 'INVALID_REQUEST');
  }
  const session = await AttendanceSession.findByPk(params.sessionId);
  if (!session) {
    throw new AppError(`Attendance session not found: ${params.sessionId}`, 404, 'SESSION_NOT_FOUND');
  }
  const classroom = await Classroom.findByPk(session.classroomId);
  if (classroom) {
    assertClassroomAccess(classroom, params.requesterUserId, params.requesterRole);
  }
  await session.update({ status: params.status });
  return getAttendanceSessionDetail({
    sessionId: Number(session.id),
    requesterUserId: params.requesterUserId,
    requesterRole: params.requesterRole,
  });
}

export async function deleteAttendanceSession(params: {
  sessionId: number;
  requesterUserId: number;
  requesterRole: string;
}) {
  const session = await AttendanceSession.findByPk(params.sessionId);
  if (!session) {
    throw new AppError(`Attendance session not found: ${params.sessionId}`, 404, 'SESSION_NOT_FOUND');
  }
  const classroom = await Classroom.findByPk(session.classroomId);
  if (classroom) {
    assertClassroomAccess(classroom, params.requesterUserId, params.requesterRole);
  }
  await sequelize.transaction(async (t) => {
    await ClassroomAttendance.destroy({ where: { sessionId: Number(session.id) }, transaction: t });
    await session.destroy({ transaction: t });
  });
  return { deleted: true };
}

/**
 * Tap card at classroom reader for a specific attendance session (CHECK_IN / CHECK_OUT).
 * - Uses PIN-less APDU AUTHENTICATE_CARD (0x52) + ECDSA P-256 verification when student has an ACTIVE card.
 * - Sets `completed = true` iff checkInStatus === 'ON_TIME' && checkOutStatus === 'CHECKED_OUT'.
 */
export async function tapSessionAttendance(params: {
  sessionId: number;
  requesterUserId: number;
  requesterRole: string;
  phase: 'CHECK_IN' | 'CHECK_OUT';
  studentCode?: string;
  cardId?: string;
  cardNumber?: string;
  tapTime?: string;
  simulate?: boolean;
}) {
  const session = await AttendanceSession.findByPk(params.sessionId);
  if (!session) {
    throw new AppError(`Attendance session not found: ${params.sessionId}`, 404, 'SESSION_NOT_FOUND');
  }

  const classroom = await Classroom.findByPk(session.classroomId);
  if (!classroom) {
    throw new AppError(`Classroom not found: ${session.classroomId}`, 404, 'CLASSROOM_NOT_FOUND');
  }
  assertClassroomAccess(classroom, params.requesterUserId, params.requesterRole);
  if (classroom.status === 'LOCKED') {
    throw new AppError('Lớp học đang bị khóa, không thể điểm danh.', 423, 'CLASSROOM_LOCKED');
  }
  if (session.status === 'LOCKED') {
    throw new AppError('Ca học này đã bị khóa, không thể quẹt thẻ điểm danh.', 423, 'SESSION_LOCKED');
  }

  if (params.phase !== 'CHECK_IN' && params.phase !== 'CHECK_OUT') {
    throw new AppError('phase must be CHECK_IN or CHECK_OUT', 400, 'INVALID_REQUEST');
  }

  const checkInEarly = Number(session.checkInEarlyMinutes ?? classroom.checkInEarlyMinutes ?? 15);
  const lateGrace = Number(session.lateGraceMinutes ?? classroom.lateGraceMinutes ?? 15);
  const checkOutEarly = Number(session.checkOutEarlyMinutes ?? classroom.checkOutEarlyMinutes ?? 45);
  const checkOutLate = Number(session.checkOutLateMinutes ?? classroom.checkOutLateMinutes ?? 15);

  const startMinCheck = parseHHmmToMinutes(session.startTime);
  const endMinCheck = parseHHmmToMinutes(session.endTime);

  // Enforce attendance date & time window unless Demo Mode (enforceTimeWindow === false) or simulate === true
  if (session.enforceTimeWindow !== false && !params.simulate) {
    const vnNow = getVietnamNow();
    if (vnNow.isoDate !== session.sessionDate) {
      throw new AppError(
        `Ca học diễn ra vào ngày ${session.sessionDate}. Hiện tại (${vnNow.isoDate}) ngoài ngày học, không thể điểm danh.`,
        409,
        'OUTSIDE_ATTENDANCE_WINDOW'
      );
    }

    if (!Number.isNaN(startMinCheck) && !Number.isNaN(endMinCheck)) {
      const earliestCheckIn = Math.max(0, startMinCheck - checkInEarly);
      const checkOutWindowStart = Math.max(startMinCheck, endMinCheck - checkOutEarly);
      const checkOutWindowEnd = Math.min(23 * 60 + 59, endMinCheck + checkOutLate);

      if (params.phase === 'CHECK_IN') {
        if (vnNow.minutesOfDay < earliestCheckIn) {
          throw new AppError(
            `Chưa đến giờ điểm danh đầu giờ (mở từ ${formatMinutesToHHmm(earliestCheckIn)}).`,
            409,
            'OUTSIDE_ATTENDANCE_WINDOW'
          );
        }
        // If student hasn't checked in yet and current time is already in or past the check-out window
        if (vnNow.minutesOfDay >= checkOutWindowStart) {
          throw new AppError('Buổi học đã kết thúc', 409, 'SESSION_ENDED');
        }
      } else {
        if (vnNow.minutesOfDay < checkOutWindowStart) {
          throw new AppError(
            `Điểm danh cuối giờ chỉ mở từ ${formatMinutesToHHmm(checkOutWindowStart)} đến ${formatMinutesToHHmm(checkOutWindowEnd)}.`,
            409,
            'OUTSIDE_ATTENDANCE_WINDOW'
          );
        }
        if (vnNow.minutesOfDay > checkOutWindowEnd) {
          throw new AppError('Buổi học đã kết thúc', 409, 'SESSION_ENDED');
        }
      }
    }
  }

  const lookupOr: Record<string, unknown>[] = [];
  if (params.studentCode?.trim()) {
    lookupOr.push({ studentCode: params.studentCode.trim().toUpperCase() });
  }
  if (params.cardId?.trim()) {
    lookupOr.push({ cardId: params.cardId.trim() });
  }
  if (params.cardNumber?.trim()) {
    lookupOr.push({ cardNumber: params.cardNumber.trim() });
  }
  if (lookupOr.length === 0) {
    throw new AppError('studentCode, cardId, or cardNumber is required', 400, 'INVALID_REQUEST');
  }

  const attendanceRow = await ClassroomAttendance.findOne({
    where: {
      sessionId: Number(session.id),
      [Op.or]: lookupOr,
    },
  });
  if (!attendanceRow) {
    throw new AppError('Sinh viên không có trong buổi điểm danh này.', 404, 'STUDENT_NOT_IN_SESSION');
  }

  if (attendanceRow.checkInStatus === 'EXCUSED') {
    throw new AppError(
      'Sinh viên đã được đánh dấu nghỉ phép cho ca học này.',
      409,
      'STUDENT_EXCUSED'
    );
  }

  if (params.phase === 'CHECK_OUT' && attendanceRow.checkInStatus === 'ABSENT') {
    throw new AppError(
      'Sinh viên chưa điểm danh đầu giờ, không thể điểm danh cuối giờ.',
      409,
      'NOT_CHECKED_IN'
    );
  }

  const card = attendanceRow.cardId
    ? await Card.findByPk(attendanceRow.cardId)
    : await Card.findOne({
        where: { studentId: attendanceRow.studentCode, cardStatus: 'ACTIVE' },
        order: [['createdAt', 'DESC']],
      });

  let verifiedCounter: number | null = null;
  let verifiedSignatureHex: string | null = null;
  let cardVerifiedByChip = false;

  if (!params.simulate && card && card.cardStatus === 'ACTIVE' && card.publicKeyPem) {
    const challengeHex = randomHex(32);
    const simSessionId = await ensureAppletSelected(card);
    const apduRes = await sendApduCommand({
      sessionId: simSessionId,
      cardId: card.cardId,
      commandName: 'AUTHENTICATE_CARD',
      commandHex: encodeAuthenticateCard(challengeHex),
    });

    const decoded = decodeSignTransaction(apduRes.raw.data);
    const isValidSig = verifyCardAuthSignature({
      cardId: card.cardId,
      challengeHex,
      counter: decoded.counter,
      signature64Hex: decoded.signatureHex,
      publicKeyPem: card.publicKeyPem,
    });
    if (!isValidSig) {
      throw new AppError(
        'Xác minh chữ ký ECDSA của thẻ thất bại (AUTHENTICATE_CARD).',
        401,
        'SIGNATURE_VERIFICATION_FAILED'
      );
    }

    verifiedCounter = decoded.counter;
    verifiedSignatureHex = decoded.signatureHex;
    cardVerifiedByChip = true;
  }

  const effectiveTime = params.tapTime?.trim() || formatCurrentTimeHHmmss();
  const effectiveMin = parseHHmmToMinutes(effectiveTime.slice(0, 5));
  if (Number.isNaN(effectiveMin)) {
    throw new AppError('tapTime must be in HH:mm or HH:mm:ss format', 400, 'INVALID_REQUEST');
  }

  const startMin = parseHHmmToMinutes(session.startTime);
  const endMin = parseHHmmToMinutes(session.endTime);

  let nextCheckInTime = attendanceRow.checkInTime;
  let nextCheckInStatus = attendanceRow.checkInStatus as AttendanceCheckInStatus;
  let nextLateMinutes = Number(attendanceRow.lateMinutes ?? 0);
  let nextCheckInCounter = attendanceRow.checkInCounter;
  let nextCheckInSig = attendanceRow.checkInSignatureHex;

  let nextCheckOutTime = attendanceRow.checkOutTime;
  let nextCheckOutStatus = attendanceRow.checkOutStatus as AttendanceCheckOutStatus;
  let nextCheckOutCounter = attendanceRow.checkOutCounter;
  let nextCheckOutSig = attendanceRow.checkOutSignatureHex;

  const isDemoTap = session.enforceTimeWindow === false && !params.tapTime;
  const checkOutWindowStart = Math.max(startMin, endMin - checkOutEarly);
  const checkOutWindowEnd = Math.min(23 * 60 + 59, endMin + checkOutLate);

  if (params.phase === 'CHECK_IN') {
    if (isDemoTap) {
      nextCheckInStatus = 'ON_TIME';
      nextLateMinutes = 0;
    } else {
      const diff = effectiveMin - startMin;
      if (diff > lateGrace) {
        nextCheckInStatus = 'LATE';
        nextLateMinutes = Math.max(1, diff);
      } else {
        nextCheckInStatus = 'ON_TIME';
        nextLateMinutes = 0;
      }
    }
    nextCheckInTime = effectiveTime;
    if (verifiedCounter !== null) nextCheckInCounter = verifiedCounter;
    if (verifiedSignatureHex !== null) nextCheckInSig = verifiedSignatureHex;
  } else {
    if (isDemoTap) {
      nextCheckOutStatus = 'CHECKED_OUT';
    } else {
      nextCheckOutStatus =
        effectiveMin >= checkOutWindowStart && effectiveMin <= checkOutWindowEnd
          ? 'CHECKED_OUT'
          : 'LEFT_EARLY';
    }
    nextCheckOutTime = effectiveTime;
    if (verifiedCounter !== null) nextCheckOutCounter = verifiedCounter;
    if (verifiedSignatureHex !== null) nextCheckOutSig = verifiedSignatureHex;
  }

  const completed = nextCheckInStatus === 'ON_TIME' && nextCheckOutStatus === 'CHECKED_OUT';

  const updatedRow = await sequelize.transaction(async (t) => {
    if (cardVerifiedByChip && card && verifiedCounter !== null) {
      const lockedCard = await Card.findByPk(card.cardId, {
        lock: SequelizeTx.LOCK.UPDATE,
        transaction: t,
      });
      if (!lockedCard || lockedCard.cardStatus !== 'ACTIVE') {
        throw new AppError('Thẻ không ở trạng thái ACTIVE.', 423, 'CARD_UNAVAILABLE');
      }
      if (verifiedCounter <= Number(lockedCard.lastCounter)) {
        throw new AppError(
          `Phát hiện bất thường counter khi điểm danh: incoming=${verifiedCounter} <= last=${lockedCard.lastCounter}`,
          409,
          'COUNTER_ROLLBACK_DETECTED'
        );
      }
      await lockedCard.update({ lastCounter: verifiedCounter }, { transaction: t });
    }

    const lockedRow = await ClassroomAttendance.findByPk(attendanceRow.id, {
      lock: SequelizeTx.LOCK.UPDATE,
      transaction: t,
    });
    if (!lockedRow) {
      throw new AppError('Attendance record not found', 404, 'NOT_FOUND');
    }

    await lockedRow.update(
      {
        cardId: card?.cardId ?? lockedRow.cardId,
        cardNumber: card?.cardNumber ?? lockedRow.cardNumber,
        checkInTime: nextCheckInTime,
        checkInStatus: nextCheckInStatus,
        lateMinutes: nextLateMinutes,
        checkInCounter: nextCheckInCounter,
        checkInSignatureHex: nextCheckInSig,
        checkOutTime: nextCheckOutTime,
        checkOutStatus: nextCheckOutStatus,
        checkOutCounter: nextCheckOutCounter,
        checkOutSignatureHex: nextCheckOutSig,
        completed,
      },
      { transaction: t }
    );

    return lockedRow;
  });

  const allRows = await ClassroomAttendance.findAll({
    where: { sessionId: Number(session.id) },
  });

  return {
    record: serializeAttendanceRow(updatedRow),
    cardVerifiedByChip,
    stats: computeStats(allRows),
  };
}

export async function setStudentSessionExcused(params: {
  sessionId: number;
  studentCode: string;
  excused: boolean;
  requesterUserId: number;
  requesterRole: string;
}) {
  const session = await AttendanceSession.findByPk(params.sessionId);
  if (!session) {
    throw new AppError(`Attendance session not found: ${params.sessionId}`, 404, 'SESSION_NOT_FOUND');
  }
  const classroom = await Classroom.findByPk(session.classroomId);
  if (!classroom) {
    throw new AppError(`Classroom not found: ${session.classroomId}`, 404, 'CLASSROOM_NOT_FOUND');
  }
  assertClassroomAccess(classroom, params.requesterUserId, params.requesterRole);
  if (classroom.status === 'LOCKED' || session.status === 'LOCKED') {
    throw new AppError('Lớp học hoặc ca học đang bị khóa, không thể thay đổi trạng thái nghỉ phép.', 423, 'SESSION_LOCKED');
  }

  const row = await ClassroomAttendance.findOne({
    where: {
      sessionId: Number(session.id),
      studentCode: params.studentCode.trim().toUpperCase(),
    },
  });
  if (!row) {
    throw new AppError('Sinh viên không có trong ca học này.', 404, 'STUDENT_NOT_IN_SESSION');
  }

  if (params.excused) {
    await row.update({
      checkInStatus: 'EXCUSED',
      checkInTime: null,
      lateMinutes: 0,
      checkOutStatus: 'EXCUSED',
      checkOutTime: null,
      completed: false,
    });
  } else {
    await row.update({
      checkInStatus: 'ABSENT',
      checkInTime: null,
      lateMinutes: 0,
      checkOutStatus: 'NOT_CHECKED_OUT',
      checkOutTime: null,
      completed: false,
    });
  }

  const allRows = await ClassroomAttendance.findAll({
    where: { sessionId: Number(session.id) },
  });

  return {
    record: serializeAttendanceRow(row),
    stats: computeStats(allRows),
  };
}

// ============================================================
// 3. ATTENDANCE DASHBOARD SUMMARY (ADMIN & TEACHER)
// ============================================================

export async function getAttendanceDashboardSummary(params: {
  requesterUserId: number;
  requesterRole: string;
  date?: string;
}) {
  const today = params.date?.trim() || new Date().toISOString().slice(0, 10);
  const classWhere: Record<string, unknown> = {};
  if (params.requesterRole !== 'ADMIN') {
    classWhere.teacherId = params.requesterUserId;
  }

  const classrooms = await Classroom.findAll({
    where: classWhere,
    order: [['createdAt', 'DESC']],
  });

  const classIds = classrooms.map((c) => Number(c.id));
  const classNameById = new Map(classrooms.map((c) => [Number(c.id), c.name]));
  const totalClassrooms = classrooms.length;
  const activeClassrooms = classrooms.filter((c) => (c.status ?? 'ACTIVE') === 'ACTIVE').length;

  if (classIds.length === 0) {
    return {
      date: today,
      totalClassrooms: 0,
      activeClassrooms: 0,
      totalStudentsInClasses: 0,
      totalSessions: 0,
      todaySessionsCount: 0,
      todayStats: computeStats([]),
      todaySessions: [],
      recentSessions: [],
    };
  }

  const [totalStudentsInClasses, allSessions] = await Promise.all([
    ClassroomStudent.count({ where: { classroomId: { [Op.in]: classIds } } }),
    AttendanceSession.findAll({
      where: { classroomId: { [Op.in]: classIds } },
      order: [
        ['sessionDate', 'DESC'],
        ['startTime', 'ASC'],
        ['createdAt', 'DESC'],
      ],
    }),
  ]);

  const todaySessionsRaw = allSessions.filter((s) => s.sessionDate === today);
  const relevantSessionIds = Array.from(
    new Set([
      ...todaySessionsRaw.map((s) => Number(s.id)),
      ...allSessions.slice(0, 8).map((s) => Number(s.id)),
    ])
  );

  const attendanceRows =
    relevantSessionIds.length > 0
      ? await ClassroomAttendance.findAll({
          where: { sessionId: { [Op.in]: relevantSessionIds } },
        })
      : [];

  const rowsBySessionId = new Map<number, ClassroomAttendance[]>();
  for (const r of attendanceRows) {
    const sid = Number(r.sessionId ?? 0);
    const list = rowsBySessionId.get(sid) ?? [];
    list.push(r);
    rowsBySessionId.set(sid, list);
  }

  const todayAttendanceRows: ClassroomAttendance[] = [];
  for (const s of todaySessionsRaw) {
    const list = rowsBySessionId.get(Number(s.id)) ?? [];
    todayAttendanceRows.push(...list);
  }

  const mapSession = (s: AttendanceSession) => {
    const sid = Number(s.id);
    return {
      id: sid,
      classroomId: Number(s.classroomId),
      classroomName: classNameById.get(Number(s.classroomId)) ?? `Lớp #${s.classroomId}`,
      title: s.title,
      status: (s.status ?? 'ACTIVE') as 'ACTIVE' | 'LOCKED',
      room: s.room,
      date: s.sessionDate,
      startTime: s.startTime,
      endTime: s.endTime,
      stats: computeStats(rowsBySessionId.get(sid) ?? []),
    };
  };

  return {
    date: today,
    totalClassrooms,
    activeClassrooms,
    totalStudentsInClasses,
    totalSessions: allSessions.length,
    todaySessionsCount: todaySessionsRaw.length,
    todayStats: computeStats(todayAttendanceRows),
    todaySessions: todaySessionsRaw.map(mapSession),
    recentSessions: allSessions.slice(0, 6).map(mapSession),
  };
}

// ============================================================
// 4. STUDENT ATTENDANCE HISTORY (user-app: GET /api/v1/attendance/me)
// ============================================================

export async function listMyStudentAttendances(studentCode: string) {
  const rows = await ClassroomAttendance.findAll({
    where: {
      studentCode: studentCode.trim().toUpperCase(),
      sessionId: { [Op.ne]: null },
    },
    include: [
      {
        model: Classroom,
        as: 'classroom',
        attributes: ['id', 'name', 'status', 'totalSessions', 'maxExcusedAbsences'],
      },
      {
        model: AttendanceSession,
        as: 'session',
        attributes: [
          'id',
          'title',
          'status',
          'room',
          'sessionDate',
          'startTime',
          'endTime',
          'checkInEarlyMinutes',
          'lateGraceMinutes',
          'checkOutEarlyMinutes',
          'checkOutLateMinutes',
          'enforceTimeWindow',
        ],
      },
    ],
    order: [['createdAt', 'DESC']],
  });

  const excusedCountByClassroom = new Map<number, number>();
  for (const r of rows) {
    if (r.checkInStatus === 'EXCUSED') {
      const cid = Number(r.classroomId);
      excusedCountByClassroom.set(cid, (excusedCountByClassroom.get(cid) ?? 0) + 1);
    }
  }

  return rows.map((row) => {
    const cls = (row as unknown as { classroom?: Classroom }).classroom;
    const sess = (row as unknown as { session?: AttendanceSession }).session;
    const cid = cls ? Number(cls.id) : Number(row.classroomId);
    return {
      ...serializeAttendanceRow(row),
      classroom: cls
        ? {
            id: cid,
            name: cls.name,
            classroomStatus: (cls.status ?? 'ACTIVE') as 'ACTIVE' | 'LOCKED',
            sessionStatus: (sess?.status ?? 'ACTIVE') as 'ACTIVE' | 'LOCKED',
            totalSessions: Number(cls.totalSessions ?? 10),
            maxExcusedAbsences: Number(cls.maxExcusedAbsences ?? 2),
            usedExcusedAbsences: excusedCountByClassroom.get(cid) ?? 0,
            checkInEarlyMinutes: Number(sess?.checkInEarlyMinutes ?? 15),
            lateGraceMinutes: Number(sess?.lateGraceMinutes ?? 15),
            checkOutEarlyMinutes: Number(sess?.checkOutEarlyMinutes ?? 45),
            checkOutLateMinutes: Number(sess?.checkOutLateMinutes ?? 15),
            enforceTimeWindow: sess ? sess.enforceTimeWindow !== false : true,
            room: sess?.room ?? '',
            date: sess?.sessionDate ?? '',
            startTime: sess?.startTime ?? '',
            endTime: sess?.endTime ?? '',
            sessionTitle: sess?.title ?? '',
          }
        : null,
    };
  });
}

/**
 * Student self-service excused absence request (user-app).
 * Checks classroom's `maxExcusedAbsences` limit; if exceeded, rejects with
 * "Bạn đã nghỉ quá số ngày quy định."
 */
export async function requestMySessionExcuse(params: {
  sessionId: number;
  studentCode: string;
}): Promise<{
  record: SerializedAttendanceRecord;
  usedExcusedAbsences: number;
  maxExcusedAbsences: number;
}> {
  const cleanCode = params.studentCode.trim().toUpperCase();
  const session = await AttendanceSession.findByPk(params.sessionId);
  if (!session) {
    throw new AppError(`Attendance session not found: ${params.sessionId}`, 404, 'SESSION_NOT_FOUND');
  }
  const classroom = await Classroom.findByPk(session.classroomId);
  if (!classroom) {
    throw new AppError(`Classroom not found: ${session.classroomId}`, 404, 'CLASSROOM_NOT_FOUND');
  }

  if (classroom.status === 'LOCKED' || session.status === 'LOCKED') {
    throw new AppError('Ca học đã bị khóa, không thể đăng ký nghỉ phép.', 423, 'SESSION_LOCKED');
  }

  // Only allow excuse request strictly BEFORE the session start time (Vietnam time)
  const vnNow = getVietnamNow();
  const startMin = parseHHmmToMinutes(session.startTime);
  const hasStarted =
    vnNow.isoDate > session.sessionDate ||
    (vnNow.isoDate === session.sessionDate &&
      !Number.isNaN(startMin) &&
      vnNow.minutesOfDay >= startMin);
  if (hasStarted) {
    throw new AppError(
      'Chỉ có thể đăng ký nghỉ phép trước thời điểm buổi học bắt đầu.',
      400,
      'EXCUSE_DEADLINE_PASSED'
    );
  }

  const row = await ClassroomAttendance.findOne({
    where: {
      sessionId: Number(session.id),
      studentCode: cleanCode,
    },
  });
  if (!row) {
    throw new AppError('Bạn không thuộc danh sách ca học này.', 404, 'STUDENT_NOT_IN_SESSION');
  }

  if (row.checkInStatus === 'EXCUSED') {
    throw new AppError('Bạn đã đăng ký nghỉ phép cho ca học này rồi.', 409, 'ALREADY_EXCUSED');
  }
  if (row.checkInStatus !== 'ABSENT') {
    throw new AppError(
      'Bạn đã điểm danh cho ca học này nên không thể đăng ký nghỉ phép.',
      409,
      'ALREADY_CHECKED_IN'
    );
  }

  const maxExcusedAbsences = Number(classroom.maxExcusedAbsences ?? 2);
  const usedExcusedCount = await ClassroomAttendance.count({
    where: {
      classroomId: Number(classroom.id),
      studentCode: cleanCode,
      checkInStatus: 'EXCUSED',
    },
  });

  if (usedExcusedCount >= maxExcusedAbsences) {
    throw new AppError(
      'Bạn đã nghỉ quá số ngày quy định.',
      400,
      'EXCUSE_LIMIT_EXCEEDED'
    );
  }

  await row.update({
    checkInStatus: 'EXCUSED',
    checkInTime: null,
    lateMinutes: 0,
    checkOutStatus: 'EXCUSED',
    checkOutTime: null,
    completed: false,
  });

  return {
    record: serializeAttendanceRow(row),
    usedExcusedAbsences: usedExcusedCount + 1,
    maxExcusedAbsences,
  };
}

/**
 * Aggregated attendance summary report across all sessions of a classroom (for Excel export).
 */
export async function getClassroomAttendanceSummaryReport(params: {
  classroomId: number;
  requesterUserId: number;
  requesterRole: string;
}): Promise<{
  classroomId: number;
  classroomName: string;
  totalSessions: number;
  plannedSessions: number;
  maxExcusedAbsences: number;
  rows: Array<{
    stt: number;
    studentCode: string;
    fullName: string;
    className: string;
    totalSessions: number;
    completed: number;
    incomplete: number;
    excused: number;
    absent: number;
  }>;
}> {
  const classroom = await Classroom.findByPk(params.classroomId);
  if (!classroom) {
    throw new AppError(`Classroom not found: ${params.classroomId}`, 404, 'CLASSROOM_NOT_FOUND');
  }
  assertClassroomAccess(classroom, params.requesterUserId, params.requesterRole);

  const [rosterRows, sessionRows] = await Promise.all([
    ClassroomStudent.findAll({
      where: { classroomId: Number(classroom.id) },
      order: [['studentCode', 'ASC']],
    }),
    AttendanceSession.findAll({
      where: { classroomId: Number(classroom.id) },
      attributes: ['id'],
    }),
  ]);

  const sessionIds = sessionRows.map((s) => Number(s.id));
  const attendanceRows =
    sessionIds.length > 0
      ? await ClassroomAttendance.findAll({
          where: { sessionId: { [Op.in]: sessionIds } },
        })
      : [];

  // Map: studentCode -> Map<sessionId, ClassroomAttendance>
  const attendanceByStudent = new Map<string, Map<number, ClassroomAttendance>>();
  for (const r of attendanceRows) {
    const code = r.studentCode.trim().toUpperCase();
    const sid = Number(r.sessionId ?? 0);
    let sessionMap = attendanceByStudent.get(code);
    if (!sessionMap) {
      sessionMap = new Map();
      attendanceByStudent.set(code, sessionMap);
    }
    sessionMap.set(sid, r);
  }

  const totalSessionsCount = sessionIds.length;
  const rows = rosterRows.map((st, idx) => {
    const code = st.studentCode.trim().toUpperCase();
    const sessionMap = attendanceByStudent.get(code);
    let completed = 0;
    let incomplete = 0;
    let excused = 0;
    let absent = 0;

    for (const sid of sessionIds) {
      const rec = sessionMap?.get(sid);
      if (!rec || rec.checkInStatus === 'ABSENT') {
        absent += 1;
      } else if (rec.checkInStatus === 'EXCUSED') {
        excused += 1;
      } else if (rec.completed) {
        completed += 1;
      } else {
        incomplete += 1;
      }
    }

    return {
      stt: idx + 1,
      studentCode: st.studentCode,
      fullName: st.fullName,
      className: st.className ?? '',
      totalSessions: totalSessionsCount,
      completed,
      incomplete,
      excused,
      absent,
    };
  });

  return {
    classroomId: Number(classroom.id),
    classroomName: classroom.name,
    totalSessions: totalSessionsCount,
    plannedSessions: Number(classroom.totalSessions ?? 10),
    maxExcusedAbsences: Number(classroom.maxExcusedAbsences ?? 2),
    rows,
  };
}

export async function tapMySessionAttendance(params: {
  sessionId: number;
  studentCode: string;
  phase: 'CHECK_IN' | 'CHECK_OUT';
}) {
  const cleanCode = params.studentCode.trim().toUpperCase();
  const activeCard = await Card.findOne({
    where: { studentId: cleanCode, cardStatus: 'ACTIVE' },
    order: [['createdAt', 'DESC']],
  });

  if (!activeCard) {
    throw new AppError(
      'Thẻ sinh viên chưa được kích hoạt hoặc đang bị khóa, không thể quẹt thẻ điểm danh.',
      423,
      'CARD_UNAVAILABLE'
    );
  }

  return tapSessionAttendance({
    sessionId: params.sessionId,
    requesterUserId: 0,
    requesterRole: 'ADMIN',
    phase: params.phase,
    studentCode: cleanCode,
    cardId: activeCard.cardId,
    cardNumber: activeCard.cardNumber ?? undefined,
  });
}
