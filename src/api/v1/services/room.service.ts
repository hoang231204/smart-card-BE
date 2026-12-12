import { Op } from 'sequelize';
import { AppError } from '../middlewares/errorHandler';
import { Classroom, Room } from '../models';
import type { RoomStatus } from '../models/Room';

export interface SerializedRoom {
  id: number;
  code: string;
  name: string;
  building: string | null;
  capacity: number;
  status: RoomStatus;
  classroomCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export async function listRooms(params?: { search?: string; status?: string }): Promise<SerializedRoom[]> {
  const where: Record<string, unknown> = {};
  if (params?.status === 'ACTIVE' || params?.status === 'LOCKED') {
    where.status = params.status;
  }

  const rooms = await Room.findAll({
    where,
    order: [['code', 'ASC']],
  });

  if (rooms.length === 0) return [];

  const roomIds = rooms.map((r) => Number(r.id));
  const classrooms = await Classroom.findAll({
    where: { roomId: { [Op.in]: roomIds } },
    attributes: ['roomId'],
  });

  const countByRoomId = new Map<number, number>();
  for (const c of classrooms) {
    if (c.roomId !== null && c.roomId !== undefined) {
      const rid = Number(c.roomId);
      countByRoomId.set(rid, (countByRoomId.get(rid) ?? 0) + 1);
    }
  }

  let items: SerializedRoom[] = rooms.map((r) => ({
    id: Number(r.id),
    code: r.code,
    name: r.name,
    building: r.building ?? null,
    capacity: Number(r.capacity ?? 60),
    status: (r.status ?? 'ACTIVE') as RoomStatus,
    classroomCount: countByRoomId.get(Number(r.id)) ?? 0,
    createdAt: r.createdAt as Date,
    updatedAt: r.updatedAt as Date,
  }));

  if (params?.search?.trim()) {
    const q = params.search.trim().toLowerCase();
    items = items.filter((item) =>
      `${item.code} ${item.name} ${item.building ?? ''}`.toLowerCase().includes(q)
    );
  }

  return items;
}

export async function createRoom(input: {
  code: string;
  name: string;
  building?: string | null;
  capacity?: number;
}): Promise<SerializedRoom> {
  const code = input.code.trim().toUpperCase();
  const name = input.name.trim();
  const capacity = Number(input.capacity ?? 60);

  if (!code) {
    throw new AppError('Mã phòng học là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  if (!name) {
    throw new AppError('Tên phòng học là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000) {
    throw new AppError('Sức chứa phải là số nguyên từ 1 đến 1000.', 400, 'INVALID_REQUEST');
  }

  const existing = await Room.findOne({ where: { code } });
  if (existing) {
    throw new AppError(`Mã phòng học "${code}" đã tồn tại.`, 409, 'ROOM_CODE_EXISTS');
  }

  const room = await Room.create({
    code,
    name,
    building: input.building?.trim() || null,
    capacity,
    status: 'ACTIVE',
  });

  return {
    id: Number(room.id),
    code: room.code,
    name: room.name,
    building: room.building ?? null,
    capacity: Number(room.capacity),
    status: room.status as RoomStatus,
    classroomCount: 0,
    createdAt: room.createdAt as Date,
    updatedAt: room.updatedAt as Date,
  };
}

export async function updateRoom(
  id: number,
  input: {
    code?: string;
    name?: string;
    building?: string | null;
    capacity?: number;
  }
): Promise<SerializedRoom> {
  const room = await Room.findByPk(id);
  if (!room) {
    throw new AppError('Không tìm thấy phòng học.', 404, 'ROOM_NOT_FOUND');
  }

  const nextCode = input.code !== undefined ? input.code.trim().toUpperCase() : room.code;
  const nextName = input.name !== undefined ? input.name.trim() : room.name;
  const nextCapacity = input.capacity !== undefined ? Number(input.capacity) : Number(room.capacity);

  if (!nextCode) {
    throw new AppError('Mã phòng học là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  if (!nextName) {
    throw new AppError('Tên phòng học là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  if (!Number.isInteger(nextCapacity) || nextCapacity < 1 || nextCapacity > 1000) {
    throw new AppError('Sức chứa phải là số nguyên từ 1 đến 1000.', 400, 'INVALID_REQUEST');
  }

  const duplicate = await Room.findOne({
    where: { code: nextCode, id: { [Op.ne]: room.id } },
  });
  if (duplicate) {
    throw new AppError(`Mã phòng học "${nextCode}" đã tồn tại.`, 409, 'ROOM_CODE_EXISTS');
  }

  await room.update({
    code: nextCode,
    name: nextName,
    building: input.building !== undefined ? input.building?.trim() || null : room.building,
    capacity: nextCapacity,
  });

  const classroomCount = await Classroom.count({ where: { roomId: room.id } });

  return {
    id: Number(room.id),
    code: room.code,
    name: room.name,
    building: room.building ?? null,
    capacity: Number(room.capacity),
    status: room.status as RoomStatus,
    classroomCount,
    createdAt: room.createdAt as Date,
    updatedAt: room.updatedAt as Date,
  };
}

export async function updateRoomStatus(
  id: number,
  status: RoomStatus
): Promise<{ id: number; status: RoomStatus }> {
  const room = await Room.findByPk(id);
  if (!room) {
    throw new AppError('Không tìm thấy phòng học.', 404, 'ROOM_NOT_FOUND');
  }
  await room.update({ status });
  return { id: Number(room.id), status };
}

export async function deleteRoom(id: number): Promise<{ deleted: true; id: number }> {
  const room = await Room.findByPk(id);
  if (!room) {
    throw new AppError('Không tìm thấy phòng học.', 404, 'ROOM_NOT_FOUND');
  }
  await room.destroy();
  return { deleted: true, id: Number(room.id) };
}
