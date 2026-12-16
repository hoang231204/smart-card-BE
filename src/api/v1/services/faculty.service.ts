import { Op } from 'sequelize';
import { AppError } from '../middlewares/errorHandler';
import { Faculty, Major, StudentClass } from '../models';
import type { FacultyStatus } from '../models/Faculty';

export interface SerializedStudentClass {
  id: number;
  majorId: number;
  name: string;
  status: 'ACTIVE' | 'LOCKED';
  createdAt: Date;
}

export interface SerializedMajor {
  id: number;
  facultyId: number;
  name: string;
  status: 'ACTIVE' | 'LOCKED';
  classes: SerializedStudentClass[];
  createdAt: Date;
}

export interface SerializedFaculty {
  id: number;
  code: string;
  name: string;
  status: FacultyStatus;
  majors: SerializedMajor[];
  majorCount: number;
  classCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export async function listFaculties(params?: {
  search?: string;
  status?: string;
}): Promise<SerializedFaculty[]> {
  const where: Record<string, unknown> = {};
  if (params?.status === 'ACTIVE' || params?.status === 'LOCKED') {
    where.status = params.status;
  }

  const faculties = await Faculty.findAll({
    where,
    order: [['code', 'ASC']],
  });

  if (faculties.length === 0) return [];

  const facultyIds = faculties.map((f) => Number(f.id));
  const majors = await Major.findAll({
    where: { facultyId: { [Op.in]: facultyIds } },
    order: [['name', 'ASC']],
  });

  const majorIds = majors.map((m) => Number(m.id));
  const classes =
    majorIds.length > 0
      ? await StudentClass.findAll({
          where: { majorId: { [Op.in]: majorIds } },
          order: [['name', 'ASC']],
        })
      : [];

  const classesByMajorId = new Map<number, SerializedStudentClass[]>();
  for (const c of classes) {
    const mid = Number(c.majorId);
    const list = classesByMajorId.get(mid) ?? [];
    list.push({
      id: Number(c.id),
      majorId: mid,
      name: c.name,
      status: (c.status ?? 'ACTIVE') as 'ACTIVE' | 'LOCKED',
      createdAt: c.createdAt as Date,
    });
    classesByMajorId.set(mid, list);
  }

  const majorsByFacultyId = new Map<number, SerializedMajor[]>();
  for (const m of majors) {
    const fid = Number(m.facultyId);
    const mid = Number(m.id);
    const list = majorsByFacultyId.get(fid) ?? [];
    list.push({
      id: mid,
      facultyId: fid,
      name: m.name,
      status: (m.status ?? 'ACTIVE') as 'ACTIVE' | 'LOCKED',
      classes: classesByMajorId.get(mid) ?? [],
      createdAt: m.createdAt as Date,
    });
    majorsByFacultyId.set(fid, list);
  }

  let result: SerializedFaculty[] = faculties.map((f) => {
    const fid = Number(f.id);
    const fMajors = majorsByFacultyId.get(fid) ?? [];
    const classCount = fMajors.reduce((sum, m) => sum + m.classes.length, 0);
    return {
      id: fid,
      code: f.code,
      name: f.name,
      status: (f.status ?? 'ACTIVE') as FacultyStatus,
      majors: fMajors,
      majorCount: fMajors.length,
      classCount,
      createdAt: f.createdAt as Date,
      updatedAt: f.updatedAt as Date,
    };
  });

  if (params?.search?.trim()) {
    const q = params.search.trim().toLowerCase();
    result = result.filter((f) => {
      const majorNames = f.majors.map((m) => m.name).join(' ');
      return `${f.code} ${f.name} ${majorNames}`.toLowerCase().includes(q);
    });
  }

  return result;
}

export async function createFaculty(input: { code: string; name: string }): Promise<SerializedFaculty> {
  const code = input.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const name = input.name.trim();

  if (!code || code.length < 2 || code.length > 16) {
    throw new AppError('Mã khoa phải gồm 2–16 ký tự chữ cái hoặc số (VD: CT, AT, DT).', 400, 'INVALID_REQUEST');
  }
  if (!name) {
    throw new AppError('Tên khoa là bắt buộc.', 400, 'INVALID_REQUEST');
  }

  const existing = await Faculty.findOne({ where: { code } });
  if (existing) {
    throw new AppError(`Mã khoa "${code}" đã tồn tại.`, 409, 'FACULTY_CODE_EXISTS');
  }

  const created = await Faculty.create({ code, name, status: 'ACTIVE' });
  return {
    id: Number(created.id),
    code: created.code,
    name: created.name,
    status: created.status as FacultyStatus,
    majors: [],
    majorCount: 0,
    classCount: 0,
    createdAt: created.createdAt as Date,
    updatedAt: created.updatedAt as Date,
  };
}

export async function updateFaculty(
  id: number,
  input: { code?: string; name?: string }
): Promise<SerializedFaculty> {
  const faculty = await Faculty.findByPk(id);
  if (!faculty) {
    throw new AppError('Không tìm thấy khoa.', 404, 'FACULTY_NOT_FOUND');
  }

  const nextCode = input.code !== undefined
    ? input.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
    : faculty.code;
  const nextName = input.name !== undefined ? input.name.trim() : faculty.name;

  if (!nextCode || nextCode.length < 2 || nextCode.length > 16) {
    throw new AppError('Mã khoa phải gồm 2–16 ký tự chữ cái hoặc số.', 400, 'INVALID_REQUEST');
  }
  if (!nextName) {
    throw new AppError('Tên khoa là bắt buộc.', 400, 'INVALID_REQUEST');
  }

  const dup = await Faculty.findOne({
    where: { code: nextCode, id: { [Op.ne]: faculty.id } },
  });
  if (dup) {
    throw new AppError(`Mã khoa "${nextCode}" đã tồn tại.`, 409, 'FACULTY_CODE_EXISTS');
  }

  await faculty.update({ code: nextCode, name: nextName });
  const all = await listFaculties();
  return all.find((f) => f.id === Number(faculty.id))!;
}

export async function updateFacultyStatus(
  id: number,
  status: FacultyStatus
): Promise<{ id: number; status: FacultyStatus }> {
  const faculty = await Faculty.findByPk(id);
  if (!faculty) {
    throw new AppError('Không tìm thấy khoa.', 404, 'FACULTY_NOT_FOUND');
  }
  await faculty.update({ status });
  return { id: Number(faculty.id), status };
}

export async function deleteFaculty(id: number): Promise<{ deleted: true; id: number }> {
  const faculty = await Faculty.findByPk(id);
  if (!faculty) {
    throw new AppError('Không tìm thấy khoa.', 404, 'FACULTY_NOT_FOUND');
  }
  await faculty.destroy();
  return { deleted: true, id: Number(faculty.id) };
}

// ============================================================
// MAJORS (Ngành học thuộc Khoa)
// ============================================================

export async function createMajor(facultyId: number, name: string): Promise<SerializedMajor> {
  const faculty = await Faculty.findByPk(facultyId);
  if (!faculty) {
    throw new AppError('Không tìm thấy khoa.', 404, 'FACULTY_NOT_FOUND');
  }
  const cleanName = name.trim();
  if (!cleanName) {
    throw new AppError('Tên ngành học là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  const existing = await Major.findOne({
    where: { facultyId: faculty.id, name: cleanName },
  });
  if (existing) {
    throw new AppError(`Ngành "${cleanName}" đã tồn tại trong khoa này.`, 409, 'MAJOR_EXISTS');
  }

  const created = await Major.create({
    facultyId: Number(faculty.id),
    name: cleanName,
    status: 'ACTIVE',
  });
  return {
    id: Number(created.id),
    facultyId: Number(created.facultyId),
    name: created.name,
    status: created.status as 'ACTIVE' | 'LOCKED',
    classes: [],
    createdAt: created.createdAt as Date,
  };
}

export async function updateMajor(id: number, name: string): Promise<SerializedMajor> {
  const major = await Major.findByPk(id);
  if (!major) {
    throw new AppError('Không tìm thấy ngành học.', 404, 'MAJOR_NOT_FOUND');
  }
  const cleanName = name.trim();
  if (!cleanName) {
    throw new AppError('Tên ngành học là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  const dup = await Major.findOne({
    where: { facultyId: major.facultyId, name: cleanName, id: { [Op.ne]: major.id } },
  });
  if (dup) {
    throw new AppError(`Ngành "${cleanName}" đã tồn tại trong khoa này.`, 409, 'MAJOR_EXISTS');
  }
  await major.update({ name: cleanName });
  const classes = await StudentClass.findAll({
    where: { majorId: major.id },
    order: [['name', 'ASC']],
  });
  return {
    id: Number(major.id),
    facultyId: Number(major.facultyId),
    name: major.name,
    status: major.status as 'ACTIVE' | 'LOCKED',
    classes: classes.map((c) => ({
      id: Number(c.id),
      majorId: Number(c.majorId),
      name: c.name,
      status: c.status as 'ACTIVE' | 'LOCKED',
      createdAt: c.createdAt as Date,
    })),
    createdAt: major.createdAt as Date,
  };
}

export async function deleteMajor(id: number): Promise<{ deleted: true; id: number }> {
  const major = await Major.findByPk(id);
  if (!major) {
    throw new AppError('Không tìm thấy ngành học.', 404, 'MAJOR_NOT_FOUND');
  }
  await major.destroy();
  return { deleted: true, id: Number(major.id) };
}

// ============================================================
// STUDENT CLASSES (Lớp hành chính thuộc Ngành)
// ============================================================

export async function createStudentClass(
  majorId: number,
  name: string
): Promise<SerializedStudentClass> {
  const major = await Major.findByPk(majorId);
  if (!major) {
    throw new AppError('Không tìm thấy ngành học.', 404, 'MAJOR_NOT_FOUND');
  }
  const cleanName = name.trim();
  if (!cleanName) {
    throw new AppError('Tên lớp là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  const existing = await StudentClass.findOne({
    where: { majorId: major.id, name: cleanName },
  });
  if (existing) {
    throw new AppError(`Lớp "${cleanName}" đã tồn tại trong ngành này.`, 409, 'CLASS_EXISTS');
  }

  const created = await StudentClass.create({
    majorId: Number(major.id),
    name: cleanName,
    status: 'ACTIVE',
  });
  return {
    id: Number(created.id),
    majorId: Number(created.majorId),
    name: created.name,
    status: created.status as 'ACTIVE' | 'LOCKED',
    createdAt: created.createdAt as Date,
  };
}

export async function updateStudentClass(
  id: number,
  name: string
): Promise<SerializedStudentClass> {
  const cls = await StudentClass.findByPk(id);
  if (!cls) {
    throw new AppError('Không tìm thấy lớp.', 404, 'CLASS_NOT_FOUND');
  }
  const cleanName = name.trim();
  if (!cleanName) {
    throw new AppError('Tên lớp là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  const dup = await StudentClass.findOne({
    where: { majorId: cls.majorId, name: cleanName, id: { [Op.ne]: cls.id } },
  });
  if (dup) {
    throw new AppError(`Lớp "${cleanName}" đã tồn tại trong ngành này.`, 409, 'CLASS_EXISTS');
  }
  await cls.update({ name: cleanName });
  return {
    id: Number(cls.id),
    majorId: Number(cls.majorId),
    name: cls.name,
    status: cls.status as 'ACTIVE' | 'LOCKED',
    createdAt: cls.createdAt as Date,
  };
}

export async function deleteStudentClass(id: number): Promise<{ deleted: true; id: number }> {
  const cls = await StudentClass.findByPk(id);
  if (!cls) {
    throw new AppError('Không tìm thấy lớp.', 404, 'CLASS_NOT_FOUND');
  }
  await cls.destroy();
  return { deleted: true, id: Number(cls.id) };
}
