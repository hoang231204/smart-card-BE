import { Op, Transaction as SequelizeTx } from 'sequelize';
import { AppError } from '../middlewares/errorHandler';
import { Card, Classroom, ClassroomAttendance, sequelize, User } from '../models';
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
  absent: number;
  checkedOut: number;
  leftEarly: number;
  completed: number;
  present: number;
  attendanceRate: number;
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
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function computeStats(rows: ClassroomAttendance[]): AttendanceStats {
  const total = rows.length;
  const onTime = rows.filter((r) => r.checkInStatus === 'ON_TIME').length;
  const late = rows.filter((r) => r.checkInStatus === 'LATE').length;
  const absent = rows.filter((r) => r.checkInStatus === 'ABSENT').length;
  const checkedOut = rows.filter((r) => r.checkOutStatus === 'CHECKED_OUT').length;
  const leftEarly = rows.filter((r) => r.checkOutStatus === 'LEFT_EARLY').length;
  const completed = rows.filter((r) => Boolean(r.completed)).length;
  const present = onTime + late;
  const attendanceRate = total > 0 ? Math.round((present / total) * 100) : 0;

  return {
    total,
    onTime,
    late,
    absent,
    checkedOut,
    leftEarly,
    completed,
    present,
    attendanceRate,
  };
}

