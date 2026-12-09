import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';

export function validateCreateRole(req: Request, _res: Response, next: NextFunction): void {
  const { title, description, permissions } = (req.body ?? {}) as {
    title?: unknown;
    description?: unknown;
    permissions?: unknown;
  };

  if (typeof title !== 'string' || !title.trim()) {
    next(new AppError('title is required', 400, 'INVALID_REQUEST'));
    return;
  }
  if (title.trim().length > 100) {
    next(new AppError('title must be at most 100 characters', 400, 'INVALID_REQUEST'));
    return;
  }
  if (description !== undefined && typeof description !== 'string') {
    next(new AppError('description must be a string', 400, 'INVALID_REQUEST'));
    return;
  }
  if (
    permissions !== undefined &&
    (!Array.isArray(permissions) || !permissions.every((p) => typeof p === 'string'))
  ) {
    next(new AppError('permissions must be an array of strings', 400, 'INVALID_REQUEST'));
    return;
  }

  next();
}

export function validateEditRole(req: Request, _res: Response, next: NextFunction): void {
  const { title, description } = (req.body ?? {}) as {
    title?: unknown;
    description?: unknown;
  };

  if (title !== undefined) {
    if (typeof title !== 'string' || !title.trim()) {
      next(new AppError('title cannot be empty', 400, 'INVALID_REQUEST'));
      return;
    }
    if (title.trim().length > 100) {
      next(new AppError('title must be at most 100 characters', 400, 'INVALID_REQUEST'));
      return;
    }
  }
  if (description !== undefined && typeof description !== 'string') {
    next(new AppError('description must be a string', 400, 'INVALID_REQUEST'));
    return;
  }

  next();
}

export function validateUpdatePermissions(req: Request, _res: Response, next: NextFunction): void {
  const raw = (req.body as { permissions?: unknown } | undefined)?.permissions;
  if (raw === undefined) {
    next(new AppError('permissions is required', 400, 'INVALID_REQUEST'));
    return;
  }

  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      next(new AppError('permissions must be a valid JSON array', 400, 'INVALID_REQUEST'));
      return;
    }
  }

  if (!Array.isArray(parsed)) {
    next(new AppError('permissions must be an array of role permission objects', 400, 'INVALID_REQUEST'));
    return;
  }

  for (const item of parsed) {
    const entry = item as { id?: unknown; permissions?: unknown };
    const id = Number(entry?.id);
    if (!Number.isInteger(id) || id <= 0) {
      next(new AppError('Each role entry must have a valid positive integer id', 400, 'INVALID_REQUEST'));
      return;
    }
    if (
      entry?.permissions !== undefined &&
      (!Array.isArray(entry.permissions) ||
        !entry.permissions.every((p) => typeof p === 'string'))
    ) {
      next(new AppError('Each role entry permissions must be an array of strings', 400, 'INVALID_REQUEST'));
      return;
    }
  }

  next();
}
