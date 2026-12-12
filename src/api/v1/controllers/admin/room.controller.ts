import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import {
  createRoom,
  deleteRoom,
  listRooms,
  updateRoom,
  updateRoomStatus,
} from '../../services/room.service';

function parsePositiveId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Invalid room id', 400, 'INVALID_REQUEST');
  }
  return id;
}

export async function handleListRooms(req: Request, res: Response): Promise<void> {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const data = await listRooms({ search, status });
  res.status(200).json({ success: true, data });
}

export async function handleCreateRoom(req: Request, res: Response): Promise<void> {
  const { code, name, building, capacity } = (req.body ?? {}) as {
    code?: string;
    name?: string;
    building?: string | null;
    capacity?: number;
  };
  if (!name?.trim()) {
    throw new AppError('Tên phòng là bắt buộc.', 400, 'INVALID_REQUEST');
  }
  const resolvedCode =
    code?.trim() ||
    (building?.trim() ? `${name.trim()}-${building.trim()}` : name.trim());
  const data = await createRoom({ code: resolvedCode, name, building, capacity });
  res.status(201).json({ success: true, data });
}

export async function handleUpdateRoom(req: Request, res: Response): Promise<void> {
  const id = parsePositiveId(String(req.params.id));
  const { code, name, building, capacity } = (req.body ?? {}) as {
    code?: string;
    name?: string;
    building?: string | null;
    capacity?: number;
  };
  const data = await updateRoom(id, { code, name, building, capacity });
  res.status(200).json({ success: true, data });
}

export async function handleUpdateRoomStatus(req: Request, res: Response): Promise<void> {
  const id = parsePositiveId(String(req.params.id));
  const { status } = (req.body ?? {}) as { status?: 'ACTIVE' | 'LOCKED' };
  if (status !== 'ACTIVE' && status !== 'LOCKED') {
    throw new AppError('status must be ACTIVE or LOCKED', 400, 'INVALID_REQUEST');
  }
  const data = await updateRoomStatus(id, status);
  res.status(200).json({ success: true, data });
}

export async function handleDeleteRoom(req: Request, res: Response): Promise<void> {
  const id = parsePositiveId(String(req.params.id));
  const data = await deleteRoom(id);
  res.status(200).json({ success: true, data });
}