export interface SerializedAttendanceRecord {
  id: number;
  classroomId: number;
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

function serializeAttendanceRow(row: ClassroomAttendance): SerializedAttendanceRecord {
  return {
    id: Number(row.id),
    classroomId: Number(row.classroomId),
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

export async function listClassrooms(params: {
  requesterUserId: number;
  requesterRole: string;
  date?: string;
  search?: string;
}) {
  const { requesterUserId, requesterRole, date, search } = params;
  const where: Record<string, unknown> = {};

  // Each teacher only sees classrooms created by themselves; ADMIN sees all
  if (requesterRole !== 'ADMIN') {
    where.teacherId = requesterUserId;
  }
  if (date?.trim()) {
    where.classDate = date.trim();
  }
  if (search?.trim()) {
    const pattern = `%${search.trim()}%`;
    where[Op.or as unknown as string] = [
      { name: { [Op.like]: pattern } },
      { room: { [Op.like]: pattern } },
    ];
  }

  const classrooms = await Classroom.findAll({
    where,
    order: [
      ['classDate', 'DESC'],
      ['createdAt', 'DESC'],
    ],
  });

  if (classrooms.length === 0) {
    return [];
  }

  const classIds = classrooms.map((c) => Number(c.id));
  const teacherIds = Array.from(new Set(classrooms.map((c) => Number(c.teacherId))));

  const [allRows, teachers] = await Promise.all([
    ClassroomAttendance.findAll({
      where: { classroomId: { [Op.in]: classIds } },
      order: [['studentCode', 'ASC']],
    }),
    User.findAll({
      where: { id: { [Op.in]: teacherIds } },
      attributes: ['id', 'username'],
    }),
  ]);

  const teacherNameById = new Map(teachers.map((t) => [Number(t.id), t.username]));
  const rowsByClassId = new Map<number, ClassroomAttendance[]>();
  for (const r of allRows) {
    const cid = Number(r.classroomId);
    const list = rowsByClassId.get(cid) ?? [];
    list.push(r);
    rowsByClassId.set(cid, list);
  }

  return classrooms.map((c) => {
    const cid = Number(c.id);
    const rows = rowsByClassId.get(cid) ?? [];
    return {
      id: cid,
      name: c.name,
      room: c.room,
      date: c.classDate,
      startTime: c.startTime,
      endTime: c.endTime,
      lateGraceMinutes: Number(c.lateGraceMinutes),
      teacherId: Number(c.teacherId),
      teacherUsername: teacherNameById.get(Number(c.teacherId)) ?? `user_${c.teacherId}`,
      stats: computeStats(rows),
      createdAt: c.createdAt as Date,
      updatedAt: c.updatedAt as Date,
    };
  });
}

export async function createClassroom(params: {
  teacherId: number;
  name: string;
  room: string;
  date: string;
  startTime: string;
  endTime: string;
  lateGraceMinutes?: number;
  students?: AttendanceStudentInput[];
}) {
  const name = params.name.trim();
  const room = params.room.trim();
  const classDate = params.date.trim();
  const startTime = params.startTime.trim();
  const endTime = params.endTime.trim();

  if (!name || !room || !classDate) {
    throw new AppError('Tên lớp, phòng học và ngày học là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  const startMin = parseHHmmToMinutes(startTime);
  const endMin = parseHHmmToMinutes(endTime);
  if (Number.isNaN(startMin) || Number.isNaN(endMin) || endMin <= startMin) {
    throw new AppError('Giờ vào và giờ ra không hợp lệ (giờ ra phải lớn hơn giờ vào).', 400, 'INVALID_TIME_RANGE');
  }

  const grace = Math.max(0, Math.min(60, Number(params.lateGraceMinutes ?? 10) || 10));
  const cleanStudents = sanitizeStudentInputs(params.students);
  const activeCardMap = await resolveActiveCardMapByStudentCodes(
    cleanStudents.map((s) => s.studentCode)
  );

  const created = await sequelize.transaction(async (t) => {
    const classroom = await Classroom.create(
      {
        name: name.slice(0, 255),
        room: room.slice(0, 128),
        classDate,
        startTime,
        endTime,
        lateGraceMinutes: grace,
        teacherId: params.teacherId,
      },
      { transaction: t }
    );

    if (cleanStudents.length > 0) {
      await ClassroomAttendance.bulkCreate(
        cleanStudents.map((s) => {
          const matchedCard = activeCardMap.get(s.studentCode);
          return {
            classroomId: Number(classroom.id),
            studentCode: s.studentCode,
            fullName: s.fullName,
            className: s.className ?? null,
            cardNumber: s.cardNumber || matchedCard?.cardNumber || null,
            cardId: matchedCard?.cardId ?? null,
            checkInStatus: 'ABSENT' as AttendanceCheckInStatus,
            lateMinutes: 0,
            checkOutStatus: 'NOT_CHECKED_OUT' as AttendanceCheckOutStatus,
            completed: false,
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

  const [rows, teacher] = await Promise.all([
    ClassroomAttendance.findAll({
      where: { classroomId: Number(classroom.id) },
      order: [['studentCode', 'ASC']],
    }),
    User.findByPk(classroom.teacherId, { attributes: ['id', 'username'] }),
  ]);

  return {
    id: Number(classroom.id),
    name: classroom.name,
    room: classroom.room,
    date: classroom.classDate,
    startTime: classroom.startTime,
    endTime: classroom.endTime,
    lateGraceMinutes: Number(classroom.lateGraceMinutes),
    teacherId: Number(classroom.teacherId),
    teacherUsername: teacher?.username ?? `user_${classroom.teacherId}`,
    stats: computeStats(rows),
    students: rows.map(serializeAttendanceRow),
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

  const cleanStudents = sanitizeStudentInputs(params.students);
  if (cleanStudents.length === 0) {
    throw new AppError('Danh sách sinh viên import trống hoặc không hợp lệ.', 400, 'INVALID_REQUEST');
  }

  const existing = await ClassroomAttendance.findAll({
    where: { classroomId: Number(classroom.id) },
    attributes: ['studentCode'],
  });
  const existingSet = new Set(existing.map((r) => r.studentCode.toUpperCase()));
  const toInsert = cleanStudents.filter((s) => !existingSet.has(s.studentCode));

  if (toInsert.length > 0) {
    const activeCardMap = await resolveActiveCardMapByStudentCodes(
      toInsert.map((s) => s.studentCode)
    );
    await ClassroomAttendance.bulkCreate(
      toInsert.map((s) => {
        const matchedCard = activeCardMap.get(s.studentCode);
        return {
          classroomId: Number(classroom.id),
          studentCode: s.studentCode,
          fullName: s.fullName,
          className: s.className ?? null,
          cardNumber: s.cardNumber || matchedCard?.cardNumber || null,
          cardId: matchedCard?.cardId ?? null,
          checkInStatus: 'ABSENT' as AttendanceCheckInStatus,
          lateMinutes: 0,
          checkOutStatus: 'NOT_CHECKED_OUT' as AttendanceCheckOutStatus,
          completed: false,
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

/**
 * Tap card at classroom reader for CHECK_IN (đầu giờ) or CHECK_OUT (cuối giờ).
 * - Uses PIN-less Java Card APDU AUTHENTICATE_CARD (INS=0x52) + ECDSA P-256 verification
 *   when the student has an ACTIVE card on Simulator (unless simulate=true).
 * - Automatically sets `completed = true` iff checkInStatus === 'ON_TIME' && checkOutStatus === 'CHECKED_OUT'.
 */
export async function tapCardForAttendance(params: {
  classroomId: number;
  requesterUserId: number;
  requesterRole: string;
  phase: 'CHECK_IN' | 'CHECK_OUT';
  studentCode?: string;
  cardId?: string;
  cardNumber?: string;
  tapTime?: string; // Optional HH:mm:ss override for testing
  simulate?: boolean;
}) {
  const classroom = await Classroom.findByPk(params.classroomId);
  if (!classroom) {
    throw new AppError(`Classroom not found: ${params.classroomId}`, 404, 'CLASSROOM_NOT_FOUND');
  }
  assertClassroomAccess(classroom, params.requesterUserId, params.requesterRole);

  if (params.phase !== 'CHECK_IN' && params.phase !== 'CHECK_OUT') {
    throw new AppError('phase must be CHECK_IN or CHECK_OUT', 400, 'INVALID_REQUEST');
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
      classroomId: Number(classroom.id),
      [Op.or]: lookupOr,
    },
  });
  if (!attendanceRow) {
    throw new AppError('Sinh viên không có trong danh sách lớp học này.', 404, 'STUDENT_NOT_IN_CLASS');
  }

  if (params.phase === 'CHECK_OUT' && attendanceRow.checkInStatus === 'ABSENT') {
    throw new AppError(
      'Sinh viên chưa điểm danh đầu giờ, không thể điểm danh cuối giờ.',
      409,
      'NOT_CHECKED_IN'
    );
  }

  // Locate ACTIVE card for ECDSA AUTHENTICATE_CARD (0x52) verification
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
    const sessionId = await ensureAppletSelected(card);
    const apduRes = await sendApduCommand({
      sessionId,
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

  const startMin = parseHHmmToMinutes(classroom.startTime);
  const endMin = parseHHmmToMinutes(classroom.endTime);

  let nextCheckInTime = attendanceRow.checkInTime;
  let nextCheckInStatus = attendanceRow.checkInStatus;
  let nextLateMinutes = Number(attendanceRow.lateMinutes ?? 0);
  let nextCheckInCounter = attendanceRow.checkInCounter;
  let nextCheckInSig = attendanceRow.checkInSignatureHex;

  let nextCheckOutTime = attendanceRow.checkOutTime;
  let nextCheckOutStatus = attendanceRow.checkOutStatus;
  let nextCheckOutCounter = attendanceRow.checkOutCounter;
  let nextCheckOutSig = attendanceRow.checkOutSignatureHex;

  if (params.phase === 'CHECK_IN') {
    const diff = effectiveMin - startMin;
    if (diff > Number(classroom.lateGraceMinutes)) {
      nextCheckInStatus = 'LATE';
      nextLateMinutes = diff;
    } else {
      nextCheckInStatus = 'ON_TIME';
      nextLateMinutes = 0;
    }
    nextCheckInTime = effectiveTime;
    if (verifiedCounter !== null) nextCheckInCounter = verifiedCounter;
    if (verifiedSignatureHex !== null) nextCheckInSig = verifiedSignatureHex;
  } else {
    nextCheckOutStatus = effectiveMin < endMin - 10 ? 'LEFT_EARLY' : 'CHECKED_OUT';
    nextCheckOutTime = effectiveTime;
    if (verifiedCounter !== null) nextCheckOutCounter = verifiedCounter;
    if (verifiedSignatureHex !== null) nextCheckOutSig = verifiedSignatureHex;
  }

  // Completed = true ONLY when checked in ON_TIME AND checked out on time (CHECKED_OUT)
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
    where: { classroomId: Number(classroom.id) },
  });

  return {
    record: serializeAttendanceRow(updatedRow),
    cardVerifiedByChip,
    stats: computeStats(allRows),
  };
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
  await classroom.destroy();
  return { deleted: true };
}

export async function listMyStudentAttendances(studentCode: string) {
  const rows = await ClassroomAttendance.findAll({
    where: { studentCode: studentCode.trim().toUpperCase() },
    include: [
      {
        model: Classroom,
        as: 'classroom',
        attributes: ['id', 'name', 'room', 'classDate', 'startTime', 'endTime'],
      },
    ],
    order: [['createdAt', 'DESC']],
  });

  return rows.map((row) => {
    const cls = (row as unknown as { classroom?: Classroom }).classroom;
    return {
      ...serializeAttendanceRow(row),
      classroom: cls
        ? {
            id: Number(cls.id),
            name: cls.name,
            room: cls.room,
            date: cls.classDate,
            startTime: cls.startTime,
            endTime: cls.endTime,
          }
        : null,
    };
  });
}
