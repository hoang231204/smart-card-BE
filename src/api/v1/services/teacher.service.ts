import bcrypt from 'bcryptjs';
import { Op } from 'sequelize';
import { AppError } from '../middlewares/errorHandler';
import { Classroom, Role, sequelize, Teacher, User } from '../models';
import type { TeacherStatus } from '../models/Teacher';

const BCRYPT_ROUNDS = 12;

export interface SerializedTeacher {
  id: number;
  userId: number;
  teacherCode: string;
  username: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  department: string | null;
  status: TeacherStatus;
  classroomCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export async function listTeachers(params?: { search?: string; status?: string }): Promise<SerializedTeacher[]> {
  const teacherUsers = await User.findAll({
    where: { role: 'TEACHER' },
    order: [['createdAt', 'DESC']],
  });

  if (teacherUsers.length === 0) return [];

  const userIds = teacherUsers.map((u) => Number(u.id));
  const [profiles, classrooms] = await Promise.all([
    Teacher.findAll({
      where: { userId: { [Op.in]: userIds } },
    }),
    Classroom.findAll({
      where: { teacherId: { [Op.in]: userIds } },
      attributes: ['teacherId'],
    }),
  ]);

  const profileByUserId = new Map<number, Teacher>();
  for (const p of profiles) {
    profileByUserId.set(Number(p.userId), p);
  }

  const classCountByUserId = new Map<number, number>();
  for (const c of classrooms) {
    const tid = Number(c.teacherId);
    classCountByUserId.set(tid, (classCountByUserId.get(tid) ?? 0) + 1);
  }

  let items: SerializedTeacher[] = teacherUsers.map((u) => {
    const uid = Number(u.id);
    const p = profileByUserId.get(uid);
    const derivedStatus: TeacherStatus = p
      ? (p.status as TeacherStatus)
      : u.isActive
        ? 'ACTIVE'
        : 'LOCKED';
    return {
      id: p ? Number(p.id) : uid,
      userId: uid,
      teacherCode: p?.teacherCode ?? u.username.toUpperCase(),
      username: u.username,
      fullName: p?.fullName ?? u.username,
      email: p?.email ?? null,
      phone: p?.phone ?? null,
      department: p?.department ?? null,
      status: derivedStatus,
      classroomCount: classCountByUserId.get(uid) ?? 0,
      createdAt: (p?.createdAt ?? u.createdAt) as Date,
      updatedAt: (p?.updatedAt ?? u.updatedAt) as Date,
    };
  });

  if (params?.status && (params.status === 'ACTIVE' || params.status === 'LOCKED')) {
    items = items.filter((item) => item.status === params.status);
  }

  if (params?.search?.trim()) {
    const q = params.search.trim().toLowerCase();
    items = items.filter((item) =>
      `${item.teacherCode} ${item.fullName} ${item.username} ${item.email ?? ''} ${item.department ?? ''}`
        .toLowerCase()
        .includes(q)
    );
  }

  return items;
}

async function generateNextTeacherCode(): Promise<string> {
  const year2 = String(new Date().getFullYear()).slice(-2);
  const prefix = `GV${year2}`;
  const regex = new RegExp(`^${prefix}(\\d+)$`, 'i');

  const [teachers, users] = await Promise.all([
    Teacher.findAll({
      where: { teacherCode: { [Op.like]: `${prefix}%` } },
      attributes: ['teacherCode'],
    }),
    User.findAll({
      where: { username: { [Op.like]: `${prefix}%` } },
      attributes: ['username'],
    }),
  ]);

  let maxNum = -1;
  for (const t of teachers) {
    const m = regex.exec(t.teacherCode.trim());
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

export async function createTeacher(input: {
  teacherCode?: string;
  fullName: string;
  username?: string;
  password?: string;
  email?: string | null;
  phone?: string | null;
  department?: string | null;
}): Promise<SerializedTeacher> {
  const fullName = input.fullName.trim();
  const teacherCode = input.teacherCode?.trim()
    ? input.teacherCode.trim().toUpperCase()
    : await generateNextTeacherCode();
  const username = (input.username?.trim() || teacherCode).slice(0, 50);
  const rawPassword = input.password?.trim() || '123456';

  if (!fullName) {
    throw new AppError('Họ tên giảng viên là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  if (username.length < 3) {
    throw new AppError('Tên đăng nhập phải có ít nhất 3 ký tự.', 400, 'INVALID_REQUEST');
  }
  if (rawPassword.length < 6) {
    throw new AppError('Mật khẩu phải có ít nhất 6 ký tự.', 400, 'INVALID_REQUEST');
  }

  const [existingCode, existingUser] = await Promise.all([
    Teacher.findOne({ where: { teacherCode } }),
    User.findOne({ where: { username } }),
  ]);

  if (existingCode) {
    throw new AppError(`Mã giáo viên "${teacherCode}" đã tồn tại.`, 409, 'TEACHER_CODE_EXISTS');
  }
  if (existingUser) {
    throw new AppError(`Tên đăng nhập "${username}" đã tồn tại.`, 409, 'USERNAME_EXISTS');
  }

  const teacherRole = await Role.findOne({
    where: {
      deleted: false,
      title: { [Op.in]: ['TEACHER', 'Teacher', 'Giáo viên', 'Giảng viên'] },
    },
  });

  const passwordHash = await bcrypt.hash(rawPassword, BCRYPT_ROUNDS);

  const result = await sequelize.transaction(async (tx) => {
    const user = await User.create(
      {
        username,
        passwordHash,
        role: 'TEACHER',
        roleId: teacherRole ? Number(teacherRole.id) : null,
        isActive: true,
      },
      { transaction: tx }
    );

    const teacher = await Teacher.create(
      {
        userId: Number(user.id),
        teacherCode,
        fullName,
        email: input.email?.trim() || null,
        phone: input.phone?.trim() || null,
        department: input.department?.trim() || null,
        status: 'ACTIVE',
      },
      { transaction: tx }
    );

    return { user, teacher };
  });

  return {
    id: Number(result.teacher.id),
    userId: Number(result.user.id),
    teacherCode: result.teacher.teacherCode,
    username: result.user.username,
    fullName: result.teacher.fullName,
    email: result.teacher.email ?? null,
    phone: result.teacher.phone ?? null,
    department: result.teacher.department ?? null,
    status: result.teacher.status as TeacherStatus,
    classroomCount: 0,
    createdAt: result.teacher.createdAt as Date,
    updatedAt: result.teacher.updatedAt as Date,
  };
}

async function resolveTeacherUser(idOrUserId: number): Promise<{ user: User; profile: Teacher | null }> {
  const profileById = await Teacher.findByPk(idOrUserId);
  if (profileById) {
    const user = await User.findByPk(profileById.userId);
    if (!user) {
      throw new AppError('Tài khoản giáo viên không tồn tại.', 404, 'TEACHER_NOT_FOUND');
    }
    return { user, profile: profileById };
  }

  const user = await User.findOne({ where: { id: idOrUserId, role: 'TEACHER' } });
  if (!user) {
    throw new AppError('Không tìm thấy giáo viên.', 404, 'TEACHER_NOT_FOUND');
  }
  const profile = await Teacher.findOne({ where: { userId: user.id } });
  return { user, profile };
}

export async function updateTeacher(
  userIdOrId: number,
  input: {
    teacherCode?: string;
    fullName?: string;
    email?: string | null;
    phone?: string | null;
    department?: string | null;
    password?: string;
  }
): Promise<SerializedTeacher> {
  const { user, profile } = await resolveTeacherUser(userIdOrId);
  const nextCode = input.teacherCode?.trim().toUpperCase() || profile?.teacherCode || user.username.toUpperCase();
  const nextName = input.fullName?.trim() || profile?.fullName || user.username;

  if (!nextName) {
    throw new AppError('Họ tên giáo viên là bắt buộc.', 400, 'INVALID_REQUEST');
  }

  const duplicateCode = await Teacher.findOne({
    where: {
      teacherCode: nextCode,
      userId: { [Op.ne]: user.id },
    },
  });
  if (duplicateCode) {
    throw new AppError(`Mã giáo viên "${nextCode}" đã tồn tại.`, 409, 'TEACHER_CODE_EXISTS');
  }

  let nextPasswordHash: string | undefined;
  if (input.password?.trim()) {
    if (input.password.trim().length < 6) {
      throw new AppError('Mật khẩu mới phải có ít nhất 6 ký tự.', 400, 'INVALID_REQUEST');
    }
    nextPasswordHash = await bcrypt.hash(input.password.trim(), BCRYPT_ROUNDS);
  }

  const updatedProfile = await sequelize.transaction(async (tx) => {
    if (nextPasswordHash) {
      await user.update({ passwordHash: nextPasswordHash }, { transaction: tx });
    }
    if (profile) {
      await profile.update(
        {
          teacherCode: nextCode,
          fullName: nextName,
          email: input.email !== undefined ? input.email?.trim() || null : profile.email,
          phone: input.phone !== undefined ? input.phone?.trim() || null : profile.phone,
          department: input.department !== undefined ? input.department?.trim() || null : profile.department,
        },
        { transaction: tx }
      );
      return profile;
    }
    return Teacher.create(
      {
        userId: Number(user.id),
        teacherCode: nextCode,
        fullName: nextName,
        email: input.email?.trim() || null,
        phone: input.phone?.trim() || null,
        department: input.department?.trim() || null,
        status: user.isActive ? 'ACTIVE' : 'LOCKED',
      },
      { transaction: tx }
    );
  });

  const classroomCount = await Classroom.count({ where: { teacherId: user.id } });

  return {
    id: Number(updatedProfile.id),
    userId: Number(user.id),
    teacherCode: updatedProfile.teacherCode,
    username: user.username,
    fullName: updatedProfile.fullName,
    email: updatedProfile.email ?? null,
    phone: updatedProfile.phone ?? null,
    department: updatedProfile.department ?? null,
    status: updatedProfile.status as TeacherStatus,
    classroomCount,
    createdAt: updatedProfile.createdAt as Date,
    updatedAt: updatedProfile.updatedAt as Date,
  };
}

export async function updateTeacherStatus(
  userIdOrId: number,
  status: TeacherStatus
): Promise<{ userId: number; status: TeacherStatus }> {
  const { user, profile } = await resolveTeacherUser(userIdOrId);
  await sequelize.transaction(async (tx) => {
    await user.update({ isActive: status === 'ACTIVE' }, { transaction: tx });
    if (profile) {
      await profile.update({ status }, { transaction: tx });
    }
  });
  return { userId: Number(user.id), status };
}

export async function deleteTeacher(userIdOrId: number): Promise<{ deleted: true; userId: number }> {
  const { user, profile } = await resolveTeacherUser(userIdOrId);
  const classroomCount = await Classroom.count({ where: { teacherId: user.id } });
  if (classroomCount > 0) {
    throw new AppError(
      `Không thể xóa giáo viên vì đang phụ trách ${classroomCount} lớp học. Vui lòng chuyển giáo viên hoặc xóa lớp trước.`,
      409,
      'TEACHER_HAS_CLASSROOMS'
    );
  }

  await sequelize.transaction(async (tx) => {
    if (profile) {
      await profile.destroy({ transaction: tx });
    }
    await user.destroy({ transaction: tx });
  });

  return { deleted: true, userId: Number(user.id) };
}
